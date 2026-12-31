import SwiftUI

/// Security-print rosettes (the fine-line engraving on banknotes and
/// certificates). Pure geometry, drawn once per size.
nonisolated struct GuillocheRosette: Shape {
    var loops: Int = 9
    var layers: Int = 7
    var inner: CGFloat = 0.34
    var amplitude: CGFloat = 0.18

    func path(in rect: CGRect) -> Path {
        var path = Path()
        let c = CGPoint(x: rect.midX, y: rect.midY)
        let radius = min(rect.width, rect.height) / 2
        let steps = 540
        for layer in 0..<layers {
            let phase = CGFloat(layer) / CGFloat(layers) * (.pi * 2 / CGFloat(loops))
            let base = radius * (inner + (1 - inner - amplitude) * CGFloat(layer) / CGFloat(max(layers - 1, 1)))
            for i in 0...steps {
                let t = CGFloat(i) / CGFloat(steps) * .pi * 2
                let r = base + radius * amplitude * (0.5 + 0.5 * sin(CGFloat(loops) * t + phase))
                let p = CGPoint(x: c.x + r * cos(t), y: c.y + r * sin(t))
                i == 0 ? path.move(to: p) : path.addLine(to: p)
            }
            path.closeSubpath()
        }
        return path
    }
}

/// Horizontal wave bands, like the background lines on a bond certificate.
nonisolated struct GuillocheWaves: Shape {
    var lines: Int = 26
    var waves: CGFloat = 3

    func path(in rect: CGRect) -> Path {
        var path = Path()
        let steps = 160
        for l in 0..<lines {
            let y0 = rect.minY + rect.height * (CGFloat(l) + 0.5) / CGFloat(lines)
            let amp = rect.height / CGFloat(lines) * 1.6
            let phase = CGFloat(l) * 0.55
            for i in 0...steps {
                let x = rect.minX + rect.width * CGFloat(i) / CGFloat(steps)
                let t = CGFloat(i) / CGFloat(steps) * .pi * 2 * waves
                let y = y0 + amp * sin(t + phase) * sin(t * 0.5 + phase * 0.3)
                i == 0 ? path.move(to: CGPoint(x: x, y: y)) : path.addLine(to: CGPoint(x: x, y: y))
            }
        }
        return path
    }
}
