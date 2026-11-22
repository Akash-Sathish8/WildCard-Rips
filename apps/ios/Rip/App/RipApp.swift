import AuthenticationServices
import SwiftUI

@main
struct RipApp: App {
    @State private var model = AppModel.makeDefault()

    init() {
        // The system page dots (How it works) in the app's ink, in both themes.
        UIPageControl.appearance().currentPageIndicatorTintColor = UIColor(Theme.textPrimary)
        UIPageControl.appearance().pageIndicatorTintColor = UIColor(Theme.hairlineStrong)
        // Large titles in the brand's display type (Archivo, as ripwildcard.com's headings).
        let large = UIFontMetrics(forTextStyle: .largeTitle).scaledFont(for: Brand.archivo(32), maximumPointSize: 46)
        UINavigationBar.appearance().largeTitleTextAttributes = [.font: large, .foregroundColor: UIColor(Theme.textPrimary)]
        UINavigationBar.appearance().titleTextAttributes = [.font: UIFontMetrics(forTextStyle: .headline).scaledFont(for: Brand.archivo(15), maximumPointSize: 22),
                                                            .foregroundColor: UIColor(Theme.textPrimary)]
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .task { await model.bootstrap() }
                .onOpenURL { url in
                    // Back from Coinflow's ID check or bank linking in Safari: show the new state.
                    if CoinflowReturn.matches(url) { model.holdingsChanged(); return }
                    _ = GoogleSignInFlow.handle(url)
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
                // One case for both, so signing in carries on inside the same flow.
                case .signedOut, .onboarding:
                    OnboardingFlow()
                        .transition(.opacity)
                case .signedIn:
                    // The Terms changed since this user accepted them: ask again before anything else.
                    if model.user?.needsTermsUpdate == true {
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
    @State private var selection: TabID = MainTabs.initialTab

    var body: some View {
        TabView(selection: $selection) {
            Tab("Packs", systemImage: "square.stack.3d.up", value: TabID.packs) {
                PacksView()
            }
            Tab("Collection", systemImage: "cabinet", value: TabID.collection) {
                CollectionView()
            }
            Tab("Wallet", systemImage: "wallet.bifold", value: TabID.wallet) {
                WalletView()
            }
            Tab("Profile", systemImage: "person.crop.circle", value: TabID.profile) {
                ProfileView()
            }
        }
        .hapticFeedback(.selection, trigger: selection)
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
