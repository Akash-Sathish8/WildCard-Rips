import SwiftUI
import UIKit

/// Wildcard Brand Kit v1, minimal since 12/11: `accent` is white (the primary action, links, the
/// selected tab); the kit's lights (`mint`/`green`/`ice`/`volt`) and the holo foil stay for the
/// vault, the Ace's seal and the logo only. Values match apps/web/src/design/tokens.css and
/// features/vault/metrics.ts (Brand).
enum Brand {
    // The kit's lights, fixed (the vault's rim and edge light; never UI fills).
    static let mint = Color(hex: 0x7CFFC4)
    static let green = Color(hex: 0x39FF7A)
    static let ice = Color(hex: 0x5CE1E6)
    static let volt = Color(hex: 0xE9FF8A)

    /// The accent: white (buttons, links, active states).
    static let accent = Color.white
    /// Add funds: the same white primary (kept for call sites).
    static let accentCalm = Color.white
    /// The kit's holo foil: mint, green, volt, ice, deep green.
    static let holoStops: [Gradient.Stop] = [
        .init(color: mint, location: 0),
        .init(color: green, location: 0.28),
        .init(color: volt, location: 0.52),
        .init(color: ice, location: 0.76),
        .init(color: Color(hex: 0x2BD96B), location: 1),
    ]
    /// The holo foil, run across at the kit's 120° (CSS angle: start and end placed so the
    /// corners of a square land on 0 and 1, as `linear-gradient(120deg, …)` does).
    static var holo: LinearGradient {
        LinearGradient(stops: holoStops, startPoint: UnitPoint(x: -0.0915, y: 0.1585), endPoint: UnitPoint(x: 1.0915, y: 0.8415))
    }
    /// The holo foil round a circle (Ace's seal), closing back on mint so there is no seam.
    static var holoRing: AngularGradient {
        AngularGradient(colors: [mint, green, volt, ice, Color(hex: 0x2BD96B), mint], center: .center)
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

    /// No glows since the minimal pass (web: --glow: none); kept as clear for call sites.
    static let glow = (color: Color.clear, radius: CGFloat(0))
    static let glowStrong = (color: Color.clear, radius: CGFloat(0))

    // MARK: Type

    /// Inter Tight (variable, Resources/Fonts/InterTight-OFL.txt): one face for the display type
    /// (titles, pack names, static prices, buttons, nav; never all caps) and the stamps.
    static let face = "InterTight-Regular"
    /// The display weight (--font-display-weight on the web): Bold.
    static let displayWeight: CGFloat = 700
    /// The stamp weight (--font-stamp-weight): ExtraBold. Stamps and hit moments only.
    static let stampWeight: CGFloat = 800

    /// The drawn box's tracking, in em (--track-* on the web). UI text uses the system's own.
    enum Tracking {
        static let h1: CGFloat = 0
        static let packName: CGFloat = 0.01
        static let price: CGFloat = 0
        static let button: CGFloat = 0
        static let label: CGFloat = 0
    }

    /// Inter Tight at `weight` (its wght axis) at a fixed size, or nil if it failed to register.
    static func interTight(_ size: CGFloat, weight: CGFloat) -> UIFont? {
        guard let regular = UIFont(name: face, size: size) else { return nil }
        let wght = 0x7767_6874 // 'wght'
        let variation = UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String)
        return UIFont(descriptor: regular.fontDescriptor.addingAttributes([variation: [wght: weight]]), size: size)
    }

    /// The display face at a fixed size (drawn art and UIKit chrome). Falls back to the system's
    /// bold if the font failed to register.
    static func displayFont(_ size: CGFloat) -> UIFont {
        interTight(size, weight: displayWeight) ?? .systemFont(ofSize: size, weight: .bold)
    }

    /// The stamp face at a fixed size, with a system fallback.
    static func stampFont(_ size: CGFloat) -> UIFont {
        interTight(size, weight: stampWeight) ?? .systemFont(ofSize: size, weight: .heavy)
    }

    /// True when the brand face registered (UIAppFonts in project.yml).
    static var fontsLoaded: Bool {
        UIFont(name: face, size: 12) != nil
    }

    /// The display face at `size`, scaled with Dynamic Type from `style`. Pass the view's
    /// `dynamicTypeSize` so the app's cap (xxxLarge) holds.
    static func display(_ size: CGFloat, relativeTo style: UIFont.TextStyle = .largeTitle, dynamicTypeSize: DynamicTypeSize? = nil) -> Font {
        Font(scaled(displayFont(size), style: style, dynamicTypeSize: dynamicTypeSize))
    }

    /// The stamp face at `size`, scaled with Dynamic Type from `style`.
    static func stamp(_ size: CGFloat, relativeTo style: UIFont.TextStyle = .caption1, dynamicTypeSize: DynamicTypeSize? = nil) -> Font {
        Font(scaled(stampFont(size), style: style, dynamicTypeSize: dynamicTypeSize))
    }

    /// `base` scaled with Dynamic Type from `style`, never past `maxSize` when one is given.
    static func scaled(_ base: UIFont, style: UIFont.TextStyle, dynamicTypeSize: DynamicTypeSize?, maxSize: CGFloat? = nil) -> UIFont {
        let metrics = UIFontMetrics(forTextStyle: style)
        let traits = dynamicTypeSize.map { UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory($0)) }
        if let maxSize { return metrics.scaledFont(for: base, maximumPointSize: maxSize, compatibleWith: traits) }
        return metrics.scaledFont(for: base, compatibleWith: traits)
    }
}

/// UI type since the minimal pass: the system font (SF Pro), sentence case, medium titles, the
/// system's own tracking. `display` is the title weight, `stamp` a touch heavier (hit moments).
/// Scaled with Dynamic Type within the app's cap. Inter Tight stays for the drawn pack box only.
struct BrandType: ViewModifier {
    enum Face { case display, stamp }
    var face: Face = .display
    var size: CGFloat = 34
    var style: UIFont.TextStyle = .largeTitle
    /// Kept for call sites; the system font tracks itself.
    var tracking: CGFloat = 0
    /// The largest it grows with Dynamic Type (nil: as far as the style goes, within the app's cap).
    var maxSize: CGFloat? = nil
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    func body(content: Content) -> some View {
        let base = UIFont.systemFont(ofSize: size, weight: face == .display ? .medium : .semibold)
        content.font(Font(Brand.scaled(base, style: style, dynamicTypeSize: dynamicTypeSize, maxSize: maxSize)))
    }
}

extension View {
    /// Titles, pack names, static prices, buttons: SF Pro Medium, sentence case.
    func brandDisplay(_ size: CGFloat = 34, relativeTo style: UIFont.TextStyle = .largeTitle, tracking: CGFloat = 0, maxSize: CGFloat? = nil) -> some View {
        modifier(BrandType(face: .display, size: size, style: style, tracking: tracking, maxSize: maxSize))
    }

    /// Hit moments: SF Pro Semibold, sentence case.
    func brandStamp(_ size: CGFloat = 12, relativeTo style: UIFont.TextStyle = .caption1, tracking: CGFloat = 0) -> some View {
        modifier(BrandType(face: .stamp, size: size, style: style, tracking: tracking))
    }

    /// A navigation title, as written (sentence case); the type comes from RipApp's appearance.
    func brandNavigationTitle(_ title: String) -> some View {
        navigationTitle(title)
    }
}
