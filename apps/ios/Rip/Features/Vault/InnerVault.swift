import SwiftUI

/// Switches for parts of the opening that need a product (and legal) decision before they're on
/// for everyone (VaultFlags in apps/web/src/features/vault/flags.ts).
///
/// - secondVault: legendary pulls open a second, inner vault after the tier light has already
///   climbed to legendary. Celebration of an outcome the user can already see. On.
/// - tell: epic and legendary light the door's seams during the held breath, before the blast,
///   only when the pull really is that tier. A hint of the outcome before the reveal is what the
///   gaming-law review is about: OFF until Akash decides, after counsel.
///
/// Debug builds can flip either with DEMO_VAULT_SECOND=0 / DEMO_VAULT_TELL=1.
enum VaultFlags {
    static var secondVault: Bool { Demo.value("DEMO_VAULT_SECOND") != "0" }
    static var tell: Bool { Demo.value("DEMO_VAULT_TELL") == "1" }
    /// "View in AR" and "Your shelves in AR" (Collection). OFF for now (Akash, 2026-11-20):
    /// not yet checked on a real iPhone. Debug builds turn it on with DEMO_AR=1.
    static var ar: Bool { Demo.value("DEMO_AR") == "1" }
}

/// The legendary second vault: smaller than the mouth, in the King finish (volt), hinged on the
/// left. Drawn over the bottle (it hides it until it swings) and under the outer door. Port of
/// drawInnerDoor (apps/web/src/features/vault/draw.ts).
struct InnerVaultDoor: View, Animatable {
    let d: CGFloat
    /// 0...1 there at all.
    var appear: Double
    /// 0...1 how far the dial has spun.
    var dial: Double
    /// 0...4 bolts drawn back.
    var bolts: Double
    /// 0...1 the light breaking round its opening edge.
    var seam: Double
    /// 0...1 swung open on its left hinge (1 = edge-on, gone).
    var swing: Double
    var light: Color

    var animatableData: AnimatablePair<AnimatablePair<Double, Double>, AnimatablePair<Double, AnimatablePair<Double, Double>>> {
        get { AnimatablePair(AnimatablePair(appear, dial), AnimatablePair(bolts, AnimatablePair(seam, swing))) }
        set {
            appear = newValue.first.first
            dial = newValue.first.second
            bolts = newValue.second.first
            seam = newValue.second.second.first
            swing = newValue.second.second.second
        }
    }

    var body: some View {
        Canvas { ctx, size in
            guard appear > 0.001, swing < 0.999 else { return }
            let f = VaultFinish.gold
            let c = CGPoint(x: size.width / 2, y: size.height / 2)
            let r = d * 0.39
            var door = ctx
            door.opacity = min(1, appear)
            door.translateBy(x: c.x, y: c.y)
            // The swing: hinged at its left edge, turning away from the camera.
            let squash = cos(swing * .pi / 2 * 0.96)
            door.translateBy(x: -r, y: 0)
            door.scaleBy(x: squash, y: 1)
            door.translateBy(x: r, y: 0)

            // Bolts, under the face: they slide in from the rim as they're drawn.
            for i in 0..<4 {
                let drawn = max(0, min(1, bolts - Double(i)))
                var b = door
                b.rotate(by: .degrees(45 + Double(i) * 90))
                let w = d * 0.065
                let h = d * 0.05
                let x = r + d * 0.012 - drawn * w
                let rect = CGRect(x: x - w / 2, y: -h / 2, width: w, height: h)
                b.fill(Capsule().path(in: rect), with: .linearGradient(
                    Gradient(colors: [Color(hex: f.boltA), Color(hex: f.boltB)]),
                    startPoint: CGPoint(x: 0, y: -h / 2), endPoint: CGPoint(x: 0, y: h / 2)))
            }

            // Face, engraving, rim.
            let face = CGRect(x: -r, y: -r, width: r * 2, height: r * 2)
            door.fill(Circle().path(in: face), with: .radialGradient(
                Gradient(colors: [Color(hex: f.frameA), Color(hex: f.faceB)]),
                center: CGPoint(x: -r * 0.3, y: -r * 0.4), startRadius: 0, endRadius: r * 1.3))
            door.stroke(GuillocheRosette(loops: 24, layers: 5, inner: 0.7, amplitude: 0.08).path(in: face.insetBy(dx: r * 0.08, dy: r * 0.08)),
                        with: .color(Color(hex: f.engrave, opacity: 0.26)), lineWidth: 0.5)
            door.stroke(Circle().path(in: face.insetBy(dx: d * 0.006, dy: d * 0.006)), with: .color(Color(hex: f.edge, opacity: 0.85)), lineWidth: max(1, d * 0.012))
            door.stroke(Circle().path(in: face.insetBy(dx: r * 0.14, dy: r * 0.14)), with: .color(Color(hex: f.edge, opacity: 0.45)), lineWidth: max(0.75, d * 0.004))

            // The dial: two and a half turns.
            let dr = r * 0.46
            door.fill(Circle().path(in: CGRect(x: -dr, y: -dr, width: dr * 2, height: dr * 2)), with: .color(Color(hex: f.dial)))
            var ticks = door
            ticks.rotate(by: .radians(dial * 2 * .pi * 2.5))
            var tp = Path()
            for i in 0..<40 {
                let a = Double(i) / 40 * 2 * .pi
                let r0 = dr * (i.isMultiple(of: 5) ? 0.74 : 0.84)
                tp.move(to: CGPoint(x: r0 * cos(a), y: r0 * sin(a)))
                tp.addLine(to: CGPoint(x: dr * 0.95 * cos(a), y: dr * 0.95 * sin(a)))
            }
            ticks.stroke(tp, with: .color(Color(hex: f.edge, opacity: 0.8)), style: StrokeStyle(lineWidth: max(1, d * 0.004), lineCap: .round))
            let mw = dr * 0.7
            let mark = WildMark().path(in: CGRect(x: -mw / 2, y: -mw * WildMark.aspect / 2, width: mw, height: mw * WildMark.aspect))
            door.stroke(mark, with: .color(Color(hex: f.mark)), style: StrokeStyle(lineWidth: mw * WildMark.stroke, lineCap: .round, lineJoin: .round))

            // Turning away, the face loses the light.
            if swing > 0 {
                door.fill(Circle().path(in: face.insetBy(dx: -r * 0.02, dy: -r * 0.02)), with: .color(.black.opacity(0.7 * swing)))
            }

            // The seam: light breaking round the opening (right) edge. Not squashed: the gap is
            // in the vault, not on the door.
            guard seam > 0 else { return }
            var glow = ctx
            glow.blendMode = .plusLighter
            glow.translateBy(x: c.x, y: c.y)
            var arc = Path()
            arc.addArc(center: .zero, radius: r * 1.005, startAngle: .radians(-.pi * 0.42), endAngle: .radians(.pi * 0.42), clockwise: false)
            for (width, alpha) in [(d * 0.05, 0.25), (d * 0.018, 0.6), (d * 0.006, 1.0)] {
                glow.stroke(arc, with: .color(light.opacity(alpha * seam * (1 - swing))), style: StrokeStyle(lineWidth: width, lineCap: .round))
            }
            if swing > 0 {
                let edgeX = -r + 2 * r * cos(swing * .pi / 2 * 0.96)
                glow.fill(Circle().path(in: face), with: .linearGradient(
                    Gradient(colors: [light.opacity(0.55 * seam * (1 - swing * 0.6)), light.opacity(0)]),
                    startPoint: CGPoint(x: edgeX, y: 0), endPoint: CGPoint(x: r, y: 0)))
            }
        }
        .frame(width: d * VaultMetrics.frame, height: d * VaultMetrics.frame)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}
