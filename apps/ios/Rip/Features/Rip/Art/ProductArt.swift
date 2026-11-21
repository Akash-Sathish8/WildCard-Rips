import SwiftUI

/// Procedural product art: how an item with no photo yet is drawn, by art kind (watch, bag,
/// lipstick, compact, sneaker, ring). A category picks its kind in its manifest; items steer it
/// with art hints (seed, tint, accent, variant). Port of apps/web/src/art/products/
/// (productSpec.ts + ProductArt.tsx): the same seed draws the same piece on both. Change both.
struct ProductSpec: Hashable, Sendable {
    enum Kind: String, CaseIterable, Sendable { case watch, bag, lipstick, compact, sneaker, ring }

    let kind: Kind
    let variant: String
    let tint: UInt32
    /// Metal: light, mid, dark.
    let metal: [UInt32]
    /// 0...1 values for small seeded choices.
    let r: [Double]

    static let tints: [String: UInt32] = [
        "black": 0x1D1D20, "white": 0xF1EEE8, "cream": 0xEADFC8, "tan": 0xC08A55, "camel": 0xB5844C,
        "brown": 0x6E4428, "cognac": 0x9A4F22, "burgundy": 0x6D1A2A, "red": 0xB3202C, "coral": 0xE5685A,
        "pink": 0xE58FA8, "nude": 0xC99A86, "mauve": 0x9C6B7D, "plum": 0x5A2346, "navy": 0x1C2A4A,
        "blue": 0x2F5FB3, "teal": 0x1F7A78, "green": 0x2F6B46, "olive": 0x6B6A3A, "grey": 0x8C8C92,
        "silver": 0xC9CCD2, "gold": 0xD4AF5A, "champagne": 0xE8D3A6,
    ]
    static let metals: [String: [UInt32]] = [
        "gold": [0xFBE7A6, 0xD4AF5A, 0x8A6A22], "silver": [0xF4F6F8, 0xBFC4CC, 0x6D737C],
        "rose": [0xF8D6C8, 0xD7967E, 0x8E5544], "black": [0x6A6A70, 0x2A2A2E, 0x0E0E10],
        "gunmetal": [0xA4A8AE, 0x5C6066, 0x2A2D31],
    ]
    static let variants: [Kind: [String]] = [
        .watch: ["round", "square", "tonneau"], .bag: ["tote", "satchel", "clutch", "bucket"],
        .lipstick: ["classic", "slim"], .compact: ["round", "square"], .sneaker: ["low", "high"],
        .ring: ["solitaire", "band", "halo"],
    ]
    static let defaultTints: [Kind: [String]] = [
        .watch: ["black", "navy", "white", "green", "champagne", "blue"],
        .bag: ["black", "tan", "cognac", "burgundy", "cream", "olive", "navy"],
        .lipstick: ["red", "nude", "mauve", "coral", "plum", "pink", "burgundy"],
        .compact: ["nude", "pink", "cream", "coral", "mauve"],
        .sneaker: ["white", "black", "navy", "red", "grey", "cream"],
        .ring: ["white", "blue", "red", "green", "pink"],
    ]
    static let defaultMetals: [Kind: [String]] = [
        .watch: ["silver", "gold", "rose", "gunmetal"], .bag: ["gold", "silver", "gold"],
        .lipstick: ["gold", "black", "silver", "rose"], .compact: ["gold", "silver", "rose", "black"],
        .sneaker: ["silver", "black"], .ring: ["gold", "silver", "rose"],
    ]

    static func parseTint(_ v: String?) -> UInt32? {
        guard let v else { return nil }
        if let named = tints[v.lowercased()] { return named }
        let hex = v.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "#", with: "")
        guard hex.count == 6 else { return nil }
        return UInt32(hex, radix: 16)
    }

    init(item: ItemCard, kind: Kind) {
        let d = item.display
        let hints = d.art.hints
        let h = BottleSpec.hash(hints["seed"]?.string ?? "\(d.brand ?? item.title)|\(d.name)")
        func pick<T>(_ list: [T], _ shift: UInt64) -> T { list[Int((h >> shift) % UInt64(list.count))] }
        let variants = Self.variants[kind]!
        self.kind = kind
        if let v = hints["variant"]?.string, variants.contains(v) { variant = v } else { variant = pick(variants, 0) }
        tint = Self.parseTint(hints["tint"]?.string) ?? Self.tints[pick(Self.defaultTints[kind]!, 8)]!
        metal = Self.metals[hints["accent"]?.string?.lowercased() ?? ""] ?? Self.metals[pick(Self.defaultMetals[kind]!, 16)]!
        func unit(_ shift: UInt64) -> Double { Double((h >> shift) & 0xFFFF) / 0xFFFF }
        r = [unit(24), unit(40), unit(48)]
    }

    /// The colour the item lights its stage with.
    var stageColor: Color { Color(hex: tint) }
}

extension ItemCard {
    /// The product kind its art draws as, if it's one of the procedural ones.
    var productKind: ProductSpec.Kind? { ProductSpec.Kind(rawValue: display.art.kind) }

    /// The colour an item lights its stage with: a bottle's juice, a product's tint, else a warm neutral.
    var stageTint: Color {
        if isBottle { return bottle.juice }
        if let kind = productKind { return ProductSpec(item: self, kind: kind).stageColor }
        return Color(hex: 0xD9C08A)
    }
}

/// A product drawn in a 72×100 box (the bottle's aspect), standing on the bottom edge.
struct ProductArt: View {
    let spec: ProductSpec

    init(item: ItemCard, kind: ProductSpec.Kind) { spec = ProductSpec(item: item, kind: kind) }

    var body: some View {
        Canvas { ctx, size in
            let k = min(size.width / 72, size.height / 100)
            ctx.translateBy(x: (size.width - 72 * k) / 2, y: size.height - 100 * k)
            ctx.scaleBy(x: k, y: k)
            ProductPainter(s: spec, ctx: ctx).draw()
        }
        .accessibilityHidden(true)
    }
}

private func shade(_ n: UInt32, _ t: Double) -> Color {
    func ch(_ c: UInt32) -> Double {
        let v = Double(c)
        return (t >= 0 ? v + (255 - v) * t : v * (1 + t)) / 255
    }
    return Color(red: ch((n >> 16) & 255), green: ch((n >> 8) & 255), blue: ch(n & 255))
}

private struct ProductPainter {
    let s: ProductSpec
    var ctx: GraphicsContext

    // MARK: Inks (the web's <defs>)

    func body(_ rect: CGRect) -> GraphicsContext.Shading {
        .linearGradient(Gradient(stops: [.init(color: shade(s.tint, 0.22), location: 0), .init(color: Color(hex: s.tint), location: 0.45),
                                         .init(color: shade(s.tint, -0.45), location: 1)]),
                        startPoint: CGPoint(x: rect.minX, y: rect.minY), endPoint: CGPoint(x: rect.maxX, y: rect.minY + rect.height * 0.25))
    }
    func bodyV(_ rect: CGRect) -> GraphicsContext.Shading {
        .linearGradient(Gradient(colors: [shade(s.tint, 0.18), shade(s.tint, -0.35)]), startPoint: CGPoint(x: rect.midX, y: rect.minY), endPoint: CGPoint(x: rect.midX, y: rect.maxY))
    }
    func metal(_ rect: CGRect) -> GraphicsContext.Shading {
        let (l, m, d) = (Color(hex: s.metal[0]), Color(hex: s.metal[1]), Color(hex: s.metal[2]))
        return .linearGradient(Gradient(stops: [.init(color: d, location: 0), .init(color: l, location: 0.3), .init(color: m, location: 0.55),
                                                .init(color: l, location: 0.8), .init(color: d, location: 1)]),
                               startPoint: CGPoint(x: rect.minX, y: rect.midY), endPoint: CGPoint(x: rect.maxX, y: rect.midY))
    }
    func gloss(_ rect: CGRect) -> GraphicsContext.Shading {
        .linearGradient(Gradient(stops: [.init(color: .white.opacity(0.38), location: 0), .init(color: .white.opacity(0), location: 0.45)]),
                        startPoint: CGPoint(x: rect.minX, y: rect.minY), endPoint: CGPoint(x: rect.maxX, y: rect.maxY))
    }

    func fill(_ p: Path, _ shading: (CGRect) -> GraphicsContext.Shading) { ctx.fill(p, with: shading(p.boundingRect)) }
    func fill(_ p: Path, _ color: Color) { ctx.fill(p, with: .color(color)) }
    func stroke(_ p: Path, _ color: Color, _ w: CGFloat, dash: [CGFloat] = [], cap: CGLineCap = .butt) {
        ctx.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: w, lineCap: cap, dash: dash))
    }
    func strokeMetal(_ p: Path, _ w: CGFloat) {
        ctx.stroke(p, with: metal(p.boundingRect.insetBy(dx: -w, dy: -w)), style: StrokeStyle(lineWidth: w, lineCap: .round))
    }

    func floor(_ w: CGFloat) {
        ctx.fill(Path(ellipseIn: CGRect(x: 36 - w / 2, y: 95.8, width: w, height: 4.4)),
                 with: .radialGradient(Gradient(colors: [.black.opacity(0.35), .clear]), center: CGPoint(x: 36, y: 98), startRadius: 0, endRadius: w / 2))
    }

    func draw() {
        switch s.kind {
        case .watch: watch()
        case .bag: bag()
        case .lipstick: lipstick()
        case .compact: compact()
        case .sneaker: sneaker()
        case .ring: ring()
        }
    }

    // MARK: Watch

    func watch() {
        let metalStrap = s.r[0] > 0.55
        let (cx, cy): (CGFloat, CGFloat) = (36, 54)
        floor(30)
        let strapTop = Path(roundedRect: CGRect(x: cx - 10, y: 2, width: 20, height: 34), cornerRadius: 3)
        let strapBottom = Path(roundedRect: CGRect(x: cx - 10, y: 72, width: 20, height: 25), cornerRadius: 3)
        for strap in [strapTop, strapBottom] {
            if metalStrap { fill(strap, metal) } else { fill(strap, Color(hex: s.r[1] > 0.5 ? 0x2A1A12 : 0x5A3620)) }
        }
        if metalStrap {
            for y: CGFloat in [10, 16, 22, 28, 80, 86, 92] {
                stroke(Path { $0.move(to: CGPoint(x: cx - 10, y: y)); $0.addLine(to: CGPoint(x: cx + 10, y: y)) }, .black.opacity(0.25), 0.6)
            }
        } else {
            for x in [cx - 7.5, cx + 7.5] {
                stroke(Path { $0.move(to: CGPoint(x: x, y: 4)); $0.addLine(to: CGPoint(x: x, y: 34)) }, .white.opacity(0.12), 0.5, dash: [1.2, 1.4])
            }
        }
        fill(Path(roundedRect: CGRect(x: cx + (s.variant == "round" ? 19 : 17.5), y: cy - 3, width: 4, height: 6), cornerRadius: 1.2), metal)
        let caseShape: Path
        let dial: Path
        switch s.variant {
        case "square":
            caseShape = Path(roundedRect: CGRect(x: cx - 18, y: cy - 18, width: 36, height: 36), cornerRadius: 6)
            dial = Path(roundedRect: CGRect(x: cx - 14, y: cy - 14, width: 28, height: 28), cornerRadius: 3.5)
        case "tonneau":
            caseShape = tonneau(cx, cy, 15, 21, 25)
            dial = tonneau(cx, cy, 11.5, 16.5, 20, top: 17)
        default:
            caseShape = Path(ellipseIn: CGRect(x: cx - 20, y: cy - 20, width: 40, height: 40))
            dial = Path(ellipseIn: CGRect(x: cx - 16, y: cy - 16, width: 32, height: 32))
        }
        fill(caseShape, metal)
        let b = dial.boundingRect
        ctx.fill(dial, with: .radialGradient(Gradient(colors: [shade(s.tint, 0.25), shade(s.tint, -0.4)]),
                                             center: CGPoint(x: b.minX + b.width * 0.38, y: b.minY + b.height * 0.32), startRadius: 0, endRadius: b.width * 0.8))
        let light = (s.tint & 0xFF) + ((s.tint >> 8) & 0xFF) + ((s.tint >> 16) & 0xFF) > 500
        let mark = light ? Color(hex: 0x2A2A2E) : Color(hex: 0xF3EFE6)
        for i in 0..<12 {
            let a = Double(i) * .pi / 6
            let r1: Double = i % 3 == 0 ? 11 : 12.5
            stroke(Path {
                $0.move(to: CGPoint(x: cx + sin(a) * r1, y: cy - cos(a) * r1))
                $0.addLine(to: CGPoint(x: cx + sin(a) * 14, y: cy - cos(a) * 14))
            }, mark.opacity(0.9), i % 3 == 0 ? 1.3 : 0.6, cap: .round)
        }
        // 10:10, the way every watch is shown.
        for (deg, len, w) in [(-60.0, 8.0, 1.6), (60.0, 12.0, 1.1)] {
            let a = deg * .pi / 180
            stroke(Path { $0.move(to: CGPoint(x: cx, y: cy)); $0.addLine(to: CGPoint(x: cx + sin(a) * len, y: cy - cos(a) * len)) }, mark, w, cap: .round)
        }
        fill(Path(ellipseIn: CGRect(x: cx - 1.3, y: cy - 1.3, width: 2.6, height: 2.6)), mark)
        var g = ctx
        g.translateBy(x: cx - 6, y: cy - 9)
        g.rotate(by: .degrees(-30))
        g.fill(Path(ellipseIn: CGRect(x: -9, y: -5, width: 18, height: 10)), with: .color(.white.opacity(0.1)))
    }

    func tonneau(_ cx: CGFloat, _ cy: CGFloat, _ hw: CGFloat, _ bulge: CGFloat, _ crown: CGFloat, top: CGFloat = 21) -> Path {
        Path { p in
            p.move(to: CGPoint(x: cx - hw, y: cy - top))
            p.addQuadCurve(to: CGPoint(x: cx + hw, y: cy - top), control: CGPoint(x: cx, y: cy - crown))
            p.addQuadCurve(to: CGPoint(x: cx + hw, y: cy + top), control: CGPoint(x: cx + bulge, y: cy))
            p.addQuadCurve(to: CGPoint(x: cx - hw, y: cy + top), control: CGPoint(x: cx, y: cy + crown))
            p.addQuadCurve(to: CGPoint(x: cx - hw, y: cy - top), control: CGPoint(x: cx - bulge, y: cy))
            p.closeSubpath()
        }
    }

    // MARK: Bag

    func bag() {
        switch s.variant {
        case "clutch":
            floor(64)
            let body = Path(roundedRect: CGRect(x: 5, y: 58, width: 62, height: 38), cornerRadius: 5)
            fill(body, self.body)
            fill(Path { p in
                p.move(to: CGPoint(x: 5, y: 63)); p.addQuadCurve(to: CGPoint(x: 10, y: 58), control: CGPoint(x: 5, y: 58))
                p.addLine(to: CGPoint(x: 62, y: 58)); p.addQuadCurve(to: CGPoint(x: 67, y: 63), control: CGPoint(x: 67, y: 58))
                p.addLine(to: CGPoint(x: 67, y: 74)); p.addLine(to: CGPoint(x: 36, y: 84)); p.addLine(to: CGPoint(x: 5, y: 74)); p.closeSubpath()
            }, bodyV)
            stroke(Path { $0.move(to: CGPoint(x: 8, y: 74)); $0.addLine(to: CGPoint(x: 36, y: 83)); $0.addLine(to: CGPoint(x: 64, y: 74)) }, .black.opacity(0.2), 0.8)
            fill(Path(roundedRect: CGRect(x: 31, y: 78, width: 10, height: 6), cornerRadius: 1.5), metal)
            fill(body, gloss)
        case "bucket":
            floor(50)
            stroke(Path { $0.move(to: CGPoint(x: 22, y: 34)); $0.addQuadCurve(to: CGPoint(x: 50, y: 34), control: CGPoint(x: 36, y: 4)) }, shade(s.tint, -0.3), 3.2, cap: .round)
            let body = Path { p in
                p.move(to: CGPoint(x: 12, y: 38)); p.addLine(to: CGPoint(x: 60, y: 38)); p.addLine(to: CGPoint(x: 56, y: 88))
                p.addQuadCurve(to: CGPoint(x: 46, y: 97), control: CGPoint(x: 55, y: 97)); p.addLine(to: CGPoint(x: 26, y: 97))
                p.addQuadCurve(to: CGPoint(x: 16, y: 88), control: CGPoint(x: 17, y: 97)); p.closeSubpath()
            }
            fill(body, self.body)
            let rim = Path(ellipseIn: CGRect(x: 12, y: 33.5, width: 48, height: 9))
            fill(rim, shade(s.tint, -0.5))
            stroke(rim, shade(s.tint, 0.15), 1)
            strokeMetal(Path { $0.move(to: CGPoint(x: 14, y: 44)); $0.addQuadCurve(to: CGPoint(x: 58, y: 44), control: CGPoint(x: 36, y: 50)) }, 1.4)
            for x: CGFloat in [20, 52] { fill(Path(ellipseIn: CGRect(x: x - 2, y: 32, width: 4, height: 4)), metal) }
            fill(body, gloss)
        case "satchel":
            floor(60)
            stroke(Path { p in
                p.move(to: CGPoint(x: 24, y: 42)); p.addLine(to: CGPoint(x: 24, y: 30)); p.addQuadCurve(to: CGPoint(x: 32, y: 22), control: CGPoint(x: 24, y: 22))
                p.addLine(to: CGPoint(x: 40, y: 22)); p.addQuadCurve(to: CGPoint(x: 48, y: 30), control: CGPoint(x: 48, y: 22)); p.addLine(to: CGPoint(x: 48, y: 42))
            }, shade(s.tint, -0.3), 3.4)
            let body = Path { p in
                p.move(to: CGPoint(x: 8, y: 46)); p.addQuadCurve(to: CGPoint(x: 14, y: 40), control: CGPoint(x: 8, y: 40)); p.addLine(to: CGPoint(x: 58, y: 40))
                p.addQuadCurve(to: CGPoint(x: 64, y: 46), control: CGPoint(x: 64, y: 40)); p.addLine(to: CGPoint(x: 66, y: 92))
                p.addQuadCurve(to: CGPoint(x: 61, y: 97), control: CGPoint(x: 66, y: 97)); p.addLine(to: CGPoint(x: 11, y: 97))
                p.addQuadCurve(to: CGPoint(x: 6, y: 92), control: CGPoint(x: 6, y: 97)); p.closeSubpath()
            }
            fill(body, self.body)
            fill(Path { p in
                p.move(to: CGPoint(x: 8, y: 46)); p.addQuadCurve(to: CGPoint(x: 14, y: 40), control: CGPoint(x: 8, y: 40)); p.addLine(to: CGPoint(x: 58, y: 40))
                p.addQuadCurve(to: CGPoint(x: 64, y: 46), control: CGPoint(x: 64, y: 40)); p.addLine(to: CGPoint(x: 64.6, y: 70))
                p.addQuadCurve(to: CGPoint(x: 7.4, y: 70), control: CGPoint(x: 36, y: 76)); p.closeSubpath()
            }, bodyV)
            stroke(Path { $0.move(to: CGPoint(x: 8.6, y: 69)); $0.addQuadCurve(to: CGPoint(x: 63.4, y: 69), control: CGPoint(x: 36, y: 75)) }, .black.opacity(0.22), 0.8)
            fill(Path(roundedRect: CGRect(x: 31, y: 66, width: 10, height: 9), cornerRadius: 2), metal)
            fill(Path(roundedRect: CGRect(x: 34, y: 68.5, width: 4, height: 4), cornerRadius: 1), shade(s.tint, -0.4))
            fill(body, gloss)
        default:
            // Tote: two strap handles over an open top.
            floor(60)
            stroke(Path { $0.move(to: CGPoint(x: 20, y: 40)); $0.addQuadCurve(to: CGPoint(x: 30, y: 8), control: CGPoint(x: 22, y: 8)); $0.addQuadCurve(to: CGPoint(x: 34, y: 40), control: CGPoint(x: 34, y: 8)) }, shade(s.tint, -0.25), 3)
            stroke(Path { $0.move(to: CGPoint(x: 38, y: 40)); $0.addQuadCurve(to: CGPoint(x: 42, y: 8), control: CGPoint(x: 38, y: 8)); $0.addQuadCurve(to: CGPoint(x: 52, y: 40), control: CGPoint(x: 50, y: 8)) }, shade(s.tint, -0.4), 3)
            let body = Path { p in
                p.move(to: CGPoint(x: 10, y: 38)); p.addLine(to: CGPoint(x: 62, y: 38)); p.addLine(to: CGPoint(x: 66, y: 97)); p.addLine(to: CGPoint(x: 6, y: 97)); p.closeSubpath()
            }
            fill(body, self.body)
            fill(Path { p in
                p.move(to: CGPoint(x: 10, y: 38)); p.addLine(to: CGPoint(x: 62, y: 38)); p.addLine(to: CGPoint(x: 62.4, y: 43)); p.addLine(to: CGPoint(x: 9.6, y: 43)); p.closeSubpath()
            }, shade(s.tint, -0.3))
            for x: CGFloat in [20, 34, 38, 52] { fill(Path(roundedRect: CGRect(x: x - 1.5, y: 39, width: 3, height: 6), cornerRadius: 0.8), metal) }
            fill(body, gloss)
        }
    }

    // MARK: Lipstick

    func lipstick() {
        let slim = s.variant == "slim"
        let w: CGFloat = slim ? 16 : 22
        let x = 36 - w / 2
        let bw = w - 5
        let bx = 36 - bw / 2
        floor(w + 14)
        fill(Path { p in
            p.move(to: CGPoint(x: bx, y: 46)); p.addLine(to: CGPoint(x: bx, y: slim ? 20 : 24))
            p.addQuadCurve(to: CGPoint(x: bx + bw * 0.35, y: slim ? 12 : 15), control: CGPoint(x: bx, y: slim ? 14 : 18))
            p.addLine(to: CGPoint(x: bx + bw, y: slim ? 22 : 26)); p.addLine(to: CGPoint(x: bx + bw, y: 46)); p.closeSubpath()
        }, body)
        stroke(Path { $0.move(to: CGPoint(x: bx + 1.5, y: 44)); $0.addLine(to: CGPoint(x: bx + 1.5, y: slim ? 22 : 26)) }, .white.opacity(0.35), 1.2, cap: .round)
        fill(Path(roundedRect: CGRect(x: x + 1.5, y: 44, width: w - 3, height: 14), cornerRadius: 1), metal)
        let tube = Path(roundedRect: CGRect(x: x, y: 56, width: w, height: 41), cornerRadius: 2)
        fill(tube, metal)
        fill(tube, Color(hex: s.tint).opacity(0.14))
        stroke(Path { $0.move(to: CGPoint(x: x, y: 58)); $0.addLine(to: CGPoint(x: x + w, y: 58)) }, .black.opacity(0.25), 0.6)
    }

    // MARK: Compact

    func compact() {
        let square = s.variant == "square"
        func shape(_ cy: CGFloat, _ r: CGFloat) -> Path {
            let rect = CGRect(x: 36 - r, y: cy - r * 0.62, width: r * 2, height: r * 1.24)
            return square ? Path(roundedRect: rect, cornerRadius: r * 0.22) : Path(ellipseIn: rect)
        }
        floor(60)
        fill(shape(40, 28), metal)
        fill(shape(40, 24.5), Color(hex: 0xCFD6DE))
        fill(shape(40, 24.5), gloss)
        fill(Path(roundedRect: CGRect(x: 31, y: 56, width: 10, height: 5), cornerRadius: 1.5), metal)
        fill(shape(78, 28), metal)
        fill(shape(77, 22), bodyV)
        fill(shape(76, 14), shade(s.tint, 0.12).opacity(0.6))
    }

    // MARK: Sneaker

    func sneaker() {
        let high = s.variant == "high"
        let top: CGFloat = high ? 52 : 66
        let stripe = s.r[0] > 0.5 ? shade(s.tint, s.tint > 0x888888 ? -0.6 : 0.7) : Color(hex: s.metal[1])
        floor(70)
        let upper = Path { p in
            p.move(to: CGPoint(x: 6, y: 88)); p.addLine(to: CGPoint(x: 7, y: top + 14))
            p.addQuadCurve(to: CGPoint(x: 15, y: top + 4), control: CGPoint(x: 8, y: top + 6))
            p.addLine(to: CGPoint(x: high ? 26 : 24, y: top))
            p.addQuadCurve(to: CGPoint(x: 32, y: top + 4), control: CGPoint(x: 30, y: top - 1))
            p.addLine(to: CGPoint(x: 38, y: top + 13))
            p.addQuadCurve(to: CGPoint(x: 60, y: top + 20), control: CGPoint(x: 50, y: top + 17))
            p.addQuadCurve(to: CGPoint(x: 68, y: 88), control: CGPoint(x: 68, y: top + 23)); p.closeSubpath()
        }
        fill(upper, body)
        fill(Path { p in
            p.move(to: CGPoint(x: 48, y: 88)); p.addQuadCurve(to: CGPoint(x: 60, y: top + 20), control: CGPoint(x: 50, y: top + 17))
            p.addQuadCurve(to: CGPoint(x: 68, y: 88), control: CGPoint(x: 68, y: top + 23)); p.closeSubpath()
        }, shade(s.tint, -0.12))
        fill(Path { p in
            p.move(to: CGPoint(x: 6, y: 88)); p.addLine(to: CGPoint(x: 7, y: top + 14))
            p.addQuadCurve(to: CGPoint(x: 13, y: top + 6), control: CGPoint(x: 8, y: top + 8)); p.addLine(to: CGPoint(x: 14, y: 88)); p.closeSubpath()
        }, shade(s.tint, -0.25))
        // A plain stripe (no maker's marks).
        stroke(Path { $0.move(to: CGPoint(x: 22, y: 86)); $0.addQuadCurve(to: CGPoint(x: 46, y: top + 16), control: CGPoint(x: 30, y: top + 18)) }, stripe, 3, cap: .round)
        for i in 0..<4 {
            let f = CGFloat(i)
            stroke(Path { $0.move(to: CGPoint(x: 30 + f * 4, y: top + 5 + f * 3)); $0.addLine(to: CGPoint(x: 34 + f * 4, y: top + 3 + f * 3)) }, .white.opacity(0.85), 1.2, cap: .round)
        }
        fill(Path { p in
            p.move(to: CGPoint(x: 4, y: 86)); p.addLine(to: CGPoint(x: 69, y: 86)); p.addQuadCurve(to: CGPoint(x: 71, y: 89), control: CGPoint(x: 71, y: 86))
            p.addLine(to: CGPoint(x: 70, y: 93)); p.addQuadCurve(to: CGPoint(x: 65, y: 96), control: CGPoint(x: 69, y: 96))
            p.addLine(to: CGPoint(x: 8, y: 96)); p.addQuadCurve(to: CGPoint(x: 4, y: 92), control: CGPoint(x: 4, y: 96)); p.closeSubpath()
        }, Color(hex: 0xF4F1EA))
        stroke(Path { $0.move(to: CGPoint(x: 4, y: 92)); $0.addLine(to: CGPoint(x: 71, y: 92)) }, .black.opacity(0.12), 0.8)
        fill(upper, gloss)
    }

    // MARK: Ring

    func ring() {
        let gem = s.variant != "band"
        floor(44)
        let band = Path(ellipseIn: CGRect(x: 15, y: 53, width: 42, height: 42))
        strokeMetal(band, s.variant == "band" ? 7 : 4.2)
        stroke(band, .black.opacity(0.12), 0.6)
        if gem {
            if s.variant == "halo" {
                fill(Path(ellipseIn: CGRect(x: 25, y: 35, width: 22, height: 22)), metal)
                for i in 0..<12 {
                    let a = Double(i) * .pi / 6
                    fill(Path(ellipseIn: CGRect(x: 36 + cos(a) * 9.4 - 1.3, y: 46 + sin(a) * 9.4 - 1.3, width: 2.6, height: 2.6)), .white.opacity(0.9))
                }
            }
            fill(Path { p in
                p.move(to: CGPoint(x: 28, y: 50)); p.addLine(to: CGPoint(x: 32, y: 55)); p.addLine(to: CGPoint(x: 40, y: 55)); p.addLine(to: CGPoint(x: 44, y: 50)); p.closeSubpath()
            }, metal)
            // A brilliant cut: crown and pavilion facets.
            fill(Path { p in
                p.move(to: CGPoint(x: 27, y: 44)); p.addLine(to: CGPoint(x: 31, y: 38)); p.addLine(to: CGPoint(x: 41, y: 38))
                p.addLine(to: CGPoint(x: 45, y: 44)); p.addLine(to: CGPoint(x: 36, y: 56)); p.closeSubpath()
            }, Color(hex: s.tint))
            stroke(Path { p in
                p.move(to: CGPoint(x: 27, y: 44)); p.addLine(to: CGPoint(x: 45, y: 44))
                p.move(to: CGPoint(x: 31, y: 38)); p.addLine(to: CGPoint(x: 34, y: 44)); p.addLine(to: CGPoint(x: 36, y: 38)); p.addLine(to: CGPoint(x: 38, y: 44)); p.addLine(to: CGPoint(x: 41, y: 38))
                p.move(to: CGPoint(x: 27, y: 44)); p.addLine(to: CGPoint(x: 36, y: 56)); p.addLine(to: CGPoint(x: 45, y: 44))
                p.move(to: CGPoint(x: 34, y: 44)); p.addLine(to: CGPoint(x: 36, y: 56)); p.addLine(to: CGPoint(x: 38, y: 44))
            }, .white.opacity(0.55), 0.5)
            fill(Path { p in
                p.move(to: CGPoint(x: 31, y: 38)); p.addLine(to: CGPoint(x: 36, y: 38)); p.addLine(to: CGPoint(x: 34, y: 44)); p.addLine(to: CGPoint(x: 27, y: 44)); p.closeSubpath()
            }, .white.opacity(0.35))
        } else {
            stroke(Path { $0.move(to: CGPoint(x: 18, y: 66)); $0.addQuadCurve(to: CGPoint(x: 30, y: 55), control: CGPoint(x: 22, y: 58)) }, .white.opacity(0.5), 1.4, cap: .round)
        }
    }
}

#Preview("Products") {
    let kinds = ProductSpec.Kind.allCases
    ScrollView {
        VStack(spacing: 16) {
            ForEach(kinds, id: \.self) { kind in
                HStack {
                    ForEach(ProductSpec.variants[kind]!, id: \.self) { v in
                        ProductArt(item: ItemCard(id: v, categoryId: kind.rawValue, title: v, subtitle: "", badges: [], facts: [], imageUrl: nil, fmvCents: Cents(100),
                                                  displayInfo: ItemDisplay(brand: "Maison", name: v, detail: nil, highlight: nil, scale: 1, heightCm: nil,
                                                                           art: ItemArt(kind: kind.rawValue, hints: ["variant": .string(v)]))), kind: kind)
                            .frame(width: 72, height: 100)
                    }
                }
            }
        }
        .padding()
    }
    .background(.black)
}
