import Foundation

/// One tab on the Packs screen: a category's shelf, or the whole category when it has none.
/// Everything here comes from the server's category manifests, so a new category (watches,
/// bags, makeup) shows up with no app change. Port of apps/web/src/lib/categories.ts.
struct ShelfTab: Hashable, Sendable, Identifiable {
    /// `categoryId:shelfId`, stable for storage and links ("fragrances:her", "watches:").
    let key: String
    let label: String
    var id: String { key }

    /// The tabs for these packs, in manifest order; shelves with no packs are left out.
    static func tabs(categories: [Category], packs: [PackSummary]) -> [ShelfTab] {
        let used = Set(packs.map(\.shelfKey))
        var tabs: [ShelfTab] = []
        for c in categories {
            let own = (c.shelves ?? []).isEmpty ? [(id: "", label: c.displayName)] : (c.shelves ?? []).map { (id: $0.id, label: $0.label) }
            for s in own where used.contains("\(c.id):\(s.id)") {
                tabs.append(ShelfTab(key: "\(c.id):\(s.id)", label: s.label))
            }
        }
        // Packs of a category the manifests don't list (an older server): one tab per shelf key.
        for key in packs.map(\.shelfKey) where !tabs.contains(where: { $0.key == key }) {
            let label = packs.first { $0.shelfKey == key }?.shelfLabel ?? ""
            tabs.append(ShelfTab(key: key, label: label.isEmpty ? "Packs" : label))
        }
        return tabs
    }

    /// The shelf key a link or an older build stored: "him"/"her" were the fragrance shelves.
    static func key(fromLegacy audience: String?) -> String? {
        guard let audience, ["him", "her"].contains(audience) else { return nil }
        return "fragrances:\(audience)"
    }
}
