import SwiftUI

/// Two-faced card whose visible face is decided by the *animated* angle, so
/// the swap happens exactly at 90 degrees mid-spring.
struct FlipCard<Front: View, Back: View>: View, Animatable {
    var angle: Double
    let front: Front
    let back: Back

    var animatableData: Double {
        get { angle }
        set { angle = newValue }
    }

    init(angle: Double, @ViewBuilder front: () -> Front, @ViewBuilder back: () -> Back) {
        self.angle = angle
        self.front = front()
        self.back = back()
    }

    var body: some View {
        // Front faces the viewer between 90 and 270 of every turn; multi-turn spins
        // pass through the back again, unmirrored.
        let turn = angle.truncatingRemainder(dividingBy: 360)
        let showingFront = turn >= 90 && turn < 270
        // Lift toward the viewer at every edge-on pass, flat whenever a face is square.
        let lift = 1 + 0.07 * abs(sin(angle * .pi / 180))
        ZStack {
            back.opacity(showingFront ? 0 : 1)
            front
                .rotation3DEffect(.degrees(180), axis: (0, 1, 0))
                .opacity(showingFront ? 1 : 0)
        }
        .rotation3DEffect(.degrees(angle), axis: (0, 1, 0), perspective: 0.55)
        .scaleEffect(lift)
    }
}

/// Counts a money value up from zero. Interpolation is integer-only: progress is
/// quantized to 1/10000 and applied to the cents with integer math.
struct CountingValue: View, Animatable {
    var progress: Double
    let target: Cents
    var font: Font = .ripValue
    var color: Color = Theme.stageText

    var animatableData: Double {
        get { progress }
        set { progress = newValue }
    }

    var body: some View {
        let q = Int64((min(max(progress, 0), 1) * 10_000).rounded(.down))
        let shown = q >= 10_000 ? target : Cents(target.value * q / 10_000)
        Text(shown.formatted)
            .font(font)
            .foregroundStyle(color)
            .monospacedDigit()
            .accessibilityLabel(target.formatted)
    }
}

/// Slowly turning light rays behind a hit.
struct LightRays: View {
    let color: Color
    var intensity: Double
    var rays: Int = 14

    var body: some View {
        TimelineView(.animation) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            let stops: [Gradient.Stop] = (0..<rays * 2).map { i in
                .init(color: i.isMultiple(of: 2) ? color.opacity(0.55) : color.opacity(0), location: Double(i) / Double(rays * 2))
            }
            AngularGradient(gradient: Gradient(stops: stops + [.init(color: color.opacity(0.55), location: 1)]), center: .center, angle: .degrees(t * 9))
                .mask {
                    RadialGradient(colors: [.white, .white.opacity(0.4), .clear], center: .center, startRadius: 30, endRadius: 360)
                }
                .opacity(intensity)
                .blendMode(.plusLighter)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// Soft colored bloom behind the card. A light source, not a shadow.
struct Bloom: View {
    let color: Color
    var intensity: Double

    var body: some View {
        RadialGradient(colors: [color.opacity(0.75 * intensity), color.opacity(0.18 * intensity), .clear], center: .center, startRadius: 10, endRadius: 300)
            .blendMode(.plusLighter)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// A light trace running around the card edge while a hit builds.
struct EdgeTrace: View {
    let color: Color
    let highlight: Color
    var intensity: Double

    var body: some View {
        TimelineView(.animation) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            let shape = RoundedRectangle(cornerRadius: CardMetrics.corner, style: .continuous)
            ZStack {
                shape.strokeBorder(color.opacity(0.35 * intensity), lineWidth: 1.5)
                shape
                    .strokeBorder(
                        AngularGradient(colors: [.clear, color, highlight, color, .clear, .clear, .clear], center: .center, angle: .degrees(t * 220)),
                        lineWidth: 2.5
                    )
                    .opacity(intensity)
                shape
                    .strokeBorder(
                        AngularGradient(colors: [.clear, color, highlight, color, .clear, .clear, .clear], center: .center, angle: .degrees(t * 220)),
                        lineWidth: 10
                    )
                    .blur(radius: 10)
                    .opacity(0.8 * intensity)
                    .blendMode(.plusLighter)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

/// Small deterministic RNG for visual effects (never used for anything that matters).
struct SeededRandom {
    private var state: UInt64
    init(seed: UInt64) { state = seed &+ 0x9E37_79B9_7F4A_7C15 }
    mutating func nextUInt() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
    mutating func next(in range: Range<Double>) -> Double {
        let unit = Double(nextUInt() >> 11) / Double(1 << 53)
        return range.lowerBound + unit * (range.upperBound - range.lowerBound)
    }
}

/// A one-shot white flash ring at the reveal instant.
struct FlashRing: View {
    let color: Color
    var progress: Double

    var body: some View {
        Circle()
            .strokeBorder(color.opacity(1 - progress), lineWidth: 2 + 18 * (1 - progress))
            .scaleEffect(0.3 + progress * 2.4)
            .blur(radius: 6 * progress)
            .blendMode(.plusLighter)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}
