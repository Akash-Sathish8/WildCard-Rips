import SwiftUI

// MARK: - Camera

/// The camera's nerves while the mines count down: a fine tremor, a function of time so it
/// never repeats. Amplitude scales with the vault, so it feels the same at every size.
struct CameraRattle: ViewModifier, Animatable {
    /// 0...1: the tremor as the countdown runs out.
    var rattle: Double
    let amplitude: CGFloat

    var animatableData: Double {
        get { rattle }
        set { rattle = newValue }
    }

    func body(content: Content) -> some View {
        TimelineView(.animation(paused: rattle == 0)) { timeline in
            let t = Demo.clock(timeline.date).timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 60)
            let a = 0.09 * rattle * amplitude
            content.offset(x: a * (0.6 * sin(t * 170) + 0.4 * sin(t * 258 + 1)),
                           y: a * (0.6 * cos(t * 196 + 0.4) + 0.4 * sin(t * 233)))
        }
    }
}

/// The blast shaking the camera: a fast, decaying jolt. Amplitude scales with the vault,
/// so it feels the same on every screen size.
struct Shake: ViewModifier {
    let trigger: Int
    let amplitude: CGFloat
    /// Seconds from the blast to the frozen moment (DEMO_FREEZE_AT): the jolt is drawn as it
    /// stands then instead of played.
    var frozenAt: Double? = nil

    func body(content: Content) -> some View {
        if let frozenAt {
            content.offset(KeyframeTimeline(initialValue: CGSize.zero) { Self.keyframes(amplitude) }.value(time: frozenAt))
        } else {
            content.keyframeAnimator(initialValue: CGSize.zero, trigger: trigger) { view, offset in
                view.offset(offset)
            } keyframes: { _ in
                Self.keyframes(amplitude)
            }
        }
    }

    @KeyframesBuilder<CGSize>
    private static func keyframes(_ a: CGFloat) -> some Keyframes<CGSize> {
        KeyframeTrack(\.width) {
            LinearKeyframe(a, duration: Demo.seconds(0.04))
            LinearKeyframe(-0.8 * a, duration: Demo.seconds(0.07))
            LinearKeyframe(0.62 * a, duration: Demo.seconds(0.07))
            LinearKeyframe(-0.44 * a, duration: Demo.seconds(0.08))
            LinearKeyframe(0.25 * a, duration: Demo.seconds(0.09))
            LinearKeyframe(-0.12 * a, duration: Demo.seconds(0.1))
            LinearKeyframe(0, duration: Demo.seconds(0.12))
        }
        KeyframeTrack(\.height) {
            LinearKeyframe(-0.7 * a, duration: Demo.seconds(0.05))
            LinearKeyframe(0.56 * a, duration: Demo.seconds(0.07))
            LinearKeyframe(-0.38 * a, duration: Demo.seconds(0.08))
            LinearKeyframe(0.25 * a, duration: Demo.seconds(0.09))
            LinearKeyframe(-0.12 * a, duration: Demo.seconds(0.1))
            LinearKeyframe(0, duration: Demo.seconds(0.12))
        }
    }
}

/// Each mine that lands knocks the whole door back a hair.
struct DoorKick<T: Equatable>: ViewModifier {
    let trigger: T
    /// Seconds from the last knock to the frozen moment (DEMO_FREEZE_AT).
    var frozenAt: Double? = nil

    func body(content: Content) -> some View {
        if let frozenAt {
            content.scaleEffect(KeyframeTimeline(initialValue: 1.0) { Self.keyframes() }.value(time: frozenAt))
        } else {
            content.keyframeAnimator(initialValue: 1.0, trigger: trigger) { view, scale in
                view.scaleEffect(scale)
            } keyframes: { _ in
                Self.keyframes()
            }
        }
    }

    @KeyframesBuilder<Double>
    private static func keyframes() -> some Keyframes<Double> {
        CubicKeyframe(0.98, duration: Demo.seconds(0.05))
        SpringKeyframe(1.0, duration: Demo.seconds(0.45), spring: Spring(response: 0.24, dampingRatio: 0.45).paced)
    }
}

/// A mine biting onto its knob, and giving a little.
struct MineBite<T: Equatable>: ViewModifier {
    let trigger: T
    /// Seconds from the bite to the frozen moment (DEMO_FREEZE_AT).
    var frozenAt: Double? = nil

    func body(content: Content) -> some View {
        if let frozenAt {
            content.scaleEffect(KeyframeTimeline(initialValue: 1.0) { Self.keyframes() }.value(time: frozenAt))
        } else {
            content.keyframeAnimator(initialValue: 1.0, trigger: trigger) { view, scale in
                view.scaleEffect(scale)
            } keyframes: { _ in
                Self.keyframes()
            }
        }
    }

    @KeyframesBuilder<Double>
    private static func keyframes() -> some Keyframes<Double> {
        CubicKeyframe(0.86, duration: Demo.seconds(0.04))
        SpringKeyframe(1.0, duration: Demo.seconds(0.4), spring: Spring.bouncy.paced)
    }
}

// MARK: - Door flight

/// The door torn off its hinges: it tumbles toward the camera, spinning, blurring as it
/// passes, and fades out over the second half of the flight.
struct DoorFlight: ViewModifier, Animatable {
    var progress: Double
    let d: CGFloat

    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    func body(content: Content) -> some View {
        let p = progress
        let fade = 1 - min(max((p - 0.5) / 0.5, 0), 1)
        // Flattened to one texture and blurred before it's scaled up: the blur grows with
        // the scale for free, instead of re-rendering the whole door huge every frame.
        content
            .drawingGroup()
            .blur(radius: d * 0.017 * p)
            .rotation3DEffect(.degrees(-38 * p), axis: (x: 1, y: 0.3, z: 0), perspective: 0.5)
            .rotationEffect(.degrees(220 * p))
            .scaleEffect(1 + 2.6 * p)
            .offset(x: -d * 0.25 * p, y: -d * 0.55 * p)
            .opacity(fade)
    }
}

// MARK: - Mines

/// A mine thrown at the door: it comes in from outside the frame, large, and arrives at
/// speed. Drive it with an accelerating curve so it lands, not settles.
struct MineThrow: ViewModifier, Animatable {
    /// 0 = still in the air, 1 = clamped on.
    var progress: Double
    /// Unit vector from the door's center out through its knob: the way it flies in from.
    let from: CGPoint
    let d: CGFloat

    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    func body(content: Content) -> some View {
        let away = 1 - min(max(progress, 0), 1)
        content
            .rotationEffect(.degrees(-80 * away))
            .scaleEffect(1 + 2.3 * away)
            .offset(x: from.x * d * 0.8 * away, y: from.y * d * 0.8 * away)
            .opacity(min(1, progress * 6))
    }
}

/// The charge gathering before the blast: a ring of light drawn into each mine.
struct ChargeRing: View, Animatable {
    let size: CGFloat
    /// 0 = wide and invisible, 1 = collapsed into the light.
    var progress: Double

    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    var body: some View {
        let p = min(max(progress, 0), 1)
        Circle()
            .strokeBorder(Color(hex: 0xFFF4D6), lineWidth: max(1, size * 0.045))
            .frame(width: size, height: size)
            .scaleEffect(3.2 - 2.9 * p)
            .opacity(p <= 0 || p >= 1 ? 0 : 0.9 * p)
            .blendMode(.plusLighter)
            .accessibilityHidden(true)
    }
}

// MARK: - Atmosphere

/// How far out from the door's center the vault's air is drawn, in door diameters.
private let atmosphereSpan: CGFloat = 3.4

private func atmosphereClock(_ date: Date) -> Float {
    Float(date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 3600))
}

/// Light from inside the open vault: a hot core and shafts that wander through the haze.
struct VaultGlow: View, Animatable {
    let d: CGFloat
    var light: Double
    var tint: RGB
    /// Reduce Motion: the light holds still.
    var still = false
    /// 0...1 the caustic pool at the bottle's foot, its colour, and where the floor is (in mouth radii).
    var caustic: Double = 0
    var juice: Color = .white
    var floorY: Double = 1.1

    var animatableData: AnimatablePair<Double, AnimatablePair<RGB, Double>> {
        get { AnimatablePair(light, AnimatablePair(tint, caustic)) }
        set { light = newValue.first; tint = newValue.second.first; caustic = newValue.second.second }
    }

    var body: some View {
        TimelineView(.animation(paused: still || light <= 0)) { timeline in
            Rectangle()
                .fill(.white)
                .colorEffect(ShaderLibrary.vaultGlow(
                    .boundingRect,
                    .float(still ? 12 : atmosphereClock(Demo.clock(timeline.date))),
                    .float(light),
                    .float(1 / atmosphereSpan),
                    .color(tint.color),
                    .float(caustic),
                    .color(juice),
                    .float(floorY)
                ))
        }
        .frame(width: d * atmosphereSpan, height: d * atmosphereSpan)
        .blendMode(.plusLighter)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// The smoke hanging in the open vault, lit from behind by its light.
struct VaultSmoke: View, Animatable {
    let d: CGFloat
    /// When the charges went off. nil = no blast to show: just the smoke, already spread.
    let blastAt: Date?
    var smoke: Double
    var light: Double
    var tint: RGB
    var still = false

    var animatableData: AnimatablePair<AnimatablePair<Double, Double>, RGB> {
        get { AnimatablePair(AnimatablePair(smoke, light), tint) }
        set { smoke = newValue.first.first; light = newValue.first.second; tint = newValue.second }
    }

    var body: some View {
        TimelineView(.animation(paused: still)) { timeline in
            let blast = blastAt.map { min($0.distance(to: Demo.clock(timeline.date)), 30) } ?? 30
            Rectangle()
                .fill(.white)
                .colorEffect(ShaderLibrary.vaultSmoke(
                    .boundingRect,
                    .float(still ? 12 : atmosphereClock(Demo.clock(timeline.date))),
                    .float(blast),
                    .float(smoke),
                    .float(light),
                    .float(1 / atmosphereSpan),
                    .color(tint.color)
                ))
        }
        .frame(width: d * atmosphereSpan, height: d * atmosphereSpan)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// The tier's color washing over the stage behind the vault.
struct TintWash: View, Animatable {
    let d: CGFloat
    var amount: Double
    var tint: RGB

    var animatableData: AnimatablePair<Double, RGB> {
        get { AnimatablePair(amount, tint) }
        set { amount = newValue.first; tint = newValue.second }
    }

    var body: some View {
        RadialGradient(colors: [tint.color.opacity(0.34 * amount), tint.color.opacity(0.11 * amount), .clear],
                       center: .center, startRadius: d * 0.3, endRadius: d * 2.1)
            .frame(width: d * 4.4, height: d * 4.4)
            .blendMode(.plusLighter)
            .allowsHitTesting(false)
    }
}

extension VaultOpeningView {
    /// Builds the shaders ahead of the blast, so their first frame isn't a dropped one.
    static func warmShaders() async {
        let glow = ShaderLibrary.vaultGlow(.boundingRect, .float(0), .float(0), .float(0.3), .color(.white))
        let smoke = ShaderLibrary.vaultSmoke(.boundingRect, .float(0), .float(0), .float(0), .float(0), .float(0.3), .color(.white))
        try? await glow.compile(as: .colorEffect)
        try? await smoke.compile(as: .colorEffect)
    }
}

// MARK: - Particles

/// One tier-up of the vault's light, sent out as a ring.
struct VaultPing: Equatable {
    let at: Date
    let color: RGB
}

/// The small things around the blast: sparks where a mine clamps on, the rings the vault's
/// light sends out as it climbs, and on a hit the flare and glints around the bottle. One
/// Canvas, all a function of time since the event that caused it.
struct VaultParticles: View {
    let d: CGFloat
    var active: Bool
    var mineHits: [Date?]
    var pings: [VaultPing]
    var revealAt: Date?
    var revealColor: RGB
    /// 0 = a common: a quiet ring. 4 = legendary: flare, glints that keep catching the light.
    var rank: Int

    private struct Spark { let origin: Int; let angle, speed, life, width: Double }
    private struct Glint { let x, y, size, delay, life, period: Double }
    private struct Mote { let angle, speed, phase, size, wobble: Double }
    private struct Streak { let angle, length, delay: Double }

    private static let contact: [[Spark]] = (0..<3).map { i in
        var rng = SeededRandom(seed: UInt64(101 + i * 13))
        return (0..<14).map { _ in
            Spark(origin: i, angle: rng.next(in: 0..<6.283), speed: rng.next(in: 0.5..<1.5), life: rng.next(in: 0.16..<0.34), width: rng.next(in: 1.0..<2.0))
        }
    }

    private static let glints: [Glint] = {
        var rng = SeededRandom(seed: 71)
        return (0..<30).map { _ in
            let a = rng.next(in: 0..<6.283)
            let k = rng.next(in: 0.55..<1.25)
            return Glint(x: cos(a) * 0.42 * k, y: sin(a) * 0.58 * k, size: rng.next(in: 0.035..<0.085), delay: rng.next(in: 0.05..<1.5),
                         life: rng.next(in: 0.55..<1.0), period: rng.next(in: 2.4..<4.6))
        }
    }()

    private static let motes: [Mote] = {
        var rng = SeededRandom(seed: 11)
        return (0..<30).map { _ in
            Mote(angle: rng.next(in: 0..<6.283), speed: rng.next(in: 0.035..<0.1), phase: rng.next(in: 0..<1), size: rng.next(in: 0.6..<1.7), wobble: rng.next(in: 0..<6.283))
        }
    }()

    private static let streaks: [Streak] = {
        var rng = SeededRandom(seed: 97)
        return (0..<26).map { _ in
            Streak(angle: rng.next(in: 0..<6.283), length: rng.next(in: 0.25..<0.85), delay: rng.next(in: 0..<0.08))
        }
    }()

    var body: some View {
        TimelineView(.animation(paused: !active)) { timeline in
            let now = Demo.clock(timeline.date)
            Canvas { ctx, size in
                let c = CGPoint(x: size.width / 2, y: size.height / 2)
                let unit = d / 290
                ctx.blendMode = .plusLighter

                for (i, hit) in mineHits.enumerated() {
                    guard let hit else { continue }
                    let t = now.timeIntervalSince(hit)
                    guard t >= 0, t < 0.4 else { continue }
                    let knob = VaultMetrics.knob(i, d: d)
                    drawContact(&ctx, Self.contact[i], at: CGPoint(x: c.x + knob.x, y: c.y + knob.y), t: t, unit: unit)
                }

                for ping in pings {
                    let t = now.timeIntervalSince(ping.at)
                    guard t >= 0, t < 0.6 else { continue }
                    let k = t / 0.6
                    let ease = 1 - pow(1 - k, 3)
                    drawRing(&ctx, center: c, radius: d * (0.5 + 0.5 * ease), color: ping.color.color, alpha: pow(1 - k, 1.6) * 0.9, width: (3.2 - 2.4 * k) * unit)
                }

                if let revealAt {
                    let t = now.timeIntervalSince(revealAt)
                    if t >= 0 {
                        drawReveal(&ctx, center: c, t: t, unit: unit)
                        drawMotes(&ctx, center: c, t: t, wall: now.timeIntervalSinceReferenceDate, unit: unit)
                    }
                }
            }
        }
        .frame(width: d * atmosphereSpan, height: d * atmosphereSpan)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    // Metal on metal: a tight spray and a quick ring where the mine bit.
    private func drawContact(_ ctx: inout GraphicsContext, _ sparks: [Spark], at o: CGPoint, t: Double, unit: CGFloat) {
        for s in sparks {
            guard t < s.life else { continue }
            let k = t / s.life
            let reach = d * 0.2 * s.speed * (1 - pow(1 - k, 2))
            let tail = d * 0.045 * s.speed * (1 - k)
            var path = Path()
            path.move(to: CGPoint(x: o.x + cos(s.angle) * (reach - tail), y: o.y + sin(s.angle) * (reach - tail)))
            path.addLine(to: CGPoint(x: o.x + cos(s.angle) * reach, y: o.y + sin(s.angle) * reach))
            ctx.opacity = 1 - k
            ctx.stroke(path, with: .color(Color(hex: 0xFFE9B8)), style: StrokeStyle(lineWidth: s.width * unit, lineCap: .round))
        }
        if t < 0.22 {
            let k = t / 0.22
            drawRing(&ctx, center: o, radius: d * (0.06 + 0.12 * k), color: .white, alpha: (1 - k) * 0.8, width: 1.6 * unit)
        }
    }

    private func drawRing(_ ctx: inout GraphicsContext, center c: CGPoint, radius: CGFloat, color: Color, alpha: Double, width: CGFloat) {
        let rect = CGRect(x: c.x - radius, y: c.y - radius, width: radius * 2, height: radius * 2)
        ctx.opacity = alpha * 0.28
        ctx.stroke(Path(ellipseIn: rect), with: .color(color), lineWidth: width * 5)
        ctx.opacity = alpha
        ctx.stroke(Path(ellipseIn: rect), with: .color(color), lineWidth: width)
    }

    // The reveal: a ring for every pull; on a hit, a flare of thin rays, and glints that
    // catch on the glass. A legendary's keep coming.
    private func drawReveal(_ ctx: inout GraphicsContext, center c: CGPoint, t: Double, unit: CGFloat) {
        let color = revealColor.color
        if t < 0.75 {
            let k = t / 0.75
            let ease = 1 - pow(1 - k, 3)
            drawRing(&ctx, center: c, radius: d * (0.4 + (0.55 + 0.12 * Double(rank)) * ease), color: color,
                     alpha: pow(1 - k, 1.5), width: (3.6 + 0.5 * CGFloat(rank)) * (1 - 0.8 * k) * unit)
        }
        guard rank >= 2 else { return }

        let count = min(Self.streaks.count, 6 + rank * 5)
        for s in Self.streaks.prefix(count) {
            let a = t - s.delay
            guard a >= 0, a < 0.5 else { continue }
            let k = a / 0.5
            let ease = 1 - pow(1 - k, 3)
            let r0 = d * (0.4 + 0.28 * ease)
            let r1 = r0 + d * s.length * (0.25 + 0.75 * ease) * (1 - 0.5 * k)
            var path = Path()
            path.move(to: CGPoint(x: c.x + cos(s.angle) * r0, y: c.y + sin(s.angle) * r0))
            path.addLine(to: CGPoint(x: c.x + cos(s.angle) * r1, y: c.y + sin(s.angle) * r1))
            ctx.opacity = pow(1 - k, 1.3) * 0.85
            ctx.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: 1.4 * unit, lineCap: .round))
        }

        let glints = min(Self.glints.count, (rank - 1) * 10)
        for g in Self.glints.prefix(glints) {
            var a = t - g.delay
            guard a >= 0 else { continue }
            // Only a legendary's keep twinkling once the first pass is done.
            if a > g.life {
                guard rank >= 4 else { continue }
                a = a.truncatingRemainder(dividingBy: g.period)
                guard a < g.life else { continue }
            }
            let k = a / g.life
            let swell = sin(.pi * k)
            let s = d * g.size * swell
            let at = CGPoint(x: c.x + d * g.x, y: c.y + d * g.y)
            ctx.opacity = swell
            ctx.fill(star(at: at, radius: s), with: .color(color))
            ctx.opacity = swell * 0.9
            ctx.fill(star(at: at, radius: s * 0.5), with: .color(.white))
        }
    }

    /// A four-point glint: long arms, pinched waist.
    private func star(at c: CGPoint, radius r: CGFloat) -> Path {
        var p = Path()
        let waist = r * 0.13
        p.move(to: CGPoint(x: c.x, y: c.y - r))
        p.addQuadCurve(to: CGPoint(x: c.x + r, y: c.y), control: CGPoint(x: c.x + waist, y: c.y - waist))
        p.addQuadCurve(to: CGPoint(x: c.x, y: c.y + r), control: CGPoint(x: c.x + waist, y: c.y + waist))
        p.addQuadCurve(to: CGPoint(x: c.x - r, y: c.y), control: CGPoint(x: c.x - waist, y: c.y + waist))
        p.addQuadCurve(to: CGPoint(x: c.x, y: c.y - r), control: CGPoint(x: c.x - waist, y: c.y - waist))
        p.closeSubpath()
        return p
    }

    // Dust caught in the light, drifting out of the vault.
    private func drawMotes(_ ctx: inout GraphicsContext, center c: CGPoint, t: Double, wall: Double, unit: CGFloat) {
        let rise = min(1, t / 1.2)
        let color = revealColor.color
        for m in Self.motes {
            let k = (wall * m.speed + m.phase).truncatingRemainder(dividingBy: 1)
            let r = d * (0.12 + 0.62 * k)
            let a = m.angle + sin(wall * 0.5 + m.wobble) * 0.16
            let s = m.size * (0.6 + k) * unit
            ctx.opacity = rise * sin(.pi * k) * 0.55
            ctx.fill(Path(ellipseIn: CGRect(x: c.x + r * cos(a) - s, y: c.y + r * sin(a) - s, width: s * 2, height: s * 2)), with: .color(color))
        }
    }
}

// MARK: - Explosion

/// Three mines going off in a chain, one Canvas: a white-hot core and a warm fireball
/// per mine, sparks on ballistic arcs, and dark smoke that rises and thins.
struct Explosion: View {
    let start: Date
    let d: CGFloat
    let stagger: Double

    private struct Puff { let angle, travel, size, life, delay, rise: Double }
    private struct Spark { let angle, speed, life, width: Double }

    private struct Charge {
        let at: CGPoint
        let delay: Double
        let fire: [Puff]
        let smoke: [Puff]
        let sparks: [Spark]
    }

    var body: some View {
        let charges: [Charge] = (0..<3).map { i in
            var rng = SeededRandom(seed: UInt64(17 + i * 31))
            let fire = (0..<14).map { _ in
                Puff(angle: rng.next(in: 0..<6.283), travel: rng.next(in: 0.05..<0.26), size: rng.next(in: 0.14..<0.24),
                     life: rng.next(in: 0.55..<0.95), delay: rng.next(in: 0..<0.08), rise: 0)
            }
            let smoke = (0..<9).map { _ in
                Puff(angle: rng.next(in: 0..<6.283), travel: rng.next(in: 0.1..<0.32), size: rng.next(in: 0.14..<0.24),
                     life: rng.next(in: 1.4..<2.2), delay: rng.next(in: 0.08..<0.25), rise: rng.next(in: 0.12..<0.3))
            }
            let sparks = (0..<26).map { _ in
                Spark(angle: rng.next(in: 0..<6.283), speed: rng.next(in: 0.9..<2.6), life: rng.next(in: 0.5..<1.1),
                      width: rng.next(in: 1.2..<2.6))
            }
            return Charge(at: VaultMetrics.knob(i, d: d), delay: Double(i) * stagger, fire: fire, smoke: smoke, sparks: sparks)
        }

        TimelineView(.animation) { timeline in
            let elapsed = Demo.clock(timeline.date).timeIntervalSince(start)
            Canvas { ctx, size in
                let c = CGPoint(x: size.width / 2, y: size.height / 2)
                for charge in charges {
                    let t = elapsed - charge.delay
                    guard t >= 0 else { continue }
                    let o = CGPoint(x: c.x + charge.at.x, y: c.y + charge.at.y)
                    drawSmoke(&ctx, charge.smoke, origin: o, t: t)
                    drawFire(&ctx, charge.fire, origin: o, t: t)
                    drawSparks(&ctx, charge.sparks, origin: o, t: t)
                }
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func drawSmoke(_ ctx: inout GraphicsContext, _ puffs: [Puff], origin o: CGPoint, t: Double) {
        ctx.blendMode = .normal
        for p in puffs {
            let e = t - p.delay
            guard e >= 0, e < p.life else { continue }
            let k = e / p.life
            let ease = 1 - pow(1 - k, 3)
            let x = o.x + cos(p.angle) * d * p.travel * ease
            let y = o.y + sin(p.angle) * d * p.travel * ease - d * p.rise * k
            let r = d * p.size * (0.5 + 0.9 * ease)
            ctx.opacity = 0.55 * (1 - k) * min(1, k * 5)
            ctx.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: .radialGradient(
                Gradient(colors: [Color(hex: 0x252C27), Color(hex: 0x1A201C, opacity: 0.5), .clear]),
                center: CGPoint(x: x, y: y), startRadius: 0, endRadius: r))
        }
    }

    private func drawFire(_ ctx: inout GraphicsContext, _ puffs: [Puff], origin o: CGPoint, t: Double) {
        ctx.blendMode = .plusLighter
        // White-hot core: blooms in 0.15 s, gone by 0.4 s.
        if t < 0.4 {
            let k = t / 0.4
            let r = d * (0.06 + 0.3 * min(t / 0.15, 1))
            ctx.opacity = pow(1 - k, 1.5)
            ctx.fill(Path(ellipseIn: CGRect(x: o.x - r, y: o.y - r, width: r * 2, height: r * 2)), with: .radialGradient(
                Gradient(colors: [.white, Color(hex: 0xFFE9A8), Color(hex: 0xFFB347, opacity: 0.4), .clear]),
                center: o, startRadius: 0, endRadius: r))
        }
        for p in puffs {
            let e = t - p.delay
            guard e >= 0, e < p.life else { continue }
            let k = e / p.life
            let ease = 1 - pow(1 - k, 3)
            let x = o.x + cos(p.angle) * d * p.travel * ease
            let y = o.y + sin(p.angle) * d * p.travel * ease
            let r = d * p.size * (0.35 + 0.65 * ease)
            // Cools from yellow-white through orange to a dull red as it burns out.
            let core = k < 0.3 ? Color(hex: 0xFFF1C2) : (k < 0.6 ? Color(hex: 0xFFB347) : Color(hex: 0xD9542A))
            ctx.opacity = pow(1 - k, 1.5)
            ctx.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: .radialGradient(
                Gradient(colors: [core, Color(hex: 0xFF7A2E, opacity: 0.55), .clear]),
                center: CGPoint(x: x, y: y), startRadius: 0, endRadius: r))
        }
    }

    private func drawSparks(_ ctx: inout GraphicsContext, _ sparks: [Spark], origin o: CGPoint, t: Double) {
        ctx.blendMode = .plusLighter
        let gravity = 2.2 * Double(d)
        for s in sparks {
            guard t < s.life else { continue }
            let k = t / s.life
            let vx = cos(s.angle) * s.speed * Double(d)
            let vy = sin(s.angle) * s.speed * Double(d)
            // Air drag: speed bleeds off, gravity takes over.
            let drag = 1 - k * 0.5
            let x = o.x + vx * t * drag
            let y = o.y + vy * t * drag + 0.5 * gravity * t * t
            let tail = 0.035
            let tx = x - vx * tail * drag
            let ty = y - (vy * drag + gravity * t) * tail
            var path = Path()
            path.move(to: CGPoint(x: tx, y: ty))
            path.addLine(to: CGPoint(x: x, y: y))
            ctx.opacity = 1 - k
            ctx.stroke(path, with: .color(k < 0.4 ? Color(hex: 0xFFF6D8) : Color(hex: 0xFFB347)),
                       style: StrokeStyle(lineWidth: s.width * d / 290, lineCap: .round))
        }
    }
}
