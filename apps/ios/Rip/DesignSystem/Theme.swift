import SwiftUI
import UIKit

/// Semantic color tokens. One theme, dark only: Wildcard Brand Kit v1
/// (brand/wildcard-kit-v1/IMPLEMENTATION.md): mostly Vault Black, Signal Green as the light, the
/// holo foil kept for reveals. The app runs in dark appearance (UIUserInterfaceStyle Dark) so
/// system chrome matches. Flat by design: depth comes from surface steps and lines, never drop
/// shadows. Values match apps/web/src/design/tokens.css.
enum Theme {
    // Surfaces (kit vault-black, deep-vault, surface, line)
    static let background = Color(hex: 0x050806)
    static let surface = Color(hex: 0x0B2216)
    static let surfaceRaised = Color(hex: 0x111A15)
    static let surfacePressed = Color(hex: 0x1E2E25)

    // Lines (kit line: hairlines stay translucent so they read on every surface step)
    static let hairline = Color(hex: 0xD2FFE6, opacity: 0.09)
    static let hairlineStrong = Color(hex: 0xD2FFE6, opacity: 0.17)
    /// The kit's line: borders, dividers, progress tracks.
    static let line = Color(hex: 0x1E2E25)

    // Text (kit bone, muted)
    static let textPrimary = Color(hex: 0xF2F5F3)
    static let textSecondary = Color(hex: 0xA7B3AC)
    static let textTertiary = Color(hex: 0x8A948E)

    /// A light fill (the white Sign in with Apple button's loading state).
    static let ink = textPrimary
    /// Text and spinners on Signal Green (kit on-green).
    static let onInk = Color(hex: 0x050806)

    // Signals
    /// Signal Green: buttons, links, active states. Never big filled areas.
    static let positive = Color(hex: 0x39FF7A)
    static let negative = Color(hex: 0xFF6B6B)
    static let caution = Color(hex: 0xF5B342)

    // Kit accents
    /// Small-caps labels and the tagline.
    static let sage = Color(hex: 0x9FE8BC)
    /// Foil highlight; the lamp over the collection's shelves.
    static let mint = Color(hex: 0x7CFFC4)
    /// Big hits and the reveal light (the kit's stand-in for gold, which it bans).
    static let volt = Color(hex: 0xE9FF8A)
    /// Foil shift, and everything sold back.
    static let ice = Color(hex: 0x5CE1E6)

    // Pack tiers (Ace is the holo foil: Brand.holo)
    static let tierDeuce = Color(hex: 0x8FA89A)
    static let tierJack = Color(hex: 0x5CE1E6)
    static let tierKing = Color(hex: 0xE9FF8A)

    /// The reveal stage is always dark: it is a focused, cinematic moment where
    /// light effects need contrast, like a full-screen photo viewer.
    static let stage = Color(hex: 0x050806)
    static let stageText = Color(hex: 0xF2F5F3)
    static let stageSecondary = Color(hex: 0xA7B3AC)
    static let stageHairline = Color.white.opacity(0.10)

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

    /// Core hue. Tuned to read on both the dark stage and light surfaces. Legendary is the
    /// kit's volt (no gold anywhere).
    var color: Color {
        switch self {
        case .common: Color(hex: 0xA3A3AB)
        case .uncommon: Color(hex: 0x3CCB85)
        case .rare: Color(hex: 0x4D8DFF)
        case .epic: Color(hex: 0xA874FF)
        case .legendary: Color(hex: 0xE9FF8A)
        }
    }

    /// A lighter companion for highlights and gradients.
    var highlight: Color {
        switch self {
        case .common: Color(hex: 0xE4E4E7)
        case .uncommon: Color(hex: 0xA7F3CF)
        case .rare: Color(hex: 0xB4D0FF)
        case .epic: Color(hex: 0xDCC6FF)
        case .legendary: Color(hex: 0xF7FFD0)
        }
    }

    /// How much ceremony the reveal earns.
    var isHit: Bool { self >= .rare }
}
