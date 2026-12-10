import SwiftUI

/// Opening a pack. Every pack opens the same way: the vault.
///
/// The purchase starts the moment this screen appears, while three mines clamp onto the
/// vault door and arm; they blow once the pull is in, the door comes off its hinges, and the
/// bottle that was pulled stands in the lit vault. Then the decision panel rises: sell it
/// back, keep it in the vault, or ship it. Selling sends the bottle up to the
/// balance; keeping drops it into the vault.
struct RipView: View {
    let pack: PackSummary
    /// The odds the player picked on the pack page.
    var volatility: Volatility = .classic
    var onClose: () -> Void
    var onAddFunds: (() -> Void)? = nil

    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.requireAccount) private var requireAccount
    @State private var model: RipModel?
    /// Bumped by "Open another" and by retrying a failed purchase: a fresh, locked vault.
    @State private var run = 0
    @State private var showPanel = false
    /// Measured height of the decision panel; the vault steps back to fit above it.
    @State private var panelHeight: CGFloat = 0
    @State private var exit: VaultExit?
    @State private var pillCatch = 0
    @State private var showVerify = false
    @State private var shipping = false
    /// Shipped while the ship sheet was up: the bottle leaves the stage once the sheet closes.
    @State private var exitAfterShipping = false

    /// Height of the top bar, kept clear above the vault: measured, since it grows with the text size.
    @State private var topBarHeight: CGFloat = 52
    /// The balance pill's width: the centred title keeps clear of it on both sides.
    @State private var pillWidth: CGFloat = 96

    var body: some View {
        GeometryReader { geo in
            ZStack {
                VaultOpeningView(
                    item: pull?.item,
                    rarity: pull?.rarity,
                    failed: model?.purchaseError != nil,
                    standalone: false,
                    reserved: EdgeInsets(top: topBarHeight, leading: 0, bottom: showPanel ? panelHeight : 0, trailing: 0),
                    exit: exit,
                    onOpened: { opened() },
                    panelUp: showPanel,
                    quick: run > 0,
                    vaultFinish: VaultFinish.forPack(tier: pack.tier, price: pack.priceCents)
                )
                .id(run)

                VStack(spacing: 0) {
                    topBar
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { topBarHeight = $0 }
                    Spacer(minLength: 0)
                    if let error = model?.purchaseError {
                        PurchaseErrorView(error: error, onRetry: { retry() }, onAddFunds: onAddFunds, onClose: onClose, onSignIn: {
                            // The session ended mid-rip: close the stage, then the sign-in sheet over the pack.
                            onClose()
                            let gate = requireAccount
                            Task { try? await Task.sleep(for: .milliseconds(450)); gate() }
                        })
                            .padding(.horizontal, Theme.margin)
                            .padding(.bottom, 24)
                            .transition(.opacity)
                    }
                    if showPanel, let pull, let model {
                        DecisionPanel(
                            pull: pull,
                            decision: model.decision,
                            onSell: { Task { await sell() } },
                            onVault: { Task { await vault() } },
                            onVerify: { showVerify = true },
                            onShip: { shipping = true },
                            onAgain: { again() },
                            onDone: onClose,
                            onDismissError: { model.clearDecisionError() },
                            onOfferExpired: { Task { await model.refreshOffer() } },
                            maxHeight: geo.size.height * 0.62
                        )
                        .accessibilityIdentifier("decision-panel")
                        // Big enough to read, small enough that the details and actions fit.
                        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { new in
                            withAnimation(Motion.sheet) { panelHeight = new }
                        }
                        .transition(reduceMotion ? .opacity : .move(edge: .bottom))
                    }
                }
                .animation(Motion.fade, value: model?.purchaseError != nil)
            }
        }
        .environment(\.colorScheme, .dark)
        // A For Her pack's rip is lit in the vanity's rose and champagne.
        .environment(\.vanityStage, PackLook.isVanity(pack.palette))
        .background(PackLook.isVanity(pack.palette) ? VanityStageLight.stage : Theme.stage)
        .preferredColorScheme(.dark)
        .task { await start() }
        .hapticFeedback(.error, trigger: model?.purchaseError != nil) { _, failed in failed }
        .sheet(isPresented: $showVerify) {
            if let pull { PullFairnessSheet(pull: pull) }
        }
        .sheet(isPresented: $shipping, onDismiss: { afterShipping() }) {
            if let pull { ShipSheet(pull: pull) { res in shipped(res) } }
        }
    }

    private var pull: PullView? { model?.pull }

    private var titleStack: some View {
        VStack(spacing: 2) {
            Text(pack.name)
                .brandDisplay(15, relativeTo: .subheadline, tracking: Brand.Tracking.packName)
                .foregroundStyle(PackTheme.forTier(pack.tier, palette: pack.palette).tierStyle)
                .lineLimit(1).minimumScaleFactor(0.8)
            Text("\(pack.shelfLabel ?? "") · \(pack.priceCents.formatted)\(volatility == .classic ? "" : " · \(volatility.label)")")
                .font(.ripCaption).foregroundStyle(Theme.stageSecondary).monospacedDigit()
                .lineLimit(1).minimumScaleFactor(0.8)
        }
    }

    private var topBar: some View {
        // Centred on the screen, as a navigation title is, clear of the wider side (the balance).
        // A ZStack, not an overlay, so a title that grows with the text size grows the bar too.
        ZStack {
            // Centred on the screen when it fits; at the largest text sizes, centred in the space
            // between the close button and the balance rather than cut short.
            ViewThatFits(in: .horizontal) {
                titleStack.fixedSize().padding(.horizontal, max(56, pillWidth + 16) + 8)
                titleStack.padding(.leading, 12 + 44 + 8).padding(.trailing, pillWidth + 16 + 8)
            }
            HStack {
                Button(action: onClose) {
                    Image(systemName: "xmark")
                }
                // Drawn at the full 44 pt, the same height as the balance pill across from it.
                .buttonStyle(.stageIcon)
                .accessibilityLabel("Close")
                Spacer(minLength: 8)
                // Money never truncates; the pack name gives way first.
                BalancePill(balance: app.balance)
                    .keyframeAnimator(initialValue: 1.0, trigger: pillCatch) { content, scale in
                        content.scaleEffect(scale)
                    } keyframes: { _ in
                        CubicKeyframe(1.12, duration: Demo.seconds(0.12))
                        SpringKeyframe(1.0, duration: Demo.seconds(0.45), spring: Spring.bouncy.paced)
                    }
                    .layoutPriority(1)
                    .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { pillWidth = $0 }
            }
            .padding(.leading, 12)
            .padding(.trailing, 16)
        }
        .padding(.top, 4)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
    }

    // MARK: - Flow

    private func start() async {
        if model == nil {
            model = RipModel(pack: pack, volatility: volatility, api: app.api, onBalance: { app.apply(balance: $0) }, onHoldingsChanged: { app.holdingsChanged() })
        }
        Haptics.shared.prepare()
        Sounds.shared.prepare()
        // The model owns the purchase task, so closing the rip now doesn't cancel it.
        model?.buy()
    }

    private func opened() {
        withAnimation(reduceMotion ? Motion.fade : Motion.sheet) { showPanel = true }
        #if DEBUG
        if Demo.ripStage == "sold" || Demo.ripStage == "vaulted" {
            Task {
                // After the value has finished counting up.
                try? await Task.sleep(for: .seconds(Demo.seconds(3)))
                if Demo.ripStage == "sold" { await sell() } else { await vault() }
            }
        }
        #endif
    }

    private func sell() async {
        guard let model else { return }
        await model.sell()
        if case .sold = model.decision {
            Haptics.shared.success()
            Sounds.shared.play(.landWin, volume: 0.7)
            withAnimation(reduceMotion ? Motion.fade : Motion.momentum) { exit = .toBalance }
            // The pill catches the bottle as it arrives.
            try? await Task.sleep(for: .seconds(Demo.seconds(reduceMotion ? 0 : 0.3)))
            pillCatch += 1
        } else if case .failed = model.decision {
            Haptics.shared.error()
        }
    }

    /// The ship request finished: apply it at once (only if it is this rip's pull), even when the
    /// sheet was already closed. The bottle leaves the stage once the sheet is gone.
    private func shipped(_ res: ShipResponse) {
        guard let model, model.markShipped(res) else { return }
        if shipping { exitAfterShipping = true } else { leaveAfterShipping() }
    }

    /// The ship sheet closed: if the bottle is on its way, it leaves the stage like a kept one.
    private func afterShipping() {
        guard exitAfterShipping else { return }
        leaveAfterShipping()
    }

    private func leaveAfterShipping() {
        exitAfterShipping = false
        Sounds.shared.play(.landEven, volume: 0.8)
        withAnimation(reduceMotion ? Motion.fade : Motion.momentum) { exit = .toVault }
    }

    private func vault() async {
        guard let model else { return }
        await model.keepInVault()
        if case .vaulted = model.decision {
            Haptics.shared.keep()
            Sounds.shared.play(.landEven, volume: 0.8)
            withAnimation(reduceMotion ? Motion.fade : Motion.momentum) { exit = .toVault }
        }
    }

    /// Open another of the same pack: a fresh, locked vault and a new purchase.
    private func again() {
        model?.reset()
        withAnimation(reduceMotion ? Motion.fade : Motion.sheet) { showPanel = false }
        exit = nil
        exitAfterShipping = false
        panelHeight = 0
        run += 1
        model?.buy()
    }

    /// The purchase failed and the user tries again: re-arm a fresh vault.
    private func retry() {
        run += 1
        model?.retry()
    }
}

private struct PurchaseErrorView: View {
    let error: APIError
    var onRetry: () -> Void
    var onAddFunds: (() -> Void)?
    var onClose: () -> Void
    var onSignIn: () -> Void = {}
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        // Caps button labels wrap in a half-width button at the largest sizes: stack them there.
        let stacked = typeSize >= .xxLarge
        let buttons = stacked
            ? AnyLayout(VStackLayout(spacing: 10))
            : AnyLayout(HStackLayout(spacing: 10))
        VStack(spacing: 14) {
            Text(error.localizedDescription)
                .font(.ripSubheadline)
                .foregroundStyle(Theme.stageText)
                .multilineTextAlignment(.center)
            buttons {
                if error.code == "INSUFFICIENT_FUNDS", let onAddFunds {
                    Button("Add funds", action: onAddFunds).buttonStyle(.primaryCalm)
                } else if error.code == "UNAUTHENTICATED" {
                    Button("Sign in", action: onSignIn).buttonStyle(.primary)
                } else if error.code == nil || error.code == "BUSY" {
                    Button("Try again", action: onRetry).buttonStyle(.primary)
                }
                if error.code == "PRICE_CHANGED" || error.code == "ODDS_CHANGED" {
                    // Never a blind retry at the old price or odds: back to the pack, which reloads them.
                    Button("Back to pack", action: onClose).buttonStyle(.primary)
                }
                // No Close here: the X in the top bar already closes.
            }
        }
        .padding(18)
        .surfaceCard(radius: Theme.radiusLarge, fill: Color.white.opacity(0.05))
    }
}

/// QA entry for DEMO_SCREEN=rip-stage: the pack opening on its own, against the mock server
/// whatever the API mode, so nothing is bought for real (apps/web parity uses it in live mode).
/// DEMO_PACK picks the pack (default niche-reserve), DEMO_ITEM and DEMO_RARITY steer the draw.
struct RipStageDemo: View {
    @State private var model = RipStageDemo.makeModel()
    @State private var pack: PackSummary?

    var body: some View {
        ZStack {
            Theme.stage.ignoresSafeArea()
            if let pack {
                RipView(pack: pack, onClose: {}, onAddFunds: {})
                    .environment(model)
            }
        }
        .task {
            guard pack == nil else { return }
            await model.bootstrap()
            let packs = (try? await model.api.packs()) ?? []
            pack = packs.first { $0.slug == (Demo.pack ?? "niche-reserve") } ?? packs.first
        }
    }

    private static func makeModel() -> AppModel {
        let mock = MockAPIClient(start: .onboarded)
        if let r = Demo.value("DEMO_RARITY").flatMap(Rarity.init(rawValue:)) { mock.forcedRarity = r }
        if let key = Demo.value("DEMO_ITEM") { mock.forcedItemKey = key }
        return AppModel(api: mock)
    }
}
