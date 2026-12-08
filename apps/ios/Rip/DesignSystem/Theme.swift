import SwiftUI
import UIKit

/// Semantic color tokens: Wildcard Brand Kit v1 (brand/wildcard-kit-v1/IMPLEMENTATION.md):
/// mostly Vault Black, Signal Green as the light, the holo foil kept for reveals. The app runs in
/// dark appearance (UIUserInterfaceStyle Dark); the For Her shelf switches the Packs tab to light,
/// where every token turns to the vanity look (PackLook). Flat by design: depth comes from surface steps and lines, never drop
/// shadows. Values match apps/web/src/design/tokens.css.
enum Theme {
    /// A colour that follows the appearance: the kit's dark everywhere, and the "For Her" vanity
    /// look (blush, berry ink, rose gold) where a screen asks for light.
    /// Nonisolated: SwiftUI resolves colours off the main thread while rendering, and a
    /// main-actor provider traps there.
    nonisolated static func dual(_ dark: UInt32, _ light: UInt32, dark darkAlpha: CGFloat = 1, light lightAlpha: CGFloat = 1) -> Color {
        Color(dualColor(dark, light, darkAlpha, lightAlpha))
    }

    /// The same dynamic colour for UIKit appearance proxies.
    nonisolated static func dualUI(_ dark: UInt32, _ light: UInt32) -> UIColor {
        dualColor(dark, light, 1, 1)
    }

    // Surfaces (kit vault-black, deep-vault, surface, line | blush, powder card, rose tile)
    static let background = dual(0x050806, 0xF7E9E6)
    static let surface = dual(0x0B2216, 0xFFF7F5)
    static let surfaceRaised = dual(0x111A15, 0xF2DFDB)
    static let surfacePressed = dual(0x17241D, 0xEAD0CB)

    // Lines (kit line: hairlines stay translucent so they read on every surface step)
    static let hairline = dual(0xD2FFE6, 0x3B1F2A, dark: 0.09, light: 0.12)
    static let hairlineStrong = dual(0x1E2E25, 0x3B1F2A, dark: 1, light: 0.22)
    /// The kit's line: borders, dividers, progress tracks.
    static let line = dual(0x1E2E25, 0xEBCFCB)

    // Text (kit bone, muted | berry ink)
    static let textPrimary = dual(0xF2F5F3, 0x3B1F2A)
    static let textSecondary = dual(0xA7B3AC, 0x7A5560)
    static let textTertiary = dual(0x8A948E, 0x845F6A)

    /// A light fill (the white Sign in with Apple button's loading state).
    static let ink = textPrimary
    /// Text and spinners on the accent (kit on-green | white on rose).
    static let onInk = dual(0x050806, 0xFFFFFF)

    // Signals
    /// Signal Green (rose on blush): buttons, links, active states. Never big filled areas.
    static let positive = dual(0x39FF7A, 0x9E4F5B)
    static let negative = dual(0xFF6B6B, 0xB3261E)
    static let caution = dual(0xF5B342, 0x875B0C)

    // Kit accents (the vanity look swaps the rim lights for powder rose and rose gold)
    /// Small-caps labels and the tagline.
    static let sage = dual(0x9FE8BC, 0x7A5560)
    /// Foil highlight; the lamp over the collection's shelves.
    static let mint = dual(0x7CFFC4, 0xE9C3BB)
    /// Big hits and the reveal light (the kit's stand-in for gold, which it bans; rose gold on blush).
    static let volt = dual(0xE9FF8A, 0xB0656F)
    /// Foil shift, and everything sold back.
    static let ice = dual(0x5CE1E6, 0x9E4F5B)

    // Pack tiers (Ace is the holo foil: Brand.holo)
    static let tierDeuce = dual(0x8FA89A, 0x7D6870)
    static let tierJack = dual(0x5CE1E6, 0x9E4F5B)
    static let tierKing = dual(0xE9FF8A, 0xA87A3E)

    /// The reveal stage is always dark: it is a focused, cinematic moment where
    /// light effects need contrast, like a full-screen photo viewer.
    static let stage = Color(hex: 0x050506)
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
    /// This token as it looks in one appearance, fixed: for views whose host may not follow the
    /// window's appearance change (navigation bar items).
    func fixed(_ scheme: ColorScheme) -> Color {
        Color(UIColor(self).resolvedColor(with: UITraitCollection(userInterfaceStyle: scheme == .light ? .light : .dark)))
    }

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
        // Volt on the dark; the rose gold's deep stop on blush, where volt would wash out.
        case .legendary: Theme.dual(0xE9FF8A, 0x8E4B55)
        }
    }

    /// The hue as text: the same on the dark, deepened on blush (For Her) to read at 4.5:1.
    /// Web: the vanity look's rarity colours in design/tokens.css (same values).
    var ink: Color {
        switch self {
        case .common: Theme.dual(0xA3A3AB, 0x6B6B74)
        case .uncommon: Theme.dual(0x3CCB85, 0x1D7F53)
        case .rare: Theme.dual(0x4D8DFF, 0x2A64CC)
        case .epic: Theme.dual(0xA874FF, 0x7A45D0)
        case .legendary: Theme.dual(0xE9FF8A, 0x8E4B55)
        }
    }

    /// A lighter companion for highlights and gradients (web: --rarity-*-hi, both looks).
    var highlight: Color {
        switch self {
        case .common: Theme.dual(0xE4E4E7, 0xD9D6DA)
        case .uncommon: Theme.dual(0xA7F3CF, 0xA7E3C6)
        case .rare: Theme.dual(0xB4D0FF, 0xB4CCF4)
        case .epic: Color(hex: 0xDCC6FF)
        case .legendary: Theme.dual(0xF7FFD0, 0xF3D6CF)
        }
    }

    /// How much ceremony the reveal earns.
    var isHit: Bool { self >= .rare }
}
