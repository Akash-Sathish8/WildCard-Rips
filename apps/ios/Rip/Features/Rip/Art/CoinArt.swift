import SwiftUI

/// Metal palettes for procedural coin art.
struct MetalPalette {
    let light: Color
    let mid: Color
    let dark: Color
    let ink: Color

    static func forMetal(_ metal: String?) -> MetalPalette {
        switch metal?.lowercased() ?? "" {
        case let m where m.contains("gold"):
            MetalPalette(light: Color(hex: 0xFFF0C2), mid: Color(hex: 0xE2B84E), dark: Color(hex: 0x8F6418), ink: Color(hex: 0x6E4B0C))
        case let m where m.contains("platinum"):
            MetalPalette(light: Color(hex: 0xF7F9FC), mid: Color(hex: 0xC9CFD8), dark: Color(hex: 0x7C8592), ink: Color(hex: 0x4F5763))
        case let m where m.contains("copper"):
            MetalPalette(light: Color(hex: 0xF7C7A3), mid: Color(hex: 0xC97A4A), dark: Color(hex: 0x7A3C1E), ink: Color(hex: 0x5C2A12))
        case let m where m.contains("steel"):
            MetalPalette(light: Color(hex: 0xE9ECEF), mid: Color(hex: 0xAEB4BB), dark: Color(hex: 0x5F666E), ink: Color(hex: 0x3F454C))
        default: // silver
            MetalPalette(light: Color(hex: 0xFFFFFF), mid: Color(hex: 0xD4D8DE), dark: Color(hex: 0x868D97), ink: Color(hex: 0x555B64))
        }
    }
}

/// An original, generic coin: reeded rim, ring of stars, year and content.
/// Not a reproduction of any real coin's design.
struct CoinArt: View {
    let metal: String?
    var year: String? = nil
    var caption: String? = nil
    /// -1...1 device tilt; moves the specular highlight.
    var tilt: CGSize = .zero

    var body: some View {
        let p = MetalPalette.forMetal(metal)
        GeometryReader { geo in
            let d = min(geo.size.width, geo.size.height)
            ZStack {
                // Rim
                Circle()
                    .fill(AngularGradient(colors: [p.light, p.mid, p.dark, p.mid, p.light, p.mid, p.dark, p.mid, p.light], center: .center, angle: .degrees(20 + tilt.width * 40)))
                // Reeding
                if d > 44 {
                    Canvas { ctx, size in
                        let c = CGPoint(x: size.width / 2, y: size.height / 2)
                        let r = min(size.width, size.height) / 2
                        let count = 120
                        var path = Path()
                        for i in 0..<count {
                            let a = CGFloat(i) / CGFloat(count) * .pi * 2
                            path.move(to: CGPoint(x: c.x + cos(a) * r * 0.955, y: c.y + sin(a) * r * 0.955))
                            path.addLine(to: CGPoint(x: c.x + cos(a) * r * 0.995, y: c.y + sin(a) * r * 0.995))
                        }
                        ctx.stroke(path, with: .color(p.ink.opacity(0.35)), lineWidth: max(d / 220, 0.5))
                    }
                }
                // Field
                Circle()
                    .fill(RadialGradient(colors: [p.light, p.mid, p.dark.opacity(0.95)], center: UnitPoint(x: 0.38 - tilt.width * 0.12, y: 0.32 - tilt.height * 0.12), startRadius: 0, endRadius: d * 0.62))
                    .padding(d * 0.075)
                Circle()
                    .strokeBorder(p.ink.opacity(0.28), lineWidth: max(d / 160, 0.5))
                    .padding(d * 0.13)
                // Stars
                if d > 56 {
                    ForEach(0..<13, id: \.self) { i in
                        let a = Angle.degrees(Double(i) / 13 * 360 - 90)
                        Image(systemName: "star.fill")
                            .font(.system(size: d * 0.045))
                            .foregroundStyle(p.ink.opacity(0.42))
                            .offset(x: cos(a.radians) * d * 0.3, y: sin(a.radians) * d * 0.3)
                    }
                }
                VStack(spacing: d * 0.01) {
                    if let year {
                        Text(year)
                            .font(.system(size: d * 0.16, weight: .semibold, design: .serif))
                            .tracking(d * 0.004)
                    }
                    if let caption, d > 64 {
                        Text(caption.uppercased())
                            .font(.system(size: d * 0.062, weight: .semibold))
                            .tracking(d * 0.006)
                    }
                }
                .foregroundStyle(LinearGradient(colors: [p.ink.opacity(0.85), p.ink.opacity(0.55)], startPoint: .top, endPoint: .bottom))
                // Specular sweep
                Circle()
                    .fill(LinearGradient(stops: [
                        .init(color: .white.opacity(0), location: 0.25 + tilt.width * 0.2),
                        .init(color: .white.opacity(0.55), location: 0.42 + tilt.width * 0.2),
                        .init(color: .white.opacity(0), location: 0.58 + tilt.width * 0.2),
                    ], startPoint: .topLeading, endPoint: .bottomTrailing))
                    .blendMode(.softLight)
            }
            .frame(width: d, height: d)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

extension ItemCard {
    /// Short caption for the coin face, e.g. "1 oz" from "1 oz AGW".
    var coinCaption: String? {
        guard let content = facts.first(where: { $0.label == "Content" })?.value else { return nil }
        return content.split(separator: " ").prefix(2).joined(separator: " ")
    }
}

#Preview {
    HStack(spacing: 16) {
        CoinArt(metal: "Gold", year: "2024", caption: "1 oz").frame(width: 140)
        CoinArt(metal: "Silver", year: "1921", caption: "1 oz").frame(width: 100)
        CoinArt(metal: "Copper", year: "2023").frame(width: 60)
    }
    .padding()
}
