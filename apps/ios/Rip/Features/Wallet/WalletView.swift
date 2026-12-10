import SwiftUI
import PassKit
import Elements

struct WalletView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var wallet: WalletResponse?
    @State private var error: String?
    @State private var depositing = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Balance").eyebrow()
                        Text(app.balance.formatted)
                            .font(.ripValue)
                            .foregroundStyle(Theme.textPrimary)
                            .contentTransition(.numericText(value: Double(app.balance.value)))
                            .animation(Motion.standard, value: app.balance)
                        // Money in and money out side by side, where people look for them.
                        // Caps labels wrap in half-width buttons at the largest sizes: stack them there.
                        let stacked = typeSize >= .xxLarge
                        (stacked ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))) {
                            Button("Add funds") { depositing = true }
                                .buttonStyle(.primary)
                                .accessibilityHint(depositsOpen ? "" : "Adding funds opens soon.")
                            Button { Task { await startWithdraw() } } label: {
                                if checkingId { ProgressView().tint(Theme.textPrimary) } else { Text("Withdraw") }
                            }
                            .buttonStyle(.secondary)
                            .disabled(wallet?.withdrawalsEnabled != true || checkingId)
                        }
                        .padding(.top, 10)
                        if !withdrawFooter.isEmpty {
                            Text(withdrawFooter)
                                .font(.ripFootnote)
                                .foregroundStyle(Theme.textSecondary)
                                .fixedSize(horizontal: false, vertical: true)
                                .padding(.top, 4)
                        }
                    }
                    .padding(.vertical, 8)
                    .listRowBackground(Theme.surface)
                }

                Section {
                    if let wallet {
                        let rows = wallet.transactions.filter { WalletActivity.matches($0, filter) }
                        if wallet.transactions.isEmpty {
                            Text("No activity yet").foregroundStyle(Theme.textTertiary)
                                .listRowBackground(Theme.surface)
                        } else if rows.isEmpty {
                            Text("Nothing here yet").foregroundStyle(Theme.textTertiary)
                                .listRowBackground(Theme.surface)
                        }
                        ForEach(rows) { tx in
                            Button { selected = tx } label: { TransactionRow(tx: tx) }
                                .buttonStyle(.plain)
                                .listRowBackground(Theme.surface)
                                .accessibilityHint("Shows the details")
                        }
                    } else if let error {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(error).foregroundStyle(Theme.textSecondary)
                            Button("Try again") { Task { await load() } }.buttonStyle(.secondaryCompact).fixedSize()
                        }
                        .padding(.vertical, 4)
                        .listRowBackground(Theme.surface)
                    } else {
                        ForEach(0..<4, id: \.self) { _ in TransactionRow.placeholder.listRowBackground(Theme.surface) }
                    }
                } header: {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Activity").eyebrow()
                        let filters = WalletActivity.filters(for: wallet?.transactions ?? [])
                        if !filters.isEmpty {
                            FilterChipRow(options: filters.map { ($0, $0.label) }, selection: $filter, inset: 0)
                                .textCase(nil)
                                .accessibilityLabel("Show activity")
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .brandScreen()
            .brandNavigationTitle("Wallet")
            .refreshable { await load() }
            .task(id: app.holdingsVersion) { await load() }
            // Back from Whop's ID page (Safari): read the wallet again, and say so when the check passed.
            .onChange(of: scenePhase) { _, phase in
                guard phase == .active, wallet?.kycStatus == .pending else { return }
                Task {
                    await load()
                    switch wallet?.kycStatus {
                    case .verified?: idMessage = "You're verified. Tap Withdraw to add your bank."
                    case .rejected?: idMessage = "We couldn't verify your ID. Contact support and we'll sort it out."
                    default: break
                    }
                }
            }
            .task { if Demo.sheet == "deposit", Demo.once("wallet-deposit") { depositing = true } }
            .sheet(isPresented: $depositing, onDismiss: { Task { await load() } }) {
                DepositSheet()
            }
            .sheet(item: $selected) { tx in TransactionDetailSheet(tx: tx, withdrawals: wallet?.withdrawals ?? []) }
            .task(id: app.route) { consumeRoute() }
            .sheet(isPresented: $withdrawing, onDismiss: { Task { await load() } }) {
                WithdrawSheet(withdrawable: withdrawable, account: payoutAccount, payoutMode: wallet?.payoutMode)
            }
            .sheet(item: $details, onDismiss: {
                guard let request = detailsSaved else { return }
                detailsSaved = nil
                Task { await runCheckAfterDetails(request) }
            }) { request in
                IdentityDetailsSheet(user: app.user) { detailsSaved = request }
            }
            .alert("Withdraw", isPresented: Binding(get: { idMessage != nil }, set: { if !$0 { idMessage = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(idMessage ?? "")
            }
        }
    }

    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("wallet.filter") private var filter: WalletActivity.Filter = .all
    @State private var selected: WalletTransaction?
    @State private var withdrawing = false
    @State private var checkingId = false
    @State private var payoutAccount: PayoutAccountInfo?
    @State private var idMessage: String?
    /// The ID check needs the legal name, birthday or address first (IDENTITY_DETAILS_REQUIRED).
    @State private var details: DetailsRequest?
    @State private var detailsSaved: DetailsRequest?

    private var manualPayouts: Bool { wallet?.payoutMode == "manual" }

    private var withdrawable: Cents { wallet?.withdrawableCents ?? .zero }
    private var unplayed: Cents { wallet?.unplayedCents ?? .zero }

    /// No processor yet (PAYMENTS_PROVIDER=none): Add funds says it opens soon. Older APIs: open.
    private var depositsOpen: Bool { wallet?.depositsEnabled != false }

    private var withdrawFooter: String {
        guard let wallet else { return "" }
        if !depositsOpen { return "Adding funds opens soon." }
        guard wallet.withdrawalsEnabled == true else { return "Withdrawals are paused right now." }
        var parts: [String] = []
        if unplayed > .zero { parts.append("Deposits go to packs first. \(unplayed.formatted) to go before you can withdraw.") }
        if wallet.kycStatus != .verified { parts.append("We check your ID before your first withdrawal.") }
        if parts.isEmpty {
            if wallet.payoutMode == "whop" { return "Sent straight to your bank." }
            return manualPayouts ? "Sent by bank transfer once we confirm your details by email." : "Sent to you within a few business days."
        }
        return parts.joined(separator: " ")
    }

    /// Runs the ID check; when it still needs the legal name, birthday or address, asks for them first.
    private func checkIdentity() async throws {
        do {
            await afterIdentity(try await app.api.startIdentityCheck())
        } catch let failure as APIError where failure.code == "IDENTITY_DETAILS_REQUIRED" {
            // The sheet asks for what this user lacks, so make sure it's the server's copy.
            await app.refresh()
            details = DetailsRequest()
        }
    }

    private func runCheckAfterDetails(_ request: DetailsRequest) async {
        checkingId = true
        defer { checkingId = false }
        do {
            try await checkIdentity()
        } catch {
            idMessage = error.localizedDescription
        }
    }

    /// ID check first (once), then the bank (once), then the amount.
    private func startWithdraw() async {
        checkingId = true
        defer { checkingId = false }
        do {
            switch wallet?.kycStatus ?? .none {
            case .rejected:
                idMessage = "We couldn't verify your ID. Contact support and we'll sort it out."
                return
            case .none, .pending:
                // The first call starts the check; later ones reopen Whop's page or see where it stands.
                try await checkIdentity()
                return
            case .verified:
                break
            }
            payoutAccount = try await app.api.payoutAccount()
            if payoutAccount == nil {
                if wallet?.payoutMode == "whop" {
                    // Whop: the withdraw sheet asks for the bank first.
                    withdrawing = true
                } else {
                    // Manual payouts: bank details go by email; coming back reloads the wallet.
                    openURL(try await app.api.payoutAccountLinkURL())
                }
                return
            }
        } catch {
            idMessage = error.localizedDescription
            return
        }
        guard withdrawable >= Cents(1_000) else {
            idMessage = unplayed > .zero
                ? "Deposits have to be used on rips before they can be withdrawn. Sell-backs can be withdrawn right away."
                : "The minimum withdrawal is $10."
            return
        }
        withdrawing = true
    }

    private func afterIdentity(_ session: IdentitySessionResponse) async {
        switch session.status {
        case "verified":
            idMessage = "You're verified. Tap Withdraw to add your bank."
        case "rejected":
            idMessage = "We couldn't verify your ID. Contact support and we'll sort it out."
        default:
            if let link = session.verificationUrl, let url = URL(string: link) {
                openURL(url)
            } else if wallet?.kycMode == "manual" {
                idMessage = "Thanks. We'll email you to check your ID before your first withdrawal."
            } else {
                idMessage = "We're checking your ID. Usually a few minutes."
            }
        }
        await load()
    }

    /// A deep link (or Profile's Verify your ID row) asked for a wallet sheet.
    private func consumeRoute() {
        switch app.route {
        case .wallet(sheet: .deposit)?:
            app.route = nil
            depositing = true
        case .wallet(sheet: .verify)?:
            // Waits for the wallet: the check needs its status.
            guard let wallet else { return }
            app.route = nil
            if wallet.withdrawalsEnabled == true && wallet.kycStatus != .verified { Task { await startWithdraw() } }
        default:
            break
        }
    }

    private func load() async {
        do {
            let wallet = try await app.api.wallet()
            self.wallet = wallet
            app.noteWallet(wallet)
            error = nil
            consumeRoute()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// One line of a pay-and-open breakdown ("Jack pack  $25.00").
struct PayLine: Hashable {
    let label: String
    let value: String
    var emphasized = false
}

/// Picks an amount, then pays: instantly with the mock/fake provider, or in Whop's hosted checkout
/// (card, Apple Pay, Google Pay), after which it waits for the server to credit the deposit (Whop's
/// webhook). The first deposit asks for the legal name, birthday and home address first
/// (IDENTITY_DETAILS_REQUIRED), then carries on.
struct DepositSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    /// Pay-and-open mode: a set amount (the box's shortfall), no amount picker.
    private let fixedAmount: Cents?
    private let title: String
    private let note: String?
    /// Pay-and-open: what the pack costs and where the money comes from, one line each.
    private let breakdown: [PayLine]
    /// Called once the money is in the balance, just before the sheet closes.
    private let onPaid: (() -> Void)?
    @State private var amount: Cents
    @State private var custom = ""
    @FocusState private var customFocused: Bool
    @State private var detent: PresentationDetent = .medium
    @State private var fittedHeight: CGFloat = 360
    @State private var working = false
    @State private var error: String?
    @State private var key = IdempotencyKey.make("deposit")
    @State private var checkout: Checkout?
    @State private var paidAwaitingCredit = false
    /// Deposits whose hosted checkout was opened here: only those can be "paid, waiting for the credit".
    @State private var openedCheckouts: Set<String> = []
    /// The first deposit needs the legal name, birthday and address; once saved, the deposit carries on.
    @State private var askingDetails = false
    @State private var detailsSaved = false
    /// Which button started the deposit, so the details sheet hands back to the same one.
    @State private var payingByApplePay = false
    /// This iPhone has Apple Pay set up: the sheet's Apple Pay button shows.
    @State private var applePayReady = false
    /// Kept alive while Whop's Apple Pay sheet is up.
    @State private var walletRequest: WhopPaymentRequest?
    @Namespace private var presetRing


    private let presets: [Int64] = [2_500, 5_000, 10_000, 25_000]
    private var amountAllowed: Bool { (Cents.minDeposit...Cents.maxDeposit).contains(amount) }

    init(fixedAmount: Cents? = nil, title: String = "Add funds", breakdown: [PayLine] = [], note: String? = nil, onPaid: (() -> Void)? = nil) {
        self.fixedAmount = fixedAmount
        self.title = title
        self.breakdown = breakdown
        self.note = note
        self.onPaid = onPaid
        _amount = State(initialValue: fixedAmount ?? Cents(10_000))
    }

    var body: some View {
        switch app.depositsEnabled {
        case false?: DepositsClosedSheet(title: title)
        case true?: form
        case nil:
            // Not known yet (no wallet loaded this session): ask once.
            ProgressView()
                .frame(maxWidth: .infinity, minHeight: 200)
                .presentationDetents([.height(220)])
                .task { if let w = try? await app.api.wallet() { app.noteWallet(w) } else { app.assumeDepositsOpen() } }
        }
    }

    private var form: some View {
        NavigationStack {
            SheetScaffold(onHeight: { fittedHeight = $0 }) {
                Group {
                    // A static amount (picked, not counted): the kit's price face.
                    Text(amount.formatted)
                        .brandPrice(34, relativeTo: .largeTitle)
                        .foregroundStyle(Theme.textPrimary)
                        // Rolls when a preset is tapped (animated there); typing changes it plainly.
                        .contentTransition(.numericText(value: Double(amount.value)))
                        .numberFit()
                    if !breakdown.isEmpty {
                        VStack(spacing: 0) {
                            ForEach(Array(breakdown.enumerated()), id: \.offset) { i, line in
                                LabeledContent {
                                    Text(line.value)
                                        .font(.ripSubheadline.weight(line.emphasized ? .semibold : .regular).monospacedDigit())
                                        .foregroundStyle(Theme.textPrimary)
                                } label: {
                                    Text(line.label).font(.ripSubheadline).foregroundStyle(line.emphasized ? Theme.textPrimary : Theme.textSecondary)
                                }
                                .padding(.vertical, 12)
                                .accessibilityElement(children: .combine)
                                .accessibilityLabel("\(line.label), \(line.value.replacingOccurrences(of: "−", with: "minus "))")
                                if i < breakdown.count - 1 { Hairline() }
                            }
                        }
                        .padding(.horizontal, 16)
                        .surfaceCard()
                    }
                    if let note {
                        Text(note).font(breakdown.isEmpty ? .ripSubheadline : .ripFootnote).foregroundStyle(Theme.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                if fixedAmount == nil { picker }
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative)
                } else if !custom.isEmpty && amount < Cents.minDeposit {
                    Text("Minimum \(Cents.minDeposit.formatted)").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                } else if amount > Cents.maxDeposit {
                    Text("Up to \(Cents.maxDeposit.formattedCompact) at a time").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                }
            } footer: {
                if paidAwaitingCredit {
                    Text("Paid. Your balance will update shortly.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    Button("Done") { dismiss() }.buttonStyle(.primary)
                } else if applePayReady {
                    Text("Plus sales tax where it applies.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    // Apple's own button; Whop's request opens the sheet.
                    PayWithApplePayButton(.plain) { Task { await payWithApplePay() } }
                        .payWithApplePayButtonStyle(.white)
                        .frame(height: 54)
                        .clipShape(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
                        .disabled(working || !amountAllowed)
                        .opacity(working || !amountAllowed ? 0.5 : 1)
                    Button("Pay by card") { payingByApplePay = false; Task { await submit() } }
                        .buttonStyle(.secondary)
                        .disabled(working || !amountAllowed)
                } else {
                    Text("Card, Apple Pay or Google Pay. Plus sales tax where it applies.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    Button(fixedAmount == nil ? "Add \(amount.formatted)" : "Pay \(amount.formatted)") { Task { await submit() } }
                        .buttonStyle(.primary(loading: working))
                        .disabled(working || !amountAllowed)
                }
            }
            .sheetChrome(title, role: .task) { dismiss() }
            .growsWhileEditing(customFocused, detent: $detent) { customFocused = false }
        }
        .fittedDetent(fittedHeight, selection: $detent)
        .task { applePayReady = PKPaymentAuthorizationController.canMakePayments() }
        .onChange(of: amount) { key = IdempotencyKey.make("deposit"); error = nil }
        .sheet(item: $checkout) { c in
            HostedCheckoutSheet(url: c.url, title: "Pay \(amount.formatted)") { onCheckout($0, depositId: c.depositId) }
        }
        .background {
            // A second presenter, so the details sheet never competes with the checkout's.
            Color.clear.sheet(isPresented: $askingDetails, onDismiss: onDetailsSheetGone) {
                IdentityDetailsSheet(user: app.user) { detailsSaved = true }
            }
        }
    }

    @ViewBuilder private var picker: some View {
                HStack(spacing: 8) {
                    ForEach(presets, id: \.self) { p in
                        Button {
                            Haptics.shared.select()
                            withAnimation(Motion.snappy) {
                                amount = Cents(p)
                                custom = ""
                            }
                        } label: {
                            Text(Cents(p).formattedCompact)
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(SecondaryButtonStyle(compact: true))
                        .overlay {
                            // One ring that slides to the picked amount, like the volatility thumb.
                            if amount.value == p && custom.isEmpty {
                                RoundedRectangle(cornerRadius: Theme.radiusSmall + 2, style: .continuous).strokeBorder(Theme.positive, lineWidth: 1.5)
                                    .matchedGeometryEffect(id: "preset-ring", in: presetRing)
                            }
                        }
                    }
                }
                .disabled(working || paidAwaitingCredit)
                TextField("Other amount", text: $custom)
                    .keyboardType(.decimalPad)
                    .focused($customFocused)
                    .ripInput(focused: customFocused)
                    .disabled(working || paidAwaitingCredit)
                    .onChange(of: custom) { _, new in if let c = Cents.parse(new) { amount = c } }
    }

    private func submit() async {
        working = true
        error = nil
        do {
            let res = try await app.api.deposit(amount: amount, idempotencyKey: key)
            switch res.deposit.status {
            case "succeeded":
                finish(balance: res.balanceCents)
            case "pending":
                if let link = res.checkoutUrl, let url = URL(string: link) {
                    openedCheckouts.insert(res.deposit.id)
                    checkout = Checkout(url: url, depositId: res.deposit.id)
                    working = false
                } else if openedCheckouts.contains(res.deposit.id) {
                    // Paid at the checkout opened here on an earlier try: wait for the credit.
                    await waitForCredit(res.deposit.id)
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

    /// The details sheet is gone: saved, so carry on with the deposit (same key). Cancelled: nothing happened.
    private func onDetailsSheetGone() {
        guard detailsSaved else { return }
        detailsSaved = false
        Task { if payingByApplePay { await payWithApplePay() } else { await submit() } }
    }

    /// Apple Pay: the deposit as for the card, priced with tax by Whop, paid in Whop's Apple Pay
    /// sheet, then credited by Whop's webhook like any deposit.
    private func payWithApplePay() async {
        payingByApplePay = true
        working = true
        error = nil
        do {
            let res = try await app.api.deposit(amount: amount, idempotencyKey: key)
            switch res.deposit.status {
            case "succeeded":
                finish(balance: res.balanceCents)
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
            let request = WhopPaymentRequest(
                accountID: quote.accountId,
                charge: .amount(minorUnits: Int(quote.totalCents.value), currency: .usd),
                configuration: WhopElementsConfiguration(
                    environment: WhopEnvironment(rawValue: quote.environment) ?? .production,
                    returnURL: URL(string: "https://app.ripwildcard.com/wallet/return")
                ),
                // The server sends the email and home address: the sheet asks for nothing more.
                options: .init(requestPayerEmail: false, requestBillingAddress: false, label: "Wildcard")
            )
            walletRequest = request
            defer { walletRequest = nil }
            let token: WhopConfirmationToken
            do {
                let name = app.user?.legalName.map { "\($0.first) \($0.last)" }
                token = try await request.show(billingDetails: WhopBillingDetails(email: app.user?.email, name: name))
            } catch {
                working = false
                // Closing the sheet is not an error: nothing was charged.
                if Self.isCancel(error) { return }
                fail("Apple Pay didn't open. Pay by card instead.")
                return
            }
            do {
                let charge = try await app.api.payWithApplePay(depositId: depositId, quoteId: quote.quoteId, confirmationToken: token.id)
                let going = ["paid", "pending", "processing", "succeeded"].contains(charge.status)
                request.complete(success: going)
                if going {
                    await waitForCredit(depositId)
                } else {
                    fail("That payment didn't go through. Try again or pay by card.")
                }
            } catch {
                request.complete(success: false)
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

    private func onCheckout(_ outcome: HostedCheckoutSheet.Outcome, depositId: String) {
        switch outcome {
        case .paid:
            Task { await waitForCredit(depositId) }
        case .declined:
            fail("That payment didn't go through. Try another card.")
        case .closed:
            // Same idempotency key: tapping Add again opens a fresh checkout for this deposit. If they
            // did pay before closing, the balance updates on its own once the webhook lands.
            app.watchDeposit(depositId)
        }
    }

    /// Whop tells the server a moment after the checkout finishes. Check for up to ~20 s.
    private func waitForCredit(_ id: String) async {
        working = true
        for attempt in 0..<20 {
            if Task.isCancelled { return }
            if attempt > 0 { try? await Task.sleep(for: .seconds(1)) }
            guard let res = try? await app.api.depositStatus(id: id) else { continue }
            switch res.deposit.status {
            case "succeeded":
                finish(balance: res.balanceCents)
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

    private func finish(balance: Cents) {
        working = false
        app.apply(balance: balance)
        Haptics.shared.success()
        onPaid?()
        dismiss()
    }

    private func fail(_ message: String) {
        working = false
        Haptics.shared.error()
        error = message
    }
}

/// One checkout link for one deposit, shown as a sheet.
private struct Checkout: Identifiable {
    let id = UUID()
    let url: URL
    let depositId: String
}

/// An ID check waiting on the details sheet.
private struct DetailsRequest: Identifiable {
    let id = UUID()
}

/// No payment processor yet (the API's PAYMENTS_PROVIDER=none): say so instead of asking for an
/// amount. Same words as the web's DepositGate.
struct DepositsClosedSheet: View {
    var title = "Add funds"
    @Environment(\.dismiss) private var dismiss
    @State private var detent: PresentationDetent = .medium
    @State private var fittedHeight: CGFloat = 320

    var body: some View {
        NavigationStack {
            SheetScaffold(onHeight: { fittedHeight = $0 }) {
                VStack(spacing: 12) {
                    Image(systemName: "clock")
                        .font(.system(size: 26, weight: .medium))
                        .foregroundStyle(Theme.textSecondary)
                        .frame(width: 56, height: 56)
                        .background(Theme.surfaceRaised, in: .circle)
                        .accessibilityHidden(true)
                    Text("Adding funds opens soon")
                        .font(.ripHeadline)
                        .foregroundStyle(Theme.textPrimary)
                    Text("Card payments are almost ready. Until then, look around: every pack, what's in it and its odds are open.")
                        .font(.ripSubheadline)
                        .foregroundStyle(Theme.textSecondary)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity)
                .padding(.top, 8)
            } footer: {
                Button("Got it") { dismiss() }.buttonStyle(.primary)
            }
            .sheetChrome(title, role: .task) { dismiss() }
        }
        .fittedDetent(fittedHeight, selection: $detent)
    }
}
