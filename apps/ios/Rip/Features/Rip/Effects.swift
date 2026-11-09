import SwiftUI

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
