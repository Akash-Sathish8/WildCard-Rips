import SwiftUI

/// Visual identity for a pack tier. Packs are physical objects, so they look
/// the same in light and dark mode.
struct PackTheme {
    let base: Color
    let baseDeep: Color
    let foil: Color
    let foilLight: Color
    let ink: Color
    /// Tier mark stamped in the seal.
    let numeral: String

    /// For Him packs are cool metals and greens; For Her packs are a rose family, one per tier,
    /// so the two shelves read differently at a glance.
    static func forTier(_ tier: String, audience: PackAudience = .him) -> PackTheme {
        if audience == .her {
            return switch tier.lowercased() {
            case "minis":
                // Dusty mauve, pearl foil.
                PackTheme(base: Color(hex: 0x2A1F2B), baseDeep: Color(hex: 0x110B12), foil: Color(hex: 0xD2B4CC), foilLight: Color(hex: 0xF5E8F1), ink: Color(hex: 0xF1E4EE), numeral: "M")
            case "elite":
                // Deep wine, gold foil.
                PackTheme(base: Color(hex: 0x2A0E16), baseDeep: Color(hex: 0x0F0407), foil: Color(hex: 0xE0B872), foilLight: Color(hex: 0xFBE8BD), ink: Color(hex: 0xF6E5C8), numeral: "III")
            case "core":
                // Deep rose, rose-gold foil.
                PackTheme(base: Color(hex: 0x3A1622), baseDeep: Color(hex: 0x16070C), foil: Color(hex: 0xE3B3A0), foilLight: Color(hex: 0xFBE3DA), ink: Color(hex: 0xF7E4DE), numeral: "II")
            default:
                // Blush, soft pink foil.
                PackTheme(base: Color(hex: 0x33202A), baseDeep: Color(hex: 0x140A0F), foil: Color(hex: 0xE6BFC4), foilLight: Color(hex: 0xFBEDEE), ink: Color(hex: 0xF6E6E8), numeral: "I")
            }
        }
        return switch tier.lowercased() {
        case "minis":
            // Minis: cool slate, silver-blue foil.
            PackTheme(base: Color(hex: 0x1C2431), baseDeep: Color(hex: 0x0A0E15), foil: Color(hex: 0xAFC0D6), foilLight: Color(hex: 0xEEF3FA), ink: Color(hex: 0xE5ECF6), numeral: "M")
        case "elite":
            PackTheme(base: Color(hex: 0x16140F), baseDeep: Color(hex: 0x070605), foil: Color(hex: 0xD3AE5E), foilLight: Color(hex: 0xFBE6AE), ink: Color(hex: 0xF4E3B5), numeral: "III")
        case "core":
            PackTheme(base: Color(hex: 0x14271F), baseDeep: Color(hex: 0x06110C), foil: Color(hex: 0xC2AE7A), foilLight: Color(hex: 0xF3E8C6), ink: Color(hex: 0xEDE6D2), numeral: "II")
        default:
            PackTheme(base: Color(hex: 0x2A2C30), baseDeep: Color(hex: 0x111214), foil: Color(hex: 0xBFC4CB), foilLight: Color(hex: 0xF5F6F8), ink: Color(hex: 0xE9EBEE), numeral: "I")
        }
    }
}

/// A foil-stamped seal: fine rosette ring, double rule, serif tier numeral.
struct FoilSeal: View {
    let numeral: String
    let foil: Color
    let foilLight: Color
    var tilt: CGSize = .zero

    var body: some View {
        GeometryReader { geo in
            let d = min(geo.size.width, geo.size.height)
            let foilFill = LinearGradient(
                colors: [foil, foilLight, foil],
                startPoint: UnitPoint(x: 0.1 + tilt.width * 0.3, y: 0),
                endPoint: UnitPoint(x: 0.9 + tilt.width * 0.3, y: 1)
            )
            ZStack {
                GuillocheRosette(loops: 18, layers: 4, inner: 0.72, amplitude: 0.1)
                    .stroke(foilFill, lineWidth: max(d / 260, 0.4))
                    .opacity(0.8)
                Circle().strokeBorder(foilFill, lineWidth: max(d / 90, 0.75)).padding(d * 0.2)
                Circle().strokeBorder(foil.opacity(0.5), lineWidth: max(d / 220, 0.4)).padding(d * 0.245)
                Text(numeral)
                    .font(.system(size: d * 0.2, weight: .semibold, design: .serif))
                    .tracking(d * 0.01)
                    .foregroundStyle(foilFill)
            }
            .frame(width: d, height: d)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

/// Crimped foil pouch outline: zig-zag seals top and bottom, straight sides.
struct PackShape: Shape {
    var teeth: Int = 22
    var toothDepth: CGFloat = 5
    var corner: CGFloat = 10

    func path(in rect: CGRect) -> Path {
        var p = Path()
        let w = rect.width
        let step = w / CGFloat(teeth)
        // Top edge (left to right), zig-zag
        p.move(to: CGPoint(x: rect.minX, y: rect.minY + toothDepth))
        for i in 0..<teeth {
            let x0 = rect.minX + CGFloat(i) * step
            p.addLine(to: CGPoint(x: x0 + step / 2, y: rect.minY))
            p.addLine(to: CGPoint(x: x0 + step, y: rect.minY + toothDepth))
        }
        // Right side
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - toothDepth))
        // Bottom edge (right to left)
        for i in 0..<teeth {
            let x0 = rect.maxX - CGFloat(i) * step
            p.addLine(to: CGPoint(x: x0 - step / 2, y: rect.maxY))
            p.addLine(to: CGPoint(x: x0 - step, y: rect.maxY - toothDepth))
        }
        p.closeSubpath()
        return p
    }
}

/// The pack face. `tilt` (-1...1) slides the foil light across it.
struct PackArt: View {
    let name: String
    let tier: String
    var audience: PackAudience = .him
    let price: Cents
    var tilt: CGSize = .zero
    /// Show the dashed tear guide under the top seal.
    var showTearGuide = false
    /// Fraction of the height where the tear line sits.
    static let tearLine: CGFloat = 0.13

    var body: some View {
        let t = PackTheme.forTier(tier, audience: audience)
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            ZStack {
                // Body
                PackShape(toothDepth: w * 0.022)
                    .fill(LinearGradient(colors: [t.base, t.baseDeep], startPoint: .top, endPoint: .bottom))

                // Security pattern
                GuillocheRosette(loops: 11, layers: 9, inner: 0.30, amplitude: 0.16)
                    .stroke(t.foil.opacity(0.22), lineWidth: 0.6)
                    .frame(width: w * 1.05, height: w * 1.05)
                    .position(x: w / 2, y: h * 0.47)
                GuillocheWaves(lines: 18, waves: 2.5)
                    .stroke(t.foil.opacity(0.10), lineWidth: 0.5)
                    .frame(width: w, height: h * 0.2)
                    .position(x: w / 2, y: h * 0.86)

                // Seals: fine horizontal ridges
                ForEach([0, 1], id: \.self) { edge in
                    VStack(spacing: w * 0.012) {
                        ForEach(0..<4, id: \.self) { _ in Rectangle().fill(t.foil.opacity(0.28)).frame(height: 0.6) }
                    }
                    .frame(width: w * 0.92)
                    .position(x: w / 2, y: edge == 0 ? h * 0.055 : h * 0.945)
                }

                // Typography
                VStack(spacing: 0) {
                    Text(tier.uppercased())
                        .font(.system(size: w * 0.045, weight: .semibold))
                        .tracking(w * 0.012)
                        .foregroundStyle(t.foil)
                        .padding(.top, h * 0.18)
                    Spacer(minLength: 0)
                    FoilSeal(numeral: t.numeral, foil: t.foil, foilLight: t.foilLight, tilt: tilt)
                        .frame(width: w * 0.44, height: w * 0.44)
                    Spacer(minLength: 0)
                    Text(name)
                        .font(.system(size: w * 0.105, weight: .regular, design: .serif))
                        .foregroundStyle(t.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                        .padding(.horizontal, w * 0.08)
                    Text(price.formattedCompact)
                        .font(.system(size: w * 0.055, weight: .medium).monospacedDigit())
                        .foregroundStyle(t.foil)
                        .padding(.top, h * 0.012)
                        .padding(.bottom, h * 0.12)
                }
                .frame(width: w, height: h)

                if showTearGuide {
                    TearGuide(color: t.foilLight)
                        .frame(width: w * 0.9, height: 1)
                        .position(x: w / 2, y: h * PackArt.tearLine)
                }

                // Foil light
                PackShape(toothDepth: w * 0.022)
                    .fill(LinearGradient(stops: [
                        .init(color: t.foilLight.opacity(0), location: max(0, 0.20 + tilt.width * 0.35)),
                        .init(color: t.foilLight.opacity(0.22), location: min(1, 0.38 + tilt.width * 0.35)),
                        .init(color: t.foilLight.opacity(0), location: min(1, 0.56 + tilt.width * 0.35)),
                    ], startPoint: UnitPoint(x: 0, y: 0.1 + tilt.height * 0.2), endPoint: UnitPoint(x: 1, y: 0.9 - tilt.height * 0.2)))
                    .blendMode(.plusLighter)
                    .allowsHitTesting(false)

                // Edge
                PackShape(toothDepth: w * 0.022)
                    .stroke(t.foil.opacity(0.35), lineWidth: 0.75)
            }
        }
        .aspectRatio(0.66, contentMode: .fit)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name) pack, \(tier), \(price.formatted)")
    }
}

/// Dashed perforation with a small notch marker at the start.
struct TearGuide: View {
    let color: Color
    var body: some View {
        GeometryReader { geo in
            Path { p in
                p.move(to: .zero)
                p.addLine(to: CGPoint(x: geo.size.width, y: 0))
            }
            .stroke(color.opacity(0.55), style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
        }
    }
}

#Preview {
    HStack {
        PackArt(name: "Daily Wear", tier: "Starter", price: Cents(2500)).frame(width: 120)
        PackArt(name: "Designer Edit", tier: "Core", price: Cents(10000)).frame(width: 120)
        PackArt(name: "Niche Reserve", tier: "Elite", price: Cents(50000), showTearGuide: true).frame(width: 120)
    }
    .padding()
}
