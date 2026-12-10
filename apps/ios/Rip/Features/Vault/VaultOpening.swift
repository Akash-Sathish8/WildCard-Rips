import SwiftUI

/// Where the bottle goes once the pull is decided.
enum VaultExit: Equatable { case toBalance, toVault }

/// The vault opening, on the always-dark stage. Every pack opens this way.
///
/// Three acts, each slower or faster than the one before it on purpose:
///
/// 1. Set. Three mines are thrown at the door and clamp onto the handle's knobs. Each one
///    lands sooner after the last, kicks the door, and lights a third of the rim.
/// 2. Tension. The mines count down. Their lights blink faster, the door's own lights run
///    from mint to red, the stage darkens, the camera creeps in and starts to tremble. Then
///    everything stops: the lights burn white and light is drawn into the mines. (If the
///    purchase is still in flight, the countdown holds at its fastest until it lands.)
/// 3. Release and reveal. The mines go off in a chain (one flash, fireballs, sparks, smoke,
///    shake) and blow the door off its hinges, straight at the camera. The vault is left
///    full of smoke, and a shape stands in it. The light inside climbs the tiers one color
///    at a time and stops at the pull's own; only then does the key light find the bottle,
///    and it comes forward out of the vault and holds there before anything else is asked
///    of you.
///
/// How far the light climbs, and how long the bottle is held, grow with the tier: a common
/// is over quickly, a legendary takes its time.
///
/// Tap during the sequence to skip to the end once the pull is in. Under Reduce Motion
/// nothing flies, shakes or climbs: the mines fade in, blink slowly, one soft flash, and the
/// door fades away to the bottle in its tier's light.
struct VaultOpeningView: View {
    /// The pull. nil while the purchase is in flight: the mines arm and hold their countdown
    /// until it lands.
    var item: ItemCard?
    var rarity: Rarity?
    /// The purchase failed: the mines stand down and the door stays shut.
    var failed = false
    /// Standalone keeps the bottle's name and a Replay button under the vault. In the pack
    /// opening, the decision panel takes over from the caption instead.
    var standalone = true
    /// Space kept clear above and below the vault (the opening's top bar and its panel).
    var reserved = EdgeInsets()
    /// Set once the pull is sold or kept: the bottle leaves for the balance or the collection.
    var exit: VaultExit? = nil
    var onOpened: (() -> Void)? = nil
    /// Off where the opening is only an illustration (How it works): no haptics, no sound.
    var haptics = true
    /// Scales every beat; below 1 plays faster.
    var pace: Double = 1
    /// Plays again after a beat, for as long as it's on screen.
    var loops = false
    /// Names the pull under the bottle once it's revealed. Off for the small illustration.
    var caption = true
    /// The opening's panel is on its way up and carries the name now: the caption steps aside.
    var panelUp = false
    /// A repeat opening ("Open another"): the build-up plays quicker. The reveal never does.
    var quick = false
    /// The vault's metal: the pack's (VaultFinish.forPack). Steel when absent.
    var vaultFinish: VaultFinish = .steel

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.vanityStage) private var vanityStage

    /// The pull, mirrored into state so the running sequence sees it arrive.
    @State private var pulled: ItemCard?
    @State private var pulledRarity: Rarity?
    @State private var shown = false

    // Mines
    @State private var minesThrown = 0
    @State private var minesLanded = 0
    @State private var mineHits: [Date?] = [nil, nil, nil]
    @State private var lit = 0
    @State private var ledOn = false
    @State private var ledSolo: Int?
    @State private var ledHot = false
    @State private var charge: Double = 0
    @State private var minesGone = false

    // The scene's light before the blast
    @State private var heat: Double = 0
    @State private var dim: Double = 0
    /// The brand's green on the stage. It goes out with the door.
    @State private var ambient: Double = 1

    // Camera
    @State private var push: CGFloat = 1
    @State private var kicks = 0
    @State private var rattle: Double = 0
    @State private var shakes = 0

    // Blast
    @State private var detonatedAt: Date?
    /// The explosion is still being drawn.
    @State private var exploding = false
    @State private var screenFlash: Double = 0
    @State private var ringOn = false
    @State private var ring: Double = 0
    @State private var doorFlight: Double = 0
    @State private var doorOpacity: Double = 1
    @State private var hingesOff = false
    @State private var scorch: Double = 0

    // The vault's air and light after it
    @State private var atmosphere = false
    @State private var particles = false
    @State private var smoke: Double = 0
    @State private var light: Double = 0
    @State private var surge: Double = 0
    @State private var wash: Double = 0
    @State private var tier = 0
    @State private var pings: [VaultPing] = []

    // The tell (VaultFlags.tell) and the legendary second vault (VaultFlags.secondVault)
    @State private var tell: Double = 0
    @State private var inner: Double = 0
    @State private var innerDial: Double = 0
    @State private var innerBolts: Double = 0
    @State private var innerSeam: Double = 0
    @State private var innerSwing: Double = 0

    // The bottle
    @State private var silhouette = false
    @State private var revealed = false
    @State private var forward = false
    @State private var glint: Double = 0
    @State private var bob = false
    @State private var revealAt: Date?
    @State private var labelIn = false
    /// Measured, so the vault can leave the caption exactly the room it needs.
    @State private var captionHeight: CGFloat = 0
    @State private var finished = false
    @State private var sequence: Task<Void, Never>?
    /// The sequence's time: real, or the frozen run's virtual clock (DEMO_FREEZE_AT).
    @State private var clock = VaultClock()
    /// When the caption came in, on the clock (frozen runs hold its entrance there).
    @State private var labelAt: Double = 0

    /// Time between blinks as the mines count down.
    private static let blinkGaps: [Double] = [0.40, 0.34, 0.29, 0.24, 0.20, 0.165, 0.135, 0.11, 0.09, 0.075]
    /// Time the light holds on each tier before it climbs to the next. Each wait is longer
    /// than the last: the higher it goes, the less sure the next step feels.
    private static let climbGaps: [Double] = [0.38, 0.46, 0.56, 0.68]
    private static let chainStagger = 0.06
    /// Between the vault's frame and the caption under it.
    private static let captionGap: CGFloat = 22

    /// How brightly the vault ends up lit, and how much of its color reaches the stage. A
    /// common gets a quiet light; the room only fills for the top tiers.
    private static func glow(rank: Int) -> Double { [0.7, 0.85, 0.95, 1.0, 1.06][min(max(rank, 0), 4)] }
    private static func spill(rank: Int) -> Double { [0.5, 0.75, 0.9, 1.0, 1.0][min(max(rank, 0), 4)] }

    /// How long the bottle is left alone on the stage before the panel comes for it.
    private static func hold(rank: Int) -> Double { 0.85 + 0.2 * Double(rank) }

    var body: some View {
        // A column, not fixed positions: whatever sits below (the button, or the opening's
        // panel) takes the height it needs, and the vault scales into what's left. The column
        // lives inside the safe area; only the stage and the flash run to the screen's edges.
        VStack(spacing: 0) {
            GeometryReader { box in
                // The caption hangs just under the vault. The vault sits in the middle of
                // its space when there's room for both, and moves up when there isn't.
                let captioned = standalone || (caption && reserved.bottom == 0)
                let below = captioned ? captionHeight + Self.captionGap : 0
                let d = max(0, min(box.size.width * 0.72, (box.size.height - below) / (VaultMetrics.frame + 0.12)))
                let frame = d * VaultMetrics.frame
                let y = min(box.size.height / 2, box.size.height - below - frame / 2)
                vault(d: d)
                    .scaleEffect(push)
                    .modifier(CameraRattle(rattle: rattle, amplitude: d / 15))
                    .modifier(Shake(trigger: shakes, amplitude: d / 18, frozenAt: clock.sinceFrozen(detonatedAt)))
                    // Each mine that lands knocks the whole door back a hair.
                    .modifier(DoorKick(trigger: kicks, frozenAt: clock.sinceFrozen(mineHits.compactMap(\.self).max())))
                    .scaleEffect(shown ? 1 : 0.94)
                    .opacity(shown ? 1 : 0)
                    .position(x: box.size.width / 2, y: y)

                if captioned {
                    captionBlock
                        .padding(.horizontal, 24)
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { captionHeight = $0 }
                        .frame(width: box.size.width)
                        .offset(y: y + frame / 2 + Self.captionGap)
                        .transition(.opacity)
                }
            }

            if standalone {
                replayButton
                    .padding(.top, 24)
                    .opacity(finished ? 1 : 0)
                    .offset(y: finished ? 0 : 8)
                    .allowsHitTesting(finished)
                    .accessibilityHidden(!finished)
            }
        }
        .padding(.top, 8 + reserved.top)
        .padding(.bottom, 16 + reserved.bottom)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background { stage.ignoresSafeArea() }
        .overlay { Color.white.opacity(screenFlash).ignoresSafeArea().allowsHitTesting(false) }
        .contentShape(Rectangle())
        .onTapGesture { if !finished, pulled != nil, !failed { skip() } }
        .onAppear {
            sync()
            start()
        }
        .task { await Self.warmShaders() }
        .onChange(of: item?.id) { sync() }
        .onChange(of: failed) { if failed { standDown() } }
        // Once the bottle has left, the empty vault's light settles.
        .onChange(of: exit) {
            guard exit != nil else { return }
            // The bottle's idle bob stops with it (a non-repeating animation ends the loop).
            withAnimation(.easeOut(duration: 0.7).paced) { light = 0.5; wash *= 0.6; bob = false }
        }
        .onDisappear {
            sequence?.cancel()
            feel(.hush)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
        // VoiceOver hears the pull once the reveal has played (a label change alone isn't read).
        .onChange(of: finished) { _, done in
            if done, caption, !loops, pulled != nil { AccessibilityNotification.Announcement(accessibilityText).post() }
        }
    }

    private var accessibilityText: String {
        guard finished, let item = pulled, let rarity = pulledRarity else { return "Opening the vault" }
        return "Vault open. \(item.display.brand ?? "") \(item.display.name), \(rarity.label)"
    }

    private var rank: Int { pulledRarity?.rank ?? 0 }

    // MARK: - The vault

    private func vault(d: CGFloat) -> some View {
        // The stage's light (wash, interior, glow, smoke, the bottle's light) is the kit's: mint,
        // then volt for the top tiers. The rarity hue stays on the climbing rim pings, the chip
        // and the stamp (design review 8). The detonation's own fire is drawn elsewhere, unchanged.
        let glow = VaultLight.glow(tier: tier, vanity: vanityStage)
        let tint = glow
        return ZStack {
            TintWash(d: d, amount: wash, tint: glow)
            VaultFrameBody(d: d, hingesOff: hingesOff, scorch: scorch, finish: vaultFinish)
            VaultInterior(d: d, light: light, tint: tint)
            VaultFrameLip(d: d)

            if atmosphere {
                // The caustic pool comes up with the reveal, where the bottle's foot stands, and
                // leaves with the bottle.
                VaultGlow(d: d, light: light * (1 + 0.55 * surge), tint: glow, still: reduceMotion,
                          caustic: reduceMotion || !revealed || exit != nil ? 0 : 0.3 + 0.12 * Double(rank),
                          // The light through a bottle's juice, or off a product's colour; anything else throws plain light.
                          juice: pulled.flatMap { $0.display.art.kind == ItemArt.object ? nil : $0.stageTint } ?? .white,
                          floorY: 2 * (forward ? -0.012 : 0.05) + VaultMetrics.revealBox(aspect: pulled?.display.aspect).height * (forward ? (reserved.bottom > 0 ? VaultMetrics.heroTight : VaultMetrics.hero) : 0.82))
            }

            bottle(d: d, tint: tint)

            if atmosphere {
                VaultSmoke(d: d, blastAt: detonatedAt, smoke: smoke, light: light * (1 + 0.55 * surge), tint: tint, still: reduceMotion)
            }

            if inner > 0 {
                InnerVaultDoor(d: d, appear: inner, dial: innerDial, bolts: innerBolts, seam: innerSeam, swing: innerSwing,
                               light: VaultLight.color(tier: 4).color)
            }

            VaultDoor(d: d, lit: lit, heat: heat, finish: vaultFinish, tell: tell, tellColor: VaultLight.color(tier: rank).color)
                .modifier(DoorFlight(progress: doorFlight, d: d))
                .opacity(doorOpacity)

            ForEach(0..<3, id: \.self) { i in
                mine(i, d: d)
            }

            if let detonatedAt, exploding, !reduceMotion {
                Explosion(start: detonatedAt, d: d, stagger: Self.chainStagger)
                    .frame(width: d * 3, height: d * 3)
            }
            if ringOn {
                FlashRing(color: Brand.volt, progress: ring)
                    .frame(width: d * 1.4, height: d * 1.4)
            }

            VaultParticles(d: d, active: particles, mineHits: mineHits, pings: pings, revealAt: revealAt,
                           revealColor: RGB(pulledRarity?.highlight ?? .white), rank: rank)
        }
        .frame(width: d * VaultMetrics.frame, height: d * VaultMetrics.frame)
    }

    private func mine(_ i: Int, d: CGFloat) -> some View {
        let at = VaultMetrics.knob(i, d: d)
        let angle = VaultMetrics.knobAngles[i] * .pi / 180
        let size = d * VaultMetrics.mine
        return ZStack {
            LandMine(size: size, ledOn: ledOn || ledSolo == i, hot: ledHot)
            ChargeRing(size: size, progress: charge)
        }
        // It bites, and gives a little.
        .modifier(MineBite(trigger: minesLanded > i, frozenAt: clock.sinceFrozen(mineHits[i])))
        .modifier(MineThrow(progress: minesThrown > i || reduceMotion ? 1 : 0, from: CGPoint(x: cos(angle), y: sin(angle)), d: d))
        .opacity(minesGone || (reduceMotion && minesThrown <= i) ? 0 : 1)
        .offset(x: at.x, y: at.y)
    }

    /// The pull. A silhouette in the smoke until the light settles, then lit and brought
    /// forward: bigger than the mouth of the vault, so it stands in front of it.
    @ViewBuilder
    private func bottle(d: CGFloat, tint: RGB) -> some View {
        if let item = pulled {
            // As glass, lit by the vault's light; the top tiers split it into colour.
            // A legendary's glints twinkle around the bottle, so they go when it leaves.
            ItemVisual(item: item, glint: reduceMotion || exit != nil ? nil : glint,
                       glass: GlassStyle(env: tint.color, envStrength: (revealed ? 1 : 0.35) * (0.8 + 0.12 * Double(rank)),
                                         dispersion: rank == 4 ? 1 : rank == 3 ? 0.6 : 0))
                .frame(width: d * VaultMetrics.revealBox(aspect: item.display.aspect).width,
                       height: d * VaultMetrics.revealBox(aspect: item.display.aspect).height)
                .brightness(revealed ? 0 : -1)
                // The vault's light wrapping around its edges.
                .shadow(color: tint.color.opacity(revealed ? 0.42 : 0.9), radius: d * (revealed ? 0.07 : 0.03))
                // With the panel up there's less room, and the vault gives more of it to the bottle.
                .scaleEffect(forward ? (reserved.bottom > 0 ? VaultMetrics.heroTight : VaultMetrics.hero) : 0.82)
                .offset(y: d * (forward ? -0.012 : 0.05))
                .offset(y: d * (bob ? -0.012 : 0.012))
                .opacity(silhouette ? 1 : 0)
                // Sold: up to the balance. Kept: down into the collection.
                .scaleEffect(exit == nil || reduceMotion ? 1 : 0.3)
                .offset(reduceMotion ? .zero : exitOffset(d))
                .opacity(exit == nil ? 1 : 0)
        }
    }

    private func exitOffset(_ d: CGFloat) -> CGSize {
        switch exit {
        case .toBalance: CGSize(width: d * 0.5, height: -d * 1.6)
        case .toVault: CGSize(width: 0, height: d * 1.7)
        case nil: .zero
        }
    }

    private var stage: some View {
        GeometryReader { geo in
            ZStack {
                Color(hex: 0x030504)
                // The kit's spotlight (Brand.spotlight) before the blast; after it, the tier's light
                // takes the stage.
                RadialGradient(stops: Brand.spotlight,
                               center: UnitPoint(x: 0.5, y: 0.3), startRadius: 0, endRadius: max(geo.size.width, geo.size.height) * 0.85)
                    .opacity(ambient)
                Color.black.opacity(dim)
            }
        }
    }

    // MARK: - Caption

    /// The pull's name under the vault. A two-line name's worth of space is held from the
    /// first frame, whatever the name turns out to be, so nothing moves when it arrives.
    private var captionBlock: some View {
        VStack(spacing: 8) {
            Text("W").font(.ripCaption)
            Text("W\nW").font(.ripProductDisplay).lineLimit(2)
            RarityChip(rarity: .common, onStage: true)
        }
        .hidden()
        .frame(maxWidth: .infinity)
        .overlay(alignment: .top) {
            if let item = pulled, let rarity = pulledRarity {
                itemLabel(item, rarity)
            }
        }
        .accessibilityHidden(true)
    }

    private func itemLabel(_ item: ItemCard, _ rarity: Rarity) -> some View {
        let up = labelIn && (standalone || !panelUp)
        let rise = Animation.timingCurve(0.23, 1, 0.32, 1, duration: 0.55)
        return VStack(spacing: 8) {
            if let brand = item.display.brand {
                Text(brand.uppercased())
                    .font(.ripCaption)
                    .tracking(1.4)
                    .foregroundStyle(rarity.highlight.opacity(0.85))
                    .opacity(up ? 1 : 0)
                    .offset(y: up || reduceMotion ? 0 : 8)
                    .animation(rising(reduceMotion ? Motion.fade : rise.paced, up), value: up)
            }
            Text(item.display.name)
                .font(.ripProductDisplay)
                .foregroundStyle(Theme.stageText)
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
                .opacity(up ? 1 : 0)
                .offset(y: up || reduceMotion ? 0 : 12)
                .blur(radius: up || reduceMotion ? 0 : 6)
                .animation(rising(reduceMotion ? Motion.fade : rise.delay(up ? 0.07 : 0).paced, up), value: up)
            RarityChip(rarity: rarity, onStage: true)
                .opacity(up ? 1 : 0)
                .scaleEffect(up || reduceMotion ? 1 : 0.8)
                .animation(up && !reduceMotion && clock.frozen
                    ? clock.heldSpring(response: 0.4, dampingFraction: 0.6, delay: 0.2, since: labelAt)
                    : rising(reduceMotion ? Motion.fade : Animation.spring(response: 0.4, dampingFraction: 0.6).delay(up ? 0.2 : 0).paced, up), value: up)
        }
    }

    /// The caption's entrance, held at the frozen moment in a frozen run.
    private func rising(_ animation: Animation, _ up: Bool) -> Animation {
        up ? clock.held(animation, since: labelAt) : animation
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

    // MARK: - Sequence

    private func sync() {
        pulled = item
        pulledRarity = rarity
    }

    private func start() {
        sequence?.cancel()
        sequence = Task { await play() }
    }

    /// Changes state with no animation: a cut, not a move.
    private func snap(_ changes: () -> Void) {
        var t = Transaction()
        t.disablesAnimations = true
        withTransaction(t, changes)
    }

    private func reset() {
        clock.reset()
        snap {
            shown = false
            minesThrown = 0; minesLanded = 0; mineHits = [nil, nil, nil]; lit = 0
            ledOn = false; ledSolo = nil; ledHot = false; charge = 0; minesGone = false
            heat = 0; dim = 0; ambient = 1
            push = 1; rattle = 0
            detonatedAt = nil; exploding = false; screenFlash = 0; ringOn = false; ring = 0
            doorFlight = 0; doorOpacity = 1; hingesOff = false; scorch = 0
            atmosphere = false; particles = false; smoke = 0; light = 0; surge = 0; wash = 0; tier = 0; pings = []
            tell = 0; inner = 0; innerDial = 0; innerBolts = 0; innerSeam = 0; innerSwing = 0
            silhouette = false; revealed = false; forward = reduceMotion; glint = 0; bob = false; revealAt = nil
            labelIn = false; finished = false
        }
    }

    /// Haptics and sound for one beat. Nothing when the opening is only an illustration.
    private func feel(_ beat: VaultBeat) {
        guard haptics else { return }
        beat.fire()
    }

    /// A length of time at this opening's pace.
    private func t(_ seconds: Double) -> Double { Demo.seconds(seconds * pace) }

    /// Sleeps, then reports whether the sequence should keep going.
    private func pause(_ seconds: Double) async -> Bool {
        await clock.pause(t(seconds))
    }

    /// An animation of the sequence: as is, or held at the frozen moment (DEMO_FREEZE_AT).
    private func held(_ animation: Animation) -> Animation { clock.held(animation) }

    /// Holds the countdown at its fastest until the pull is in.
    private func awaitPull() async -> Bool {
        while pulled == nil {
            if clock.frozen {
                // Frozen: the purchase counts as in by the end of the countdown.
                try? await Task.sleep(for: .milliseconds(50))
                if Task.isCancelled { return false }
                continue
            }
            ledOn = true
            feel(.tick(reduceMotion ? 0.5 : 1))
            guard await pause(reduceMotion ? 0.12 : 0.05) else { return false }
            ledOn = false
            guard await pause(reduceMotion ? 0.34 : 0.075) else { return false }
        }
        return true
    }

    private func play() async {
        reset()
        guard await pause(0.05) else { return }
        feel(.prepare)
        withAnimation(held(.timingCurve(0.23, 1, 0.32, 1, duration: t(0.7)))) { shown = true }

        if reduceMotion {
            await playReduced()
            await again()
            return
        }

        // A repeat opening gets to the blast sooner. Nothing after the blast is ever hurried.
        let build = quick ? 0.72 : 1.0
        guard await pause(0.5 * build) else { return }
        particles = true

        // 1. Three mines, thrown at the door. Each lands sooner after the last.
        for i in 0..<3 {
            withAnimation(held(.timingCurve(0.55, 0, 0.95, 0.5, duration: t(0.24)))) { minesThrown = i + 1 }
            guard await pause(0.24) else { return }
            mineHits[i] = clock.now
            kicks += 1
            minesLanded = i + 1
            ledSolo = i
            feel(.mine(i, vaultFinish.id))
            withAnimation(held(.timingCurve(0.23, 1, 0.32, 1, duration: t(0.42)))) { lit = i + 1 }
            guard await pause(0.12) else { return }
            ledSolo = nil
            guard await pause([0.26, 0.20, 0.24][i] * build) else { return }
        }

        // Armed: all three chirp together, twice.
        for _ in 0..<2 {
            ledOn = true
            feel(.tick(0.2))
            guard await pause(0.06) else { return }
            ledOn = false
            guard await pause(0.09) else { return }
        }
        guard await pause(0.26 * build) else { return }

        // 2. The countdown. Lights, color, camera and tremor tighten together.
        let gaps = Self.blinkGaps.map { $0 * build }
        let countdown = t(gaps.reduce(0, +))
        feel(.countdown(countdown))
        withAnimation(held(.timingCurve(0.5, 0, 0.9, 0.6, duration: countdown))) { push = 1.13; heat = 1; dim = 0.4 }
        withAnimation(held(.easeIn(duration: countdown * 0.45).delay(countdown * 0.55))) { rattle = 1 }
        for (i, gap) in gaps.enumerated() {
            ledOn = true
            feel(.tick(Double(i) / Double(gaps.count - 1)))
            let on = min(0.07, gap * 0.45)
            guard await pause(on) else { return }
            ledOn = false
            guard await pause(gap - on) else { return }
        }
        guard await awaitPull() else { return }

        // 3. The held breath. The lights stop blinking and burn white, the tremor stops,
        // and light is drawn into each mine.
        ledOn = true
        ledHot = true
        atmosphere = true
        feel(.hold(t(0.44)))
        withAnimation(held(.easeOut(duration: t(0.1)))) { rattle = 0 }
        withAnimation(held(.timingCurve(0.5, 0, 0.9, 0.5, duration: t(0.44)))) { charge = 1; push = 1.17; dim = 0.62 }
        // The tell (off unless VaultFlags.tell): only for a pull that really is epic or legendary.
        if VaultFlags.tell && rank >= 3 {
            withAnimation(held(.easeIn(duration: t(0.44)))) { tell = 1 }
        }
        guard await pause(0.44) else { return }

        // 4. Detonation. One full-screen flash for all three, so nothing strobes.
        feel(.blast(count: 3, stagger: Self.chainStagger))
        detonatedAt = clock.now
        exploding = true
        shakes += 1
        screenFlash = 0.7
        minesGone = true
        ledOn = false
        ledHot = false
        ringOn = true
        snap { smoke = 1 }
        guard await pause(0.016) else { return }
        withAnimation(held(.easeOut(duration: t(0.3)))) { screenFlash = 0 }
        withAnimation(held(.easeOut(duration: t(0.8)))) { ring = 1 }
        // Blown off its hinges, straight at the camera.
        withAnimation(held(.timingCurve(0.23, 1, 0.32, 1, duration: t(0.75)))) { doorFlight = 1 }
        withAnimation(held(.timingCurve(0.23, 1, 0.32, 1, duration: t(0.6)))) { hingesOff = true }
        withAnimation(clock.heldSpring(response: t(0.5), dampingFraction: 0.7)) { push = 1 }
        withAnimation(held(.easeOut(duration: t(0.4)))) { heat = 0; dim = 0.2; scorch = 1; ambient = 0.2 }
        if tell > 0 { withAnimation(held(.easeOut(duration: t(0.3)))) { tell = 0 } }
        guard await pause(0.2) else { return }

        // 5. The vault stands open, full of smoke, and its own light comes up behind it.
        let climb = Self.climbGaps.prefix(rank).reduce(0, +)
        withAnimation(held(.easeOut(duration: t(0.8)))) { light = 0.62; wash = 0.45; dim = 0.1 }
        guard await pause(0.45) else { return }

        // A shape in the smoke, and the camera drawn in toward it.
        snap { lit = 0; doorOpacity = 0 }
        withAnimation(held(.easeOut(duration: t(0.8)))) { silhouette = true; smoke = 0.62 }
        withAnimation(held(.easeInOut(duration: t(1.3 + climb)))) { push = 1.07 }
        guard await pause(0.8) else { return }

        // 6. The light climbs the tiers, one color at a time, and stops at this bottle's.
        for step in stride(from: 1, through: rank, by: 1) {
            pings.append(VaultPing(at: clock.now, color: VaultLight.color(tier: step)))
            feel(.tier(step))
            withAnimation(held(.easeOut(duration: t(0.14)))) { tier = step; surge = 1; smoke = 0.62 - 0.07 * Double(step) }
            guard await pause(0.14) else { return }
            withAnimation(held(.easeOut(duration: t(0.5)))) { surge = 0 }
            guard await pause(Self.climbGaps[step - 1] - 0.14) else { return }
        }
        // Long enough to know it isn't climbing again.
        guard await pause(rank == 0 ? 0.5 : 0.14) else { return }

        // 6b. Legendary only: a second vault stands in the smoke. The light has already said
        // legendary; this is the celebration, not a hint. Its dial spins, its bolts draw back one
        // by one, light breaks round its edge and it swings open on its hinge.
        if VaultFlags.secondVault && rank == 4 {
            feel(.inner(.appear))
            withAnimation(held(.easeOut(duration: t(0.3)))) { silhouette = false }
            withAnimation(held(.easeOut(duration: t(0.55)))) { inner = 1; smoke = 0.42 }
            guard await pause(0.6) else { return }
            feel(.inner(.unlock))
            withAnimation(held(.timingCurve(0.6, 0, 0.2, 1, duration: t(0.85)))) { innerDial = 1 }
            guard await pause(0.85) else { return }
            for i in 0..<4 {
                feel(.inner(.bolt(i)))
                withAnimation(held(.timingCurve(0.23, 1, 0.32, 1, duration: t(0.14)))) { innerBolts = Double(i + 1) }
                guard await pause(0.17) else { return }
            }
            withAnimation(held(.easeIn(duration: t(0.45)))) { innerSeam = 1; surge = 0.6 }
            guard await pause(0.45) else { return }
            feel(.inner(.open))
            withAnimation(held(.timingCurve(0.23, 1, 0.32, 1, duration: t(0.75)))) { innerSwing = 1 }
            withAnimation(held(.easeOut(duration: t(0.35)))) { silhouette = true }
            withAnimation(held(.easeOut(duration: t(0.6)))) { surge = 0 }
            guard await pause(0.3) else { return }
        }

        // 7. The reveal. The key light finds the bottle and it comes forward out of the
        // vault, while the vault itself falls back behind it.
        let reveal = clock.now
        snap { revealAt = reveal; ringOn = false }
        feel(.reveal(rank))
        withAnimation(held(.timingCurve(0.23, 1, 0.32, 1, duration: t(0.6)))) {
            revealed = true; light = Self.glow(rank: rank); wash = Self.spill(rank: rank); smoke = 0.16; dim = 0; ambient = 0
        }
        if inner > 0 { withAnimation(held(.easeOut(duration: t(0.4)))) { inner = 0 } }
        withAnimation(clock.heldSpring(response: t(0.85), dampingFraction: 0.66)) { forward = true }
        withAnimation(clock.heldSpring(response: t(0.9), dampingFraction: 1)) { push = 0.96 }
        withAnimation(held(.timingCurve(0.4, 0, 0.2, 1, duration: t(0.95)).delay(t(0.18)))) { glint = 1 }
        withAnimation(held(.easeOut(duration: t(0.12)))) { surge = 1 }
        guard await pause(0.14) else { return }
        withAnimation(held(.easeOut(duration: t(0.9)))) { surge = 0 }
        guard await pause(0.4) else { return }
        labelAt = clock.elapsed
        labelIn = true
        // The last of the blast's smoke has cleared: stop drawing it.
        exploding = false

        // Leave it alone for a moment. The better the pull, the longer.
        guard await pause(Self.hold(rank: rank)) else { return }
        finish()
        await again()
    }

    /// When looping: hold on the open vault, then play it all again.
    private func again() async {
        guard loops, await pause(2.2) else { return }
        start()
    }

    private func playReduced() async {
        guard await pause(0.4) else { return }
        withAnimation(held(Motion.fade)) { minesThrown = 3; minesLanded = 3; lit = 3 }
        guard await pause(0.5) else { return }
        for _ in 0..<3 {
            ledOn = true
            feel(.tick(0.5))
            guard await pause(0.14) else { return }
            ledOn = false
            guard await pause(0.34) else { return }
        }
        guard await awaitPull() else { return }
        atmosphere = true
        feel(.blast(count: 1, stagger: 0))
        withAnimation(held(.easeOut(duration: t(0.15)))) { screenFlash = 0.35 }
        guard await pause(0.15) else { return }
        withAnimation(held(.easeOut(duration: t(0.6)))) {
            screenFlash = 0; minesGone = true; doorOpacity = 0; hingesOff = true; scorch = 1
            light = 0.6; wash = 0.45; smoke = 0.3; silhouette = true; ambient = 0.2
        }
        guard await pause(0.8) else { return }
        // The light settles straight on the tier's color.
        feel(.reveal(rank))
        withAnimation(held(.easeOut(duration: t(0.6)))) {
            tier = rank; revealed = true; light = Self.glow(rank: rank); wash = Self.spill(rank: rank); smoke = 0.16; ambient = 0
        }
        guard await pause(0.5) else { return }
        labelAt = clock.elapsed
        labelIn = true
        guard await pause(Self.hold(rank: rank)) else { return }
        finish()
    }

    private func finish() {
        withAnimation(held(Motion.enter)) { finished = true }
        // The room fades once the bottle has been left alone a while.
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(1.5))
            feel(.settle)
        }
        if !reduceMotion {
            // It never quite stands still.
            withAnimation(clock.heldRepeat(duration: t(3.4))) { bob = true }
        }
        onOpened?()
    }

    /// The purchase failed: the mines come off and the door stays shut.
    private func standDown() {
        sequence?.cancel()
        feel(.hush)
        withAnimation(reduceMotion ? Motion.fade : Motion.standard) {
            shown = true; ledOn = false; ledSolo = nil; ledHot = false; charge = 0; minesGone = true; lit = 0
            heat = 0; dim = 0; rattle = 0; push = 1
        }
    }

    /// Straight to the open vault and the bottle, with the reveal's ring as the payoff.
    private func skip() {
        sequence?.cancel()
        feel(.hush)
        let now = clock.now
        snap {
            detonatedAt = nil; exploding = false; ringOn = false; mineHits = [nil, nil, nil]; pings = []
            atmosphere = true; particles = !reduceMotion; revealAt = now
        }
        withAnimation(reduceMotion ? Motion.fade : Motion.standard) {
            shown = true
            minesThrown = 3; minesLanded = 3; lit = 0; minesGone = true
            ledOn = false; ledSolo = nil; ledHot = false; charge = 0
            heat = 0; dim = 0; ambient = 0; rattle = 0; push = reduceMotion ? 1 : 0.96
            screenFlash = 0; doorOpacity = 0; hingesOff = true; scorch = 1
            tier = rank; light = Self.glow(rank: rank); surge = 0; wash = Self.spill(rank: rank); smoke = 0.16
            silhouette = true; revealed = true; forward = true; glint = 1
            tell = 0; inner = 0; innerSwing = 1
        }
        feel(.reveal(rank))
        labelIn = true
        finish()
    }
}

/// QA entry for DEMO_SCREEN=vault-open: the sequence on its own, revealing a real catalog
/// bottle. DEMO_ITEM picks the bottle by key; the default is the most valuable bottle in
/// the Ace pool.
struct VaultOpeningDemo: View {
    private let pick = VaultOpeningDemo.resolve()

    var body: some View {
        if let pick {
            VaultOpeningView(item: pick.item, rarity: pick.rarity, vaultFinish: pick.finish)
        } else {
            Theme.stage.ignoresSafeArea()
        }
    }

    private static func resolve() -> (item: ItemCard, rarity: Rarity, finish: VaultFinish)? {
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
        let rarity = Demo.value("DEMO_RARITY").flatMap(Rarity.init(rawValue:))
            ?? MockCatalog.rarity(fmv: Cents(fragrance.fmv), price: Cents(pack.price))
        // DEMO_FINISH=steel|bronze|gold|obsidian, else the pack's own vault.
        let finish = VaultFinish.named(Demo.value("DEMO_FINISH"))
            ?? VaultFinish.forPack(tier: pack.tier, price: Cents(pack.price))
        return (MockCatalog.card(for: fragrance, id: fragrance.key), rarity, finish)
    }
}
