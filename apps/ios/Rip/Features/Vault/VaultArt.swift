import SwiftUI

/// WildCard's palette, sampled from the app icon. Stage only: these are light
/// sources on the dark stage, never utility chrome.
enum Brand {
    static let mint = Color(hex: 0x72FFB8)
    static let green = Color(hex: 0x40DD9E)
    static let cyan = Color(hex: 0x5FE2E4)
    static let lime = Color(hex: 0xE1FD90)

    /// The icon's edge light, run around a circle.
    static var edge: AngularGradient {
        AngularGradient(colors: [lime, mint, cyan, green, lime], center: .center)
    }

    /// The same edge once the mines are counting down: the door running hot.
    static var danger: AngularGradient {
        AngularGradient(colors: [Color(hex: 0xFF8A5C), Color(hex: 0xFF3B30), Color(hex: 0xFF5A3C), Color(hex: 0xFF2D2D), Color(hex: 0xFF8A5C)],
                        center: .center)
    }
}

/// The W from the middle of the app icon's dial: one stroke with round caps and joins, the
/// middle peak lower than the outer arms. Traced from the icon with the card's tilt taken out.
/// Stroke it at `stroke` times the frame's width and size the frame at `aspect`.
struct WildMark: Shape {
    /// Stroke width as a fraction of the mark's width.
    static let stroke: CGFloat = 0.158
    /// Height over width, caps included.
    static let aspect: CGFloat = 0.647

    func path(in rect: CGRect) -> Path {
        // Centerline points in a unit-wide box whose height is `aspect`; the stroke's round
        // caps reach the box's edges.
        let points: [CGPoint] = [
            CGPoint(x: 0.075, y: 0.079), CGPoint(x: 0.237, y: 0.568), CGPoint(x: 0.5, y: 0.22),
            CGPoint(x: 0.763, y: 0.568), CGPoint(x: 0.925, y: 0.079),
        ]
        let w = rect.width
        var path = Path()
        path.addLines(points.map { CGPoint(x: rect.minX + $0.x * w, y: rect.minY + $0.y * w) })
        return path
    }
}

enum VaultMetrics {
    static let bolts = 8
    /// Offset half a step so no bolt sits on the hinge side's centerline.
    static func boltAngle(_ i: Int) -> Double { Double(i) / Double(bolts) * 360 - 67.5 }
    /// Frame diameter as a multiple of the door's.
    static let frame: CGFloat = 1.26
    /// The handle's three knobs (degrees, 0 = three o'clock) and their distance from the
    /// center as a fraction of the door's diameter. The mines clamp onto these.
    static let knobAngles: [Double] = [-90, 30, 150]
    static let knobReach: CGFloat = 0.225
    /// A mine's diameter as a fraction of the door's.
    static let mine: CGFloat = 0.17
    /// The bottle's box inside the vault, as fractions of the door's diameter.
    static let bottle = CGSize(width: 0.46, height: 0.66)
    /// How much larger the bottle stands once it has come forward out of the vault.
    static let hero: CGFloat = 1.75
    /// And once the panel has taken half the screen: larger again against a smaller vault.
    static let heroTight: CGFloat = 2.0

    static func knob(_ i: Int, d: CGFloat) -> CGPoint {
        let a = knobAngles[i] * .pi / 180
        return CGPoint(x: d * knobReach * cos(a), y: d * knobReach * sin(a))
    }
}

/// A color SwiftUI can animate channel by channel: light that changes hue mid-air.
nonisolated struct RGB: VectorArithmetic, Sendable {
    var r, g, b: Double

    static let zero = RGB(r: 0, g: 0, b: 0)
    static func + (a: RGB, b: RGB) -> RGB { RGB(r: a.r + b.r, g: a.g + b.g, b: a.b + b.b) }
    static func - (a: RGB, b: RGB) -> RGB { RGB(r: a.r - b.r, g: a.g - b.g, b: a.b - b.b) }
    mutating func scale(by k: Double) { r *= k; g *= k; b *= k }
    var magnitudeSquared: Double { r * r + g * g + b * b }

    init(r: Double, g: Double, b: Double) {
        self.r = r; self.g = g; self.b = b
    }

    init(_ color: Color) {
        let c = color.resolve(in: EnvironmentValues())
        self.init(r: Double(c.red), g: Double(c.green), b: Double(c.blue))
    }

    var color: Color { Color(.sRGB, red: r, green: g, blue: b) }
}

/// The light inside the vault. It starts a cold white and climbs the tiers one color at a
/// time, stopping at the pull's own: the further it climbs, the better the bottle.
enum VaultLight {
    static func color(tier: Int) -> RGB {
        let all = Rarity.allCases
        guard tier > 0 else {
            var white = RGB(Rarity.common.highlight)
            white.scale(by: 0.82)
            return white
        }
        return RGB(all[min(tier, all.count - 1)].color)
    }
}

// MARK: - Finishes

/// The metal a pack's vault is made of: Deuce steel, Jack bronze, King gold, Ace obsidian and
/// gold. Only the metal changes; the brand's lights, the mines and the explosion are the same on
/// every finish. Values match apps/web/src/features/vault/metrics.ts (FINISHES).
struct VaultFinish: Equatable, Sendable {
    enum ID: String, Sendable { case steel, bronze, gold, obsidian }
    let id: ID
    let frameA: UInt32, frameB: UInt32
    let hingeA: UInt32, hingeB: UInt32
    let boltA: UInt32, boltB: UInt32
    let faceA: UInt32, faceB: UInt32
    let dial: UInt32, hub: UInt32
    /// The engraving cut into the frame and the door.
    let engrave: UInt32, engraveAlpha: Double
    /// A second, finer guilloché band on the door (gold and obsidian).
    let guilloche: Bool
    /// The W on the hub.
    let mark: UInt32
    /// The thin lines on the frame's and the door's edges (an inlay on the better vaults).
    let edge: UInt32, edgeBoost: Double

    static let steel = VaultFinish(id: .steel, frameA: 0x1A2620, frameB: 0x0B110D, hingeA: 0x3A4A42, hingeB: 0x141C18,
                                   boltA: 0xB7C7BF, boltB: 0x56665E, faceA: 0x1A2821, faceB: 0x09100C, dial: 0x060A08, hub: 0x070B09,
                                   engrave: 0x40DD9E, engraveAlpha: 0.1, guilloche: false, mark: 0xFFFFFF, edge: 0xFFFFFF, edgeBoost: 1)
    static let bronze = VaultFinish(id: .bronze, frameA: 0x2C2118, frameB: 0x100B07, hingeA: 0x5E4834, hingeB: 0x221911,
                                    boltA: 0xD2AB7F, boltB: 0x6E5137, faceA: 0x2E2218, faceB: 0x0E0A06, dial: 0x0A0705, hub: 0x0B0806,
                                    engrave: 0xC98C4C, engraveAlpha: 0.13, guilloche: false, mark: 0xF4E3CC, edge: 0xF0C99A, edgeBoost: 1.4)
    static let gold = VaultFinish(id: .gold, frameA: 0x7A5F26, frameB: 0x231908, hingeA: 0xA48236, hingeB: 0x3B2C10,
                                  boltA: 0xF6E09A, boltB: 0x9D7C34, faceA: 0x46361A, faceB: 0x140E05, dial: 0x0D0904, hub: 0x0E0A05,
                                  engrave: 0xF3D27E, engraveAlpha: 0.2, guilloche: true, mark: 0xFFF4D6, edge: 0xFFE39A, edgeBoost: 2)
    static let obsidian = VaultFinish(id: .obsidian, frameA: 0x18181F, frameB: 0x040406, hingeA: 0x2E2E37, hingeB: 0x0D0D11,
                                      boltA: 0xECCB72, boltB: 0x8C6C2A, faceA: 0x14141B, faceB: 0x020203, dial: 0x020203, hub: 0x020203,
                                      engrave: 0xD9B45A, engraveAlpha: 0.22, guilloche: true, mark: 0xF3D27E, edge: 0xE9C46A, edgeBoost: 3)

    static func named(_ id: String?) -> VaultFinish? {
        switch id {
        case "steel": .steel
        case "bronze": .bronze
        case "gold": .gold
        case "obsidian": .obsidian
        default: nil
        }
    }

    /// The vault a pack opens in: by its tier, or by its price when the tier is unknown.
    static func forPack(tier: String?, price: Cents?) -> VaultFinish {
        switch tier?.lowercased() {
        case "minis": return .steel
        case "starter": return .bronze
        case "core": return .gold
        case "elite": return .obsidian
        default:
            let p = price?.value ?? 0
            if p >= 25_000 { return .obsidian }
            if p >= 10_000 { return .gold }
            if p >= 2_500 { return .bronze }
            return .steel
        }
    }

    /// The edge lines' colour at a base opacity, boosted on the better vaults.
    func edgeColor(_ base: Double) -> Color { Color(hex: edge, opacity: min(1, base * edgeBoost)) }
}

// MARK: - Frame

/// The fixed ring the door sits in: engraved steel and two hinges, which the blast tears off.
struct VaultFrameBody: View {
    let d: CGFloat
    var hingesOff: Bool
    /// 0...1: soot around the mouth once the door has been blown out of it.
    var scorch: Double = 0
    var finish: VaultFinish = .steel

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let outer = d * VaultMetrics.frame
        ZStack {
            Circle()
                .fill(RadialGradient(colors: [Color(hex: finish.frameA), Color(hex: finish.frameB)],
                                     center: UnitPoint(x: 0.35, y: 0.22), startRadius: 0, endRadius: outer * 0.75))
            GuillocheRosette(loops: 28, layers: 4, inner: 0.82, amplitude: 0.06)
                .stroke(Color(hex: finish.engrave, opacity: finish.engraveAlpha), lineWidth: 0.5)
            Circle()
                .fill(RadialGradient(colors: [.black.opacity(0.85), .black.opacity(0.5), .clear],
                                     center: .center, startRadius: d * 0.5, endRadius: outer * 0.5))
                .opacity(scorch)
            Circle().strokeBorder(finish.edgeColor(0.12), lineWidth: 1)
            Circle().strokeBorder(Brand.edge, lineWidth: max(1, d * 0.005)).opacity(0.35 - 0.2 * scorch)
                .padding(d * 0.035)
        }
        .frame(width: outer, height: outer)
        .overlay {
            ForEach([-1.0, 1.0], id: \.self) { side in
                let flung = hingesOff && !reduceMotion
                RoundedRectangle(cornerRadius: d * 0.02, style: .continuous)
                    .fill(LinearGradient(colors: [Color(hex: finish.hingeA), Color(hex: finish.hingeB)], startPoint: .top, endPoint: .bottom))
                    .overlay(RoundedRectangle(cornerRadius: d * 0.02, style: .continuous).strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
                    .frame(width: d * 0.075, height: d * 0.17)
                    .rotationEffect(.degrees(flung ? side * 160 : 0))
                    .offset(x: -outer / 2 + d * 0.01, y: side * d * 0.26)
                    .offset(x: flung ? -d * 0.45 : 0, y: flung ? side * d * 0.5 : 0)
                    .opacity(hingesOff ? 0 : 1)
            }
        }
    }
}

/// The lip of the opening and the sockets the bolts lock into. Drawn over the interior.
struct VaultFrameLip: View {
    let d: CGFloat

    var body: some View {
        ZStack {
            Circle().strokeBorder(Color.black.opacity(0.85), lineWidth: d * 0.025)
                .frame(width: d * 1.025, height: d * 1.025)
            ForEach(0..<VaultMetrics.bolts, id: \.self) { i in
                Capsule()
                    .fill(Color.black.opacity(0.9))
                    .overlay(Capsule().strokeBorder(Color.white.opacity(0.08), lineWidth: 1))
                    .frame(width: d * 0.1, height: d * 0.062)
                    .offset(x: d * 0.545)
                    .rotationEffect(.degrees(VaultMetrics.boltAngle(i)))
            }
        }
        .frame(width: d * VaultMetrics.frame, height: d * VaultMetrics.frame)
        .allowsHitTesting(false)
    }
}

// MARK: - Interior

/// Inside the vault before anything lights it: black, with walls that recede. The light
/// itself is the atmosphere layer's job.
struct VaultInterior: View, Animatable {
    let d: CGFloat
    var light: Double
    var tint: RGB

    var animatableData: AnimatablePair<Double, RGB> {
        get { AnimatablePair(light, tint) }
        set { light = newValue.first; tint = newValue.second }
    }

    var body: some View {
        ZStack {
            Circle().fill(RadialGradient(colors: [Color(hex: 0x0C1210), Color(hex: 0x020303)],
                                         center: .center, startRadius: 0, endRadius: d * 0.5))
            ForEach(1..<5, id: \.self) { i in
                Circle()
                    .strokeBorder(tint.color.opacity(0.03 + 0.10 * min(light, 1)), lineWidth: 1)
                    .frame(width: d * (1 - CGFloat(i) * 0.18), height: d * (1 - CGFloat(i) * 0.18))
            }
        }
        .frame(width: d, height: d)
        .clipShape(Circle())
        .allowsHitTesting(false)
    }
}

// MARK: - Door

/// The locked door: bolts out, dial, three-spoke handle, W hub. `heat` runs its lights from
/// the brand's mint to red as the mines count down.
struct VaultDoor: View {
    let d: CGFloat
    let lit: Int
    var heat: Double = 0
    var finish: VaultFinish = .steel
    /// The tell (VaultFlags.tell): 0...1, the door's seams lit in the pull's tier colour.
    var tell: Double = 0
    var tellColor: Color = .white

    var body: some View {
        ZStack {
            // Bolts sit under the face, reaching into the frame's sockets: locked.
            ForEach(0..<VaultMetrics.bolts, id: \.self) { i in
                Capsule()
                    .fill(LinearGradient(colors: [Color(hex: finish.boltA), Color(hex: finish.boltB)], startPoint: .top, endPoint: .bottom))
                    .overlay(Capsule().strokeBorder(Color.white.opacity(0.3), lineWidth: 0.75))
                    .frame(width: d * 0.13, height: d * 0.046)
                    .offset(x: d * 0.5)
                    .rotationEffect(.degrees(VaultMetrics.boltAngle(i)))
            }

            Circle().fill(RadialGradient(colors: [Color(hex: finish.faceA), Color(hex: finish.faceB)],
                                         center: UnitPoint(x: 0.36, y: 0.28), startRadius: 0, endRadius: d * 0.62))
            GuillocheRosette(loops: 14, layers: 8, inner: 0.5, amplitude: 0.12)
                .stroke(Color(hex: finish.engrave, opacity: finish.engraveAlpha * 0.9), lineWidth: 0.6)
                .padding(d * 0.07)
            if finish.guilloche {
                // The better vaults are engraved twice: a finer band between the rim and the dial.
                GuillocheRosette(loops: 36, layers: 3, inner: 0.86, amplitude: 0.035)
                    .stroke(Color(hex: finish.engrave, opacity: finish.engraveAlpha * 0.8), lineWidth: 0.45)
                    .padding(d * 0.1)
            }
            if tell > 0 {
                // The tell: light from inside, through the seams between the bolts.
                VaultTellSeams(d: d)
                    .stroke(tellColor, style: StrokeStyle(lineWidth: d * 0.012, lineCap: .round))
                    .blur(radius: d * 0.01)
                    .blendMode(.plusLighter)
                    .opacity(tell)
            }
            // The mines' red, soaking into the steel.
            Circle()
                .fill(RadialGradient(colors: [Color(hex: 0xFF3B30, opacity: 0.34), Color(hex: 0xFF3B30, opacity: 0.10), .clear],
                                     center: .center, startRadius: 0, endRadius: d * 0.5))
                .blendMode(.plusLighter)
                .opacity(heat)

            Circle().strokeBorder(finish.edgeColor(0.06), lineWidth: d * 0.045)
            RimArcs(d: d, lit: lit, heat: heat)
            Circle().strokeBorder(finish.edgeColor(0.16), lineWidth: 1)

            Dial(d: d, lit: lit, heat: heat, face: Color(hex: finish.dial))
            Handle(d: d)
            Hub(d: d, lit: lit, face: Color(hex: finish.hub), mark: Color(hex: finish.mark))
        }
        .frame(width: d, height: d)
    }
}

/// The rim in three arcs, one per mine. Each lights by sweeping clockwise.
private struct RimArcs: View {
    let d: CGFloat
    let lit: Int
    var heat: Double

    var body: some View {
        ZStack {
            arcs(Brand.edge).opacity(1 - 0.9 * heat)
            arcs(Brand.danger).opacity(heat)
        }
        .rotationEffect(.degrees(-90))
        .padding(d * 0.0225)
    }

    private func arcs(_ style: AngularGradient) -> some View {
        ZStack {
            ForEach(0..<3, id: \.self) { i in
                let from = Double(i) / 3 + 0.008
                let to = from + (lit > i ? 1.0 / 3 - 0.016 : 0)
                Circle().trim(from: from, to: to)
                    .stroke(style, style: StrokeStyle(lineWidth: d * 0.018, lineCap: .round))
                Circle().trim(from: from, to: to)
                    .stroke(style, style: StrokeStyle(lineWidth: d * 0.05, lineCap: .round))
                    .blur(radius: d * 0.028)
                    .opacity(0.7)
                    .blendMode(.plusLighter)
            }
        }
    }
}

private struct Dial: View {
    let d: CGFloat
    let lit: Int
    var heat: Double
    var face: Color = Color(hex: 0x060A08)

    var body: some View {
        let s = d * 0.62
        ZStack {
            Circle().fill(face)
            ring(Brand.edge).opacity(1 - 0.9 * heat)
            ring(Brand.danger).opacity(heat)

            DialTicks(count: 60)
                .stroke(Brand.mint.opacity(0.6 - 0.35 * heat), style: StrokeStyle(lineWidth: max(1, d * 0.0048), lineCap: .round))
                .padding(s * 0.07)

            // Fixed index at twelve o'clock. Pops each time a mine clamps on.
            Triangle()
                .fill(Brand.lime)
                .frame(width: d * 0.045, height: d * 0.035)
                .keyframeAnimator(initialValue: 1.0, trigger: lit) { view, scale in
                    view.scaleEffect(scale, anchor: .top)
                } keyframes: { _ in
                    SpringKeyframe(1.5, duration: Demo.seconds(0.12), spring: Spring.snappy.paced)
                    SpringKeyframe(1.0, duration: Demo.seconds(0.3), spring: Spring.bouncy.paced)
                }
                .offset(y: -s * 0.5 - d * 0.005)
        }
        .frame(width: s, height: s)
    }

    private func ring(_ style: AngularGradient) -> some View {
        ZStack {
            Circle().strokeBorder(style, lineWidth: d * 0.03)
                .blur(radius: d * 0.02).opacity(0.5).blendMode(.plusLighter)
            Circle().strokeBorder(style, lineWidth: d * 0.012)
        }
    }
}

private struct DialTicks: Shape {
    var count = 60

    func path(in rect: CGRect) -> Path {
        var p = Path()
        let c = CGPoint(x: rect.midX, y: rect.midY)
        let r = min(rect.width, rect.height) / 2
        for i in 0..<count {
            let a = Double(i) / Double(count) * 2 * .pi - .pi / 2
            let r0 = r * (i.isMultiple(of: 5) ? 0.8 : 0.89)
            p.move(to: CGPoint(x: c.x + r0 * cos(a), y: c.y + r0 * sin(a)))
            p.addLine(to: CGPoint(x: c.x + r * cos(a), y: c.y + r * sin(a)))
        }
        return p
    }
}

private struct Triangle: Shape {
    func path(in rect: CGRect) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: rect.minX, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
        p.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
        p.closeSubpath()
        return p
    }
}

/// Three spokes with knobs, like the icon's.
private struct Handle: View {
    let d: CGFloat

    var body: some View {
        let reach = d * VaultMetrics.knobReach
        ZStack {
            ForEach(VaultMetrics.knobAngles, id: \.self) { a in
                ZStack {
                    Capsule()
                        .fill(LinearGradient(colors: [Brand.mint, Brand.lime], startPoint: .leading, endPoint: .trailing))
                        .frame(width: reach, height: d * 0.026)
                        .offset(x: reach / 2)
                    Circle()
                        .fill(RadialGradient(colors: [Color.white, Brand.lime, Brand.mint], center: UnitPoint(x: 0.35, y: 0.3), startRadius: 0, endRadius: d * 0.04))
                        .frame(width: d * 0.064, height: d * 0.064)
                        .offset(x: reach)
                    Circle()
                        .fill(Brand.lime.opacity(0.6))
                        .frame(width: d * 0.08, height: d * 0.08)
                        .blur(radius: d * 0.028)
                        .blendMode(.plusLighter)
                        .offset(x: reach)
                }
                .rotationEffect(.degrees(a))
            }
        }
        .frame(width: d, height: d)
    }
}

/// The center boss with the W.
private struct Hub: View {
    let d: CGFloat
    let lit: Int
    var face: Color = Color(hex: 0x070B09)
    var mark: Color = .white

    var body: some View {
        let s = d * 0.16
        ZStack {
            Circle().fill(face)
            Circle().strokeBorder(Brand.edge, lineWidth: d * 0.03)
                .blur(radius: d * 0.02).opacity(0.25 + 0.15 * Double(lit)).blendMode(.plusLighter)
            Circle().strokeBorder(Brand.edge, lineWidth: d * 0.011)
            WildMark()
                .stroke(mark, style: StrokeStyle(lineWidth: s * 0.54 * WildMark.stroke, lineCap: .round, lineJoin: .round))
                .frame(width: s * 0.54, height: s * 0.54 * WildMark.aspect)
        }
        .frame(width: s, height: s)
        .accessibilityHidden(true)
    }
}

// MARK: - Mines

/// A disc mine: three clamps, a ridged steel rim, a pressure cap, and an arming light big
/// enough to read from across the room.
struct LandMine: View {
    let size: CGFloat
    var ledOn: Bool
    /// White-hot: the instant before it goes.
    var hot: Bool

    var body: some View {
        let ledColor = hot ? Color(hex: 0xFFF4D6) : Color(hex: 0xFF3B30)
        ZStack {
            // Clamps gripping the knob underneath.
            ForEach(0..<3, id: \.self) { i in
                RoundedRectangle(cornerRadius: size * 0.04, style: .continuous)
                    .fill(LinearGradient(colors: [Color(hex: 0x8A917C), Color(hex: 0x33382B)], startPoint: .top, endPoint: .bottom))
                    .frame(width: size * 0.2, height: size * 0.16)
                    .offset(y: -size * 0.5)
                    .rotationEffect(.degrees(Double(i) * 120 + 60))
            }
            Circle()
                .fill(RadialGradient(colors: [Color(hex: 0x454C3A), Color(hex: 0x14170F)],
                                     center: UnitPoint(x: 0.35, y: 0.3), startRadius: 0, endRadius: size * 0.6))
            Circle()
                .strokeBorder(Color(hex: 0x69715C), style: StrokeStyle(lineWidth: size * 0.09, dash: [size * 0.05, size * 0.04]))
            Circle().strokeBorder(Color.black.opacity(0.7), lineWidth: 1)
            Circle().strokeBorder(Color.white.opacity(0.10), lineWidth: 0.75).padding(size * 0.09)
            // Pressure cap.
            Circle()
                .fill(LinearGradient(colors: [Color(hex: 0x7D8570), Color(hex: 0x262B20)], startPoint: .top, endPoint: .bottom))
                .overlay(Circle().strokeBorder(Color.white.opacity(0.22), lineWidth: 0.75))
                .frame(width: size * 0.52, height: size * 0.52)
            // Lens.
            Circle()
                .fill(Color.black.opacity(0.85))
                .frame(width: size * 0.3, height: size * 0.3)
            Circle()
                .fill(ledOn
                    ? RadialGradient(colors: [.white, ledColor, ledColor.opacity(0.85)], center: UnitPoint(x: 0.4, y: 0.35), startRadius: 0, endRadius: size * 0.13)
                    : RadialGradient(colors: [Color(hex: 0x5A1512), Color(hex: 0x2A0907)], center: UnitPoint(x: 0.4, y: 0.35), startRadius: 0, endRadius: size * 0.13))
                .frame(width: size * 0.23, height: size * 0.23)
            Circle()
                .fill(ledColor)
                .frame(width: size * (hot ? 1.5 : 0.8), height: size * (hot ? 1.5 : 0.8))
                .blur(radius: size * (hot ? 0.36 : 0.22))
                .opacity(ledOn ? 0.95 : 0)
                .blendMode(.plusLighter)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// The tell's seams: a short line between each pair of bolts, from the dial out to the rim.
struct VaultTellSeams: Shape {
    let d: CGFloat

    func path(in rect: CGRect) -> Path {
        var p = Path()
        let c = CGPoint(x: rect.midX, y: rect.midY)
        // VaultMetrics is main-actor; Shape.path isn't. Its bolts: 8, at i / 8 * 360 - 67.5 degrees.
        let bolts = 8
        for i in 0..<bolts {
            let boltAngle = Double(i) / Double(bolts) * 360 - 67.5
            let a = (boltAngle + 360 / Double(bolts) / 2) * .pi / 180
            p.move(to: CGPoint(x: c.x + d * 0.33 * cos(a), y: c.y + d * 0.33 * sin(a)))
            p.addLine(to: CGPoint(x: c.x + d * 0.48 * cos(a), y: c.y + d * 0.48 * sin(a)))
        }
        return p
    }
}
