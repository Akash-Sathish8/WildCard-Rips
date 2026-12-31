import Foundation

/// One tab on the Packs screen: a category, or each of its shelves when it has more than one
/// (Colognes, Perfumes). Everything here comes from the server's category manifests, so a new
/// category shows up with no app change. Port of apps/web/src/lib/shelves.ts.
struct ShelfTab: Hashable, Sendable, Identifiable {
    /// `categoryId:shelfId`, stable for storage and links ("fragrances:her", "watches:").
    let key: String
    let label: String
    /// Not open yet (rippable: false).
    var soon = false
    var id: String { key }

    /// The tabs for these packs, in manifest order, the ones coming soon last; shelves with no packs are left out.
    static func tabs(categories: [Category], packs: [PackSummary]) -> [ShelfTab] {
        let used = Set(packs.map(\.shelfKey))
        var tabs: [ShelfTab] = []
        for c in categories {
            let shelves = c.shelves ?? []
            let own = shelves.isEmpty ? [(id: "", label: c.displayName)] : shelves.map { (id: $0.id, label: shelves.count > 1 ? $0.label : c.displayName) }
            for s in own where used.contains("\(c.id):\(s.id)") {
                tabs.append(ShelfTab(key: "\(c.id):\(s.id)", label: s.label, soon: c.rippable == false))
            }
        }
        // Packs of a category the manifests don't list (an older server): one tab per shelf key.
        for p in packs where !tabs.contains(where: { $0.key == p.shelfKey }) {
            let label = p.shelfLabel ?? ""
            tabs.append(ShelfTab(key: p.shelfKey, label: label.isEmpty ? "Packs" : label))
        }
        return tabs.filter { !$0.soon } + tabs.filter(\.soon)
    }

    /// The shelf key a link or an older build stored: "him"/"her" were the fragrance shelves.
    static func key(fromLegacy audience: String?) -> String? {
        guard let audience, ["him", "her"].contains(audience) else { return nil }
        return "fragrances:\(audience)"
    }
}
