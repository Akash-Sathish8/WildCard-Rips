import SwiftUI

/// How much to withdraw. Only money that has been used on rips (and sell-backs) can go.
/// Whop payouts ("whop"): the bank is saved here once (BankFormSheet), the money is sent at once,
/// and Whop's transfer fee comes out of it (the quote shows what arrives). Manual payouts: the
/// request waits for people to send a bank transfer.
struct WithdrawSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let withdrawable: Cents
    /// Where it goes, e.g. "Chase ••1234". Nil: no bank saved yet.
    @State var account: PayoutAccountInfo?
    /// "whop" or "manual", from the wallet.
    let payoutMode: String?
    @State private var text = ""
    @State private var working = false
    @State private var error: String?
    @State private var sent: Withdrawal.Status?
    @State private var quote: WithdrawalQuote?
    @State private var addingBank = false
    @State private var key = IdempotencyKey.make("withdraw")
    @FocusState private var focused: Bool
    @State private var detent: PresentationDetent = .medium

    private var whop: Bool { payoutMode == "whop" }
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
                    Label(account?.label ?? "No bank added", systemImage: "building.columns")
                        .font(.ripSubheadline)
                        .foregroundStyle(account == nil ? Theme.textSecondary : Theme.textPrimary)
                        .accessibilityIdentifier("withdraw-destination")
                    Spacer()
                    Button(account == nil ? "Add" : "Change") { Task { await changeAccount() } }
                        .font(.ripSubheadline)
                        .frame(minWidth: 44, minHeight: 44)
                        .disabled(working || sent != nil)
                }
                TextField("Amount", text: $text)
                    .keyboardType(.decimalPad)
                    .focused($focused)
                    .ripInput(focused: focused)
                    .disabled(working || sent != nil)
                    .onChange(of: text) { key = IdempotencyKey.make("withdraw"); error = nil }
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative)
                } else if !text.isEmpty && amount < Cents(1_000) {
                    Text("Minimum $10.00").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                } else if let quote, sent == nil {
                    Text("\(quote.feeCents.formatted) transfer fee. You receive \(quote.receiveCents.formatted).")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                }
            } footer: {
                if let sent {
                    Text(sent == .paid
                        ? "Sent. It usually reaches your bank in 1–3 business days."
                        : "Requested. We'll send it within a few business days.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    Button("Done") { dismiss() }.buttonStyle(.primary)
                } else if account == nil && whop {
                    Button("Add your bank") { addingBank = true }.buttonStyle(.primary)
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
        .onAppear { if account == nil && whop { addingBank = true } }
        // Whop's fee for this amount, once typing settles.
        .task(id: "\(amount.value)|\(account?.label ?? "")") {
            quote = nil
            guard whop, account != nil, allowed else { return }
            try? await Task.sleep(for: .milliseconds(350))
            if Task.isCancelled { return }
            quote = try? await app.api.withdrawalQuote(amount: amount)
        }
        .sheet(isPresented: $addingBank) {
            BankFormSheet { account = $0 }
        }
    }

    /// Whop: the bank form, here. Manual: the email to send bank details to.
    private func changeAccount() async {
        if whop {
            addingBank = true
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
        defer { working = false }
        do {
            let res = try await app.api.requestWithdrawal(amount: amount, idempotencyKey: key)
            app.apply(balance: res.balanceCents)
            if res.withdrawal.status == .rejected {
                // Whop turned the transfer down; the money is back in the balance.
                key = IdempotencyKey.make("withdraw")
                Haptics.shared.error()
                error = "Your bank turned the transfer down, so the money is back in your balance. Check your bank details."
                return
            }
            Haptics.shared.success()
            sent = res.withdrawal.status
        } catch let failure as APIError where failure.code == "PAYOUT_ACCOUNT_REQUIRED" {
            addingBank = true
        } catch {
            // A definite refusal changed nothing, so the next try is a new request.
            if (error as? APIError)?.isDefiniteRefusal == true { key = IdempotencyKey.make("withdraw") }
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
    }
}

/// The bank withdrawals go to: routing and account number, checking or savings. The numbers go to
/// Whop, our payments partner, and aren't kept by Wildcard. The account must be in the player's
/// legal name (the one from the ID check).
struct BankFormSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let onSaved: (PayoutAccountInfo) -> Void
    @State private var accountType = "checking"
    @State private var routing = ""
    @State private var account = ""
    @State private var confirm = ""
    @State private var working = false
    @State private var error: String?
    @State private var reauth: String?
    @FocusState private var focus: Field?
    @State private var detent: PresentationDetent = .large

    private enum Field { case routing, account, confirm }

    private var valid: Bool {
        routing.count == 9 && (4...17).contains(account.count) && confirm == account
    }

    var body: some View {
        NavigationStack {
            SheetScaffold {
                Picker("Account type", selection: $accountType) {
                    Text("Checking").tag("checking")
                    Text("Savings").tag("savings")
                }
                .pickerStyle(.segmented)
                .disabled(working)
                digits("Routing number", $routing, max: 9, field: .routing)
                digits("Account number", $account, max: 17, field: .account)
                digits("Confirm account number", $confirm, max: 17, field: .confirm, invalid: !confirm.isEmpty && confirm != account)
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative)
                } else if !confirm.isEmpty && confirm != account {
                    Text("The account numbers don't match.").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                }
            } footer: {
                Text("A US bank account in your name. Sent securely to Whop, our payments partner.")
                    .font(.ripFootnote)
                    .foregroundStyle(Theme.textSecondary)
                Button("Save bank") { Task { await save() } }
                    .buttonStyle(.primary(loading: working))
                    .disabled(working || !valid)
            }
            .sheetChrome("Your bank", role: .task) { dismiss() }
        }
        .presentationDetents([.large], selection: $detent)
        .task {
            try? await Task.sleep(for: .milliseconds(250))
            focus = .routing
        }
        .alert("Couldn't save your bank", isPresented: Binding(get: { reauth != nil }, set: { if !$0 { reauth = nil } })) {
            Button("Sign in again") {
                reauth = nil
                Task { await app.signOut() }
            }
            Button("Cancel", role: .cancel) { reauth = nil }
        } message: {
            Text(reauth ?? "")
        }
    }

    private func digits(_ title: String, _ value: Binding<String>, max: Int, field: Field, invalid: Bool = false) -> some View {
        TextField(title, text: value)
            .keyboardType(.numberPad)
            .textContentType(.none)
            .autocorrectionDisabled()
            .focused($focus, equals: field)
            .ripInput(focused: focus == field, invalid: invalid)
            .disabled(working)
            .onChange(of: value.wrappedValue) { _, new in
                let clean = String(new.filter(\.isNumber).prefix(max))
                if clean != new { value.wrappedValue = clean }
                error = nil
            }
    }

    private func save() async {
        working = true
        error = nil
        defer { working = false }
        do {
            let saved = try await app.api.saveBank(routingNumber: routing, accountNumber: account, accountType: accountType)
            Haptics.shared.success()
            onSaved(saved)
            dismiss()
        } catch let e as APIError where e.code == "REAUTH_REQUIRED" {
            Haptics.shared.error()
            reauth = e.localizedDescription
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
    }
}
