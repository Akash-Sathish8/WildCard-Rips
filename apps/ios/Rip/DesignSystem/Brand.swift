import SwiftUI
import UIKit

/// Wildcard Brand Kit v1 (brand/wildcard-kit-v1/IMPLEMENTATION.md). `accent` is Signal Green, the
/// light of the brand (buttons, links, active states); `holo` is the foil, kept for the logo,
/// the reveal, the Ace tier and the stamps. `mint`/`green`/`ice`/`volt` are the vault's rim
/// lights. Values match apps/web/src/design/tokens.css and features/vault/metrics.ts (Brand).
enum Brand {
    static let mint = Theme.mint
    static let green = Theme.positive
    static let ice = Theme.ice
    static let volt = Theme.volt

    /// Signal Green (kit signal-green).
    static let accent = Theme.positive
    /// The kit's holo foil: mint, green, volt, ice, deep green.
    static let holoStops: [Gradient.Stop] = [
        .init(color: mint, location: 0),
        .init(color: green, location: 0.28),
        .init(color: volt, location: 0.52),
        .init(color: ice, location: 0.76),
        .init(color: Theme.dual(0x2BD96B, 0x8E4B55), location: 1),
    ]
    /// The holo foil, run across at the kit's 120° (CSS angle: start and end placed so the
    /// corners of a square land on 0 and 1, as `linear-gradient(120deg, …)` does).
    static var holo: LinearGradient {
        LinearGradient(stops: holoStops, startPoint: UnitPoint(x: -0.0915, y: 0.1585), endPoint: UnitPoint(x: 1.0915, y: 0.8415))
    }
    /// The holo foil round a circle (Ace's seal), closing back on mint so there is no seam.
    static var holoRing: AngularGradient {
        AngularGradient(colors: [mint, green, volt, ice, Theme.dual(0x2BD96B, 0x8E4B55), mint], center: .center)
    }

    /// The vault's edge light, run around a circle.
    static var edge: AngularGradient {
        AngularGradient(colors: [volt, mint, ice, green, volt], center: .center)
    }

    /// The same edge once the mines are counting down: the door running hot.
    static var danger: AngularGradient {
        AngularGradient(colors: [Color(hex: 0xFF8A5C), Color(hex: 0xFF3B30), Color(hex: 0xFF5A3C), Color(hex: 0xFF2D2D), Color(hex: 0xFF8A5C)],
                        center: .center)
    }

    /// The kit's spotlight background (`radial-gradient(ellipse at 50% 0%, …)`).
    static let spotlight: [Gradient.Stop] = [
        .init(color: Color(hex: 0x1D5C36), location: 0),
        .init(color: Color(hex: 0x0A1F13), location: 0.45),
        .init(color: Color(hex: 0x030504), location: 1),
    ]

    /// Kit glow (`0 0 24px rgba(57,255,122,.35)`) and strong glow (`0 0 48px …,.55`), as shadow
    /// colour and radius (a CSS blur is about twice a SwiftUI shadow radius).
    static let glow = (color: Theme.dual(0x39FF7A, 0xC98E8E, dark: 0.35, light: 0.30), radius: CGFloat(12))
    static let glowStrong = (color: Theme.dual(0x39FF7A, 0xC98E8E, dark: 0.55, light: 0.45), radius: CGFloat(24))

    // MARK: Type

    /// Russo One: titles, pack names, static prices, buttons, nav. Always caps.
    static let displayFace = "RussoOne-Regular"
    /// Black Ops One: stamps and hit moments only.
    static let stampFace = "BlackOpsOne-Regular"

    /// The kit's tracking, in em.
    enum Tracking {
        static let h1: CGFloat = 0.04
        static let packName: CGFloat = 0.06
        static let price: CGFloat = 0.02
        static let button: CGFloat = 0.12
        static let label: CGFloat = 0.3
    }

    /// Russo One at a fixed size (drawn art and UIKit chrome). Falls back to the system's
    /// heaviest expanded face if the font failed to register.
    static func russoOne(_ size: CGFloat) -> UIFont {
        UIFont(name: displayFace, size: size) ?? .systemFont(ofSize: size, weight: .heavy, width: .expanded)
    }

    /// Black Ops One at a fixed size, with a system fallback.
    static func blackOpsOne(_ size: CGFloat) -> UIFont {
        UIFont(name: stampFace, size: size) ?? .systemFont(ofSize: size, weight: .black, width: .condensed)
    }

    /// True when both brand faces registered (UIAppFonts in project.yml).
    static var fontsLoaded: Bool {
        UIFont(name: displayFace, size: 12) != nil && UIFont(name: stampFace, size: 12) != nil
    }

    /// Russo One at `size`, scaled with Dynamic Type from `style`. Pass the view's
    /// `dynamicTypeSize` so the app's cap (xxxLarge) holds.
    static func display(_ size: CGFloat, relativeTo style: UIFont.TextStyle = .largeTitle, dynamicTypeSize: DynamicTypeSize? = nil) -> Font {
        Font(scaled(russoOne(size), style: style, dynamicTypeSize: dynamicTypeSize))
    }

    /// Black Ops One at `size`, scaled with Dynamic Type from `style`.
    static func stamp(_ size: CGFloat, relativeTo style: UIFont.TextStyle = .caption1, dynamicTypeSize: DynamicTypeSize? = nil) -> Font {
        Font(scaled(blackOpsOne(size), style: style, dynamicTypeSize: dynamicTypeSize))
    }

    /// `base` scaled with Dynamic Type from `style`, never past `maxSize` when one is given.
    static func scaled(_ base: UIFont, style: UIFont.TextStyle, dynamicTypeSize: DynamicTypeSize?, maxSize: CGFloat? = nil) -> UIFont {
        let metrics = UIFontMetrics(forTextStyle: style)
        let traits = dynamicTypeSize.map { UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory($0)) }
        if let maxSize { return metrics.scaledFont(for: base, maximumPointSize: maxSize, compatibleWith: traits) }
        return metrics.scaledFont(for: base, compatibleWith: traits)
    }
}

/// Brand type on any text: Russo One (display) or Black Ops One (stamp), upper case, the kit's
/// tracking, scaled with Dynamic Type within the app's cap.
struct BrandType: ViewModifier {
    enum Face { case display, stamp }
    var face: Face = .display
    var size: CGFloat = 34
    var style: UIFont.TextStyle = .largeTitle
    /// In em.
    var tracking: CGFloat = Brand.Tracking.h1
    /// The largest it grows with Dynamic Type (nil: as far as the style goes, within the app's cap).
    var maxSize: CGFloat? = nil
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    func body(content: Content) -> some View {
        let base = face == .display ? Brand.russoOne(size) : Brand.blackOpsOne(size)
        let font = Brand.scaled(base, style: style, dynamicTypeSize: dynamicTypeSize, maxSize: maxSize)
        content
            .font(Font(font))
            .textCase(.uppercase)
            .tracking(font.pointSize * tracking)
    }
}

extension View {
    /// Russo One, upper case: titles, pack names, static prices, buttons.
    func brandDisplay(_ size: CGFloat = 34, relativeTo style: UIFont.TextStyle = .largeTitle, tracking: CGFloat = Brand.Tracking.h1, maxSize: CGFloat? = nil) -> some View {
        modifier(BrandType(face: .display, size: size, style: style, tracking: tracking, maxSize: maxSize))
    }

    /// Black Ops One, upper case: stamps and hit moments only.
    func brandStamp(_ size: CGFloat = 12, relativeTo style: UIFont.TextStyle = .caption1, tracking: CGFloat = 0.06) -> some View {
        modifier(BrandType(face: .stamp, size: size, style: style, tracking: tracking))
    }

    /// A navigation title in the brand's caps. UIKit's bar can't change case, so the string is
    /// upper-cased here (as the tab titles always were); Russo One comes from RipApp's appearance.
    func brandNavigationTitle(_ title: String) -> some View {
        navigationTitle(title.uppercased())
    }
}
