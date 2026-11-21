import SwiftUI
import UIKit

/// Semantic color tokens. One theme, dark only: the brand of ripwildcard.com (near-black with a
/// green tint, one green accent, the holo gradient of the card logo). The app runs in dark
/// appearance (UIUserInterfaceStyle Dark) so system chrome matches. Flat by design: depth comes
/// from surface steps and hairlines, never drop shadows.
enum Theme {
    // Surfaces (site --bg, --card, --card-2)
    static let background = Color(hex: 0x050806)
    static let surface = Color(hex: 0x0D1511)
    static let surfaceRaised = Color(hex: 0x111B16)
    static let surfacePressed = Color(hex: 0x17241D)

    // Lines (site --line, --line-2)
    static let hairline = Color(hex: 0xD2FFE6, opacity: 0.09)
    static let hairlineStrong = Color(hex: 0xD2FFE6, opacity: 0.17)

    // Text (site --tx, --tx-2, --tx-3 on the background)
    static let textPrimary = Color(hex: 0xF2F7F3)
    static let textSecondary = Color(hex: 0xA6ABA7)
    static let textTertiary = Color(hex: 0x727673)

    /// Text and spinners on the primary (holo) button.
    static let ink = textPrimary
    static let onInk = Color(hex: 0x04140B)

    // Signals
    static let positive = Color(hex: 0x2EF08A)
    static let negative = Color(hex: 0xFF6B6B)
    static let caution = Color(hex: 0xF5B342)

    /// Restrained metallic accent used for value, never for chrome.
    static let gold = Color(hex: 0xD9B565)

    /// The reveal stage is always dark: it is a focused, cinematic moment where
    /// light effects need contrast, like a full-screen photo viewer.
    static let stage = Color(hex: 0x050506)
    static let stageText = Color(hex: 0xF5F5F4)
    static let stageSecondary = Color(hex: 0x9C9CA3)
    static let stageHairline = Color.white.opacity(0.10)

    /// Lamp light: the warm gold of the app icon's glow, softened. Lights the collection's shelves.
    static let warmLight = Color(hex: 0xE9C98F)

    static let radiusSmall: CGFloat = 8
    static let radius: CGFloat = 14
    static let radiusLarge: CGFloat = 22
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacity
        )
    }
}

extension UIColor {
    nonisolated convenience init(hex: UInt32, alpha: CGFloat = 1) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: alpha
        )
    }
}

// MARK: - Rarity

enum Rarity: String, Codable, CaseIterable, Sendable, Comparable {
    case common, uncommon, rare, epic, legendary

    var label: String { rawValue.capitalized }

    var rank: Int { Rarity.allCases.firstIndex(of: self)! }

    static func < (a: Rarity, b: Rarity) -> Bool { a.rank < b.rank }

    /// Core hue. Tuned to read on both the dark stage and light surfaces.
    var color: Color {
        switch self {
        case .common: Color(hex: 0xA3A3AB)
        case .uncommon: Color(hex: 0x3CCB85)
        case .rare: Color(hex: 0x4D8DFF)
        case .epic: Color(hex: 0xA874FF)
        case .legendary: Color(hex: 0xF0BF4C)
        }
    }

    /// A lighter companion for highlights and gradients.
    var highlight: Color {
        switch self {
        case .common: Color(hex: 0xE4E4E7)
        case .uncommon: Color(hex: 0xA7F3CF)
        case .rare: Color(hex: 0xB4D0FF)
        case .epic: Color(hex: 0xDCC6FF)
        case .legendary: Color(hex: 0xFFE7A8)
        }
    }

    /// How much ceremony the reveal earns.
    var isHit: Bool { self >= .rare }
}
