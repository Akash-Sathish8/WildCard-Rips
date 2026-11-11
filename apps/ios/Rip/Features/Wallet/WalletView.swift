import StripePaymentSheet
import SwiftUI

struct WalletView: View {
    @Environment(AppModel.self) private var app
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
                        Button("Add funds") { depositing = true }
                            .buttonStyle(.primary)
                            .padding(.top, 10)
                    }
                    .padding(.vertical, 8)
                    .listRowBackground(Theme.surface)
                }

                Section("Activity") {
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
                }

                // Out of the way on purpose: cashing out sits at the bottom, not next to Add funds.
                Section {
                    Label("Withdraw", systemImage: "arrow.up.forward")
                        .foregroundStyle(Theme.textTertiary)
                } footer: {
                    Text("Opens after ID verification.")
                }
                .listRowBackground(Theme.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Wallet")
            .refreshable { await load() }
            .task(id: app.holdingsVersion) { await load() }
            .task { if Demo.sheet == "deposit" { depositing = true } }
            .sheet(isPresented: $depositing, onDismiss: { Task { await load() } }) { DepositSheet() }
        }
    }

    private func icon(_ kind: String) -> String {
        switch kind {
        case "deposit": "arrow.down"
        case "pack_purchase": "square.stack.3d.up"
        case "buyback": "arrow.uturn.left"
        case "withdrawal_requested", "withdrawal_paid": "arrow.up"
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

/// Picks an amount, then pays: instantly with the mock/fake provider, or through Stripe's card and
/// Apple Pay sheet, after which it waits for the server to credit the deposit (Stripe's webhook).
struct DepositSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var amount = Cents(10_000)
    @State private var custom = ""
    @State private var working = false
    @State private var error: String?
    @State private var key = IdempotencyKey.make("deposit")
    @State private var paymentSheet: PaymentSheet?
    @State private var showingPayment = false
    @State private var depositId: String?
    @State private var paidAwaitingCredit = false

    private let presets: [Int64] = [2_500, 5_000, 10_000, 25_000]
    private var amountAllowed: Bool { (Cents.minDeposit...Cents.maxDeposit).contains(amount) }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 20) {
                Text(amount.formatted)
                    .font(.ripValue)
                    .foregroundStyle(Theme.textPrimary)
                    .contentTransition(.numericText(value: Double(amount.value)))
                    .animation(Motion.snappy, value: amount)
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
                                RoundedRectangle(cornerRadius: Theme.radiusSmall + 2, style: .continuous).strokeBorder(Theme.textPrimary, lineWidth: 1.5)
                            }
                        }
                    }
                }
                .disabled(working || paidAwaitingCredit)
                TextField("Other amount", text: $custom)
                    .keyboardType(.decimalPad)
                    .padding(.horizontal, 14)
                    .frame(height: 48)
                    .surfaceCard()
                    .disabled(working || paidAwaitingCredit)
                    .onChange(of: custom) { _, new in if let c = Cents.parse(new) { amount = c } }
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative)
                } else if !custom.isEmpty && amount < Cents.minDeposit {
                    Text("Minimum \(Cents.minDeposit.formatted)").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                if paidAwaitingCredit {
                    Text("Paid. Your balance will update shortly.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    Button("Done") { dismiss() }.buttonStyle(.primary)
                } else {
                    #if DEBUG
                    Text("Test mode. No real card is charged.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textTertiary)
                    #elseif DEMO_BUILD
                    Text("Demo mode. No real card is charged.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textTertiary)
                    #endif
                    Button("Add \(amount.formatted)") { Task { await submit() } }
                        .buttonStyle(.primary(loading: working))
                        .disabled(working || !amountAllowed)
                }
            }
            .padding(20)
            .background(Theme.background)
            .navigationTitle("Add funds")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Cancel") { dismiss() } } }
        }
        .presentationDetents([.medium])
        .onChange(of: amount) { key = IdempotencyKey.make("deposit"); error = nil }
        .background {
            if let paymentSheet {
                // Stripe's presenter only opens on a false -> true change it sees after it's mounted,
                // so flip the flag on appear. A new sheet (retry) gets a new presenter via .id.
                Color.clear
                    .paymentSheet(isPresented: $showingPayment, paymentSheet: paymentSheet, onCompletion: onPayment)
                    .onAppear { showingPayment = true }
                    .id(ObjectIdentifier(paymentSheet))
            }
        }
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
                guard let secret = res.clientSecret, let publishableKey = res.publishableKey else {
                    // Nothing left to pay on this deposit (paid on an earlier try); wait for the credit.
                    await waitForCredit(res.deposit.id)
                    return
                }
                depositId = res.deposit.id
                showingPayment = false
                paymentSheet = CardPayment.sheet(clientSecret: secret, publishableKey: publishableKey)
                working = false
            default:
                key = IdempotencyKey.make("deposit")
                fail("That payment didn't go through. Try again.")
            }
        } catch {
            fail(error.localizedDescription)
        }
    }

    private func onPayment(_ result: PaymentSheetResult) {
        switch result {
        case .completed:
            if let depositId { Task { await waitForCredit(depositId) } }
        case .canceled:
            // Same idempotency key: tapping Add again reopens this payment rather than starting another.
            break
        case .failed(let failure):
            fail(failure.localizedDescription)
        }
    }

    /// Stripe tells the server a moment after the card sheet closes. Check for up to ~20 s.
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
        dismiss()
    }

    private func fail(_ message: String) {
        working = false
        Haptics.shared.error()
        error = message
    }
}
