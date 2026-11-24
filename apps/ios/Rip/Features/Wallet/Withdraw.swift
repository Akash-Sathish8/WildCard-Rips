import SwiftUI

/// The ID check before the first withdrawal. Coinflow runs it on the legal name, birthday and
/// address from sign-up plus the SSN's last four; some people are then sent to Coinflow's page
/// for a photo ID and selfie. The result reaches the server by webhook.
struct IdentitySheet: View {
    @Environment(\.dismiss) private var dismiss
    /// Returns an error message, or nil when done.
    let onSubmit: (String) async -> String?
    @State private var ssn = ""
    @State private var working = false
    @State private var error: String?
    @FocusState private var focused: Bool
    @State private var detent: PresentationDetent = .medium

    private var valid: Bool { ssn.count == 4 && ssn.allSatisfy(\.isNumber) }

    var body: some View {
        NavigationStack {
            SheetScaffold {
                Text("We check your ID once, before your first withdrawal.")
                    .font(.ripSubheadline)
                    .foregroundStyle(Theme.textSecondary)
                SecureField("Last 4 of your SSN", text: $ssn)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .focused($focused)
                    .ripInput(focused: focused)
                    .disabled(working)
                    .onChange(of: ssn) { _, new in
                        let digits = String(new.filter(\.isNumber).prefix(4))
                        if digits != new { ssn = digits }
                        error = nil
                    }
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative)
                }
            } footer: {
                Text("Checked by Coinflow, our payments partner. You may be asked for a photo ID.")
                    .font(.ripFootnote)
                    .foregroundStyle(Theme.textSecondary)
                Button("Continue") { Task { await submit() } }
                    .buttonStyle(.primary(loading: working))
                    .disabled(working || !valid)
            }
            .sheetChrome("Verify your ID", role: .task) { dismiss() }
            .growsWhileEditing(focused, detent: $detent) { focused = false }
        }
        .presentationDetents([.medium, .large], selection: $detent)
    }

    private func submit() async {
        working = true
        error = await onSubmit(ssn)
        working = false
        if error == nil { dismiss() } else { Haptics.shared.error() }
    }
}

/// How much to withdraw. Only money that has been used on rips (and sell-backs) can go.
struct WithdrawSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let withdrawable: Cents
    /// Where it goes, e.g. "Chase ••••1234".
    let destination: String
    /// With USDC payouts on, the player picks USDC (their own address) or bank here.
    var payoutMethods: [String]? = nil
    @State var payoutDestination: PayoutDestination? = nil
    @State private var choosingDestination = false
    @Environment(\.openURL) private var openURL
    @State private var text = ""
    @State private var working = false
    @State private var error: String?
    @State private var done = false
    @State private var key = IdempotencyKey.make("withdraw")
    @FocusState private var focused: Bool
    @State private var detent: PresentationDetent = .medium

    private var amount: Cents { Cents.parse(text) ?? withdrawable }
    private var allowed: Bool { amount >= Cents(1_000) && amount <= withdrawable }

    var body: some View {
        NavigationStack {
            SheetScaffold {
                Text(amount.formatted)
                    .font(.ripValue)
                    .foregroundStyle(Theme.textPrimary)
                    .contentTransition(.numericText(value: Double(amount.value)))
                    .animation(Motion.snappy, value: amount)
                Text("Up to \(withdrawable.formatted)").font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                HStack {
                    if let d = payoutDestination, d.isUsdc, let a = d.address {
                        Label("USDC on Solana to \(a.prefix(4))…\(a.suffix(6))", systemImage: "dollarsign.circle")
                            .font(.ripSubheadline).foregroundStyle(Theme.textPrimary)
                            .accessibilityIdentifier("withdraw-destination")
                    } else {
                        Label(destination, systemImage: "building.columns").font(.ripSubheadline).foregroundStyle(Theme.textPrimary)
                            .accessibilityIdentifier("withdraw-destination")
                    }
                    Spacer()
                    Button("Change") { Task { await changeAccount() } }
                        .font(.ripSubheadline)
                        .disabled(working || done)
                }
                TextField("Amount", text: $text)
                    .keyboardType(.decimalPad)
                    .focused($focused)
                    .ripInput(focused: focused)
                    .disabled(working || done)
                    .onChange(of: text) { key = IdempotencyKey.make("withdraw"); error = nil }
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative)
                } else if !text.isEmpty && amount < Cents(1_000) {
                    Text("Minimum $10.00").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                }
            } footer: {
                if done {
                    Text("Requested. We'll send it within a few business days.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    Button("Done") { dismiss() }.buttonStyle(.primary)
                } else {
                    Button("Withdraw \(amount.formatted)") { Task { await submit() } }
                        .buttonStyle(.primary(loading: working))
                        .disabled(working || !allowed)
                }
            }
            .sheetChrome("Withdraw", role: .task) { dismiss() }
            .growsWhileEditing(focused, detent: $detent) { focused = false }
        }
        .presentationDetents([.medium, .large], selection: $detent)
        .sheet(isPresented: $choosingDestination) {
            PayoutDestinationSheet(current: payoutDestination) { payoutDestination = $0 }
        }
    }

    /// Coinflow's page, in Safari; the wallet reloads when the user comes back.
    private func changeAccount() async {
        if payoutMethods?.contains("usdc_solana") == true {
            choosingDestination = true
            return
        }
        do {
            let url = try await app.api.payoutAccountLinkURL()
            dismiss()
            openURL(url)
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func submit() async {
        working = true
        error = nil
        do {
            let res = try await app.api.requestWithdrawal(amount: amount, idempotencyKey: key)
            app.apply(balance: res.balanceCents)
            Haptics.shared.success()
            done = true
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
        working = false
    }
}
