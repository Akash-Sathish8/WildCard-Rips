import SwiftUI
import UIKit

/// Semantic color tokens. Minimal (12/11, Trove's dark style): a black page, graphite surfaces,
/// white text and grey secondaries; white is the primary action. Green and the For Her pink are
/// accents only (a gain, a live dot, a selected state), never fills. One look: the app is dark
/// everywhere (UIUserInterfaceStyle Dark), For Her included. Flat by design: depth comes from
/// surface steps and hairlines, never drop shadows. Values match apps/web/src/design/tokens.css.
enum Theme {
    // Surfaces: the page, cards, raised panels and inputs, pressed.
    static let background = Color(hex: 0x000000)
    static let surface = Color(hex: 0x18181B)
    static let surfaceRaised = Color(hex: 0x1C1C1E)
    static let surfacePressed = Color(hex: 0x2C2C2E)

    // Lines: translucent white, so they read on every surface step.
    static let hairline = Color.white.opacity(0.10)
    static let hairlineStrong = Color.white.opacity(0.15)
    /// Borders, dividers, progress tracks, the selected chip.
    static let line = Color.white.opacity(0.12)

    // Text
    static let textPrimary = Color(hex: 0xFFFFFF)
    static let textSecondary = Color(hex: 0xA1A1AA)
    static let textTertiary = Color(hex: 0x8E8E93)

    /// A light fill (the white Sign in with Apple button's loading state).
    static let ink = textPrimary
    /// Text and spinners on the white primary.
    static let onInk = Color(hex: 0x000000)

    // Signals: accents, never big filled areas.
    static let positive = Color(hex: 0x34C759)
    static let negative = Color(hex: 0xFF453A)
    static let caution = Color(hex: 0xFF9F0A)

    // Accents
    /// Small labels (eyebrows): plain grey since the minimal pass.
    static let sage = textSecondary
    /// The lamp over the collection's shelves: plain white light.
    static let mint = Color(hex: 0xFFFFFF)
    /// Legendary's hue (rarity), kept as an accent.
    static let volt = Color(hex: 0xE9FF8A)
    /// Kept as an accent; sold back is white now.
    static let ice = Color(hex: 0x5CE1E6)

    // Pack tiers: white (Ace keeps its holo seal on the box only).
    static let tierDeuce = Color(hex: 0xFFFFFF)
    static let tierJack = Color(hex: 0xFFFFFF)
    static let tierKing = Color(hex: 0xFFFFFF)

    /// The reveal stage is always dark: it is a focused, cinematic moment where
    /// light effects need contrast, like a full-screen photo viewer.
    static let stage = Color(hex: 0x000000)
    static let stageText = Color(hex: 0xF2F5F3)
    static let stageSecondary = Color(hex: 0xA1A1AA)
    static let stageHairline = Color.white.opacity(0.10)

    /// The one side margin: tab pages, sheets, onboarding, footers (system grouped rows inset by
    /// the same 16 on iPhone, so buttons line up with the fields above them).
    static let margin: CGFloat = 16

    static let radiusSmall: CGFloat = 10
    static let radius: CGFloat = 16
    static let radiusLarge: CGFloat = 24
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

    /// Core hue: an accent on chips, rims and stamps. Legendary is the kit's volt.
    var color: Color {
        switch self {
        case .common: Color(hex: 0xA3A3AB)
        case .uncommon: Color(hex: 0x3CCB85)
        case .rare: Color(hex: 0x4D8DFF)
        case .epic: Color(hex: 0xA874FF)
        case .legendary: Color(hex: 0xE9FF8A)
        }
    }

    /// The hue as text (one look: the same as the core hue on the dark).
    var ink: Color { color }

    /// A lighter companion for highlights and gradients (web: --rarity-*-hi).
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
