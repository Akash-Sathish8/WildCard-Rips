import CoreGraphics

/// Where bottles stand on the shelves. Pure layout with no views, so it can be tested.
nonisolated enum ShelfLayout {
    /// Bottles per shelf, filled left to right. A bottle's place depends only on its position
    /// in the collection, so nothing already on a shelf moves when a new bottle arrives.
    static let perShelf = 4
    /// Shelves on the wall however small the collection: an empty wall still reads as shelving.
    static let minimumShelves = 3

    /// The tallest an item stands (the layout below is sized for it).
    static let maxScale: CGFloat = 1.1

    /// Photos are all cut to the same pixel height, so a travel spray and a 200 ml bottle
    /// would stand equally tall. The category sets each item's real size as `display.scale`
    /// (1 = full size); this keeps it within what a shelf fits.
    static func scale(_ scale: Double?) -> CGFloat {
        guard let scale, scale.isFinite else { return 0.85 }
        return min(maxScale, max(0.1, CGFloat(scale)))
    }

    /// Splits a collection into shelves, in order.
    static func shelves<T>(_ items: [T]) -> [[T]] {
        stride(from: 0, to: items.count, by: perShelf).map { Array(items[$0..<min($0 + perShelf, items.count)]) }
    }

    /// How many shelves the wall shows for a collection of `count` bottles.
    static func shelfCount(bottles count: Int) -> Int {
        max(minimumShelves, (max(count, 0) + perShelf - 1) / perShelf)
    }
}

/// Sizes for the shelves, all derived from the width they are given.
nonisolated struct ShelfMetrics: Equatable, Sendable {
    let width: CGFloat

    /// Wall showing at each end of a shelf.
    var inset: CGFloat { max(12, width * 0.035) }
    var shelfWidth: CGFloat { width - inset * 2 }
    /// Clear board at each end of the row of bottles.
    var endClearance: CGFloat { shelfWidth * 0.035 }
    var slotWidth: CGFloat { (shelfWidth - endClearance * 2) / CGFloat(ShelfLayout.perShelf) }
    /// Height of a full-size bottle.
    var unit: CGFloat { min(slotWidth * 1.8, 200) }
    /// Wall between a shelf and the one above it: the tallest size, and air over it.
    var bay: CGFloat { unit * 1.26 }
    /// The board, seen from a little above: its top, then its front edge.
    var topDepth: CGFloat { max(10, unit * 0.075) }
    var edge: CGFloat { max(8, unit * 0.055) }
    /// How far the board's back edge draws in at each end.
    var slant: CGFloat { topDepth * 0.7 }
    /// One shelf and the wall above it.
    var rowHeight: CGFloat { bay + topDepth + edge }
    /// Where bottles stand: on the board, a little back from its front edge.
    var base: CGFloat { bay + topDepth * 0.6 }

    func height(scale: CGFloat) -> CGFloat { unit * scale }

    func bottleWidth(scale: CGFloat) -> CGFloat {
        min(slotWidth * 0.94, height(scale: scale) * 0.74)
    }

    /// Centre of the bottle's frame in place `index` along a shelf.
    func center(place index: Int, scale: CGFloat) -> CGPoint {
        CGPoint(x: inset + endClearance + slotWidth * (CGFloat(index) + 0.5), y: base - height(scale: scale) / 2)
    }
}
