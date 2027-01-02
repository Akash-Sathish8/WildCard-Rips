import Testing
import Foundation
@testable import Rip

/// Apple Pay deposits when Whop's answer is unclear: the charge may have gone through, so nothing may
/// start a second one (another sheet, or the card) until it's settled. Same rules as the web's
/// `walletPayStatus.ts` and `pendingDeposit.ts`.
@MainActor
@Suite struct DepositFlowTests {
    nonisolated static let unconfirmed = APIError.server(status: 502, code: "PAYMENT_UNCONFIRMED", message: "We couldn't confirm that payment yet.")

    /// One phone: what's saved on it outlives the app, and it counts the Apple Pay sheets it showed.
    final class Phone {
        let api = MockAPIClient(signedIn: true)
        let defaults: UserDefaults
        var time = Date(timeIntervalSince1970: 1_800_000_000)
        var sheets = 0
        var closedWith: [Bool] = []
        var sheetError: (any Error)?
        /// Runs once, while the next Apple Pay sheet is up.
        var duringSheet: (() async -> Void)?

        init(_ answer: MockAPIClient.ApplePayAnswer) {
            let suite = "DepositFlowTests.\(UUID().uuidString)"
            defaults = UserDefaults(suiteName: suite)!
            api.latency = .zero
            api.applePayAnswer = answer
        }

        /// The app starting fresh: only the server and what's saved on the phone carry over.
        func launch() async -> AppModel {
            let app = AppModel(api: api, defaults: defaults, now: { self.time }, pause: { _ in try? await Task.sleep(for: .milliseconds(2)) })
            await app.bootstrap()
            return app
        }

        func openSheet() -> DepositFlow { DepositFlow(pause: { _ in }) }

        func applePay(_ flow: DepositFlow, _ app: AppModel, amount: Cents = Cents(2_500)) async {
            await flow.payWithApplePay(amount: amount, app: app) { _, _ in
                self.sheets += 1
                let during = self.duringSheet
                self.duringSheet = nil
                await during?()
                if let error = self.sheetError { throw error }
                return .init(token: "ctok_\(self.sheets)") { self.closedWith.append($0) }
            }
        }

        /// Every way to pay from the Add funds sheet, tried now: nothing new may start.
        func expectNoSecondPayment(_ app: AppModel, _ flow: DepositFlow, sourceLocation: SourceLocation = #_sourceLocation) async {
            let before = (sheets, api.applePayCharges.count, api.depositCount)
            #expect(flow.locked(app), "the sheet still offers paying", sourceLocation: sourceLocation)
            await applePay(flow, app)
            await applePay(flow, app, amount: Cents(10_000))
            await flow.payByCard(amount: Cents(2_500), app: app)
            #expect(sheets == before.0, "a second Apple Pay sheet", sourceLocation: sourceLocation)
            #expect(api.applePayCharges.count == before.1, "a second charge", sourceLocation: sourceLocation)
            #expect(api.depositCount == before.2, "a second deposit", sourceLocation: sourceLocation)
            #expect(flow.checkout == nil, "a card checkout opened", sourceLocation: sourceLocation)
        }
    }

    // MARK: Maybe charged

    @Test(arguments: [
        Self.unconfirmed,
        .network("The request timed out."),
        .decoding("cut off"),
        .server(status: 500, code: "INTERNAL", message: ""),
        .server(status: 504, code: "HTTP_504", message: ""),
        .server(status: 408, code: "HTTP_408", message: ""),
    ])
    func anUnansweredChargeStaysPendingInTheSameSheet(_ error: APIError) async {
        let phone = Phone(.error(error))
        let app = await phone.launch()
        let flow = phone.openSheet()
        await phone.applePay(flow, app)
        #expect(phone.api.applePayCharges.count == 1)
        #expect(flow.error == nil) // never called a failure
        #expect(!flow.working)
        await phone.expectNoSecondPayment(app, flow)
        // Closed and opened again: still pending.
        await phone.expectNoSecondPayment(app, phone.openSheet())
    }

    @Test(arguments: ["pending", "processing", "requires_action", "a_status_we_have_never_seen"])
    func aStatusThatIsntFinalStaysPending(_ status: String) async {
        let phone = Phone(.status(status))
        let app = await phone.launch()
        await phone.applePay(phone.openSheet(), app)
        #expect(phone.closedWith == [true])
        await phone.expectNoSecondPayment(app, phone.openSheet())
    }

    @Test func aChargeTheBankWantsAStepForOpensWhopsPageForTheSameDeposit() async {
        let phone = Phone(.needsStep(secret: "pi_1_secret"))
        let app = await phone.launch()
        let flow = phone.openSheet()
        await phone.applePay(flow, app)
        // Not "done": nothing is charged yet, and the step is on Whop's page.
        #expect(phone.closedWith == [false])
        #expect(flow.checkout?.depositId == phone.api.applePayCharges.first)
        #expect(app.depositInFlight == nil && !flow.working)
        #expect(phone.api.depositCount == 1)
    }

    @Test func anUnconfirmedChargeSurvivesResumeAndRelaunchThenCreditsOnce() async {
        let phone = Phone(.error(Self.unconfirmed))
        var app = await phone.launch()
        let before = app.balance
        await phone.applePay(phone.openSheet(), app)

        await app.didBecomeActive()
        await phone.expectNoSecondPayment(app, phone.openSheet())

        app = await phone.launch()
        await phone.expectNoSecondPayment(app, phone.openSheet())
        await app.didBecomeActive()
        await phone.expectNoSecondPayment(app, phone.openSheet())

        // Whop's webhook credits it: adding funds opens again, here and on the next launch.
        phone.api.whopSettles(phone.api.applePayCharges[0])
        await app.didBecomeActive()
        #expect(app.balance == before + Cents(2_500))
        #expect(!phone.openSheet().locked(app))
        app = await phone.launch()
        #expect(app.balance == before + Cents(2_500))
        #expect(!phone.openSheet().locked(app))
        phone.api.applePayAnswer = .status("paid")
        await phone.applePay(phone.openSheet(), app)
        #expect(phone.sheets == 2)
    }

    @Test func theAppKilledMidChargeStillKnowsAboutIt() async {
        let phone = Phone(.status("paid"))
        let app = await phone.launch()
        phone.api.during = (.charge, {
            // Relaunched while the charge is with Whop: the first launch never hears the answer.
            await phone.expectNoSecondPayment(await phone.launch(), phone.openSheet())
        })
        await phone.applePay(phone.openSheet(), app)
        #expect(phone.sheets == 1)
    }

    @Test func aPaidCardCheckoutSurvivesARelaunch() async {
        let phone = Phone(.status("paid"))
        let app = await phone.launch()
        let flow = phone.openSheet()
        await flow.payByCard(amount: Cents(2_500), app: app)
        let id = flow.checkout!.depositId
        flow.checkout = nil
        await flow.checkoutFinished(.paid, depositId: id, app: app)
        await phone.expectNoSecondPayment(await phone.launch(), phone.openSheet())
    }

    @Test func aChargeAnsweredAlreadySettledIsCreditedNotFailed() async {
        let phone = Phone(.status("paid"))
        let app = await phone.launch()
        let before = app.balance
        phone.api.during = (.charge, {
            // The webhook beat the answer, and the server says the deposit is already settled.
            phone.api.whopSettles(phone.api.applePayCharges[0])
            phone.api.applePayAnswer = .error(APIError.server(status: 409, code: "INVALID_STATE", message: "This deposit is already settled."))
        })
        let flow = phone.openSheet()
        await phone.applePay(flow, app)
        #expect(flow.error == nil)
        #expect(flow.credited)
        #expect(app.balance == before + Cents(2_500))
        #expect(!phone.openSheet().locked(app))
    }

    @Test func signingOutHidesItAndSigningInBringsItBack() async throws {
        let phone = Phone(.error(Self.unconfirmed))
        let app = await phone.launch()
        await phone.applePay(phone.openSheet(), app)
        let user = try #require(app.user)
        await app.signOut()
        #expect(!phone.openSheet().locked(app))
        _ = try await phone.api.signInWithGoogle(idToken: "mock", rawNonce: "mock")
        await app.didSignIn(user)
        await phone.expectNoSecondPayment(app, phone.openSheet())
    }

    // MARK: Overlapping sheets

    /// A sheet closed while it was still starting a payment, then another sheet's charge went unconfirmed:
    /// the first one must stop, whichever step it had reached, and leave the hold alone.
    enum Reached: CaseIterable { case applePayDeposit, applePayQuote, applePaySheet, cardDeposit }

    @Test(arguments: Reached.allCases)
    func anEarlierSheetNeverPaysOverAHeldCharge(_ reached: Reached) async throws {
        let phone = Phone(.error(Self.unconfirmed))
        let app = await phone.launch()
        var held: DepositInFlight?
        let payElsewhere = {
            await phone.applePay(phone.openSheet(), app)
            held = app.depositInFlight
            // Were the first sheet to charge as well, this decline would clear the hold.
            phone.api.applePayAnswer = .error(APIError.server(status: 402, code: "PAYMENT_DECLINED", message: ""))
        }
        let first = phone.openSheet()
        switch reached {
        case .applePayDeposit: phone.api.during = (.deposit, payElsewhere)
        case .applePayQuote: phone.api.during = (.quote, payElsewhere)
        case .applePaySheet: phone.duringSheet = payElsewhere
        case .cardDeposit: phone.api.during = (.deposit, payElsewhere)
        }
        if reached == .cardDeposit {
            await first.payByCard(amount: Cents(2_500), app: app)
        } else {
            await phone.applePay(first, app)
        }
        let kept = try #require(held)
        #expect(phone.api.applePayCharges == [kept.depositId])
        #expect(phone.sheets == (reached == .applePaySheet ? 2 : 1))
        #expect(first.checkout == nil)
        #expect(!first.working)
        #expect(app.depositInFlight == kept)
        #expect(await phone.launch().depositInFlight == kept)
        await phone.expectNoSecondPayment(app, first)
    }

    @Test func aCheckoutPaidDuringAnotherHoldIsHeldToo() async {
        let phone = Phone(.error(Self.unconfirmed))
        let app = await phone.launch()
        let before = app.balance
        // A checkout is open when another sheet's charge goes unconfirmed, and then it's paid.
        let card = phone.openSheet()
        await card.payByCard(amount: Cents(2_500), app: app)
        let paid = card.checkout!.depositId
        card.checkout = nil
        await phone.applePay(phone.openSheet(), app)
        let charged = phone.api.applePayCharges[0]
        await card.checkoutFinished(.paid, depositId: paid, app: app)

        // Each one holds until it's settled itself, here and after a relaunch.
        phone.api.whopSettles(charged)
        await app.didBecomeActive()
        await phone.expectNoSecondPayment(app, phone.openSheet())
        let relaunched = await phone.launch()
        await phone.expectNoSecondPayment(relaunched, phone.openSheet())
        phone.api.whopSettles(paid)
        await relaunched.didBecomeActive()
        #expect(!phone.openSheet().locked(relaunched))
        #expect(relaunched.balance == before + Cents(5_000))
        #expect(!phone.openSheet().locked(await phone.launch()))
    }

    // MARK: Not charged

    @Test(arguments: [
        .error(APIError.server(status: 402, code: "PAYMENT_DECLINED", message: "That payment didn't go through. Try again or pay by card.")),
        .error(APIError.server(status: 503, code: "BUSY", message: "Busy right now. Try again in a moment.")),
        .error(APIError.server(status: 403, code: "PAYMENTS_HOLD", message: "Contact support.")),
        .status("failed"),
        .status("canceled"),
    ] as [MockAPIClient.ApplePayAnswer])
    func aRealDeclineFailsAndCanBePaidAgain(_ answer: MockAPIClient.ApplePayAnswer) async {
        let phone = Phone(answer)
        let app = await phone.launch()
        let flow = phone.openSheet()
        await phone.applePay(flow, app)
        #expect(flow.error != nil)
        #expect(phone.closedWith == [false])
        #expect(!flow.locked(app))
        #expect(!phone.openSheet().locked(await phone.launch()))
        // Again in the same sheet: the same deposit, a new sheet. Or the card.
        await phone.applePay(flow, app)
        #expect(phone.sheets == 2)
        #expect(Set(phone.api.applePayCharges).count == 1)
        await flow.payByCard(amount: Cents(2_500), app: app)
        #expect(flow.checkout?.depositId == phone.api.applePayCharges[0])
    }

    private enum SheetError: Error { case canceled, tokenizationFailed }

    @Test func closingTheSheetChargesNothingAndSaysNothing() async {
        let phone = Phone(.status("paid"))
        phone.sheetError = SheetError.canceled
        let app = await phone.launch()
        let flow = phone.openSheet()
        await phone.applePay(flow, app)
        #expect(phone.api.applePayCharges.isEmpty)
        #expect(flow.error == nil)
        #expect(!flow.working && !flow.locked(app))
        #expect(!phone.openSheet().locked(await phone.launch()))
        phone.sheetError = SheetError.tokenizationFailed
        await phone.applePay(flow, app)
        #expect(phone.api.applePayCharges.isEmpty)
        #expect(flow.error != nil)
        #expect(!flow.locked(app))
    }

    @Test func anUnconfirmedChargeThatThenFailsOpensPayingAgain() async {
        let phone = Phone(.error(Self.unconfirmed))
        var app = await phone.launch()
        await phone.applePay(phone.openSheet(), app)
        #expect(phone.openSheet().locked(app))
        phone.api.whopSettles(phone.api.applePayCharges[0], paid: false)
        app = await phone.launch()
        await app.didBecomeActive()
        #expect(!phone.openSheet().locked(app))
        #expect(!phone.openSheet().locked(await phone.launch()))
    }
}
