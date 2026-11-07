import SwiftUI

/// First-run hero: a display case with bottles turning slowly on a lit turntable.
/// Flick it and it spins with your momentum, then eases back to its idle drift.
/// Seen once per install, so it gets the delight budget; Reduce Motion holds it still.
struct BottleTurntable: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// Extra rotation from the user's flicks, in radians. Animated, so momentum decays smoothly.
    @State private var flick: Double = 0
    @State private var dragStart: Double?

    private static let bottles: [BottleSpec] = [
        BottleSpec(silhouette: .block, cap: .wood, juice: BottleSpec.juice(forFamily: "woody"), smoked: false, fill: 1),
        BottleSpec(silhouette: .tower, cap: .resin, juice: BottleSpec.juice(forFamily: "amber"), smoked: false, fill: 1),
        BottleSpec(silhouette: .orb, cap: .gold, juice: BottleSpec.juice(forFamily: "citrus"), smoked: false, fill: 1),
        BottleSpec(silhouette: .faceted, cap: .metal, juice: BottleSpec.juice(forFamily: "leather"), smoked: true, fill: 1),
        BottleSpec(silhouette: .flask, cap: .stone, juice: BottleSpec.juice(forFamily: "aquatic"), smoked: false, fill: 1),
        BottleSpec(silhouette: .tower, cap: .gold, juice: BottleSpec.juice(forFamily: "floral"), smoked: false, fill: 1),
    ]

    var body: some View {
        GeometryReader { geo in
            ZStack {
                // Display case: the same in light and dark, like a product photo.
                LinearGradient(colors: [Color(hex: 0x1A1A1E), Color(hex: 0x09090B)], startPoint: .top, endPoint: .bottom)
                // Plinth light the bottles stand in.
                Ellipse()
                    .fill(RadialGradient(colors: [Color(hex: 0xE9C98F).opacity(0.30), Color(hex: 0xE9C98F).opacity(0.06), .clear], center: .center, startRadius: 0, endRadius: geo.size.width * 0.42))
                    .frame(width: geo.size.width * 0.95, height: geo.size.height * 0.34)
                    .position(x: geo.size.width / 2, y: geo.size.height * 0.80)
                Ellipse()
                    .strokeBorder(LinearGradient(colors: [.clear, .white.opacity(0.18), .clear], startPoint: .leading, endPoint: .trailing), lineWidth: 0.75)
                    .frame(width: geo.size.width * 0.78, height: geo.size.height * 0.2)
                    .position(x: geo.size.width / 2, y: geo.size.height * 0.80)

                TurntableRing(bottles: Self.bottles, flick: flick, paused: reduceMotion, size: geo.size)
            }
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 2)
                    .onChanged { value in
                        if dragStart == nil { dragStart = flick }
                        // 1:1: a finger-width of drag turns the ring about a finger-width.
                        flick = (dragStart ?? 0) + Double(value.translation.width) / Double(geo.size.width * 0.38)
                    }
                    .onEnded { value in
                        dragStart = nil
                        let momentum = Double(Motion.project(velocity: value.velocity.width, decelerationRate: 0.994)) / Double(geo.size.width * 0.38)
                        withAnimation(.spring(response: 1.1, dampingFraction: 1)) { flick += momentum }
                    }
            )
        }
        .clipShape(.rect(cornerRadius: Theme.radiusLarge, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: Theme.radiusLarge, style: .continuous).strokeBorder(Color.white.opacity(0.08)) }
        .accessibilityElement()
        .accessibilityLabel("A turntable of fragrance bottles")
        .accessibilityAddTraits(.isImage)
    }
}

/// The bottles on an elliptical track, depth-sorted so the far side passes behind.
private struct TurntableRing: View, Animatable {
    let bottles: [BottleSpec]
    var flick: Double
    let paused: Bool
    let size: CGSize

    var animatableData: Double {
        get { flick }
        set { flick = newValue }
    }

    var body: some View {
        TimelineView(.animation(paused: paused)) { timeline in
            let t = paused ? 0 : timeline.date.timeIntervalSinceReferenceDate
            let base = t * 0.22 + flick // about one revolution every 28 seconds when idle
            let rx = size.width * 0.36
            let ry = size.height * 0.10
            let cy = size.height * 0.80
            let unitW = min(size.width * 0.22, size.height * 0.42)
            ZStack {
                ForEach(Array(bottles.enumerated()), id: \.offset) { i, spec in
                    let theta = base + Double(i) / Double(bottles.count) * .pi * 2
                    let depth = (sin(theta) + 1) / 2 // 0 far ... 1 near
                    let scale = 0.58 + 0.42 * depth
                    let w = unitW * scale
                    BottleArt(spec: spec, tilt: CGSize(width: -cos(theta) * 0.8, height: 0))
                        .frame(width: w)
                        .brightness(-0.28 * (1 - depth))
                        .opacity(0.55 + 0.45 * depth)
                        // Stand on the track: bottom of the bottle sits on the ellipse.
                        .position(
                            x: size.width / 2 + cos(theta) * rx,
                            y: cy + sin(theta) * ry - (w / BottleArt.aspect) / 2
                        )
                        .zIndex(depth)
                }
            }
        }
    }
}
