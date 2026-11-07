import SwiftUI

/// The rip. Full-screen, always on the dark stage.
///
/// Beats: sealed pack (foil follows tilt) -> drag across the perforation to tear
/// (1:1 tracking, zipper haptics) -> strip flies off with release velocity ->
/// card rises from the opening, pack drops away -> build-up scaled to rarity
/// (edge trace, bloom, rays, heartbeat haptics) -> tap (or hold, for legendary)
/// to flip -> light burst + value count-up -> sell / vault / ship panel.
struct RipView: View {
    let pack: PackSummary
    var onClose: () -> Void
    var onAddFunds: (() -> Void)? = nil

    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var model: RipModel?
    @State private var tilt = TiltMotion()
    @State private var packImage: Image?

    // Tear
    @State private var tear: CGFloat = 0
    @State private var stripGone = false
    @State private var lastTick = 0
    @State private var awaitingResult = false
    @State private var openGlow: Double = 0

    // Sequence
    @State private var cardUp = false
    @State private var packAway = false
    @State private var build: Double = 0
    @State private var readyToFlip = false
    @State private var flipAngle: Double = 0
    @State private var revealed = false
    /// Liquid swing after the flip: starts tipped, springs back to level.
    @State private var slosh: CGFloat = 0
    /// Face-down corkscrew as the card rises out of the pack (degrees).
    @State private var riseSpin: Double = 0
    /// 0...1: the card hops toward the viewer while it spins face up.
    @State private var hop: Double = 0
    /// 0...1 after the reveal: the orbiting wisps fling out and dissolve.
    @State private var wispRelease: Double = 0
    /// In-plane twirl as a sold card spins into the balance pill (degrees).
    @State private var sellSpin: Double = 0
    @State private var tornAt: Date?
    @State private var pillCatch = 0
    /// The stage count-up and the panel's value are one number: it docks into the panel.
    @Namespace private var valueSpace
    /// Measured height of the decision panel, so the card can fit the space above it.
    @State private var panelHeight: CGFloat = 0
    @State private var burstAt: Date?
    @State private var flash: Double = 0
    @State private var count: Double = 0
    @State private var showPanel = false
    @State private var hold: Double = 0
    @State private var flyAway: FlyAway?
    @State private var showVerify = false

    enum FlyAway: Equatable { case toBalance, toVault }

    var body: some View {
        GeometryReader { geo in
            let packW = min(geo.size.width * 0.64, 290)
            let packH = packW / 0.66
            let cardW = min(geo.size.width * 0.6, 270)
            // With the panel up, the whole card fits the space between the top bar and the
            // panel: it steps back (scales) rather than hiding behind the sheet.
            let topChrome: CGFloat = 60
            let room = geo.size.height - panelHeight - topChrome - 28
            let cardScale = showPanel && panelHeight > 0 ? min(1, max(0.34, room / (cardW / CardMetrics.aspect))) : 1
            let stageCenter = CGPoint(
                x: geo.size.width / 2,
                y: showPanel && panelHeight > 0 ? topChrome + 10 + room / 2 : geo.size.height * 0.47
            )

            ZStack {
                StageBackground(rarity: pull?.rarity, build: hitBuild, revealed: revealed)
                    .ignoresSafeArea()

                // Light behind the card
                if let rarity = pull?.rarity, rarity.isHit, !reduceMotion {
                    LightRays(color: rarity.color, intensity: raysIntensity(rarity))
                        .frame(width: geo.size.width * 2, height: geo.size.width * 2)
                        .position(stageCenter)
                    Bloom(color: rarity.color, intensity: revealed ? 0.9 : hitBuild * 0.55)
                        .frame(width: geo.size.width * 1.6, height: geo.size.width * 1.6)
                        .position(stageCenter)
                }

                if let rarity = pull?.rarity, rarity.isHit, cardUp, !reduceMotion {
                    wisps(.behind, rarity: rarity, cardW: cardW, geo: geo)
                        .position(stageCenter)
                        .zIndex(0.5)
                }

                card(width: cardW, geo: geo)
                    .scaleEffect(flyAway == nil ? cardScale : 1)
                    .position(cardPosition(center: stageCenter, packH: packH, geo: geo))
                    .zIndex(1)

                if let rarity = pull?.rarity, rarity.isHit, cardUp, !reduceMotion {
                    wisps(.inFront, rarity: rarity, cardW: cardW, geo: geo)
                        .position(stageCenter)
                        .zIndex(1.5)
                }

                if let tornAt, !reduceMotion {
                    // A breath of scent escapes along the tear line.
                    MistPuff(color: PackTheme.forTier(pack.tier).foilLight, start: tornAt, width: packW)
                        .frame(width: packW * 1.25, height: 170)
                        .position(x: geo.size.width / 2 + packW * 0.06, y: geo.size.height * 0.47 - packH / 2 + packH * PackArt.tearLine - 85 + 12)
                        .zIndex(2.5)
                }

                if !packAway || !reduceMotion {
                    packStack(width: packW, height: packH)
                        .offset(y: packAway ? geo.size.height * 0.75 : 0)
                        .opacity(packAway ? 0 : 1)
                        .position(x: geo.size.width / 2, y: geo.size.height * 0.47)
                        .zIndex(2)
                }

                if let rarity = pull?.rarity, let burstAt, rarity.isHit, !reduceMotion {
                    ScentBurst(color: rarity.color, highlight: rarity.highlight, juice: pull?.item.bottle.juice ?? rarity.color,
                               droplets: flakeCount(rarity), glints: glintCount(rarity), start: burstAt, seed: UInt64(abs(pull?.id.hashValue ?? 7)))
                        .frame(width: geo.size.width, height: geo.size.height)
                        .position(x: geo.size.width / 2, y: stageCenter.y + geo.size.height * 0.03)
                        .zIndex(3)
                    FlashRing(color: rarity.highlight, progress: flash)
                        .frame(width: cardW, height: cardW)
                        .position(stageCenter)
                        .zIndex(3)
                }

                hintLayer(geo: geo, stageCenter: stageCenter, cardW: cardW)
                    .zIndex(4)

                VStack(spacing: 0) {
                    topBar
                    Spacer()
                    if showPanel, let pull, let model {
                        DecisionPanel(
                            pull: pull,
                            decision: model.decision,
                            onSell: { Task { await sell() } },
                            onVault: { Task { await vault() } },
                            onVerify: { showVerify = true },
                            onAgain: { again() },
                            onDone: onClose,
                            onDismissError: { model.clearDecisionError() },
                            maxHeight: geo.size.height * 0.66,
                            valueNamespace: reduceMotion ? nil : valueSpace
                        )
                        // Same cap as the stage hints: big enough to read, small enough that the
                        // item details and the actions fit together.
                        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { new in
                            withAnimation(Motion.sheet) { panelHeight = new }
                        }
                        .transition(reduceMotion ? .opacity : .move(edge: .bottom))
                    }
                }
                .zIndex(5)
            }
        }
        .environment(\.colorScheme, .dark)
        .background(Theme.stage)
        .statusBarHidden(false)
        .preferredColorScheme(.dark)
        .sensoryFeedback(.impact(weight: .light), trigger: readyToFlip) { _, new in new }
        .task { await start() }
        .onDisappear { tilt.stop() }
        .sheet(isPresented: $showVerify) {
            if let pull { PullFairnessSheet(pull: pull) }
        }
    }

    private var pull: PullView? { model?.pull }

    // MARK: - Pack

    @ViewBuilder
    private func packStack(width w: CGFloat, height h: CGFloat) -> some View {
        let tearY = h * PackArt.tearLine
        let art = packImage.map { AnyView($0.resizable().interpolation(.high)) }
            ?? AnyView(PackArt(name: pack.name, tier: pack.tier, price: pack.priceCents, showTearGuide: true))
        let theme = PackTheme.forTier(pack.tier)

        ZStack(alignment: .topLeading) {
            // Body below the perforation
            art.frame(width: w, height: h)
                .mask(alignment: .topLeading) { Rectangle().frame(width: w, height: h - tearY).offset(y: tearY) }

            // Attached part of the strip (right of the tear front)
            art.frame(width: w, height: h)
                .mask(alignment: .topLeading) {
                    Rectangle().frame(width: max(w * (1 - tear), 0), height: tearY + 1).offset(x: w * tear)
                }
                .offset(stripGone ? CGSize(width: w * 1.3, height: -h * 0.55) : .zero)
                .rotationEffect(.degrees(stripGone ? 24 : 0), anchor: .leading)
                .opacity(stripGone ? 0 : 1)

            // Torn part peels up from its hinge at the tear front
            art.frame(width: w, height: h)
                .mask(alignment: .topLeading) {
                    TornEdgeMask(width: w * tear, height: tearY + 1)
                }
                .rotationEffect(.degrees(stripGone ? 38 : -7 * Double(tear)), anchor: UnitPoint(x: tear, y: PackArt.tearLine))
                .offset(stripGone ? CGSize(width: w * 1.1, height: -h * 0.7) : CGSize(width: 0, height: -(3 + 12 * tear)))
                .opacity(stripGone ? 0 : 1)

            // Foil light that tracks tilt over the whole pack
            PackShape(toothDepth: w * 0.022)
                .fill(LinearGradient(stops: [
                    .init(color: theme.foilLight.opacity(0), location: max(0, 0.2 + tilt.tilt.width * 0.35)),
                    .init(color: theme.foilLight.opacity(0.18), location: min(1, 0.38 + tilt.tilt.width * 0.35)),
                    .init(color: theme.foilLight.opacity(0), location: min(1, 0.56 + tilt.tilt.width * 0.35)),
                ], startPoint: .topLeading, endPoint: .bottomTrailing))
                .blendMode(.plusLighter)
                .frame(width: w, height: h)
                .mask(alignment: .topLeading) { Rectangle().frame(width: w, height: h - tearY).offset(y: tearY) }
                .allowsHitTesting(false)

            // Light leaking at the tear front, and out of the opening once torn
            Circle()
                .fill(RadialGradient(colors: [.white.opacity(0.9), theme.foilLight.opacity(0.4), .clear], center: .center, startRadius: 0, endRadius: 26))
                .frame(width: 52, height: 52)
                .position(x: w * tear, y: tearY)
                .opacity(tear > 0.02 && !stripGone ? 1 : 0)
                .blendMode(.plusLighter)
                .allowsHitTesting(false)
            Ellipse()
                .fill(RadialGradient(colors: [.white.opacity(0.85), theme.foilLight.opacity(0.35), .clear], center: .center, startRadius: 0, endRadius: w * 0.6))
                .frame(width: w * 1.3, height: w * 0.5)
                .position(x: w / 2, y: tearY)
                .opacity(openGlow)
                .blendMode(.plusLighter)
                .allowsHitTesting(false)
        }
        .frame(width: w, height: h)
        .rotation3DEffect(.degrees(Double(tilt.tilt.width) * 6), axis: (0, 1, 0), perspective: 0.6)
        .rotation3DEffect(.degrees(Double(-tilt.tilt.height) * 4), axis: (1, 0, 0), perspective: 0.6)
        .contentShape(Rectangle())
        .gesture(tearGesture(width: w), isEnabled: !stripGone && model?.purchaseError == nil)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(pack.name) pack")
        .accessibilityHint("Swipe right across the top to open")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { completeTear(velocity: 0) }
    }

    private func tearGesture(width w: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 4)
            .onChanged { value in
                let raw = value.translation.width / (w * 0.86)
                let p = raw > 1 ? 1 + Motion.rubberband(raw - 1, dimension: 1) * 0.1 : max(0, raw)
                tear = min(p, awaitingResult ? 0.93 : 1.0)
                let bucket = Int(tear * 14)
                if bucket != lastTick, tear > 0 {
                    lastTick = bucket
                    Haptics.shared.tearTick(progress: Double(tear))
                }
            }
            .onEnded { value in
                let projected = (value.translation.width + Motion.project(velocity: value.velocity.width)) / (w * 0.86)
                if projected >= 0.75 {
                    completeTear(velocity: value.velocity.width)
                } else {
                    lastTick = 0
                    withAnimation(Motion.standard) { tear = 0 }
                }
            }
    }

    private func completeTear(velocity: CGFloat) {
        guard !stripGone else { return }
        guard pull != nil else {
            // Purchase still in flight: hold the strip just short of the end.
            awaitingResult = true
            withAnimation(Motion.standard) { tear = 0.93 }
            return
        }
        awaitingResult = false
        Haptics.shared.tearComplete()
        withAnimation(reduceMotion ? Motion.fade : Motion.momentum) {
            tear = 1
            stripGone = true
        }
        withAnimation(.easeOut(duration: 0.12)) { openGlow = 1 }
        if !reduceMotion { tornAt = Date() }
        Task {
            try? await Task.sleep(for: .milliseconds(140))
            withAnimation(.easeOut(duration: 0.6)) { openGlow = 0 }
            withAnimation(reduceMotion ? Motion.fade : .spring(response: 0.55, dampingFraction: 0.78)) { cardUp = true }
            // Two face-down turns on the way up, launched at speed so it never eases in.
            if !reduceMotion { withAnimation(SpinPlan.rise.animation) { riseSpin = SpinPlan.rise.degrees } }
            try? await Task.sleep(for: .milliseconds(260))
            withAnimation(reduceMotion ? Motion.fade : .spring(response: 0.6, dampingFraction: 1)) { packAway = true }
            // Land when the corkscrew squares up to the viewer, not on a guessed delay.
            let squared = reduceMotion ? 0.52 : SpinPlan.rise.time(toPass: SpinPlan.rise.degrees - 8) + 0.14
            try? await Task.sleep(for: .seconds(max(0.12, squared - 0.4)))
            Haptics.shared.land()
            await buildUp()
        }
    }

    // MARK: - Card

    @ViewBuilder
    private func card(width: CGFloat, geo: GeometryProxy) -> some View {
        let rarity = pull?.rarity ?? .common
        Group {
            if let pull {
                FlipCard(angle: flipAngle) {
                    ItemFrontCard(item: pull.item, rarity: rarity, tilt: tilt.tilt, slosh: slosh)
                } back: {
                    CardBack(tint: rarity.isHit && build > 0 ? rarity.highlight : Color(hex: 0xBFC4CB))
                        .overlay {
                            // Overlay, so the trace takes the card's exact bounds.
                            if rarity.isHit, !revealed {
                                EdgeTrace(color: rarity.color, highlight: rarity.highlight, intensity: hitBuild)
                            }
                        }
                }
            } else {
                CardBack()
            }
        }
        .frame(width: width)
        .modifier(FaceDownSpin(angle: riseSpin))
        .modifier(Tremble(amount: pull?.rarity == .legendary && !revealed && !reduceMotion ? hitBuild : 0))
        .scaleEffect(1 + hop * (pull?.rarity == .legendary ? 0.14 : 0.09))
        .offset(y: -hop * (pull?.rarity == .legendary ? 44 : 30))
        .rotationEffect(.degrees(sellSpin))
        .scaleEffect(flyAway == nil ? 1 : 0.16)
        .opacity(cardUp || reduceMotion ? (flyAway == nil ? 1 : 0) : (stripGone ? 1 : 0))
        .contentShape(Rectangle())
        .onTapGesture { if readyToFlip, pull?.rarity != .legendary { flip() } }
        .onLongPressGesture(minimumDuration: 0.9, maximumDistance: 30) {
            if readyToFlip, pull?.rarity == .legendary { flip() }
        } onPressingChanged: { pressing in
            guard readyToFlip, pull?.rarity == .legendary else { return }
            if pressing {
                Haptics.shared.heartbeat(beats: 1, intensity: 0.6)
                withAnimation(.linear(duration: 0.9)) { hold = 1 }
            } else if !revealed {
                withAnimation(Motion.standard) { hold = 0 }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(revealed ? "\(pull?.item.title ?? ""), \(pull?.rarity.label ?? ""), worth \(pull?.fmvAtRevealCents.formatted ?? "")" : "Face-down card")
        .accessibilityAddTraits(readyToFlip && !revealed ? .isButton : [])
        .accessibilityAction { if readyToFlip { flip() } }
    }

    private func cardPosition(center: CGPoint, packH: CGFloat, geo: GeometryProxy) -> CGPoint {
        switch flyAway {
        case .toBalance: return CGPoint(x: geo.size.width - 64, y: geo.safeAreaInsets.top + 6)
        case .toVault: return CGPoint(x: geo.size.width / 2, y: geo.size.height + 80)
        case nil: break
        }
        if cardUp { return center }
        // Tucked inside the pack, just under the opening.
        return CGPoint(x: geo.size.width / 2, y: geo.size.height * 0.47 - packH * 0.08)
    }

    // MARK: - Build-up and reveal

    private var hitBuild: Double { (pull?.rarity.isHit ?? false) ? build : 0 }

    private func raysIntensity(_ r: Rarity) -> Double {
        switch r {
        case .legendary: revealed ? 0.55 : build * 0.4
        case .epic: revealed ? 0.4 : build * 0.25
        default: revealed ? 0.2 : 0
        }
    }

    private func flakeCount(_ r: Rarity) -> Int {
        switch r { case .legendary: 150; case .epic: 100; default: 60 }
    }

    private func glintCount(_ r: Rarity) -> Int {
        switch r { case .legendary: 28; case .epic: 14; default: 6 }
    }

    private func wisps(_ layer: ScentWisps.Layer, rarity: Rarity, cardW: CGFloat, geo: GeometryProxy) -> some View {
        let cardH = cardW / CardMetrics.aspect
        return ScentWisps(
            layer: layer, color: rarity.color, highlight: rarity.highlight,
            count: rarity == .legendary ? 6 : rarity == .epic ? 4 : 3,
            intensity: hitBuild, release: wispRelease, cardSize: CGSize(width: cardW, height: cardH)
        )
        .frame(width: geo.size.width, height: cardH * 1.7)
    }

    private func buildUp() async {
        guard let rarity = pull?.rarity else { return }
        let (duration, beats): (Double, Int) = switch rarity {
        case .common, .uncommon: (0, 0)
        case .rare: (0.8, 1)
        case .epic: (1.4, 2)
        case .legendary: (2.1, 3)
        }
        if beats > 0 {
            Haptics.shared.heartbeat(beats: beats, intensity: rarity == .legendary ? 1 : 0.8)
            withAnimation(.easeIn(duration: duration)) { build = 1 }
            try? await Task.sleep(for: .seconds(duration))
        }
        withAnimation(Motion.standard) { readyToFlip = true }
        #if DEBUG
        if Demo.ripReaches("revealed") {
            try? await Task.sleep(for: .milliseconds(500))
            flip()
        }
        #endif
    }

    private func flip() {
        guard let pull, !revealed, readyToFlip else { return }
        readyToFlip = false
        hold = 0
        let rarity = pull.rarity
        let countDuration: Double = switch rarity {
        case .common: 0.5
        case .uncommon: 0.7
        case .rare: 0.9
        case .epic: 1.2
        case .legendary: 1.6
        }
        // Bigger hits get more turns. The spin is the lead; every accent lands on the
        // frame its face squares up, not on the tap.
        let plan = reduceMotion ? nil : SpinPlan.reveal(rarity)
        let faceUp: Double
        if reduceMotion {
            withAnimation(Motion.fade) { flipAngle = 180 }
            faceUp = 0
        } else if let plan {
            withAnimation(plan.animation) { flipAngle = plan.degrees }
            withAnimation(Motion.enter) { hop = 1 }
            slosh = 1 // centrifugal: the juice rides up one wall while it spins
            faceUp = plan.time(toPass: plan.degrees - 90)
        } else {
            withAnimation(Motion.flip) { flipAngle = 180 }
            slosh = 1
            faceUp = 0.15
        }
        Task {
            try? await Task.sleep(for: .seconds(faceUp))
            revealed = true
            Haptics.shared.reveal(rarity)
            if !reduceMotion {
                // Caught: the hop lands with a little bounce and the liquid swings back to level.
                withAnimation(.spring(duration: 0.5, bounce: 0.3)) { hop = 0 }
                withAnimation(.spring(response: 0.75, dampingFraction: 0.32)) { slosh = 0 }
            }
            if rarity.isHit {
                burstAt = Date()
                flash = 0
                withAnimation(.easeOut(duration: 0.8)) { flash = 1 }
                withAnimation(.timingCurve(0.23, 1, 0.32, 1, duration: 0.9)) { wispRelease = 1 }
            }
            withAnimation(.timingCurve(0.23, 1, 0.32, 1, duration: countDuration)) { count = 1 }
            try? await Task.sleep(for: .seconds(countDuration * 0.75))
            #if DEBUG
            if Demo.ripStage == "revealed" { return }
            #endif
            withAnimation(reduceMotion ? Motion.fade : Motion.sheet) { showPanel = true }
            #if DEBUG
            if Demo.ripStage == "sold" || Demo.ripStage == "vaulted" {
                try? await Task.sleep(for: .milliseconds(900))
                if Demo.ripStage == "sold" { await sell() } else { await vault() }
            }
            #endif
        }
    }

    // MARK: - Decisions

    private func sell() async {
        guard let model else { return }
        await model.sell()
        if case .sold = model.decision {
            Haptics.shared.success()
            withAnimation(reduceMotion ? Motion.fade : Motion.momentum) {
                flyAway = .toBalance
                if !reduceMotion { sellSpin = 540 }
            }
            // The pill catches the card as it arrives.
            try? await Task.sleep(for: .milliseconds(reduceMotion ? 0 : 300))
            pillCatch += 1
        } else if case .failed = model.decision {
            Haptics.shared.error()
        }
    }

    private func vault() async {
        guard let model else { return }
        await model.keepInVault()
        if case .vaulted = model.decision {
            Haptics.shared.tap()
            withAnimation(reduceMotion ? Motion.fade : Motion.momentum) {
                flyAway = .toVault
                if !reduceMotion { riseSpin += 360 }
            }
        }
    }

    private func again() {
        model?.reset()
        withAnimation(reduceMotion ? Motion.fade : Motion.sheet) { showPanel = false }
        tear = 0; stripGone = false; lastTick = 0; awaitingResult = false
        cardUp = false; build = 0; readyToFlip = false; flipAngle = 0; revealed = false; slosh = 0
        riseSpin = 0; hop = 0; wispRelease = 0; sellSpin = 0; tornAt = nil; panelHeight = 0
        burstAt = nil; flash = 0; count = 0; hold = 0; flyAway = nil
        packAway = true
        withAnimation(reduceMotion ? Motion.fade : Motion.momentum.delay(0.1)) { packAway = false }
        Task { await model?.buy() }
    }

    // MARK: - Chrome and hints

    private var topBar: some View {
        HStack {
            Button(action: onClose) {
                Image(systemName: "xmark")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(Theme.stageText)
                    .frame(width: 36, height: 36)
                    .background(Color.white.opacity(0.08), in: .circle)
                    .overlay { Circle().strokeBorder(Theme.stageHairline) }
            }
            .buttonStyle(.pressable)
            .accessibilityLabel("Close")
            Spacer()
            VStack(spacing: 2) {
                Text(pack.name).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.stageText)
                    .lineLimit(1).minimumScaleFactor(0.8)
                Text(pack.priceCents.formatted).font(.ripCaption).foregroundStyle(Theme.stageSecondary).monospacedDigit()
            }
            Spacer()
            // Money never truncates; the pack name gives way first.
            BalancePill(balance: app.balance)
                .keyframeAnimator(initialValue: 1.0, trigger: pillCatch) { content, scale in
                    content.scaleEffect(scale)
                } keyframes: { _ in
                    CubicKeyframe(1.12, duration: 0.12)
                    SpringKeyframe(1.0, duration: 0.45, spring: .bouncy)
                }
                .layoutPriority(1)
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        // Stage chrome, like a media viewer's: grows with text size up to a point, then holds.
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }

    @ViewBuilder
    private func hintLayer(geo: GeometryProxy, stageCenter: CGPoint, cardW: CGFloat) -> some View {
        let bottomY = geo.size.height * 0.84
        Group {
        if let error = model?.purchaseError {
            PurchaseErrorView(error: error, onRetry: { Task { await model?.buy() } }, onAddFunds: onAddFunds, onClose: onClose)
                .padding(.horizontal, 24)
                .position(x: geo.size.width / 2, y: bottomY)
                .transition(.opacity)
        } else if !stripGone {
            HStack(spacing: 8) {
                Image(systemName: "hand.draw")
                Text(awaitingResult ? "Opening…" : "Swipe across the top to tear")
            }
            .font(.ripSubheadline.weight(.medium))
            .foregroundStyle(Theme.stageSecondary)
            .opacity(tear > 0.05 && !awaitingResult ? 0 : 1)
            .animation(Motion.fade, value: tear > 0.05)
            .position(x: geo.size.width / 2, y: bottomY)
        } else if readyToFlip && !revealed {
            VStack(spacing: 10) {
                if pull?.rarity == .legendary {
                    HoldRing(progress: hold, color: Rarity.legendary.color)
                    Text("Press and hold to reveal").font(.ripSubheadline.weight(.semibold)).foregroundStyle(Rarity.legendary.highlight)
                } else {
                    Text("Tap to reveal").font(.ripSubheadline.weight(.medium)).foregroundStyle(Theme.stageSecondary)
                }
            }
            .position(x: geo.size.width / 2, y: bottomY)
            .transition(.opacity)
        } else if revealed, let pull, !showPanel || flyAway == nil {
            if !showPanel {
                VStack(spacing: 6) {
                    RarityChip(rarity: pull.rarity, onStage: true)
                    CountingValue(progress: count, target: pull.fmvAtRevealCents)
                        .matchedGeometryEffect(id: "pull-value", in: valueSpace, properties: .position)
                }
                .position(x: geo.size.width / 2, y: bottomY)
                .transition(.opacity)
            }
        }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
    }

    // MARK: - Lifecycle

    private func start() async {
        if model == nil {
            model = RipModel(pack: pack, api: app.api, onBalance: { app.apply(balance: $0) }, onHoldingsChanged: { app.holdingsChanged() })
        }
        Haptics.shared.prepare()
        if !reduceMotion { tilt.start() }
        let renderer = ImageRenderer(content: PackArt(name: pack.name, tier: pack.tier, price: pack.priceCents, showTearGuide: true).frame(width: 290, height: 290 / 0.66))
        renderer.scale = 3
        if let ui = renderer.uiImage { packImage = Image(uiImage: ui) }
        await model?.buy()
        if awaitingResult, pull != nil { completeTear(velocity: 0) }
        if awaitingResult, model?.purchaseError != nil {
            awaitingResult = false
            withAnimation(Motion.standard) { tear = 0 }
        }
        #if DEBUG
        if pull != nil, Demo.ripStage == "tearing" {
            try? await Task.sleep(for: .milliseconds(500))
            tear = 0.55
        } else if pull != nil, Demo.ripReaches("building") {
            try? await Task.sleep(for: .milliseconds(700))
            for step in 1...20 {
                tear = CGFloat(step) / 20 * 0.8
                try? await Task.sleep(for: .milliseconds(28))
            }
            completeTear(velocity: 900)
        }
        #endif
    }
}

// MARK: - Pieces

/// Ragged bottom edge for the torn-off part of the strip.
private struct TornEdgeMask: View {
    let width: CGFloat
    let height: CGFloat

    var body: some View {
        Path { p in
            guard width > 0 else { return }
            p.move(to: .zero)
            p.addLine(to: CGPoint(x: width, y: 0))
            p.addLine(to: CGPoint(x: width, y: height))
            var x = width
            var up = true
            while x > 0 {
                x -= 3.5
                p.addLine(to: CGPoint(x: max(x, 0), y: height + (up ? -2.5 : 0.5)))
                up.toggle()
            }
            p.closeSubpath()
        }
        .frame(width: max(width, 0.1), height: height + 2, alignment: .topLeading)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// Subtle tremble while a legendary builds, so the card feels like it's straining.
private struct Tremble: ViewModifier {
    var amount: Double

    func body(content: Content) -> some View {
        if amount <= 0 {
            content
        } else {
            TimelineView(.animation) { t in
                let s = t.date.timeIntervalSinceReferenceDate
                content
                    .rotationEffect(.degrees(sin(s * 38) * 0.7 * amount))
                    .offset(x: sin(s * 51) * 1.2 * amount)
            }
        }
    }
}

private struct HoldRing: View {
    var progress: Double
    let color: Color

    var body: some View {
        ZStack {
            Circle().stroke(Color.white.opacity(0.12), lineWidth: 3)
            Circle().trim(from: 0, to: progress).stroke(color, style: StrokeStyle(lineWidth: 3, lineCap: .round)).rotationEffect(.degrees(-90))
        }
        .frame(width: 34, height: 34)
    }
}

/// The dark stage, with a cool spotlight that warms toward the rarity color.
private struct StageBackground: View {
    let rarity: Rarity?
    let build: Double
    let revealed: Bool

    var body: some View {
        ZStack {
            Theme.stage
            RadialGradient(colors: [Color(hex: 0x1C1D21), Theme.stage], center: UnitPoint(x: 0.5, y: 0.38), startRadius: 20, endRadius: 520)
            if let rarity, rarity.isHit {
                RadialGradient(colors: [rarity.color.opacity(0.22 * (revealed ? 1 : build)), .clear], center: UnitPoint(x: 0.5, y: 0.42), startRadius: 0, endRadius: 480)
            }
        }
    }
}

private struct PurchaseErrorView: View {
    let error: APIError
    var onRetry: () -> Void
    var onAddFunds: (() -> Void)?
    var onClose: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Text(error.localizedDescription)
                .font(.ripSubheadline)
                .foregroundStyle(Theme.stageText)
                .multilineTextAlignment(.center)
            AdaptiveStack(horizontalAlignment: .leading, spacing: 10) {
                if error.code == "INSUFFICIENT_FUNDS", let onAddFunds {
                    Button("Add funds", action: onAddFunds).buttonStyle(.primary)
                } else if error.code == nil || error.code == "PRICE_CHANGED" {
                    Button("Try again", action: onRetry).buttonStyle(.primary)
                }
                Button("Close", action: onClose).buttonStyle(.secondary)
            }
        }
        .padding(18)
        .surfaceCard(radius: Theme.radiusLarge, fill: Color.white.opacity(0.05))
    }
}
