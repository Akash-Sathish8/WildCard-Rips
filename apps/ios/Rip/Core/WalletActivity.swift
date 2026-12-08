import Foundation

/// How the wallet's activity list groups, names and describes rows. Pure (unit tested); the web's
/// lib/walletActivity.ts says the same.
enum WalletActivity {
    enum Filter: String, CaseIterable, Identifiable, Sendable {
        case all, funds, rips, sales, shipping
        var id: String { rawValue }
        var label: String {
            switch self {
            case .all: "All"
            case .funds: "Funds"
            case .rips: "Rips"
            case .sales: "Sales"
            case .shipping: "Shipping"
            }
        }
    }

    /// The filter a kind belongs to. Money in and out (deposits, withdrawals, reversals) is Funds.
    static func filter(for kind: String) -> Filter {
        switch kind {
        case "pack_purchase": .rips
        case "buyback": .sales
        case "shipping_fee", "shipping_fee_refunded": .shipping
        default: .funds
        }
    }

    static func matches(_ tx: WalletTransaction, _ filter: Filter) -> Bool {
        filter == .all || self.filter(for: tx.kind) == filter
    }

    /// The row's title: the server's description, else a readable kind (never `shipping_fee_refunded`).
    static func title(_ tx: WalletTransaction) -> String {
        if let d = tx.description, !d.isEmpty { return d }
        let words = tx.kind.split(separator: "_").joined(separator: " ")
        return words.prefix(1).uppercased() + words.dropFirst()
    }

    /// The second line's lead-in: the bottle (rips, sales), else nothing.
    static func subject(_ tx: WalletTransaction) -> String? {
        guard let item = tx.detail?.itemTitle, !item.isEmpty else { return nil }
        return item
    }

    /// The filters worth showing: All plus each one the list has rows for. One kind only: no chips.
    static func filters(for transactions: [WalletTransaction]) -> [Filter] {
        let present = Set(transactions.map { filter(for: $0.kind) })
        let shown = Filter.allCases.filter { $0 == .all || present.contains($0) }
        return shown.count > 2 ? shown : []
    }
}
