import Foundation

/// How the collection's shelves are ordered, and which category they show. The web's
/// collectionSort.ts does the same; both remember the choice on the device.
enum CollectionSort: String, CaseIterable, Identifiable, Sendable {
    case recent, value, rarity

    var id: String { rawValue }

    var label: String {
        switch self {
        case .recent: "Recent"
        case .value: "Value"
        case .rarity: "Rarity"
        }
    }

    /// Newest first; most valuable first; rarest first (ties: most valuable, then newest).
    func apply(_ pulls: [PullView]) -> [PullView] {
        switch self {
        case .recent:
            pulls.sorted { $0.createdAt > $1.createdAt }
        case .value:
            pulls.sorted { ($0.item.fmvCents.value, $0.createdAt) > ($1.item.fmvCents.value, $1.createdAt) }
        case .rarity:
            pulls.sorted { ($0.rarity.rank, $0.item.fmvCents.value, $0.createdAt) > ($1.rarity.rank, $1.item.fmvCents.value, $1.createdAt) }
        }
    }

    /// The category ids the pulls span, in first-seen order. Chips show only when there are two or more.
    static func categories(in pulls: [PullView]) -> [String] {
        var seen: [String] = []
        for p in pulls where !seen.contains(p.item.categoryId) { seen.append(p.item.categoryId) }
        return seen
    }

    /// "all", or a category the pulls still have; anything else falls back to all.
    static func filter(_ pulls: [PullView], category: String) -> [PullView] {
        guard category != "all", categories(in: pulls).contains(category) else { return pulls }
        return pulls.filter { $0.item.categoryId == category }
    }
}
