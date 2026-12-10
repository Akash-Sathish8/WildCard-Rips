import SwiftUI

/// One line of wallet activity: what it was ("Jack pack"), the bottle when there is one, when, and
/// the amount. Tapping it opens TransactionDetailSheet. Same layout as the web's TransactionRow.
struct TransactionRow: View {
    let tx: WalletTransaction

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: Self.icon(tx.kind))
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.textSecondary)
                .frame(width: 32, height: 32)
                .background(Theme.surfaceRaised, in: .circle)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(WalletActivity.title(tx)).font(.ripSubheadline).foregroundStyle(Theme.textPrimary).lineLimit(1)
                HStack(spacing: 0) {
                    if let subject = WalletActivity.subject(tx) {
                        Text(subject).lineLimit(1).layoutPriority(-1)
                        Text(" · ")
                    }
                    Text(tx.createdAt, format: .relative(presentation: .named)).lineLimit(1)
                }
                .font(.ripFootnote).foregroundStyle(Theme.textTertiary)
            }
            Spacer(minLength: 8)
            Text(Self.signed(tx.amountCents))
                .font(.ripSubheadline.weight(.semibold).monospacedDigit())
                .foregroundStyle(tx.amountCents.value > 0 ? Theme.positive : Theme.textPrimary)
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    /// While the wallet loads: the row's shape, no words.
    static var placeholder: some View {
        HStack(spacing: 12) {
            Circle().fill(Theme.surfaceRaised).frame(width: 32, height: 32)
            VStack(alignment: .leading, spacing: 6) {
                Capsule().fill(Theme.surfaceRaised).frame(width: 120, height: 10)
                Capsule().fill(Theme.surfaceRaised).frame(width: 72, height: 8)
            }
            Spacer()
            Capsule().fill(Theme.surfaceRaised).frame(width: 56, height: 10)
        }
        .frame(minHeight: 44)
        .accessibilityHidden(true)
    }

    static func signed(_ amount: Cents) -> String { (amount.value > 0 ? "+" : "") + amount.formatted }

    static func icon(_ kind: String) -> String {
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
}

/// One wallet row in full: the amount, what it was, when, and where it leads (the pull's proof, the
/// shipment, the withdrawal's status).
struct TransactionDetailSheet: View {
    let tx: WalletTransaction
    let withdrawals: [Withdrawal]
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var proof: PullView?
    @State private var loadingProof = false
    @State private var shipment: Shipment?
    @State private var problem: String?

    private var withdrawal: Withdrawal? {
        guard let id = tx.detail?.withdrawalId else { return nil }
        return withdrawals.first { $0.id == id }
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(spacing: 6) {
                        Image(systemName: TransactionRow.icon(tx.kind))
                            .font(.system(size: 18, weight: .semibold))
                            .foregroundStyle(Theme.textSecondary)
                            .frame(width: 44, height: 44)
                            .background(Theme.surfaceRaised, in: .circle)
                            .accessibilityHidden(true)
                        Text(TransactionRow.signed(tx.amountCents))
                            .brandPrice(34, relativeTo: .largeTitle)
                            .foregroundStyle(tx.amountCents.value > 0 ? Theme.positive : Theme.textPrimary)
                            .numberFit()
                        Text(WalletActivity.title(tx)).font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                    .listRowBackground(Color.clear)
                    .accessibilityElement(children: .combine)
                }

                Section {
                    row("Date", tx.createdAt.formatted(date: .abbreviated, time: .shortened))
                    if let pack = tx.detail?.packName { row("Pack", pack) }
                    if let item = tx.detail?.itemTitle { row(app.noun.one.capitalized, item) }
                    if let withdrawal { row("Status", Self.status(withdrawal.status)) }
                    if let shipment {
                        row("Shipment", Self.status(shipment.status))
                        if let number = shipment.trackingNumber {
                            if let url = ShipmentTracking.url(carrier: shipment.carrier, number: number) {
                                Link(destination: url) {
                                    LabeledContent("Tracking", value: "\(shipment.carrier ?? "") \(number)")
                                }
                            } else {
                                row("Tracking", "\(shipment.carrier ?? "") \(number)")
                            }
                        }
                    }
                }
                .listRowBackground(Theme.surface)

                if tx.detail?.pullId != nil {
                    Section {
                        Button {
                            Task { await openProof() }
                        } label: {
                            HStack {
                                Label("Provable Odds", systemImage: "checkmark.shield")
                                Spacer()
                                if loadingProof { ProgressView() } else {
                                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.textTertiary)
                                }
                            }
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(loadingProof)
                    } footer: {
                        if let problem { Text(problem).foregroundStyle(Theme.negative) }
                    }
                    .listRowBackground(Theme.surface)
                }

                Section {
                    Text("Ref \(tx.id.prefix(8))")
                        .font(.ripFootnote.monospaced())
                        .foregroundStyle(Theme.textTertiary)
                        .textSelection(.enabled)
                        .listRowBackground(Color.clear)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .sheetChrome("Details", role: .info) { dismiss() }
            .task { await loadShipment() }
            .sheet(item: $proof) { PullFairnessSheet(pull: $0) }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func row(_ label: String, _ value: String) -> some View {
        LabeledContent {
            Text(value).foregroundStyle(Theme.textPrimary).multilineTextAlignment(.trailing)
        } label: {
            Text(label).foregroundStyle(Theme.textSecondary)
        }
        .font(.ripSubheadline)
        .frame(minHeight: 32)
    }

    private func openProof() async {
        guard let id = tx.detail?.pullId else { return }
        loadingProof = true
        defer { loadingProof = false }
        do {
            proof = try await app.api.pull(id: id)
            problem = nil
        } catch {
            problem = error.localizedDescription
        }
    }

    private func loadShipment() async {
        guard let id = tx.detail?.shipmentId else { return }
        shipment = try? await app.api.shipments().first { $0.id == id }
    }

    static func status(_ s: Withdrawal.Status) -> String {
        switch s {
        case .requested: "Payout in progress"
        case .paid: "Paid"
        case .rejected: "Returned to your balance"
        case .returned: "Came back to your balance"
        }
    }

    static func status(_ s: Shipment.Status) -> String {
        switch s {
        case .requested: "Getting ready"
        case .shipped: "On its way"
        case .delivered: "Delivered"
        case .canceled: "Canceled"
        }
    }
}

/// Carrier tracking pages, shared by Shipments and wallet details.
enum ShipmentTracking {
    static func url(carrier: String?, number: String) -> URL? {
        let n = number.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? number
        switch carrier?.lowercased() {
        case "ups": return URL(string: "https://www.ups.com/track?tracknum=\(n)")
        case "usps": return URL(string: "https://tools.usps.com/go/TrackConfirmAction?tLabels=\(n)")
        case "fedex": return URL(string: "https://www.fedex.com/fedextrack/?trknbr=\(n)")
        default: return nil
        }
    }
}
