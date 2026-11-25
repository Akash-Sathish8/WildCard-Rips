import SwiftUI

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
                        if wallet.transactions.isEmpty {
                            Text("No activity yet").foregroundStyle(Theme.textTertiary)
                        }
                        ForEach(wallet.transactions) { tx in
                            HStack {
                                Image(systemName: icon(tx.kind))
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(Theme.textSecondary)
                                    .frame(width: 32, height: 32)
                                    .background(Theme.surfaceRaised, in: .circle)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(tx.description ?? tx.kind).font(.ripSubheadline).foregroundStyle(Theme.textPrimary).lineLimit(1)
                                    Text(tx.createdAt, format: .relative(presentation: .named)).font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                                }
                                Spacer()
                                Text((tx.amountCents.value > 0 ? "+" : "") + tx.amountCents.formatted)
                                    .font(.ripSubheadline.weight(.semibold).monospacedDigit())
                                    .foregroundStyle(tx.amountCents.value > 0 ? Theme.positive : Theme.textPrimary)
                            }
                            .listRowBackground(Theme.surface)
                        }
                    } else if let error {
                        Text(error).foregroundStyle(Theme.textSecondary)
                    } else {
                        ProgressView()
                    }
                } header: {
                    Text("Activity").eyebrow()
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .brandScreen()
            .brandNavigationTitle("Wallet")
            .refreshable { await load() }
            .task(id: app.holdingsVersion) { await load() }
            .task { if Demo.sheet == "deposit", Demo.once("wallet-deposit") { depositing = true } }
            .sheet(isPresented: $depositing, onDismiss: { Task { await load() } }) { DepositSheet() }
            .sheet(isPresented: $withdrawing, onDismiss: { Task { await load() } }) {
                WithdrawSheet(withdrawable: withdrawable, destination: payoutLabel ?? "", payoutMethods: wallet?.payoutMethods, payoutDestination: wallet?.payoutDestination)
            }
            .sheet(isPresented: $askingSSN, onDismiss: {
                // The check needed details sign-up skipped: ask for them now that this sheet is gone.
                if let ssn = detailsAfterSSN {
                    detailsAfterSSN = nil
                    details = DetailsRequest(ssn: ssn)
                } else {
                    Task { await load() }
                }
            }) {
                IdentitySheet { ssn in
                    do {
                        let session = try await app.api.startIdentityCheck(ssnLast4: ssn)
                        await afterIdentity(session)
                        return nil
                    } catch let failure as APIError where failure.code == "IDENTITY_DETAILS_REQUIRED" {
                        detailsAfterSSN = ssn
                        return nil
                    } catch {
                        return error.localizedDescription
                    }
                }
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
    @State private var withdrawing = false
    @State private var checkingId = false
    @State private var askingSSN = false
    @State private var payoutLabel: String?
    @State private var idMessage: String?
    /// The ID check needs the legal name, birthday or address first (IDENTITY_DETAILS_REQUIRED).
    @State private var details: DetailsRequest?
    @State private var detailsSaved: DetailsRequest?
    @State private var detailsAfterSSN: String?

    private var manualPayouts: Bool { wallet?.payoutMode == "manual" }
    /// People check IDs by email (no SSN step). Older APIs only say how payouts work.
    private var manualKyc: Bool { (wallet?.kycMode ?? wallet?.payoutMode) == "manual" }

    private var withdrawable: Cents { wallet?.withdrawableCents ?? .zero }
    private var unplayed: Cents { wallet?.unplayedCents ?? .zero }

    private var withdrawFooter: String {
        guard let wallet else { return "" }
        guard wallet.withdrawalsEnabled == true else { return "Withdrawals are paused right now." }
        var parts: [String] = []
        if unplayed > .zero { parts.append("Deposits go to packs first. \(unplayed.formatted) to go before you can withdraw.") }
        if wallet.kycStatus != .verified { parts.append("We check your ID before your first withdrawal.") }
        if wallet.kycStatus == .pending { parts.append("Tap Withdraw to finish it.") }
        if parts.isEmpty {
            if wallet.payoutMethods?.contains("usdc_solana") == true { return "Sent in USDC on Solana, or by bank transfer." }
            return manualPayouts ? "Sent by bank transfer once we confirm your details by email." : "Sent to you within a few business days."
        }
        return parts.joined(separator: " ")
    }

    /// Runs the ID check; when it still needs the legal name, birthday or address, asks for them first.
    private func checkIdentity(ssn: String?) async throws {
        do {
            await afterIdentity(try await app.api.startIdentityCheck(ssnLast4: ssn))
        } catch let failure as APIError where failure.code == "IDENTITY_DETAILS_REQUIRED" {
            details = DetailsRequest(ssn: ssn)
        }
    }

    private func runCheckAfterDetails(_ request: DetailsRequest) async {
        checkingId = true
        defer { checkingId = false }
        do {
            try await checkIdentity(ssn: request.ssn)
        } catch {
            idMessage = error.localizedDescription
        }
    }

    /// ID check first (once), then a bank account or debit card (once), then the amount.
    private func startWithdraw() async {
        checkingId = true
        defer { checkingId = false }
        do {
            switch wallet?.kycStatus ?? .none {
            case .none, .rejected:
                if manualKyc {
                    // People check IDs by email: nothing to type here.
                    if wallet?.kycStatus == .rejected {
                        idMessage = "We couldn't verify your ID. Contact support and we'll sort it out."
                    } else {
                        try await checkIdentity(ssn: nil)
                    }
                    return
                }
                askingSSN = true
                return
            case .pending:
                // Still running, or the user hasn't finished the ID page (or the email check) yet.
                try await checkIdentity(ssn: nil)
                return
            case .verified:
                break
            }
            guard let account = try await app.api.payoutAccount() else {
                // Linked on Coinflow's page in Safari; coming back reloads the wallet.
                openURL(try await app.api.payoutAccountLinkURL())
                return
            }
            payoutLabel = account.label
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
            idMessage = "You're verified. Tap Withdraw to link where the money goes."
        case "rejected":
            idMessage = "We couldn't verify your ID. Contact support and we'll sort it out."
        default:
            if let link = session.verificationUrl, let url = URL(string: link) {
                openURL(url)
            } else if manualKyc {
                idMessage = "Thanks. We'll email you to check your ID before your first withdrawal."
            } else {
                idMessage = "Thanks. We're checking your ID, which usually takes a few minutes."
            }
        }
        await load()
    }

    private func icon(_ kind: String) -> String {
        switch kind {
        case "deposit": "arrow.down"
        case "pack_purchase": "square.stack.3d.up"
        case "buyback": "arrow.uturn.left"
        case "shipping_fee": "shippingbox"
        case "shipping_fee_refunded": "arrow.uturn.left"
        case "withdrawal_requested", "withdrawal_paid": "arrow.up"
        case "withdrawal_reversed", "withdrawal_returned": "arrow.uturn.down"
        case "deposit_reversed", "receivable_collected": "arrow.uturn.left"
        default: "circle"
        }
    }

    private func load() async {
        do {
            let wallet = try await app.api.wallet()
            self.wallet = wallet
            app.set(balance: wallet.balanceCents)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// Picks an amount, then pays: instantly with the mock/fake provider, in the processor's card fields
/// (NMI, CardFormSheet), or through Coinflow's hosted checkout (card and Apple Pay), after which it
/// waits for the server to credit the deposit (Coinflow's webhook). The first deposit asks for the
/// legal name, birthday and home address first (IDENTITY_DETAILS_REQUIRED), then carries on.
/// One line of a pay-and-open breakdown ("Jack pack  $25.00").
struct PayLine: Hashable {
    let label: String
    let value: String
    var emphasized = false
}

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
    /// Card fields for this deposit (NMI), and the charge they made once that sheet is gone.
    @State private var cardPayment: CardPayment?
    @State private var cardCharged: DepositStatusResponse?
    /// Deposits whose hosted checkout was opened here: only those can be "paid, waiting for the credit".
    @State private var openedCheckouts: Set<String> = []
    /// The first deposit needs the legal name, birthday and address; once saved, the deposit carries on.
    @State private var askingDetails = false
    @State private var detailsSaved = false
    /// How Add funds can be paid ("usdc", "card"), from the wallet; nil = an older API (cards only).
    @State private var methods: [String]?
    @State private var method = "card"
    /// A USDC deposit waiting for its transfer: what to send and where.
    @State private var usdcPayment: UsdcPayment?
    /// The wallet as Add funds opened (linked wallets, where USDC goes).
    @State private var walletInfo: WalletResponse?
    /// Linked, but sending from Cash App this time: the exact-amount deposit.
    @State private var exactInstead = false
    @State private var showingLinked = false
    /// Linking a wallet: the code and page, while the player picks their wallet app.
    @State private var linkStart: WalletLinkStart?
    @State private var linking = false
    /// The details sheet was opened by "Link it": carry on linking once they're saved.
    @State private var resumeLink = false
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase

    private var linked: [LinkedWallet] { walletInfo?.linkedWallets ?? [] }
    /// Sending from a linked wallet: no amount to pick.
    private var linkedMode: Bool { method == "usdc" && fixedAmount == nil && !exactInstead && !linked.isEmpty && walletInfo?.usdcReceive != nil }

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
        NavigationStack {
            SheetScaffold(onHeight: { fittedHeight = $0 }) {
                if linkedMode {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("From your linked wallet").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                        Text(linked.map(\.short).joined(separator: ", "))
                            .font(.system(.headline, design: .monospaced))
                            .foregroundStyle(Theme.textPrimary)
                        Text("Send any amount of USDC on Solana. No exact amount needed.")
                            .font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .surfaceCard()
                } else {
                    // A static amount (picked, not counted): the kit's price face.
                    Text(amount.formatted)
                        .brandPrice(34, relativeTo: .largeTitle)
                        .foregroundStyle(Theme.textPrimary)
                        .contentTransition(.numericText(value: Double(amount.value)))
                        .animation(Motion.snappy, value: amount)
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
                if let methods, methods.count > 1 {
                    Picker("Pay with", selection: $method) {
                        ForEach(methods, id: \.self) { m in Text(m == "usdc" ? "USDC" : "Card").tag(m) }
                    }
                    .pickerStyle(.segmented)
                    .disabled(working || paidAwaitingCredit)
                }
                if fixedAmount == nil && !linkedMode { picker }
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
                } else if linkedMode {
                    Button("Show where to send") {
                        Task {
                            await loadWallet()
                            showingLinked = true
                        }
                    }
                    .buttonStyle(.primary)
                    Button("Sending from Cash App or an exchange? Use an exact amount") { exactInstead = true }
                        .buttonStyle(.textAction)
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                } else if method == "usdc" {
                    Text("Pay with USDC on Solana, from Cash App or any wallet.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    Button(fixedAmount == nil ? "Add \(amount.formatted)" : "Pay \(amount.formatted)") { Task { await submit() } }
                        .buttonStyle(.primary(loading: working))
                        .disabled(working || !amountAllowed)
                    if walletInfo?.walletLinking == true && linked.isEmpty {
                        Button("Using Phantom or another wallet? Link it and skip the exact amount") { Task { await startLink() } }
                            .buttonStyle(.textAction)
                            .font(.ripFootnote)
                            .foregroundStyle(Theme.textSecondary)
                            .disabled(linking || working)
                    }
                } else {
                    #if DEBUG
                    Text("Test mode. No real card is charged.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    #elseif DEMO_BUILD
                    Text("Test mode. Use card 4111 1111 1111 1111. No real card is charged.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    #endif
                    Button(fixedAmount == nil ? "Add \(amount.formatted)" : "Pay \(amount.formatted)") { Task { await submit() } }
                        .buttonStyle(.primary(loading: working))
                        .disabled(working || !amountAllowed)
                }
            }
            .sheetChrome(title, role: .task) { dismiss() }
            .growsWhileEditing(customFocused, detent: $detent) { customFocused = false }
        }
        .fittedDetent(fittedHeight, selection: $detent)
        .onChange(of: amount) { key = IdempotencyKey.make("deposit"); error = nil }
        .onChange(of: method) { key = IdempotencyKey.make("deposit"); error = nil }
        .task { await loadWallet() }
        // Back from the wallet app after linking: pick up the new wallet.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await loadWallet() } }
        }
        .sheet(item: $usdcPayment) { p in
            UsdcDepositSheet(payment: p, requested: amount) { finish(balance: $0) }
        }
        .sheet(isPresented: $showingLinked) {
            if let receive = walletInfo?.usdcReceive {
                LinkedUsdcSheet(receive: receive, from: linked, startBalance: walletInfo?.balanceCents ?? Cents(0)) { finish(balance: $0) }
            }
        }
        .confirmationDialog("Link your wallet", isPresented: Binding(get: { linkStart != nil }, set: { if !$0 { linkStart = nil } }), titleVisibility: .visible) {
            ForEach(["Phantom", "Solflare"], id: \.self) { name in
                Button("Open in \(name)") { openLink(in: name) }
            }
            Button("Another wallet (open in Safari)") { openLink(in: "Safari") }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Your wallet asks you to sign once. Signing doesn't send anything or cost a fee. Cash App and exchanges can't be linked.")
        }
        .sheet(item: $checkout) { c in
            CoinflowCheckoutSheet(url: c.url, title: "Pay \(amount.formatted)") { onCheckout($0, depositId: c.depositId) }
        }
        .background {
            // A second presenter for the card sheet, so it never competes with the checkout's.
            Color.clear.sheet(item: $cardPayment, onDismiss: onCardSheetGone) { c in
                CardFormSheet(form: c.form, depositId: c.depositId, amount: amount) { cardCharged = $0 }
            }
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
                            amount = Cents(p)
                            custom = ""
                        } label: {
                            Text(Cents(p).formattedCompact)
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(SecondaryButtonStyle(compact: true))
                        .overlay {
                            if amount.value == p && custom.isEmpty {
                                RoundedRectangle(cornerRadius: Theme.radiusSmall + 2, style: .continuous).strokeBorder(Theme.positive, lineWidth: 1.5)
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
            let res = try await app.api.deposit(amount: amount, idempotencyKey: key, method: methods == nil ? nil : method)
            switch res.deposit.status {
            case "succeeded":
                finish(balance: res.balanceCents)
            case "pending":
                if let usdc = res.usdc {
                    usdcPayment = UsdcPayment(depositId: res.deposit.id, usdc: usdc)
                    working = false
                } else if let form = res.cardForm {
                    // The processor's card fields (NMI); the amount is fixed for this deposit now.
                    cardPayment = CardPayment(form: form, depositId: res.deposit.id)
                    working = false
                } else if let link = res.checkoutUrl, let url = URL(string: link) {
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
        guard detailsSaved else {
            resumeLink = false
            return
        }
        detailsSaved = false
        if resumeLink {
            resumeLink = false
            Task { await startLink() }
            return
        }
        Task { await submit() }
    }

    /// The wallet as it stands: ways to pay (USDC first when it's there), linked wallets, where USDC goes.
    private func loadWallet() async {
        guard let w = try? await app.api.wallet() else { return }
        walletInfo = w
        if methods == nil, let listed = w.depositMethods, let first = listed.first {
            methods = listed
            method = first
        }
    }

    /// Link a wallet: a code from the server, then the player picks the wallet app that signs.
    private func startLink() async {
        linking = true
        error = nil
        do {
            linkStart = try await app.api.startWalletLink()
        } catch let failure as APIError where failure.code == "IDENTITY_DETAILS_REQUIRED" {
            resumeLink = true
            askingDetails = true
        } catch {
            self.error = error.localizedDescription
        }
        linking = false
    }

    private func openLink(in wallet: String) {
        guard let start = linkStart, let url = UsdcTarget.openInWallet(wallet, start.url) else { return }
        linkStart = nil
        openURL(url)
    }

    private func onCheckout(_ outcome: CoinflowCheckoutSheet.Outcome, depositId: String) {
        switch outcome {
        case .paid:
            Task { await waitForCredit(depositId) }
        case .declined:
            fail("That card was declined. Try another card.")
        case .closed:
            // Same idempotency key: tapping Add again opens a fresh checkout for this deposit. If they
            // did pay before closing, the balance updates on its own once the webhook lands.
            app.watchDeposit(depositId)
        }
    }

    /// The card sheet is gone: done if the charge was credited, else wait for the credit. Cancelled: nothing happened.
    private func onCardSheetGone() {
        guard let res = cardCharged else { return }
        cardCharged = nil
        if res.deposit.status == "succeeded" {
            finish(balance: res.balanceCents)
        } else {
            Task { await waitForCredit(res.deposit.id) }
        }
    }

    /// Coinflow tells the server a moment after the checkout finishes. Check for up to ~20 s.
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

/// Card fields for one deposit, shown as a sheet.
private struct CardPayment: Identifiable {
    let id = UUID()
    let form: CardForm
    let depositId: String
}

/// An ID check waiting on the details sheet, with the SSN digits if they were typed.
private struct DetailsRequest: Identifiable {
    let id = UUID()
    let ssn: String?
}
