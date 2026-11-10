import SwiftUI
import UIKit

/// Semantic color tokens. Two premium themes (light and dark) that follow the
/// system appearance. Flat by design: depth comes from surface steps and
/// hairlines, never drop shadows.
enum Theme {
    // Surfaces
    static let background = dynamic(light: 0xFAFAF9, dark: 0x0A0A0B)
    static let surface = dynamic(light: 0xFFFFFF, dark: 0x131315)
    static let surfaceRaised = dynamic(light: 0xF3F3F2, dark: 0x1B1B1E)
    static let surfacePressed = dynamic(light: 0xEAEAE8, dark: 0x232327)

    // Lines
    static let hairline = dynamic(light: 0x000000, lightAlpha: 0.08, dark: 0xFFFFFF, darkAlpha: 0.08)
    static let hairlineStrong = dynamic(light: 0x000000, lightAlpha: 0.14, dark: 0xFFFFFF, darkAlpha: 0.15)

    // Text
    static let textPrimary = dynamic(light: 0x0C0C0D, dark: 0xF5F5F4)
    static let textSecondary = dynamic(light: 0x5C5C63, dark: 0xA1A1A8)
    static let textTertiary = dynamic(light: 0x8E8E95, dark: 0x6C6C73)

    /// Inverted ink for primary buttons: near-black in light, near-white in dark.
    static let ink = textPrimary
    static let onInk = dynamic(light: 0xFFFFFF, dark: 0x0A0A0B)

    // Signals
    static let positive = dynamic(light: 0x0F7A4A, dark: 0x3DD68C)
    static let negative = dynamic(light: 0xC22A2A, dark: 0xFF6B6B)
    static let caution = dynamic(light: 0x9A6400, dark: 0xF5B342)

    /// Restrained metallic accent used for value, never for chrome.
    static let gold = dynamic(light: 0x8A6516, dark: 0xD9B565)

    /// The reveal stage is always dark: it is a focused, cinematic moment where
    /// light effects need contrast, like a full-screen photo viewer.
    static let stage = Color(hex: 0x050506)
    static let stageText = Color(hex: 0xF5F5F4)
    static let stageSecondary = Color(hex: 0x9C9CA3)
    static let stageHairline = Color.white.opacity(0.10)

    /// Lamp light: the warm gold of the app icon's glow, softened. Lights the sign-in
    /// turntable and the collection's shelves.
    static let warmLight = Color(hex: 0xE9C98F)

    static let radiusSmall: CGFloat = 8
    static let radius: CGFloat = 14
    static let radiusLarge: CGFloat = 22

    /// Nonisolated: UIKit resolves dynamic colors on whatever thread renders them (SwiftUI's
    /// async renderer included), and a main-actor closure traps there under Swift 6.
    nonisolated private static func dynamic(light: UInt32, lightAlpha: CGFloat = 1, dark: UInt32, darkAlpha: CGFloat = 1) -> Color {
        Color(UIColor { trait in
            trait.userInterfaceStyle == .dark
                ? UIColor(hex: dark, alpha: darkAlpha)
                : UIColor(hex: light, alpha: lightAlpha)
        })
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
