import SwiftUI
import UIKit

/// Wildcard's palette: the green, cyan and lime of the card logo, as on ripwildcard.com.
/// `mint`/`green`/`cyan`/`lime` are the app icon's light sources (the vault's edge light);
/// `accent` and `holo` are the site's green and gradient, for chrome (the primary button,
/// the packs' glow, selection).
enum Brand {
    static let mint = Color(hex: 0x72FFB8)
    static let green = Color(hex: 0x40DD9E)
    static let cyan = Color(hex: 0x5FE2E4)
    static let lime = Color(hex: 0xE1FD90)

    /// The site's green (--g).
    static let accent = Color(hex: 0x2EF08A)
    /// The site's holo gradient stops (--holo: green, cyan, lime).
    static let holoStops = [Color(hex: 0x2EF08A), Color(hex: 0x4FE3D6), Color(hex: 0xE9FF7A)]
    /// The holo gradient, run across at the site's 100°.
    static var holo: LinearGradient {
        LinearGradient(colors: holoStops, startPoint: UnitPoint(x: 0, y: 0.41), endPoint: UnitPoint(x: 1, y: 0.59))
    }

    /// The icon's edge light, run around a circle.
    static var edge: AngularGradient {
        AngularGradient(colors: [lime, mint, cyan, green, lime], center: .center)
    }

    /// The same edge once the mines are counting down: the door running hot.
    static var danger: AngularGradient {
        AngularGradient(colors: [Color(hex: 0xFF8A5C), Color(hex: 0xFF3B30), Color(hex: 0xFF5A3C), Color(hex: 0xFF2D2D), Color(hex: 0xFF8A5C)],
                        center: .center)
    }

    /// Archivo, the site's display face (.disp): black weight at 112% width, scaled with Dynamic
    /// Type from `style`. Used upper-cased for large titles and pack names.
    static func display(_ size: CGFloat, relativeTo style: UIFont.TextStyle = .largeTitle, dynamicTypeSize: DynamicTypeSize? = nil) -> Font {
        let base = archivo(size)
        guard let dynamicTypeSize else { return Font(UIFontMetrics(forTextStyle: style).scaledFont(for: base)) }
        let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(dynamicTypeSize))
        return Font(UIFontMetrics(forTextStyle: style).scaledFont(for: base, compatibleWith: traits))
    }

    /// Archivo at a fixed size (drawn art: the pack's name on the box).
    static func archivo(_ size: CGFloat, weight: CGFloat = 900, width: CGFloat = 112) -> UIFont {
        let wght = 0x7767_6874 // 'wght'
        let wdth = 0x7764_7468 // 'wdth'
        let descriptor = UIFontDescriptor(fontAttributes: [
            .family: "Archivo",
            UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): [wght: weight, wdth: width],
        ])
        let font = UIFont(descriptor: descriptor, size: size)
        return font.familyName == "Archivo" ? font : .systemFont(ofSize: size, weight: .black, width: .expanded)
    }
}

/// The brand's display type on any text: Archivo, upper case, scaled with Dynamic Type (within
/// the app's cap). Large titles and pack names.
struct BrandDisplay: ViewModifier {
    var size: CGFloat = 34
    var style: UIFont.TextStyle = .largeTitle
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    func body(content: Content) -> some View {
        content
            .font(Brand.display(size, relativeTo: style, dynamicTypeSize: dynamicTypeSize))
            .textCase(.uppercase)
            .tracking(-size * 0.01)
    }
}

extension View {
    /// Archivo, upper case: the brand's large titles and pack names.
    func brandDisplay(_ size: CGFloat = 34, relativeTo style: UIFont.TextStyle = .largeTitle) -> some View {
        modifier(BrandDisplay(size: size, style: style))
    }
}
