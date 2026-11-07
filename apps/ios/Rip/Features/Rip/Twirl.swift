import SwiftUI

// The rip's signature motion: the card twirls. It corkscrews out of the pack face
// down, spins face up on reveal (more turns for bigger hits), and scent wisps orbit
// it in 3D while a hit builds. Everything here is the rare, celebratory tier; the
// utility screens never borrow it.

// MARK: - Spin plans

/// A spin is a damped spring launched with velocity, so it starts at full speed
/// (no ease-in) and settles with a small overshoot, like a card flicked and caught.
struct SpinPlan {
    /// Total rotation in degrees. Ends on a multiple of 180 so a face is square to the viewer.
    let degrees: Double
    let stiffness: Double
    let damping: Double
    /// Launch speed, in "whole spins per second" of the normalized 0...1 change.
    let velocity: Double

    var animation: Animation {
        .interpolatingSpring(mass: 1, stiffness: stiffness, damping: damping, initialVelocity: velocity)
    }

    /// Seconds until the spin passes `angle` for the last time, found by stepping the
    /// same spring. Used to land accents (haptic, burst) on the moment the face settles.
    func time(toPass angle: Double) -> Double {
        let target = angle / degrees
        var x = 0.0, v = velocity, t = 0.0
        let dt = 1.0 / 600
        while t < 3 {
            let a = -stiffness * (x - 1) - damping * v
            v += a * dt
            x += v * dt
            t += dt
            if x >= target { return t }
        }
        return t
    }

    /// The face-up reveal: half a turn for small pulls, more turns as the hit grows.
    static func reveal(_ rarity: Rarity) -> SpinPlan? {
        switch rarity {
        case .common, .uncommon: nil // plain flip on Motion.flip
        case .rare: SpinPlan(degrees: 540, stiffness: 40, damping: 10, velocity: 2.5)
        case .epic: SpinPlan(degrees: 540, stiffness: 36, damping: 9.5, velocity: 2.5)
        case .legendary: SpinPlan(degrees: 900, stiffness: 28, damping: 8.5, velocity: 2.2)
        }
    }

    /// Two face-down turns as the card rises out of the pack. Critically damped: it arrives, no wobble.
    static let rise = SpinPlan(degrees: 720, stiffness: 48, damping: 12.5, velocity: 2.5)
}

/// Spins content around Y while keeping one face toward the viewer: past edge-on it
/// mirrors the content back, so a face-down card shows its back on both sides.
struct FaceDownSpin: ViewModifier, Animatable {
    var angle: Double

    var animatableData: Double {
        get { angle }
        set { angle = newValue }
    }

    func body(content: Content) -> some View {
        let facingAway = cos(angle * .pi / 180) < 0
        content
            .scaleEffect(x: facingAway ? -1 : 1, y: 1)
            .rotation3DEffect(.degrees(angle), axis: (0, 1, 0), perspective: 0.5)
    }
}

// MARK: - Scent wisps

/// Ribbons of scent orbiting the card on tilted rings, like a gyroscope. Drawn in
/// two layers so each ribbon passes behind the card and back in front of it.
struct ScentWisps: View, Animatable {
    enum Layer { case behind, inFront }

    let layer: Layer
    let color: Color
    let highlight: Color
    let count: Int
    /// 0...1: how strongly the wisps are present (follows the build-up).
    var intensity: Double
    /// 0...1 after the reveal: rings fling outward, speed up and dissolve.
    var release: Double
    let cardSize: CGSize

    var animatableData: AnimatablePair<Double, Double> {
        get { AnimatablePair(intensity, release) }
        set { intensity = newValue.first; release = newValue.second }
    }

    var body: some View {
        TimelineView(.animation(paused: intensity * (1 - release) <= 0.001)) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            Canvas { ctx, size in
                draw(ctx: &ctx, size: size, t: t)
            }
        }
        .blendMode(.plusLighter)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func draw(ctx: inout GraphicsContext, size: CGSize, t: Double) {
        let fade = intensity * (1 - release)
        guard fade > 0.002 else { return }
        let c = CGPoint(x: size.width / 2, y: size.height / 2)
        let segments = 34
        let spread = 1 + release * 0.9
        for i in 0..<count {
            let fi = Double(i)
            // Each ring: its own tilt, height, size and speed. Varied on purpose, never uniform.
            let tilt = (-26 + fi * 23).truncatingRemainder(dividingBy: 70) * .pi / 180
            let rx = cardSize.width * (0.62 + 0.09 * Double(i % 3)) * spread
            let ry = cardSize.width * (0.15 + 0.03 * Double(i % 2)) * spread
            let lift = cardSize.height * (-0.28 + 0.56 * fi / Double(max(count - 1, 1)))
            let speed = (1.25 + 0.22 * Double(i % 3)) * (1 + release * 2.2) * (i.isMultiple(of: 2) ? 1 : -1)
            let head = fi * 2.1 + t * speed
            let length = 2.3 // radians of ring the ribbon covers

            var previous: (CGPoint, Double)?
            for k in 0...segments {
                let s = Double(k) / Double(segments)
                let theta = head - s * length * (speed > 0 ? 1 : -1)
                let depth = sin(theta) // > 0: in front of the card
                let ex = cos(theta) * rx
                let ey = sin(theta) * ry
                let p = CGPoint(
                    x: c.x + ex * cos(tilt) - ey * sin(tilt),
                    y: c.y + lift + ex * sin(tilt) + ey * cos(tilt) - release * cardSize.height * 0.2 * s
                )
                defer { previous = (p, depth) }
                guard let (q, qDepth) = previous else { continue }
                let midDepth = (depth + qDepth) / 2
                let inFront = midDepth > 0
                guard inFront == (layer == .inFront) else { continue }

                let taper = pow(1 - s, 1.4)
                let near = 0.55 + 0.45 * (midDepth + 1) / 2 // perspective: nearer is thicker and brighter
                let width = (1.2 + 5.5 * taper) * near
                let alpha = fade * taper * near * (inFront ? 1 : 0.55)
                var path = Path()
                path.move(to: q)
                path.addLine(to: p)
                // Glow pass, then the bright core.
                ctx.stroke(path, with: .color(color.opacity(alpha * 0.35)), style: StrokeStyle(lineWidth: width * 3.2, lineCap: .round))
                ctx.stroke(path, with: .color((s < 0.25 ? highlight : color).opacity(alpha)), style: StrokeStyle(lineWidth: width, lineCap: .round))
            }
        }
    }
}

// MARK: - Scent burst

/// The reveal accent: an atomizer spritz. Fine droplets thrown outward, soft mist
/// that blooms and rises, and (for big hits) glints that twinkle as they drift.
/// Deterministic per seed; runs once.
struct ScentBurst: View {
    let color: Color
    let highlight: Color
    let juice: Color
    let droplets: Int
    let glints: Int
    let start: Date
    var seed: UInt64 = 7

    private struct Particle {
        enum Kind { case droplet, mist, glint }
        let kind: Kind
        let angle: Double
        let speed: Double
        let size: Double
        let life: Double
        let phase: Double
        let light: Bool
    }

    var body: some View {
        let particles = make()
        TimelineView(.animation) { timeline in
            let elapsed = timeline.date.timeIntervalSince(start)
            Canvas { ctx, size in
                let origin = CGPoint(x: size.width / 2, y: size.height * 0.45)
                for p in particles {
                    guard elapsed >= 0, elapsed < p.life else { continue }
                    let k = elapsed / p.life
                    let dist = p.speed * (1 - exp(-3.4 * elapsed)) / 3.4
                    switch p.kind {
                    case .droplet:
                        let x = origin.x + cos(p.angle) * dist
                        let y = origin.y + sin(p.angle) * dist + 160 * elapsed * elapsed
                        let r = p.size * (1 - k * 0.5)
                        ctx.opacity = (1 - k) * (1 - k)
                        ctx.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)), with: .color(p.light ? highlight : color))
                    case .mist:
                        // Mist rises and curls instead of falling.
                        let x = origin.x + cos(p.angle) * dist * 0.6 + sin(elapsed * 2.2 + p.phase) * 14
                        let y = origin.y + sin(p.angle) * dist * 0.4 - 70 * elapsed
                        let r = p.size * (0.6 + k * 1.1)
                        ctx.opacity = 0.32 * sin(.pi * min(1, k * 1.15))
                        let rect = CGRect(x: x - r, y: y - r, width: r * 2, height: r * 2)
                        ctx.fill(Path(ellipseIn: rect), with: .radialGradient(
                            Gradient(colors: [(p.light ? juice : color).opacity(0.9), .clear]),
                            center: CGPoint(x: x, y: y), startRadius: 0, endRadius: r))
                    case .glint:
                        let x = origin.x + cos(p.angle) * dist * 0.8
                        let y = origin.y + sin(p.angle) * dist * 0.8 - 30 * elapsed
                        let twinkle = 0.5 + 0.5 * sin(elapsed * 14 + p.phase)
                        let r = p.size * (0.5 + 0.7 * twinkle) * (1 - k * 0.4)
                        ctx.opacity = (1 - k) * twinkle
                        ctx.fill(Self.sparkle(at: CGPoint(x: x, y: y), radius: r), with: .color(highlight))
                    }
                }
            }
        }
        .blendMode(.plusLighter)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    /// Four-pointed star with concave sides.
    static func sparkle(at c: CGPoint, radius r: Double) -> Path {
        var p = Path()
        p.move(to: CGPoint(x: c.x, y: c.y - r))
        p.addQuadCurve(to: CGPoint(x: c.x + r, y: c.y), control: c)
        p.addQuadCurve(to: CGPoint(x: c.x, y: c.y + r), control: c)
        p.addQuadCurve(to: CGPoint(x: c.x - r, y: c.y), control: c)
        p.addQuadCurve(to: CGPoint(x: c.x, y: c.y - r), control: c)
        return p
    }

    private func make() -> [Particle] {
        var rng = SeededRandom(seed: seed)
        var out: [Particle] = []
        for _ in 0..<droplets {
            out.append(Particle(kind: .droplet, angle: rng.next(in: 0..<(.pi * 2)), speed: rng.next(in: 280..<900),
                                size: rng.next(in: 1.2..<3.2), life: rng.next(in: 0.8..<1.6), phase: 0, light: rng.next(in: 0..<1) > 0.5))
        }
        for _ in 0..<max(8, droplets / 6) {
            out.append(Particle(kind: .mist, angle: rng.next(in: 0..<(.pi * 2)), speed: rng.next(in: 60..<220),
                                size: rng.next(in: 26..<60), life: rng.next(in: 1.4..<2.4), phase: rng.next(in: 0..<6.3), light: rng.next(in: 0..<1) > 0.4))
        }
        for _ in 0..<glints {
            out.append(Particle(kind: .glint, angle: rng.next(in: 0..<(.pi * 2)), speed: rng.next(in: 120..<420),
                                size: rng.next(in: 4..<9), life: rng.next(in: 1.0..<2.0), phase: rng.next(in: 0..<6.3), light: true))
        }
        return out
    }
}

// MARK: - Tear puff

/// The seal breaks and a breath of scent escapes the opening: soft, staggered wisps
/// that leave along the tear line, curl, and thin out within a second and a half.
struct MistPuff: View {
    let color: Color
    let start: Date
    let width: CGFloat
    var seed: UInt64 = 3

    private struct Puff {
        let x: Double, delay: Double, rise: Double, drift: Double, size: Double, phase: Double, life: Double
    }

    var body: some View {
        let puffs: [Puff] = {
            var rng = SeededRandom(seed: seed)
            return (0..<28).map { _ in
                let x = rng.next(in: 0.04..<0.96)
                return Puff(
                    x: x,
                    delay: x * 0.18 + rng.next(in: 0..<0.12), // leaves in the order the strip came off
                    rise: rng.next(in: 28..<96),
                    drift: rng.next(in: 4..<46),
                    size: rng.next(in: 8..<20),
                    phase: rng.next(in: 0..<6.3),
                    life: rng.next(in: 0.9..<1.5)
                )
            }
        }()
        TimelineView(.animation) { timeline in
            let elapsed = timeline.date.timeIntervalSince(start)
            Canvas { ctx, size in
                let baseY = size.height - 12
                for p in puffs {
                    let e = elapsed - p.delay
                    guard e >= 0, e < p.life else { continue }
                    let k = e / p.life
                    let ease = 1 - pow(1 - k, 3) // strong ease-out: a breath, not a float
                    let x = p.x * width + (size.width - width) / 2 + p.drift * ease + sin(e * 3 + p.phase) * 6 * k
                    let y = baseY - p.rise * ease
                    let r = p.size * (1 + 1.6 * ease)
                    ctx.opacity = 0.22 * (1 - k) * min(1, k * 6)
                    ctx.fill(Path(ellipseIn: CGRect(x: x - r, y: y - r * 0.8, width: r * 2, height: r * 1.6)), with: .radialGradient(
                        Gradient(colors: [color.opacity(0.85), color.opacity(0.25), .clear]),
                        center: CGPoint(x: x, y: y), startRadius: 0, endRadius: r))
                }
            }
        }
        .blendMode(.plusLighter)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
