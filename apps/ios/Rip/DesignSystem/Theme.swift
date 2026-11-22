import SwiftUI
import UIKit

/// Semantic color tokens: Wildcard Brand Kit v1 (brand/wildcard-kit-v1/IMPLEMENTATION.md):
/// mostly Vault Black, Signal Green as the light, the holo foil kept for reveals. The app runs in
/// dark appearance (UIUserInterfaceStyle Dark); the For Her shelf switches the Packs tab to light,
/// where every token turns to the ivory look (PackLook). Flat by design: depth comes from surface steps and lines, never drop
/// shadows. Values match apps/web/src/design/tokens.css.
enum Theme {
    /// A colour that follows the appearance: the kit's dark everywhere, and the ivory "For Her"
    /// look (ivory, champagne, brushed gold, forest) where a screen asks for light.
    /// Nonisolated: SwiftUI resolves colours off the main thread while rendering, and a
    /// main-actor provider traps there.
    nonisolated static func dual(_ dark: UInt32, _ light: UInt32, dark darkAlpha: CGFloat = 1, light lightAlpha: CGFloat = 1) -> Color {
        Color(dualColor(dark, light, darkAlpha, lightAlpha))
    }

    /// The same dynamic colour for UIKit appearance proxies.
    nonisolated static func dualUI(_ dark: UInt32, _ light: UInt32) -> UIColor {
        dualColor(dark, light, 1, 1)
    }

    // Surfaces (kit vault-black, deep-vault, surface, line | ivory, white card, champagne)
    static let background = dual(0x050806, 0xF5EEE0)
    static let surface = dual(0x0B2216, 0xFFFBF3)
    static let surfaceRaised = dual(0x111A15, 0xEFE5D1)
    static let surfacePressed = dual(0x1E2E25, 0xE5D8BD)

    // Lines (kit line: hairlines stay translucent so they read on every surface step)
    static let hairline = dual(0xD2FFE6, 0x0F3D2B, dark: 0.09, light: 0.13)
    static let hairlineStrong = dual(0xD2FFE6, 0x0F3D2B, dark: 0.17, light: 0.24)
    /// The kit's line: borders, dividers, progress tracks.
    static let line = dual(0x1E2E25, 0xE2D4B8)

    // Text (kit bone, muted | forest ink)
    static let textPrimary = dual(0xF2F5F3, 0x0E2A1D)
    static let textSecondary = dual(0xA7B3AC, 0x44584C)
    static let textTertiary = dual(0x8A948E, 0x66726A)

    /// A light fill (the white Sign in with Apple button's loading state).
    static let ink = textPrimary
    /// Text and spinners on the accent (kit on-green | ivory on forest).
    static let onInk = dual(0x050806, 0xFBF6EA)

    // Signals
    /// Signal Green (forest on ivory): buttons, links, active states. Never big filled areas.
    static let positive = dual(0x39FF7A, 0x0F4A31)
    static let negative = dual(0xFF6B6B, 0xB3261E)
    static let caution = dual(0xF5B342, 0x93640F)

    // Kit accents (the ivory look swaps the rim lights for champagne and brushed gold)
    /// Small-caps labels and the tagline.
    static let sage = dual(0x9FE8BC, 0x5E7F69)
    /// Foil highlight; the lamp over the collection's shelves.
    static let mint = dual(0x7CFFC4, 0xE6CF97)
    /// Big hits and the reveal light (the kit's stand-in for gold, which it bans; real gold on ivory).
    static let volt = dual(0xE9FF8A, 0xB08A3E)
    /// Foil shift, and everything sold back.
    static let ice = dual(0x5CE1E6, 0x2F7F7A)

    // Pack tiers (Ace is the holo foil: Brand.holo)
    static let tierDeuce = dual(0x8FA89A, 0x6E8577)
    static let tierJack = dual(0x5CE1E6, 0x2F7F7A)
    static let tierKing = dual(0xE9FF8A, 0xB08A3E)

    /// The reveal stage is always dark: it is a focused, cinematic moment where
    /// light effects need contrast, like a full-screen photo viewer.
    static let stage = Color(hex: 0x050806)
    static let stageText = Color(hex: 0xF2F5F3)
    static let stageSecondary = Color(hex: 0xA7B3AC)
    static let stageHairline = Color.white.opacity(0.10)

    /// The one side margin: tab pages, sheets, onboarding, footers (system grouped rows inset by
    /// the same 16 on iPhone, so buttons line up with the fields above them).
    static let margin: CGFloat = 16

    static let radiusSmall: CGFloat = 8
    static let radius: CGFloat = 14
    static let radiusLarge: CGFloat = 22
}

/// The dynamic UIColor behind Theme.dual, built outside any actor.
nonisolated private func dualColor(_ dark: UInt32, _ light: UInt32, _ darkAlpha: CGFloat, _ lightAlpha: CGFloat) -> UIColor {
    UIColor { @Sendable traits in
        traits.userInterfaceStyle == .light ? UIColor(hex: light, alpha: lightAlpha) : UIColor(hex: dark, alpha: darkAlpha)
    }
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
        // Volt on the dark; brushed gold on ivory, where volt would wash out.
        case .legendary: Theme.dual(0xE9FF8A, 0xB08A3E)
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
