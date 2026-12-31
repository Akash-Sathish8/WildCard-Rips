import Foundation

/// One tab on the Packs screen: a category's shelf, or the whole category when it has none.
/// Everything here comes from the server's category manifests, so a new category (watches,
/// bags, makeup) shows up with no app change. Port of apps/web/src/lib/categories.ts.
struct ShelfTab: Hashable, Sendable, Identifiable {
    /// `categoryId:shelfId`, stable for storage and links ("fragrances:her", "watches:").
    let key: String
    let label: String
    /// The shelf id ("her"), or "" for a one-shelf category.
    var shelf: String = ""
    /// The category's name, for the category row on a shared shelf ("Fragrances", "Makeup").
    var category: String = ""
    /// The shelfKey of its packs, when it isn't `key`: "tech:vault" for "tech:him" and "tech:her".
    var sharedKey: String? = nil
    var packsKey: String { sharedKey ?? key }
    var id: String { key }

    /// The shelf id of packs for everyone (Tech, Golf, LEGO).
    static let everyone = "vault"

    /// The tabs for these packs, in manifest order; shelves with no packs are left out. An open
    /// category for everyone is on For Him and For Her as well as the Vault, when those shelves
    /// are there; one still coming soon stays in the Vault.
    static func tabs(categories: [Category], packs: [PackSummary]) -> [ShelfTab] {
        let used = Set(packs.map(\.shelfKey))
        var tabs: [ShelfTab] = []
        let gendered: [(id: String, label: String)] = ["him", "her"].compactMap { id in
            for c in categories {
                if let s = c.shelves?.first(where: { $0.id == id }), used.contains("\(c.id):\(id)") { return (id, s.label) }
            }
            return nil
        }
        for c in categories {
            let own = (c.shelves ?? []).isEmpty ? [(id: "", label: c.displayName)] : (c.shelves ?? []).map { (id: $0.id, label: $0.label) }
            for s in own where used.contains("\(c.id):\(s.id)") {
                let key = "\(c.id):\(s.id)"
                tabs.append(ShelfTab(key: key, label: s.label, shelf: s.id, category: c.displayName))
                guard s.id == everyone, c.rippable != false else { continue }
                for g in gendered where !used.contains("\(c.id):\(g.id)") {
                    tabs.append(ShelfTab(key: "\(c.id):\(g.id)", label: g.label, shelf: g.id, category: c.displayName, sharedKey: key))
                }
            }
        }
        // Packs of a category the manifests don't list (an older server): one tab per shelf key.
        for key in packs.map(\.shelfKey) where !tabs.contains(where: { $0.key == key }) {
            let label = packs.first { $0.shelfKey == key }?.shelfLabel ?? ""
            let shelf = packs.first { $0.shelfKey == key }?.shelf ?? ""
            tabs.append(ShelfTab(key: key, label: label.isEmpty ? "Packs" : label, shelf: shelf, category: label))
        }
        return tabs
    }

    /// The shelf key a link or an older build stored: "him"/"her" were the fragrance shelves.
    static func key(fromLegacy audience: String?) -> String? {
        guard let audience, ["him", "her"].contains(audience) else { return nil }
        return "fragrances:\(audience)"
    }
}


/// One tab of the top switch: a shelf id (For Him, For Her) and every category on it. Categories
/// share a shelf by naming the same shelf id (makeup and bags sit on fragrance's "her"): the
/// switch shows the shelf once and a category row under it picks the category. A category with
/// no shelves is a group of its own. Port of shelfGroups in apps/web/src/lib/categories.ts.
struct ShelfGroup: Hashable, Sendable, Identifiable {
    /// The shelf id, or the tab key for a one-shelf category.
    let id: String
    let label: String
    var tabs: [ShelfTab]

    /// The groups, in first-seen order; each keeps its tabs in manifest order.
    static func groups(_ tabs: [ShelfTab]) -> [ShelfGroup] {
        var out: [ShelfGroup] = []
        for t in tabs {
            let id = t.shelf.isEmpty ? t.key : t.shelf
            if let i = out.firstIndex(where: { $0.id == id }) {
                out[i].tabs.append(t)
            } else {
                out.append(ShelfGroup(id: id, label: t.label, tabs: [t]))
            }
        }
        return out
    }
}
