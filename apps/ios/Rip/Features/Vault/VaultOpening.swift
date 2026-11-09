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

    static func knob(_ i: Int, d: CGFloat) -> CGPoint {
        let a = knobAngles[i] * .pi / 180
        return CGPoint(x: d * knobReach * cos(a), y: d * knobReach * sin(a))
    }
}

/// Where the bottle goes once the pull is decided.
enum VaultExit: Equatable { case toBalance, toVault }

/// The vault opening, on the always-dark stage. Every pack opens this way.
///
/// Beats: the locked door settles in -> three mines clamp onto the handle's knobs, one by
/// one, each lighting a third of the rim -> they arm: red lights blinking in sync, faster
/// and faster, while the camera creeps in (and keep blinking if the purchase is still in
/// flight) -> they go off in a chain (flash, fireballs, sparks, smoke, shake) and blow the
/// door off its hinges, straight at the camera -> the vault lights up and the bottle that
/// was pulled emerges from the smoke.
///
/// Tap during the sequence to skip to the end once the pull is in. Under Reduce Motion
/// nothing flies or shakes: the mines fade in, blink three times, one soft flash, and the
/// door fades away to the bottle.
struct VaultOpeningView: View {
    /// The pull. nil while the purchase is in flight: the mines arm and hold their countdown
    /// until it lands.
    var item: ItemCard?
    var rarity: Rarity?
    /// The purchase failed: the mines stand down and the door stays shut.
    var failed = false
    /// Standalone shows the bottle's name and a Replay button under the vault. In the pack
    /// opening, the decision panel carries those instead.
    var standalone = true
    /// Space kept clear above and below the vault (the opening's top bar and its panel).
    var reserved = EdgeInsets()
    /// Set once the pull is sold or kept: the bottle leaves for the balance or the vault.
    var exit: VaultExit? = nil
    var onOpened: (() -> Void)? = nil

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize

    /// The pull, mirrored into state so the running sequence sees it arrive.
    @State private var pulled: ItemCard?
    @State private var pulledRarity: Rarity?
    @State private var shown = false
    @State private var minesPlaced = 0
    @State private var lit = 0
    @State private var ledOn = false
    @State private var ledHot = false
    @State private var minesGone = false
    @State private var push: CGFloat = 1
    @State private var detonatedAt: Date?
    @State private var shakes = 0
    @State private var screenFlash: Double = 0
    @State private var ringOn = false
    @State private var ring: Double = 0
    @State private var doorFlight: Double = 0
    @State private var doorOpacity: Double = 1
    @State private var hingesOff = false
    @State private var light: Double = 0
    @State private var bottleIn = false
    @State private var labelIn = false
    @State private var finished = false
    @State private var sequence: Task<Void, Never>?

    private static let blinkGaps: [Double] = [0.36, 0.3, 0.24, 0.19, 0.15, 0.12, 0.1, 0.08]
    private static let chainStagger = 0.06

    var body: some View {
        GeometryReader { screen in
            ZStack {
                stage(screen.size)

                // A column, not fixed positions: whatever sits below (the label and button, or
                // the opening's panel) takes the height it needs, and the vault scales into
                // what's left. They hold their space from the start, so nothing jumps.
                VStack(spacing: 0) {
                    GeometryReader { box in
                        let d = min(box.size.width * 0.72, box.size.height / (VaultMetrics.frame + 0.12))
                        vault(d: d)
                            .scaleEffect(push)
                            .modifier(Shake(trigger: shakes, amplitude: d / 18))
                            .scaleEffect(shown ? 1 : 0.94)
                            .opacity(shown ? 1 : 0)
                            .position(x: box.size.width / 2, y: box.size.height / 2)
                    }

                    if standalone, let item = pulled, let rarity = pulledRarity {
                        itemLabel(item, rarity)
                            .frame(maxWidth: .infinity)
                            .padding(.horizontal, 24)
                            .opacity(labelIn ? 1 : 0)
                            .offset(y: labelIn ? 0 : 8)

                        replayButton
                            .padding(.top, 24)
                            .opacity(finished ? 1 : 0)
                            .offset(y: finished ? 0 : 8)
                            .allowsHitTesting(finished)
                            .accessibilityHidden(!finished)
                    }
                }
                .padding(.top, screen.safeAreaInsets.top + 8 + reserved.top)
                .padding(.bottom, max(screen.safeAreaInsets.bottom, 16) + 8 + reserved.bottom)

                Color.white
                    .opacity(screenFlash)
                    .allowsHitTesting(false)
            }
            .contentShape(Rectangle())
            .onTapGesture { if !finished, pulled != nil, !failed { skip() } }
        }
        .ignoresSafeArea()
        .onAppear {
            sync()
            start()
        }
        .onChange(of: item?.id) { sync() }
        .onChange(of: failed) { if failed { standDown() } }
        .onDisappear { sequence?.cancel() }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
    }

    private var accessibilityText: String {
        guard finished, let item = pulled, let rarity = pulledRarity else { return "Opening the vault" }
        return "Vault open. \(item.brand ?? "") \(item.fragranceName ?? item.title), \(rarity.label)"
    }

    private func vault(d: CGFloat) -> some View {
        ZStack {
            VaultFrameBody(d: d, hingesOff: hingesOff)
            VaultInterior(d: d, light: light)

            // The pull, standing in the vault. The door hides it until it's gone.
            if let item = pulled, let rarity = pulledRarity {
                ZStack {
                    RadialGradient(colors: [rarity.color.opacity(0.6), rarity.color.opacity(0.15), .clear],
                                   center: .center, startRadius: 0, endRadius: d * 0.45)
                        .frame(width: d, height: d)
                        .blendMode(.plusLighter)
                        .opacity(bottleIn && exit == nil ? 1 : 0)
                    ItemVisual(item: item)
                        .frame(width: d * 0.46, height: d * 0.66)
                        .brightness(bottleIn ? 0 : -0.6)
                        .scaleEffect(bottleIn || reduceMotion ? 1 : 0.9)
                        .opacity(bottleIn ? 1 : 0)
                        // Sold: up to the balance. Kept: down into the vault.
                        .scaleEffect(exit == nil || reduceMotion ? 1 : 0.3)
                        .offset(y: reduceMotion ? 0 : exitOffset(d))
                        .opacity(exit == nil ? 1 : 0)
                }
                .offset(y: d * 0.02)
            }

            VaultFrameLip(d: d)
            // Light spilling over the frame once the vault is open.
            RadialGradient(colors: [Brand.mint.opacity(0.28 * light), Brand.green.opacity(0.10 * light), .clear],
                           center: .center, startRadius: d * 0.42, endRadius: d * 1.15)
                .frame(width: d * 2.4, height: d * 2.4)
                .blendMode(.plusLighter)
                .allowsHitTesting(false)

            VaultDoor(d: d, lit: lit)
                .modifier(DoorFlight(progress: doorFlight, d: d))
                .opacity(doorOpacity)

            ForEach(0..<3, id: \.self) { i in
                let p = VaultMetrics.knob(i, d: d)
                LandMine(size: d * 0.12, ledOn: ledOn, hot: ledHot)
                    .scaleEffect(minesPlaced > i || reduceMotion ? 1 : 1.5)
                    .opacity(minesPlaced > i && !minesGone ? 1 : 0)
                    .offset(x: p.x, y: p.y)
            }

            if let detonatedAt, !reduceMotion {
                Explosion(start: detonatedAt, d: d, stagger: Self.chainStagger)
                    .frame(width: d * 3, height: d * 3)
            }
            if ringOn {
                FlashRing(color: Brand.lime, progress: ring)
                    .frame(width: d * 1.4, height: d * 1.4)
            }
        }
        .frame(width: d * VaultMetrics.frame, height: d * VaultMetrics.frame)
    }

    private func exitOffset(_ d: CGFloat) -> CGFloat {
        switch exit {
        case .toBalance: -d * 1.5
        case .toVault: d * 1.6
        case nil: 0
        }
    }

    private var replayButton: some View {
        Button("Replay") { start() }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Theme.stageText)
            .padding(.horizontal, 22)
            .padding(.vertical, 12)
            .background(Capsule().fill(Color.white.opacity(0.08)))
            .overlay(Capsule().strokeBorder(Theme.stageHairline))
            .buttonStyle(PressableStyle(scale: 0.97))
    }

    private func itemLabel(_ item: ItemCard, _ rarity: Rarity) -> some View {
        VStack(spacing: 8) {
            if let brand = item.brand {
                Text(brand.uppercased())
                    .font(.ripCaption)
                    .tracking(1.4)
                    .foregroundStyle(rarity.highlight.opacity(0.85))
            }
            Text(item.fragranceName ?? item.title)
                .font(.system(.largeTitle, design: .serif))
                .foregroundStyle(Theme.stageText)
                .multilineTextAlignment(.center)
                .lineLimit(typeSize.isAccessibilitySize ? 3 : 2)
                .minimumScaleFactor(0.8)
                .fixedSize(horizontal: false, vertical: true)
            RarityChip(rarity: rarity, onStage: true)
        }
    }

    private func stage(_ size: CGSize) -> some View {
        RadialGradient(colors: [Color(hex: 0x14402A), Color(hex: 0x07140D), Color(hex: 0x030705)],
                       center: UnitPoint(x: 0.5, y: 0.28), startRadius: 0, endRadius: max(size.width, size.height) * 0.85)
    }

    // MARK: - Sequence

    private func sync() {
        pulled = item
        pulledRarity = rarity
    }

    private func start() {
        sequence?.cancel()
        sequence = Task { await play() }
    }

    private func reset() {
        var t = Transaction()
        t.disablesAnimations = true
        withTransaction(t) {
            shown = false; minesPlaced = 0; lit = 0; ledOn = false; ledHot = false; minesGone = false
            push = 1; detonatedAt = nil; screenFlash = 0; ringOn = false; ring = 0
            doorFlight = 0; doorOpacity = 1; hingesOff = false; light = 0
            bottleIn = false; labelIn = false; finished = false
        }
    }

    /// Sleeps, then reports whether the sequence should keep going.
    private func pause(_ seconds: Double) async -> Bool {
        try? await Task.sleep(for: .seconds(seconds))
        return !Task.isCancelled
    }

    /// Holds the countdown, blinking steadily, until the pull is in.
    private func awaitPull() async -> Bool {
        while pulled == nil {
            ledOn = true
            Haptics.shared.armTick(progress: 0.6)
            guard await pause(0.07) else { return false }
            ledOn = false
            guard await pause(0.25) else { return false }
        }
        return true
    }

    private func play() async {
        reset()
        guard await pause(0.05) else { return }
        Haptics.shared.prepare()
        withAnimation(.timingCurve(0.23, 1, 0.32, 1, duration: 0.5)) { shown = true }

        if reduceMotion {
            await playReduced()
            return
        }

        guard await pause(0.45) else { return }

        // The mines clamp on, one per knob. Each lights its third of the rim.
        for i in 0..<3 {
            withAnimation(.spring(response: 0.3, dampingFraction: 0.6)) { minesPlaced = i + 1 }
            guard await pause(0.1) else { return }
            Haptics.shared.mineSet()
            withAnimation(.timingCurve(0.23, 1, 0.32, 1, duration: 0.32)) { lit = i + 1 }
            guard await pause(0.18) else { return }
        }
        guard await pause(0.15) else { return }

        // Arming: the lights blink in sync, faster and faster, while the camera creeps in.
        let countdown = Self.blinkGaps.reduce(0, +) + 0.12
        withAnimation(.timingCurve(0.77, 0, 0.175, 1, duration: countdown)) { push = 1.05 }
        for (i, gap) in Self.blinkGaps.enumerated() {
            ledOn = true
            Haptics.shared.armTick(progress: Double(i) / Double(Self.blinkGaps.count - 1))
            let on = min(0.07, gap * 0.45)
            guard await pause(on) else { return }
            ledOn = false
            guard await pause(gap - on) else { return }
        }
        guard await awaitPull() else { return }
        ledOn = true
        ledHot = true
        guard await pause(0.12) else { return }

        // Detonation. One full-screen flash for all three, so nothing strobes.
        Haptics.shared.detonate(count: 3, stagger: Self.chainStagger)
        detonatedAt = .now
        shakes += 1
        screenFlash = 0.7
        minesGone = true
        ledOn = false
        ledHot = false
        ringOn = true
        guard await pause(0.016) else { return }
        withAnimation(.easeOut(duration: 0.3)) { screenFlash = 0 }
        withAnimation(.easeOut(duration: 0.8)) { ring = 1 }
        // Blown off its hinges, straight at the camera.
        withAnimation(.timingCurve(0.23, 1, 0.32, 1, duration: 0.75)) { doorFlight = 1 }
        withAnimation(.timingCurve(0.23, 1, 0.32, 1, duration: 0.6)) { hingesOff = true }
        withAnimation(.spring(response: 0.5, dampingFraction: 0.7)) { push = 1 }
        guard await pause(0.2) else { return }
        withAnimation(.timingCurve(0.23, 1, 0.32, 1, duration: 1.0)) { light = 1 }
        guard await pause(0.3) else { return }

        // The pull emerges from the smoke.
        withAnimation(.timingCurve(0.23, 1, 0.32, 1, duration: 0.9)) { bottleIn = true }
        guard await pause(0.8) else { return }
        withAnimation(Motion.enter) { labelIn = true }
        guard await pause(0.5) else { return }
        finish()
        // Let the last of the smoke clear, then stop drawing it.
        guard await pause(1.2) else { return }
        detonatedAt = nil
    }

    private func playReduced() async {
        guard await pause(0.4) else { return }
        withAnimation(Motion.fade) { minesPlaced = 3; lit = 3 }
        guard await pause(0.4) else { return }
        for _ in 0..<3 {
            ledOn = true
            Haptics.shared.armTick(progress: 0.5)
            guard await pause(0.12) else { return }
            ledOn = false
            guard await pause(0.3) else { return }
        }
        guard await awaitPull() else { return }
        Haptics.shared.detonate(count: 1, stagger: 0)
        screenFlash = 0.4
        guard await pause(0.016) else { return }
        withAnimation(.easeOut(duration: 0.4)) {
            screenFlash = 0; minesGone = true; doorOpacity = 0; hingesOff = true; light = 1; bottleIn = true
        }
        guard await pause(0.4) else { return }
        withAnimation(Motion.fade) { labelIn = true }
        finish()
    }

    private func finish() {
        ringOn = false
        withAnimation(Motion.enter) { finished = true }
        onOpened?()
    }

    /// The purchase failed: the mines come off and the door stays shut.
    private func standDown() {
        sequence?.cancel()
        withAnimation(reduceMotion ? Motion.fade : Motion.standard) {
            shown = true; ledOn = false; ledHot = false; minesGone = true; lit = 0; push = 1
        }
    }

    private func skip() {
        sequence?.cancel()
        withAnimation(reduceMotion ? Motion.fade : Motion.standard) {
            shown = true; minesPlaced = 3; lit = 3; minesGone = true; ledOn = false; ledHot = false
            push = 1; screenFlash = 0; hingesOff = true; light = 1; bottleIn = true; labelIn = true
            if reduceMotion { doorOpacity = 0 } else { doorFlight = 1 }
        }
        detonatedAt = nil
        finish()
    }
}

/// QA entry for DEMO_SCREEN=vault-open: the sequence on its own, revealing a real catalog
/// bottle. DEMO_ITEM picks the bottle by key; the default is the most valuable bottle in
/// the Niche Reserve pool.
struct VaultOpeningDemo: View {
    private let pick = VaultOpeningDemo.resolve()

    var body: some View {
        if let pick {
            VaultOpeningView(item: pick.item, rarity: pick.rarity)
        } else {
            Theme.stage.ignoresSafeArea()
        }
    }

    private static func resolve() -> (item: ItemCard, rarity: Rarity)? {
        let key = Demo.value("DEMO_ITEM")
        let packs = MockCatalog.packs
        let pack = packs.first { p in
            if let key { return p.pool.contains { $0.item.key == key } }
            return p.slug == "niche-reserve"
        } ?? packs.first
        guard let pack else { return nil }
        let entry = key.flatMap { k in pack.pool.first { $0.item.key == k } }
            ?? pack.pool.max { $0.item.fmv < $1.item.fmv }
        guard let fragrance = entry?.item else { return nil }
        return (MockCatalog.card(for: fragrance, id: fragrance.key),
                MockCatalog.rarity(fmv: Cents(fragrance.fmv), price: Cents(pack.price)))
    }
}

// MARK: - Shake

/// The blast shaking the camera: a fast, decaying jolt. Amplitude scales with the vault,
/// so it feels the same on every screen size.
private struct Shake: ViewModifier {
    let trigger: Int
    let amplitude: CGFloat

    func body(content: Content) -> some View {
        let a = amplitude
        content.keyframeAnimator(initialValue: CGSize.zero, trigger: trigger) { view, offset in
            view.offset(offset)
        } keyframes: { _ in
            KeyframeTrack(\.width) {
                LinearKeyframe(a, duration: 0.04)
                LinearKeyframe(-0.8 * a, duration: 0.07)
                LinearKeyframe(0.62 * a, duration: 0.07)
                LinearKeyframe(-0.44 * a, duration: 0.08)
                LinearKeyframe(0.25 * a, duration: 0.09)
                LinearKeyframe(-0.12 * a, duration: 0.1)
                LinearKeyframe(0, duration: 0.12)
            }
            KeyframeTrack(\.height) {
                LinearKeyframe(-0.7 * a, duration: 0.05)
                LinearKeyframe(0.56 * a, duration: 0.07)
                LinearKeyframe(-0.38 * a, duration: 0.08)
                LinearKeyframe(0.25 * a, duration: 0.09)
                LinearKeyframe(-0.12 * a, duration: 0.1)
                LinearKeyframe(0, duration: 0.12)
            }
        }
    }
}

// MARK: - Door flight

/// The door torn off its hinges: it tumbles toward the camera, spinning, blurring as it
/// passes, and fades out over the second half of the flight.
private struct DoorFlight: ViewModifier, Animatable {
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

/// A disc mine: ridged steel rim, a pressure cap, and a red arming light.
private struct LandMine: View {
    let size: CGFloat
    var ledOn: Bool
    var hot: Bool

    var body: some View {
        let ledColor = hot ? Color(hex: 0xFFF4D6) : Color(hex: 0xFF3B30)
        ZStack {
            Circle()
                .fill(RadialGradient(colors: [Color(hex: 0x3D4434), Color(hex: 0x181C14)],
                                     center: UnitPoint(x: 0.35, y: 0.3), startRadius: 0, endRadius: size * 0.6))
            Circle()
                .strokeBorder(Color(hex: 0x5E6654), style: StrokeStyle(lineWidth: size * 0.1, dash: [size * 0.055, size * 0.045]))
            Circle().strokeBorder(Color.black.opacity(0.65), lineWidth: 1)
            Circle()
                .fill(LinearGradient(colors: [Color(hex: 0x737B66), Color(hex: 0x2A2F24)], startPoint: .top, endPoint: .bottom))
                .overlay(Circle().strokeBorder(Color.white.opacity(0.2), lineWidth: 0.75))
                .frame(width: size * 0.44, height: size * 0.44)
            Circle()
                .fill(ledOn ? ledColor : Color(hex: 0x3A0E0C))
                .frame(width: size * 0.16, height: size * 0.16)
            Circle()
                .fill(ledColor)
                .frame(width: size * (hot ? 0.9 : 0.55), height: size * (hot ? 0.9 : 0.55))
                .blur(radius: size * (hot ? 0.29 : 0.2))
                .opacity(ledOn ? 0.9 : 0)
                .blendMode(.plusLighter)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// Three mines going off in a chain, one Canvas: a white-hot core and a warm fireball
/// per mine, sparks on ballistic arcs, and dark smoke that rises and thins.
private struct Explosion: View {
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
            let elapsed = timeline.date.timeIntervalSince(start)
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

// MARK: - Frame

/// The fixed ring the door sits in: engraved steel and two hinges, which the blast tears off.
private struct VaultFrameBody: View {
    let d: CGFloat
    var hingesOff: Bool

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let outer = d * VaultMetrics.frame
        ZStack {
            Circle()
                .fill(RadialGradient(colors: [Color(hex: 0x1A2620), Color(hex: 0x0B110D)],
                                     center: UnitPoint(x: 0.35, y: 0.22), startRadius: 0, endRadius: outer * 0.75))
            GuillocheRosette(loops: 28, layers: 4, inner: 0.82, amplitude: 0.06)
                .stroke(Brand.green.opacity(0.10), lineWidth: 0.5)
            Circle().strokeBorder(Color.white.opacity(0.12), lineWidth: 1)
            Circle().strokeBorder(Brand.edge, lineWidth: max(1, d * 0.005)).opacity(0.35)
                .padding(d * 0.035)
        }
        .frame(width: outer, height: outer)
        .overlay {
            ForEach([-1.0, 1.0], id: \.self) { side in
                let flung = hingesOff && !reduceMotion
                RoundedRectangle(cornerRadius: d * 0.02, style: .continuous)
                    .fill(LinearGradient(colors: [Color(hex: 0x3A4A42), Color(hex: 0x141C18)], startPoint: .top, endPoint: .bottom))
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
private struct VaultFrameLip: View {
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

/// Inside the vault: receding walls, and light from deep inside once it's open.
private struct VaultInterior: View {
    let d: CGFloat
    let light: Double

    var body: some View {
        ZStack {
            Circle().fill(RadialGradient(colors: [Color(hex: 0x0E1A13), Color(hex: 0x020403)],
                                         center: .center, startRadius: 0, endRadius: d * 0.5))
            ForEach(1..<5, id: \.self) { i in
                Circle()
                    .strokeBorder(Color.white.opacity(0.03 + 0.04 * light), lineWidth: 1)
                    .frame(width: d * (1 - CGFloat(i) * 0.18), height: d * (1 - CGFloat(i) * 0.18))
            }
            RadialGradient(colors: [Brand.lime.opacity(0.7 * light), Brand.mint.opacity(0.4 * light), Brand.green.opacity(0.14 * light), .clear],
                           center: .center, startRadius: 0, endRadius: d * 0.5)
                .blendMode(.plusLighter)
            if light > 0 {
                LightRays(color: Brand.mint, intensity: 0.6 * light, rays: 16)
            }
            Motes(d: d, intensity: light)
        }
        .frame(width: d, height: d)
        .clipShape(Circle())
        .allowsHitTesting(false)
    }
}

/// Dust caught in the light, drifting out of the vault.
private struct Motes: View {
    let d: CGFloat
    var intensity: Double

    private struct Mote { let angle, speed, phase, size, wobble: Double }

    var body: some View {
        let motes: [Mote] = {
            var rng = SeededRandom(seed: 11)
            return (0..<44).map { _ in
                Mote(angle: rng.next(in: 0..<6.283), speed: rng.next(in: 0.08..<0.22), phase: rng.next(in: 0..<1),
                     size: rng.next(in: 0.8..<2.4), wobble: rng.next(in: 0..<6.283))
            }
        }()
        TimelineView(.animation(paused: intensity < 0.01)) { timeline in
            let t = timeline.date.timeIntervalSinceReferenceDate
            Canvas { ctx, size in
                let c = CGPoint(x: size.width / 2, y: size.height / 2)
                for m in motes {
                    let k = (t * m.speed + m.phase).truncatingRemainder(dividingBy: 1)
                    let r = d * 0.5 * k
                    let a = m.angle + sin(t * 0.7 + m.wobble) * 0.12
                    let p = CGPoint(x: c.x + r * cos(a), y: c.y + r * sin(a))
                    ctx.opacity = intensity * sin(.pi * k) * 0.9
                    let s = m.size * (0.6 + k) * d / 290
                    ctx.fill(Path(ellipseIn: CGRect(x: p.x - s, y: p.y - s, width: s * 2, height: s * 2)), with: .color(Brand.lime))
                }
            }
        }
        .blendMode(.plusLighter)
        .accessibilityHidden(true)
    }
}

// MARK: - Door

/// The locked door: bolts out, dial, three-spoke handle, W hub.
private struct VaultDoor: View {
    let d: CGFloat
    let lit: Int

    var body: some View {
        ZStack {
            // Bolts sit under the face, reaching into the frame's sockets: locked.
            ForEach(0..<VaultMetrics.bolts, id: \.self) { i in
                Capsule()
                    .fill(LinearGradient(colors: [Color(hex: 0xB7C7BF), Color(hex: 0x56665E)], startPoint: .top, endPoint: .bottom))
                    .overlay(Capsule().strokeBorder(Color.white.opacity(0.3), lineWidth: 0.75))
                    .frame(width: d * 0.13, height: d * 0.046)
                    .offset(x: d * 0.5)
                    .rotationEffect(.degrees(VaultMetrics.boltAngle(i)))
            }

            Circle().fill(RadialGradient(colors: [Color(hex: 0x1A2821), Color(hex: 0x09100C)],
                                         center: UnitPoint(x: 0.36, y: 0.28), startRadius: 0, endRadius: d * 0.62))
            GuillocheRosette(loops: 14, layers: 8, inner: 0.5, amplitude: 0.12)
                .stroke(Brand.green.opacity(0.09), lineWidth: 0.6)
                .padding(d * 0.07)

            Circle().strokeBorder(Color.white.opacity(0.06), lineWidth: d * 0.045)
            RimArcs(d: d, lit: lit)
            Circle().strokeBorder(Color.white.opacity(0.16), lineWidth: 1)

            Dial(d: d, lit: lit)
            Handle(d: d)
            Hub(d: d, lit: lit)
        }
        .frame(width: d, height: d)
    }
}

/// The rim in three arcs, one per mine. Each lights by sweeping clockwise.
private struct RimArcs: View {
    let d: CGFloat
    let lit: Int

    var body: some View {
        ZStack {
            ForEach(0..<3, id: \.self) { i in
                let from = Double(i) / 3 + 0.008
                let to = from + (lit > i ? 1.0 / 3 - 0.016 : 0)
                Circle().trim(from: from, to: to)
                    .stroke(Brand.edge, style: StrokeStyle(lineWidth: d * 0.018, lineCap: .round))
                Circle().trim(from: from, to: to)
                    .stroke(Brand.edge, style: StrokeStyle(lineWidth: d * 0.05, lineCap: .round))
                    .blur(radius: d * 0.028)
                    .opacity(0.7)
                    .blendMode(.plusLighter)
            }
        }
        .rotationEffect(.degrees(-90))
        .padding(d * 0.0225)
    }
}

private struct Dial: View {
    let d: CGFloat
    let lit: Int

    var body: some View {
        let s = d * 0.62
        ZStack {
            Circle().fill(Color(hex: 0x060A08))
            Circle().strokeBorder(Brand.edge, lineWidth: d * 0.03)
                .blur(radius: d * 0.02).opacity(0.5).blendMode(.plusLighter)
            Circle().strokeBorder(Brand.edge, lineWidth: d * 0.012)

            DialTicks(count: 60)
                .stroke(Brand.mint.opacity(0.6), style: StrokeStyle(lineWidth: max(1, d * 0.0048), lineCap: .round))
                .padding(s * 0.07)

            // Fixed index at twelve o'clock. Pops each time a mine clamps on.
            Triangle()
                .fill(Brand.lime)
                .frame(width: d * 0.045, height: d * 0.035)
                .keyframeAnimator(initialValue: 1.0, trigger: lit) { view, scale in
                    view.scaleEffect(scale, anchor: .top)
                } keyframes: { _ in
                    SpringKeyframe(1.5, duration: 0.12, spring: .snappy)
                    SpringKeyframe(1.0, duration: 0.3, spring: .bouncy)
                }
                .offset(y: -s * 0.5 - d * 0.005)
        }
        .frame(width: s, height: s)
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

    var body: some View {
        let s = d * 0.16
        ZStack {
            Circle().fill(Color(hex: 0x070B09))
            Circle().strokeBorder(Brand.edge, lineWidth: d * 0.03)
                .blur(radius: d * 0.02).opacity(0.25 + 0.15 * Double(lit)).blendMode(.plusLighter)
            Circle().strokeBorder(Brand.edge, lineWidth: d * 0.011)
            Text("W")
                .font(.system(size: d * 0.075, weight: .heavy, design: .rounded))
                .foregroundStyle(Color.white)
        }
        .frame(width: s, height: s)
        .accessibilityHidden(true)
    }
}
