import SwiftUI

/// How to draw one fragrance. Derived from the item's facts, so the same line
/// (brand + name) always gets the same bottle, the way a house keeps its flacon
/// across sizes. Silhouettes are plain geometric archetypes, not any house's design.
struct BottleSpec: Hashable, Sendable {
    enum Silhouette: CaseIterable, Sendable { case tower, block, flask, orb, faceted, travel }
    enum Cap: CaseIterable, Sendable { case metal, gold, resin, wood, stone }

    var silhouette: Silhouette
    var cap: Cap
    /// Juice color, from the scent family.
    var juice: Color
    /// Dark smoked glass instead of clear.
    var smoked: Bool
    /// 0...1 of the usable inner height. Sealed bottles sit just under the shoulder.
    var fill: Double

    static func juice(forFamily family: String?) -> Color {
        switch family?.lowercased() ?? "" {
        case "fresh": Color(hex: 0xCFE4EE)
        case "citrus": Color(hex: 0xF1E08F)
        case "aquatic": Color(hex: 0x6FB7E0)
        case "aromatic": Color(hex: 0xC9CF8E)
        case "woody": Color(hex: 0xC48E52)
        case "amber": Color(hex: 0xD8742A)
        case "leather": Color(hex: 0x7A4326)
        case "gourmand": Color(hex: 0xB9682C)
        case "floral": Color(hex: 0xEDB9C8)
        default: Color(hex: 0xD9C08A)
        }
    }

    /// Stable 64-bit FNV-1a, so art never changes between launches or devices.
    static func hash(_ s: String) -> UInt64 {
        var h: UInt64 = 0xcbf29ce484222325
        for b in s.utf8 { h = (h ^ UInt64(b)) &* 0x100000001b3 }
        return h
    }
}

extension ItemCard {
    func fact(_ label: String) -> String? {
        facts.first { $0.label.caseInsensitiveCompare(label) == .orderedSame }?.value
    }

    var brand: String? { fact("Brand") }
    var fragranceName: String? { fact("Fragrance") }
    var concentration: String? { fact("Concentration") }
    var sizeLabel: String? { fact("Size") }
    var sizeMl: Int? { sizeLabel.flatMap { Int($0.split(separator: " ").first ?? "") } }
    var condition: String? { fact("Condition") }
    var family: String? { fact("Family") }

    /// "Partial, 80% full" -> 0.8; everything else is a full bottle.
    var fillFraction: Double {
        guard let c = condition, c.lowercased().hasPrefix("partial"),
              let pct = c.split(whereSeparator: { !$0.isNumber }).first.flatMap({ Double($0) }) else { return 1 }
        return min(max(pct / 100, 0.05), 1)
    }

    /// The one badge worth showing on the art: rarity of the bottle itself, then condition.
    var highlightBadge: String? {
        if badges.contains("Discontinued") { return badges.first { $0.hasSuffix(" batch") } ?? "Discontinued" }
        if let c = condition, c != "Sealed" { return c.split(separator: ",").first.map(String.init) }
        return nil
    }

    var bottle: BottleSpec {
        let h = BottleSpec.hash("\(brand ?? title)|\(fragranceName ?? "")")
        let shapes: [BottleSpec.Silhouette] = [.tower, .block, .flask, .orb, .faceted]
        let caps = BottleSpec.Cap.allCases
        let family = family?.lowercased()
        return BottleSpec(
            silhouette: (sizeMl ?? 100) <= 15 ? .travel : shapes[Int(h % UInt64(shapes.count))],
            cap: caps[Int((h >> 8) % UInt64(caps.count))],
            juice: BottleSpec.juice(forFamily: family),
            smoked: family == "leather" || (h >> 16) % 7 == 0,
            fill: fillFraction
        )
    }
}

// MARK: - Geometry

/// Proportions for each silhouette, as fractions of the art frame.
private struct BottleGeometry {
    var bodyW: CGFloat
    var bodyH: CGFloat
    var capW: CGFloat
    var capH: CGFloat
    /// Corner radius as a fraction of body width.
    var corner: CGFloat
    /// Wall and base thickness as fractions of body width / height.
    var wall: CGFloat = 0.07
    var base: CGFloat = 0.14

    static func of(_ s: BottleSpec.Silhouette) -> BottleGeometry {
        switch s {
        case .tower: BottleGeometry(bodyW: 0.60, bodyH: 0.64, capW: 0.34, capH: 0.27, corner: 0.05)
        case .block: BottleGeometry(bodyW: 0.86, bodyH: 0.56, capW: 0.42, capH: 0.30, corner: 0.08, base: 0.18)
        case .flask: BottleGeometry(bodyW: 0.80, bodyH: 0.62, capW: 0.28, capH: 0.27, corner: 0.30)
        case .orb: BottleGeometry(bodyW: 0.86, bodyH: 0.66, capW: 0.30, capH: 0.23, corner: 0.5, base: 0.12)
        case .faceted: BottleGeometry(bodyW: 0.74, bodyH: 0.62, capW: 0.36, capH: 0.27, corner: 0.18)
        case .travel: BottleGeometry(bodyW: 0.30, bodyH: 0.66, capW: 0.30, capH: 0.25, corner: 0.22, wall: 0.10, base: 0.06)
        }
    }
}

/// The glass body outline for a silhouette, filling its rect.
private struct BodyShape: Shape {
    let silhouette: BottleSpec.Silhouette
    var corner: CGFloat

    func path(in r: CGRect) -> Path {
        switch silhouette {
        case .orb:
            return Path(roundedRect: r, cornerSize: CGSize(width: r.width * 0.5, height: r.height * 0.42), style: .continuous)
        case .faceted:
            // Chamfered corners: an octagon with a heavier cut at the shoulders.
            let c = r.width * corner
            var p = Path()
            p.move(to: CGPoint(x: r.minX + c, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX - c, y: r.minY))
            p.addLine(to: CGPoint(x: r.maxX, y: r.minY + c))
            p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - c * 0.6))
            p.addLine(to: CGPoint(x: r.maxX - c * 0.6, y: r.maxY))
            p.addLine(to: CGPoint(x: r.minX + c * 0.6, y: r.maxY))
            p.addLine(to: CGPoint(x: r.minX, y: r.maxY - c * 0.6))
            p.addLine(to: CGPoint(x: r.minX, y: r.minY + c))
            p.closeSubpath()
            return p
        case .flask:
            // Rounded shoulders, squarer base.
            return Path(roundedRect: r, cornerRadii: RectangleCornerRadii(
                topLeading: r.width * corner, bottomLeading: r.width * 0.07,
                bottomTrailing: r.width * 0.07, topTrailing: r.width * corner
            ), style: .continuous)
        default:
            return Path(roundedRect: r, cornerRadius: r.width * corner, style: .continuous)
        }
    }
}

// MARK: - Bottle

/// An original, procedural perfume bottle: thick glass base, juice that stays
/// level as the phone tilts, a collar and a cap in one of five materials.
struct BottleArt: View {
    let spec: BottleSpec
    /// -1...1 device tilt; moves highlights and tips the liquid.
    var tilt: CGSize = .zero
    /// Extra liquid lean, -1...1, on top of tilt (the swing after a flip).
    var slosh: CGFloat = 0

    static let aspect: CGFloat = 0.72

    var body: some View {
        GeometryReader { geo in
            let W = geo.size.width
            let H = geo.size.height
            let g = BottleGeometry.of(spec.silhouette)
            let detailed = W > 70
            let bodyRect = CGRect(x: (W - W * g.bodyW) / 2, y: H * (1 - g.bodyH), width: W * g.bodyW, height: H * g.bodyH)
            let collarH = max(H * 0.035, 1.5)
            let capRect = CGRect(x: (W - W * g.capW) / 2, y: bodyRect.minY - collarH - H * g.capH, width: W * g.capW, height: H * g.capH)
            let collarRect = CGRect(x: (W - W * g.capW * 0.78) / 2, y: bodyRect.minY - collarH, width: W * g.capW * 0.78, height: collarH + 1)
            let shape = BodyShape(silhouette: spec.silhouette, corner: g.corner)

            ZStack(alignment: .topLeading) {
                // Cap and collar
                CapView(cap: spec.cap, silhouette: spec.silhouette, tilt: tilt, detailed: detailed)
                    .frame(width: capRect.width, height: capRect.height)
                    .offset(x: capRect.minX, y: capRect.minY)
                Rectangle()
                    .fill(CapMaterial.metal.gradient(tilt: tilt))
                    .frame(width: collarRect.width, height: collarRect.height)
                    .offset(x: collarRect.minX, y: collarRect.minY)

                // Glass body
                GlassBody(spec: spec, geometry: g, shape: shape, tilt: tilt, slosh: slosh, detailed: detailed)
                    .frame(width: bodyRect.width, height: bodyRect.height)
                    .offset(x: bodyRect.minX, y: bodyRect.minY)
            }
            .frame(width: W, height: H, alignment: .topLeading)
        }
        .aspectRatio(Self.aspect, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

private struct GlassBody: View {
    let spec: BottleSpec
    let geometry: BottleGeometry
    let shape: BodyShape
    let tilt: CGSize
    let slosh: CGFloat
    let detailed: Bool

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            let wall = w * geometry.wall
            let baseH = h * geometry.base
            let inner = CGRect(x: wall, y: wall * 1.4, width: w - wall * 2, height: h - wall * 1.4 - baseH)
            let innerShape = BodyShape(silhouette: spec.silhouette, corner: geometry.corner * 0.92)
            // Liquid stays level with gravity, so it tips against the device's tilt.
            let lean = (-tilt.width * 0.16 + slosh * 0.22) * inner.width
            let surfaceY = inner.maxY - inner.height * 0.86 * spec.fill

            ZStack {
                // Glass
                shape.fill(spec.smoked
                    ? AnyShapeStyle(LinearGradient(colors: [Color(hex: 0x2A2A2F, opacity: 0.94), Color(hex: 0x0D0D10, opacity: 0.97)], startPoint: .top, endPoint: .bottom))
                    : AnyShapeStyle(LinearGradient(colors: [Color.white.opacity(0.13), Color.white.opacity(0.05)], startPoint: .top, endPoint: .bottom)))

                // Juice, clipped to the cavity
                ZStack {
                    LiquidShape(surfaceY: surfaceY, lean: lean)
                        .fill(LinearGradient(
                            colors: [spec.juice.opacity(spec.smoked ? 0.55 : 0.92), spec.juice.mix(with: .black, by: 0.35).opacity(spec.smoked ? 0.6 : 0.95)],
                            startPoint: .top, endPoint: .bottom))
                    // Light pooling low in the juice
                    Ellipse()
                        .fill(RadialGradient(colors: [spec.juice.mix(with: .white, by: 0.5).opacity(0.55), .clear], center: .center, startRadius: 0, endRadius: inner.width * 0.45))
                        .frame(width: inner.width * 0.9, height: inner.height * 0.35)
                        .position(x: inner.midX + tilt.width * inner.width * 0.12, y: inner.maxY - inner.height * 0.12)
                        .blendMode(.plusLighter)
                    if detailed {
                        // Meniscus
                        MeniscusShape(surfaceY: surfaceY, lean: lean, inset: inner.minX)
                            .stroke(Color.white.opacity(0.45), lineWidth: max(w / 180, 0.6))
                    }
                }
                .mask { innerShape.path(in: inner) }

                // Heavy glass base: brighter top edge where light refracts
                Rectangle()
                    .fill(LinearGradient(colors: [Color.white.opacity(0.22), Color.white.opacity(0.06)], startPoint: .top, endPoint: .bottom))
                    .frame(height: baseH)
                    .frame(maxHeight: .infinity, alignment: .bottom)
                    .mask { shape }
                Rectangle()
                    .fill(Color.white.opacity(0.35))
                    .frame(width: inner.width * 0.92, height: max(h / 220, 0.6))
                    .position(x: w / 2, y: h - baseH)

                // Plaque
                if detailed && spec.silhouette != .travel {
                    RoundedRectangle(cornerRadius: w * 0.02, style: .continuous)
                        .fill(spec.smoked ? Color.white.opacity(0.10) : Color.white.opacity(0.16))
                        .overlay {
                            RoundedRectangle(cornerRadius: w * 0.02, style: .continuous)
                                .strokeBorder(Color.white.opacity(0.32), lineWidth: max(w / 260, 0.5))
                        }
                        .overlay {
                            VStack(spacing: h * 0.018) {
                                Capsule().fill(Color.white.opacity(0.55)).frame(width: w * 0.22, height: max(h / 160, 0.8))
                                Capsule().fill(Color.white.opacity(0.3)).frame(width: w * 0.14, height: max(h / 220, 0.6))
                            }
                        }
                        .frame(width: w * 0.46, height: h * 0.15)
                        .position(x: w / 2, y: h * 0.47)
                }

                // Highlights: a long streak that slides with tilt, and a rim light
                Rectangle()
                    .fill(LinearGradient(colors: [Color.white.opacity(0.0), Color.white.opacity(0.55), Color.white.opacity(0.05)], startPoint: .top, endPoint: .bottom))
                    .frame(width: w * 0.07, height: h * 0.8)
                    .position(x: w * (0.2 + tilt.width * 0.1), y: h * 0.45)
                    .blendMode(.plusLighter)
                    .mask { shape }
                Rectangle()
                    .fill(Color.white.opacity(0.18))
                    .frame(width: w * 0.025, height: h * 0.6)
                    .position(x: w * (0.32 + tilt.width * 0.1), y: h * 0.42)
                    .blendMode(.plusLighter)
                    .mask { shape }

                shape.stroke(LinearGradient(
                    stops: [
                        .init(color: Color.white.opacity(0.55), location: 0),
                        .init(color: Color.white.opacity(0.12), location: 0.45 + tilt.width * 0.2),
                        .init(color: Color.white.opacity(0.4), location: 1),
                    ], startPoint: .leading, endPoint: .trailing), lineWidth: max(w / 110, 0.75))
            }
        }
    }
}

/// Liquid volume: everything below a surface line that can lean left or right.
private struct LiquidShape: Shape {
    var surfaceY: CGFloat
    var lean: CGFloat

    var animatableData: AnimatablePair<CGFloat, CGFloat> {
        get { AnimatablePair(surfaceY, lean) }
        set { surfaceY = newValue.first; lean = newValue.second }
    }

    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.minX - 2, y: surfaceY - lean))
        p.addLine(to: CGPoint(x: r.maxX + 2, y: surfaceY + lean))
        p.addLine(to: CGPoint(x: r.maxX + 2, y: r.maxY + 2))
        p.addLine(to: CGPoint(x: r.minX - 2, y: r.maxY + 2))
        p.closeSubpath()
        return p
    }
}

private struct MeniscusShape: Shape {
    var surfaceY: CGFloat
    var lean: CGFloat
    var inset: CGFloat

    var animatableData: AnimatablePair<CGFloat, CGFloat> {
        get { AnimatablePair(surfaceY, lean) }
        set { surfaceY = newValue.first; lean = newValue.second }
    }

    func path(in r: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: r.minX, y: surfaceY - lean))
        p.addLine(to: CGPoint(x: r.maxX, y: surfaceY + lean))
        return p
    }
}

// MARK: - Cap

private enum CapMaterial {
    case metal, gold, resin, wood, stone

    init(_ cap: BottleSpec.Cap) {
        switch cap {
        case .metal: self = .metal
        case .gold: self = .gold
        case .resin: self = .resin
        case .wood: self = .wood
        case .stone: self = .stone
        }
    }

    /// Light, mid, dark, rim: shaded across the width like a turned cylinder.
    var tones: [Color] {
        switch self {
        case .metal: [Color(hex: 0xF4F5F7), Color(hex: 0xA9AEB6), Color(hex: 0x50555D), Color(hex: 0xC9CDD3)]
        case .gold: [Color(hex: 0xFBE6AE), Color(hex: 0xD3AE5E), Color(hex: 0x6E5018), Color(hex: 0xE7C77E)]
        case .resin: [Color(hex: 0x4A4A50), Color(hex: 0x141416), Color(hex: 0x020203), Color(hex: 0x2E2E33)]
        case .wood: [Color(hex: 0xB58459), Color(hex: 0x7A4E2C), Color(hex: 0x3E2513), Color(hex: 0x946640)]
        case .stone: [Color(hex: 0xFFFFFF), Color(hex: 0xE8E3D9), Color(hex: 0xA79F90), Color(hex: 0xF2EEE6)]
        }
    }

    func gradient(tilt: CGSize) -> LinearGradient {
        let t = tones
        let shift = tilt.width * 0.15
        return LinearGradient(stops: [
            .init(color: t[3], location: 0),
            .init(color: t[0], location: max(0.05, min(0.5, 0.22 + shift))),
            .init(color: t[1], location: max(0.3, min(0.8, 0.5 + shift))),
            .init(color: t[2], location: 1),
        ], startPoint: .leading, endPoint: .trailing)
    }
}

private struct CapView: View {
    let cap: BottleSpec.Cap
    let silhouette: BottleSpec.Silhouette
    let tilt: CGSize
    let detailed: Bool

    var body: some View {
        let m = CapMaterial(cap)
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            ZStack {
                capShape(w: w, h: h).fill(m.gradient(tilt: tilt))
                if detailed {
                    // Top face catches the light
                    capShape(w: w, h: h)
                        .fill(LinearGradient(colors: [Color.white.opacity(0.35), .clear], startPoint: .top, endPoint: UnitPoint(x: 0.5, y: 0.25)))
                        .blendMode(.plusLighter)
                    capShape(w: w, h: h).stroke(Color.white.opacity(0.18), lineWidth: max(w / 120, 0.5))
                }
            }
        }
    }

    private func capShape(w: CGFloat, h: CGFloat) -> Path {
        let r = CGRect(x: 0, y: 0, width: w, height: h)
        switch silhouette {
        case .orb:
            // A ball cap seated on a short stem.
            var p = Path()
            let d = min(w, h * 0.86)
            p.addEllipse(in: CGRect(x: (w - d) / 2, y: 0, width: d, height: d))
            p.addRect(CGRect(x: w * 0.3, y: d * 0.7, width: w * 0.4, height: h - d * 0.7))
            return p
        case .travel:
            return Path(roundedRect: r, cornerRadii: RectangleCornerRadii(topLeading: w * 0.35, bottomLeading: 1, bottomTrailing: 1, topTrailing: w * 0.35), style: .continuous)
        case .faceted:
            let c = w * 0.18
            var p = Path()
            p.move(to: CGPoint(x: c, y: 0))
            p.addLine(to: CGPoint(x: w - c, y: 0))
            p.addLine(to: CGPoint(x: w, y: c))
            p.addLine(to: CGPoint(x: w, y: h))
            p.addLine(to: CGPoint(x: 0, y: h))
            p.addLine(to: CGPoint(x: 0, y: c))
            p.closeSubpath()
            return p
        case .block:
            return Path(roundedRect: r, cornerSize: CGSize(width: w * 0.12, height: w * 0.06), style: .continuous)
        default:
            return Path(roundedRect: r, cornerRadius: w * 0.04, style: .continuous)
        }
    }
}

// MARK: - Thumbnail

/// Small product tile for lists and odds: a bottle on a dark plate, the same in
/// light and dark mode (like a product photo).
struct BottleThumb: View {
    let item: ItemCard
    var corner: CGFloat = 8

    var body: some View {
        ZStack {
            Color(hex: 0x16161A)
            RadialGradient(colors: [item.bottle.juice.opacity(0.22), .clear], center: UnitPoint(x: 0.5, y: 0.6), startRadius: 0, endRadius: 40)
            BottleArt(spec: item.bottle).padding(.vertical, 5)
        }
        .aspectRatio(1, contentMode: .fit)
        .clipShape(.rect(cornerRadius: corner, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: corner, style: .continuous).strokeBorder(Color.white.opacity(0.08)) }
        .accessibilityHidden(true)
    }
}

#Preview {
    let specs: [BottleSpec] = BottleSpec.Silhouette.allCases.enumerated().map { i, s in
        BottleSpec(silhouette: s, cap: BottleSpec.Cap.allCases[i % 5], juice: BottleSpec.juice(forFamily: ["amber", "aquatic", "woody", "citrus", "leather", "floral"][i]), smoked: i == 4, fill: i == 2 ? 0.5 : 1)
    }
    return ScrollView(.horizontal) {
        HStack(alignment: .bottom, spacing: 20) {
            ForEach(Array(specs.enumerated()), id: \.offset) { _, s in BottleArt(spec: s).frame(width: 140) }
        }
        .padding(30)
    }
    .background(Color(hex: 0x111114))
}
