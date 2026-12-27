import Foundation
import Observation

/// The money side of `DepositSheet`: starts a deposit, pays it by card or Apple Pay, and waits for the
/// credit. No views in here, so the tests run the same steps the sheet does.
@MainActor
@Observable
final class DepositFlow {
    /// One checkout link for one deposit, shown as a sheet.
    struct Checkout: Identifiable {
        let id = UUID()
        let url: URL
        let depositId: String
    }

    /// The player approved the Apple Pay sheet: its token to charge, and how to close the sheet.
    struct ApplePayApproval {
        let token: String
        let complete: (Bool) -> Void
    }
    typealias ApplePaySheet = (ApplePayQuote, User?) async throws -> ApplePayApproval

    private(set) var working = false
    private(set) var error: String?
    private(set) var paidAwaitingCredit = false
    /// The money is in the balance: the sheet closes.
    private(set) var credited = false
    var checkout: Checkout?
    /// The first deposit needs the legal name, birthday and address; once saved, the deposit carries on.
    var askingDetails = false
    @ObservationIgnored var detailsSaved = false
    /// Which button started the deposit, so the details sheet hands back to the same one.
    @ObservationIgnored private(set) var payingByApplePay = false
    @ObservationIgnored private var key = IdempotencyKey.make("deposit")
    /// Deposits whose hosted checkout was opened here: only those can be "paid, waiting for the credit".
    @ObservationIgnored private var openedCheckouts: Set<String> = []
    @ObservationIgnored private let pause: (Duration) async -> Void

    init(pause: @escaping (Duration) async -> Void = { try? await Task.sleep(for: $0) }) {
        self.pause = pause
    }

    /// A payment is still going through: no other one can start.
    func locked(_ app: AppModel) -> Bool { paidAwaitingCredit }

    func amountChanged() {
        key = IdempotencyKey.make("deposit")
        error = nil
    }

    func payByCard(amount: Cents, app: AppModel) async {
        payingByApplePay = false
        await submit(amount: amount, app: app)
    }

    /// The details sheet is gone: saved, so carry on with the deposit (same key). Cancelled: nothing happened.
    func detailsSheetGone(amount: Cents, app: AppModel, sheet: ApplePaySheet) async {
        guard detailsSaved else { return }
        detailsSaved = false
        if payingByApplePay { await payWithApplePay(amount: amount, app: app, sheet: sheet) } else { await submit(amount: amount, app: app) }
    }

    private func submit(amount: Cents, app: AppModel) async {
        working = true
        error = nil
        do {
            let res = try await app.api.deposit(amount: amount, idempotencyKey: key)
            switch res.deposit.status {
            case "succeeded":
                finish(balance: res.balanceCents, app: app)
            case "pending":
                if let link = res.checkoutUrl, let url = URL(string: link) {
                    openedCheckouts.insert(res.deposit.id)
                    checkout = Checkout(url: url, depositId: res.deposit.id)
                    working = false
                } else if openedCheckouts.contains(res.deposit.id) {
                    // Paid at the checkout opened here on an earlier try: wait for the credit.
                    await waitForCredit(res.deposit.id, app: app)
                } else {
                    // Nothing to pay with: never call that paid.
                    key = IdempotencyKey.make("deposit")
                    fail("We couldn't start that payment. Try again.")
                }
            default:
                key = IdempotencyKey.make("deposit")
                fail("That payment didn't go through. Try again.")
            }
        } catch let failure as APIError where failure.code == "IDENTITY_DETAILS_REQUIRED" {
            // The first deposit: legal name, birthday and address, then this same deposit carries on.
            working = false
            askingDetails = true
        } catch {
            fail(error.localizedDescription)
        }
    }

    /// Apple Pay: the deposit as for the card, priced by Whop (tax inside the price), paid in Whop's Apple Pay
    /// sheet, then credited by Whop's webhook like any deposit.
    func payWithApplePay(amount: Cents, app: AppModel, sheet: ApplePaySheet) async {
        payingByApplePay = true
        working = true
        error = nil
        do {
            let res = try await app.api.deposit(amount: amount, idempotencyKey: key)
            switch res.deposit.status {
            case "succeeded":
                finish(balance: res.balanceCents, app: app)
                return
            case "pending":
                break
            default:
                key = IdempotencyKey.make("deposit")
                fail("That payment didn't go through. Try again.")
                return
            }
            let depositId = res.deposit.id
            let quote: ApplePayQuote
            do {
                quote = try await app.api.applePayQuote(depositId: depositId)
            } catch {
                // Whop can't price the sheet right now: the hosted checkout (which takes Apple Pay
                // too) pays this same deposit instead.
                if let link = res.checkoutUrl, let url = URL(string: link) {
                    openedCheckouts.insert(depositId)
                    checkout = Checkout(url: url, depositId: depositId)
                    working = false
                } else {
                    fail("Apple Pay isn't available right now. Pay by card.")
                }
                return
            }
            let approval: ApplePayApproval
            do {
                approval = try await sheet(quote, app.user)
            } catch {
                working = false
                // Closing the sheet is not an error: nothing was charged.
                if Self.isCancel(error) { return }
                fail("Apple Pay didn't open. Pay by card instead.")
                return
            }
            do {
                let charge = try await app.api.payWithApplePay(depositId: depositId, quoteId: quote.quoteId, confirmationToken: approval.token)
                let going = ["paid", "pending", "processing", "succeeded"].contains(charge.status)
                approval.complete(going)
                if going {
                    await waitForCredit(depositId, app: app)
                } else {
                    fail("That payment didn't go through. Try again or pay by card.")
                }
            } catch {
                approval.complete(false)
                fail(error.localizedDescription)
            }
        } catch let failure as APIError where failure.code == "IDENTITY_DETAILS_REQUIRED" {
            working = false
            askingDetails = true
        } catch {
            fail(error.localizedDescription)
        }
    }

    private static func isCancel(_ error: Error) -> Bool {
        error is CancellationError || String(describing: error).localizedCaseInsensitiveContains("cancel")
    }

    func checkoutFinished(_ outcome: HostedCheckoutSheet.Outcome, depositId: String, app: AppModel) async {
        switch outcome {
        case .paid:
            await waitForCredit(depositId, app: app)
        case .declined:
            fail("That payment didn't go through. Try another card.")
        case .closed:
            // Same idempotency key: tapping Add again opens a fresh checkout for this deposit. If they
            // did pay before closing, the balance updates on its own once the webhook lands.
            app.watchDeposit(depositId)
        }
    }

    /// Whop tells the server a moment after the checkout finishes. Check for up to ~20 s.
    private func waitForCredit(_ id: String, app: AppModel) async {
        working = true
        for attempt in 0..<20 {
            if Task.isCancelled { return }
            if attempt > 0 { await pause(.seconds(1)) }
            guard let res = try? await app.api.depositStatus(id: id) else { continue }
            switch res.deposit.status {
            case "succeeded":
                finish(balance: res.balanceCents, app: app)
                return
            case "failed":
                key = IdempotencyKey.make("deposit")
                fail("That payment didn't go through. Try again.")
                return
            default:
                continue
            }
        }
        working = false
        paidAwaitingCredit = true
        app.watchDeposit(id)
    }

    private func finish(balance: Cents, app: AppModel) {
        working = false
        app.apply(balance: balance)
        Haptics.shared.success()
        credited = true
    }

    private func fail(_ message: String) {
        working = false
        Haptics.shared.error()
        error = message
    }
}
