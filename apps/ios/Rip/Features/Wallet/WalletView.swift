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
                        HStack(spacing: 10) {
                            Button("Add funds") { depositing = true }.buttonStyle(.primary)
                            Button {} label: { Text("Withdraw") }.buttonStyle(.secondary).disabled(true)
                        }
                        .padding(.top, 10)
                        Text("Withdrawals open after identity verification.")
                            .font(.ripFootnote)
                            .foregroundStyle(Theme.textTertiary)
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
            wallet = try await app.api.wallet()
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct DepositSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var amount = Cents(10_000)
    @State private var custom = ""
    @State private var working = false
    @State private var error: String?
    @State private var key = IdempotencyKey.make("deposit")

    private let presets: [Int64] = [2_500, 5_000, 10_000, 25_000]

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
                TextField("Other amount", text: $custom)
                    .keyboardType(.decimalPad)
                    .padding(.horizontal, 14)
                    .frame(height: 48)
                    .surfaceCard()
                    .onChange(of: custom) { _, new in if let c = Cents.parse(new) { amount = c } }
                if let error { Text(error).font(.ripFootnote).foregroundStyle(Theme.negative) }
                Spacer()
                Text("Test mode. No real card is charged.")
                    .font(.ripFootnote)
                    .foregroundStyle(Theme.textTertiary)
                Button("Add \(amount.formatted)") { Task { await submit() } }
                    .buttonStyle(.primary(loading: working))
                    .disabled(working || !(100...1_000_000).contains(amount.value))
            }
            .padding(20)
            .background(Theme.background)
            .navigationTitle("Add funds")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Cancel") { dismiss() } } }
        }
        .presentationDetents([.medium])
        .onChange(of: amount) { key = IdempotencyKey.make("deposit") }
    }

    private func submit() async {
        working = true
        defer { working = false }
        do {
            let res = try await app.api.deposit(amount: amount, idempotencyKey: key)
            app.apply(balance: res.balanceCents)
            Haptics.shared.success()
            dismiss()
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
    }
}
