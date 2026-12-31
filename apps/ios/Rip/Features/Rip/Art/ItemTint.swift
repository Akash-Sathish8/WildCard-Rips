import SwiftUI

/// The colour an item lights its stage with, from its category's art hints.
extension ItemCard {
    /// Glass and liquid are for bottles only.
    var isBottle: Bool { display.art.isBottle }

    /// A bottle's juice, a product's tint, else a warm neutral.
    var stageTint: Color {
        let hints = display.art.hints
        if isBottle { return ItemTint.juice(forFamily: hints["family"]?.string) }
        if let choices = ItemTint.defaults[display.art.kind] {
            if let tint = ItemTint.parse(hints["tint"]?.string) { return Color(hex: tint) }
            let h = ItemTint.hash(hints["seed"]?.string ?? "\(display.brand ?? title)|\(display.name)")
            return Color(hex: ItemTint.named[choices[Int((h >> 8) % UInt64(choices.count))]]!)
        }
        return Color(hex: 0xD9C08A)
    }
}

/// Port of the colours in apps/web/src/art/products/productSpec.ts and bottle.ts: the same seed
/// picks the same colour on both. Change both.
enum ItemTint {
    static func juice(forFamily family: String?) -> Color {
        switch family?.lowercased() ?? "" {
        case "fresh": Color(hex: 0xCFE4EE)
        case "citrus": Color(hex: 0xF1E08F)
        case "aquatic": Color(hex: 0x6FB7E0)
        case "aromatic": Color(hex: 0xC9CF8E)
        case "woody": Color(hex: 0xC48E52)
        case "amber": Color(hex: 0xD8742A)
        case "leather": Color(hex: 0x7A4326)
        case "gourmand": Color(hex: 0xB9682C)
        case "floral": Color(hex: 0xEDB9C8)
        default: Color(hex: 0xD9C08A)
        }
    }

    /// Stable 64-bit FNV-1a, so art never changes between launches or devices.
    static func hash(_ s: String) -> UInt64 {
        var h: UInt64 = 0xcbf29ce484222325
        for b in s.utf8 { h = (h ^ UInt64(b)) &* 0x100000001b3 }
        return h
    }

    static let named: [String: UInt32] = [
        "black": 0x1D1D20, "white": 0xF1EEE8, "cream": 0xEADFC8, "tan": 0xC08A55, "camel": 0xB5844C,
        "brown": 0x6E4428, "cognac": 0x9A4F22, "burgundy": 0x6D1A2A, "red": 0xB3202C, "coral": 0xE5685A,
        "pink": 0xE58FA8, "nude": 0xC99A86, "mauve": 0x9C6B7D, "plum": 0x5A2346, "navy": 0x1C2A4A,
        "blue": 0x2F5FB3, "teal": 0x1F7A78, "green": 0x2F6B46, "olive": 0x6B6A3A, "grey": 0x8C8C92,
        "silver": 0xC9CCD2, "gold": 0xD4AF5A, "champagne": 0xE8D3A6,
    ]
    /// What each kind of product comes in, when the item doesn't say.
    static let defaults: [String: [String]] = [
        "watch": ["black", "navy", "white", "green", "champagne", "blue"],
        "bag": ["black", "tan", "cognac", "burgundy", "cream", "olive", "navy"],
        "lipstick": ["red", "nude", "mauve", "coral", "plum", "pink", "burgundy"],
        "compact": ["nude", "pink", "cream", "coral", "mauve"],
        "sneaker": ["white", "black", "navy", "red", "grey", "cream"],
        "ring": ["white", "blue", "red", "green", "pink"],
    ]

    static func parse(_ v: String?) -> UInt32? {
        guard let v else { return nil }
        if let named = named[v.lowercased()] { return named }
        let hex = v.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "#", with: "")
        guard hex.count == 6 else { return nil }
        return UInt32(hex, radix: 16)
    }
}
