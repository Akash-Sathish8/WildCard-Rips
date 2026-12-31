import AuthenticationServices
import SwiftUI

@main
struct RipApp: App {
    @State private var model = AppModel.makeDefault()

    init() {
        // Which items have a picture: on its way before the first screen needs one.
        ItemStills.shared.start()
        // The system page dots (How it works) in the app's ink, in both themes.
        UIPageControl.appearance().currentPageIndicatorTintColor = UIColor(Theme.textPrimary)
        UIPageControl.appearance().pageIndicatorTintColor = UIColor(Theme.hairlineStrong)
        // Segmented controls (Steady / Classic / Wild): a graphite track, the selected segment a step
        // lighter, white labels (web: .pk-segmented).
        let segments = UISegmentedControl.appearance()
        segments.backgroundColor = UIColor(hex: 0x1C1C1E)
        segments.selectedSegmentTintColor = UIColor(hex: 0x3A3A3C)
        segments.setTitleTextAttributes([.foregroundColor: UIColor(hex: 0xA1A1AA), .font: UIFont.systemFont(ofSize: 13, weight: .medium)], for: .normal)
        segments.setTitleTextAttributes([.foregroundColor: UIColor.white, .font: UIFont.systemFont(ofSize: 13, weight: .semibold)], for: .selected)
        // Titles: SF Pro Medium in sentence case (minimal pass), capped at the sizes the
        // xxxLarge text cap would reach.
        let large = UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: .systemFont(ofSize: 34, weight: .medium), maximumPointSize: 44)
        let inline = UIFontMetrics(forTextStyle: .headline).scaledFont(for: .systemFont(ofSize: 17, weight: .semibold), maximumPointSize: 22)
        UINavigationBar.appearance().largeTitleTextAttributes = [.font: large, .foregroundColor: UIColor.white]
        UINavigationBar.appearance().titleTextAttributes = [.font: inline, .foregroundColor: UIColor.white]
        #if DEBUG
        // The box art's face comes from UIAppFonts; a missing one silently falls back to the system font.
        if Brand.fontsLoaded {
            print("[brand] fonts loaded: \(Brand.face)")
        } else {
            assertionFailure("Brand fonts did not register: check UIAppFonts in project.yml and Rip/Resources/Fonts")
        }
        #endif
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .task {
                    await model.bootstrap()
                    #if DEBUG
                    // DEMO_OPEN_URL: a link opened at launch, as a tapped universal link would be.
                    if let link = Demo.value("DEMO_OPEN_URL").flatMap(URL.init(string:)) {
                        try? await Task.sleep(for: .milliseconds(800))
                        _ = model.open(link)
                    }
                    #endif
                }
                .onOpenURL { url in
                    // Back from a checkout or ID page opened in Safari: show the new state.
                    if CheckoutReturn.matches(url) { model.holdingsChanged(); return }
                    if GoogleSignInFlow.handle(url) { return }
                    model.open(url)
                }
                // Universal links: ripwildcard.com/packs/..., /collection, /wallet, /profile/...
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    if let url = activity.webpageURL, !model.open(url) { UIApplication.shared.open(url) }
                }
                .task {
                    for await _ in NotificationCenter.default.notifications(named: ASAuthorizationAppleIDProvider.credentialRevokedNotification).map({ _ in () }) {
                        await model.endSessionIfAppleRevoked()
                    }
                }
                .task {
                    for await _ in NotificationCenter.default.notifications(named: .ripSessionExpired).map({ _ in () }) {
                        model.sessionExpired()
                    }
                }
                .task {
                    for await _ in NotificationCenter.default.notifications(named: .ripTermsRequired).map({ _ in () }) {
                        await model.refresh()
                    }
                }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        content
            // Text scales with the user's setting up to the largest standard size. Past that
            // (the accessibility sizes) the display type and layouts stop holding together.
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { Task { await model.didBecomeActive() } }
            }
    }

    private var content: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            if Demo.screen == "vault-open" {
                VaultOpeningDemo()
            } else if Demo.screen == "rip-stage" {
                RipStageDemo()
            } else {
                switch model.phase {
                case .launching:
                    ProgressView().tint(Theme.textTertiary)
                // Browsing is open signed out: one case for all three, so signing in (from the
                // sheet over a pack) keeps the tabs and the pushed pack where they are.
                case .signedOut, .onboarding, .signedIn:
                    // The Terms changed since this user accepted them: ask again before anything else.
                    if model.phase == .signedIn, model.user?.needsTermsUpdate == true {
                        TermsUpdateView()
                            .transition(.opacity)
                    } else {
                        MainTabs()
                            .transition(.opacity)
                    }
                case .unreachable:
                    ContentUnavailableView {
                        Label("Can't connect", systemImage: "wifi.exclamationmark")
                    } description: {
                        Text("Check your connection and try again.")
                    } actions: {
                        Button("Try again") { Task { await model.retryLaunch() } }
                            .buttonStyle(.primary)
                    }
                    .transition(.opacity)
                }
            }
        }
        .animation(Motion.fade, value: model.phase)
        .animation(Motion.fade, value: model.user?.needsTermsUpdate)
        .tint(Theme.textPrimary)
    }
}

struct MainTabs: View {
    enum TabID: Hashable { case packs, collection, wallet, profile }
    @Environment(AppModel.self) private var app
    @State private var selection: TabID = MainTabs.initialTab

    var body: some View {
        TabView(selection: Binding(get: { selection }, set: { select($0) })) {
            Tab("Packs", systemImage: "square.stack.3d.up", value: TabID.packs) {
                PacksView()
            }
            // The personal tabs need an account; signed out they say so, with Sign in.
            Tab("Collection", systemImage: "cabinet", value: TabID.collection) {
                if app.phase == .signedOut { SignedOutTab(kind: .collection) } else { CollectionView() }
            }
            Tab("Wallet", systemImage: "wallet.bifold", value: TabID.wallet) {
                if app.phase == .signedOut { SignedOutTab(kind: .wallet) } else { WalletView() }
            }
            Tab("Profile", systemImage: "person.crop.circle", value: TabID.profile) {
                if app.phase == .signedOut { SignedOutTab(kind: .profile) } else { ProfileView() }
            }
        }
        .accountGate()
        .overlay(alignment: .top) {
            if Connectivity.shared.offline { OfflinePill().padding(.top, 2) }
        }
        .hapticFeedback(.selection, trigger: selection)
        // The selected tab in white (minimal: green is an accent, not the active state).
        .tint(Theme.textPrimary)
        // One look: dark everywhere, For Her included (minimal pass, 12/11).
        .preferredColorScheme(.dark)
        .environment(\.selectTab, SelectTabAction { select($0) })
        // A link: show its tab; the screen there opens the rest and clears the route.
        .onChange(of: app.route, initial: true) { _, route in
            if let route, route.tab != selection { select(route.tab) }
        }
    }

    private func select(_ tab: TabID) {
        selection = tab
    }

    private static var initialTab: TabID {
        switch Demo.screen {
        case "collection", "vault": .collection
        case "wallet": .wallet
        case "profile", "fairness", "how-it-works", "username", "shipments": .profile
        default: .packs
        }
    }
}

/// Switch the main tab from inside a screen (an empty state's next step), as a tap on the bar would.
struct SelectTabAction {
    let action: (MainTabs.TabID) -> Void
    init(_ action: @escaping (MainTabs.TabID) -> Void) { self.action = action }
    func callAsFunction(_ tab: MainTabs.TabID) { action(tab) }
}

extension EnvironmentValues {
    @Entry var selectTab = SelectTabAction { _ in }
}
