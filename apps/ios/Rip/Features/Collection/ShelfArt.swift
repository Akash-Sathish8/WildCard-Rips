import SwiftUI

/// The shelves' materials (minimal, 12/11): graphite boards on a black wall, lit in plain white.
/// Web: features/collection/ShelfArt.tsx SHELF_DARK (same values).
struct ShelfPalette {
    let wallTop: Color
    let wallBottom: Color
    /// Light falling on the wall.
    let wallLight: Color
    let topBack: Color
    let topFront: Color
    /// The polish catching the light along a board's top.
    let gloss: Color
    let edgeTop: Color
    let edgeBottom: Color
    let edgeHighlight: Color
    /// The shade a shelf throws on the wall under it.
    let underShelf: Color
    let grainDark: Color
    let grainLight: Color
    /// The line where a board meets the wall.
    let seam: Color
    /// Shade where a bottle meets the board.
    let contact: Color
    /// How strongly the polished board mirrors a bottle.
    let reflection: Double
    /// Text set on the wall.
    let wallText: Color

    static let dark = ShelfPalette(
        wallTop: Color(hex: 0x111112), wallBottom: Color(hex: 0x000000), wallLight: Color.white,
        // Graphite at the wall, a step lighter toward you; the front edge the same two steps.
        topBack: Color(hex: 0x1C1C1E), topFront: Color(hex: 0x2C2C2E), gloss: Color.white.opacity(0.12),
        edgeTop: Color(hex: 0x2C2C2E), edgeBottom: Color(hex: 0x1C1C1E), edgeHighlight: Color.white.opacity(0.22),
        underShelf: Color.black.opacity(0.6),
        grainDark: Color(hex: 0x000000, opacity: 0.22), grainLight: Color.white.opacity(0.03),
        seam: Color(hex: 0x000000, opacity: 0.6),
        contact: Color.black.opacity(0.55), reflection: 0.2, wallText: Theme.textSecondary
    )

}

/// The wall the shelves hang on. It stays put while the shelves scroll past.
struct ShelfWall: View {
    let palette: ShelfPalette

    var body: some View {
        ZStack {
            LinearGradient(colors: [palette.wallTop, palette.wallBottom], startPoint: .top, endPoint: .bottom)
            // A lamp above: a white pool on the wall that fades into the room.
            GeometryReader { geo in
                RadialGradient(
                    colors: [palette.wallLight.opacity(0.14), palette.wallLight.opacity(0.04), .clear],
                    center: UnitPoint(x: 0.5, y: 0.08), startRadius: 0, endRadius: max(geo.size.width, geo.size.height) * 0.62
                )
            }
        }
        .accessibilityHidden(true)
    }
}

/// One floating shelf: a polished board seen from a little above, its front edge, and the
/// shade it throws on the wall beneath. Drawn once per size; nothing here animates.
struct ShelfBoard: View {
    let metrics: ShelfMetrics
    let palette: ShelfPalette
    /// Varies the board's figure from one shelf to the next.
    var seed: UInt64 = 0

    /// How far below the board its shade reaches.
    private var shade: CGFloat { metrics.edge * 3.2 }

    var body: some View {
        let m = metrics
        let p = palette
        Canvas(opaque: false, rendersAsynchronously: false) { ctx, _ in
            let x0 = m.inset
            let x1 = m.inset + m.shelfWidth

            // The shade on the wall under the board: soft all round, so it reads as a shadow
            // and not as a second, paler board.
            ctx.drawLayer { layer in
                layer.addFilter(.blur(radius: m.edge * 0.75))
                let under = CGRect(x: x0 + m.slant * 2, y: m.topDepth + m.edge * 0.4, width: m.shelfWidth - m.slant * 4, height: m.edge * 1.5)
                layer.fill(Path(roundedRect: under, cornerRadius: m.edge * 0.5), with: .color(p.underShelf))
            }

            // Top: darker at the wall, lighter toward you. Its back edge draws in at the ends.
            var top = Path()
            top.move(to: CGPoint(x: x0 + m.slant, y: 0))
            top.addLine(to: CGPoint(x: x1 - m.slant, y: 0))
            top.addLine(to: CGPoint(x: x1, y: m.topDepth))
            top.addLine(to: CGPoint(x: x0, y: m.topDepth))
            top.closeSubpath()
            let band = CGRect(x: x0, y: 0, width: m.shelfWidth, height: m.topDepth)
            ctx.fill(top, with: .linearGradient(Gradient(colors: [p.topBack, p.topFront]), startPoint: CGPoint(x: 0, y: 0), endPoint: CGPoint(x: 0, y: m.topDepth)))
            Self.grain(&ctx, in: band, clip: top, lines: 5, seed: 11 &+ seed, palette: p)
            ctx.fill(top, with: .linearGradient(
                Gradient(stops: [.init(color: p.gloss.opacity(0), location: 0.25), .init(color: p.gloss, location: 0.75), .init(color: p.gloss.opacity(0), location: 1)]),
                startPoint: CGPoint(x: 0, y: 0), endPoint: CGPoint(x: 0, y: m.topDepth)))
            // Where the board meets the wall.
            ctx.fill(Path(CGRect(x: x0 + m.slant, y: 0, width: m.shelfWidth - m.slant * 2, height: 1)), with: .color(p.seam))

            // Front edge.
            let edge = CGRect(x: x0, y: m.topDepth, width: m.shelfWidth, height: m.edge)
            ctx.fill(Path(edge), with: .linearGradient(Gradient(colors: [p.edgeTop, p.edgeBottom]), startPoint: CGPoint(x: 0, y: edge.minY), endPoint: CGPoint(x: 0, y: edge.maxY)))
            Self.grain(&ctx, in: edge, clip: Path(edge), lines: 4, seed: 53 &+ seed, palette: p)
            ctx.fill(Path(CGRect(x: x0, y: edge.minY, width: m.shelfWidth, height: 1)), with: .color(p.edgeHighlight))
        }
        .frame(width: m.width, height: m.topDepth + m.edge + shade)
        .accessibilityHidden(true)
    }

    /// The board's figure: long, barely wavy streaks. Quiet on purpose, so the bottles carry the wall.
    private static func grain(_ ctx: inout GraphicsContext, in rect: CGRect, clip: Path, lines: Int, seed: UInt64, palette p: ShelfPalette) {
        var rng = SeededRandom(seed: seed)
        ctx.drawLayer { layer in
            layer.clip(to: clip)
            for i in 0..<lines {
                let y0 = rect.minY + rect.height * (CGFloat(i) + CGFloat(rng.next(in: 0.15..<0.85))) / CGFloat(lines)
                let amplitude = CGFloat(rng.next(in: 0.2..<0.8))
                let waves = CGFloat(rng.next(in: 0.6..<2.2))
                let phase = CGFloat(rng.next(in: 0..<6.283))
                let lineWidth = CGFloat(rng.next(in: 0.4..<1.0))
                let light = rng.next(in: 0..<1) < 0.35
                var path = Path()
                let steps = 32
                for s in 0...steps {
                    let t = CGFloat(s) / CGFloat(steps)
                    let point = CGPoint(x: rect.minX + rect.width * t, y: y0 + amplitude * sin(t * .pi * 2 * waves + phase))
                    s == 0 ? path.move(to: point) : path.addLine(to: point)
                }
                layer.stroke(path, with: .color(light ? p.grainLight : p.grainDark), lineWidth: lineWidth)
            }
        }
    }
}
