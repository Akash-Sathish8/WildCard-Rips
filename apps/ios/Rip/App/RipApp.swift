import SwiftUI

@main
struct RipApp: App {
    @State private var model = AppModel.makeDefault()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .task { await model.bootstrap() }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ZStack {
            Theme.background.ignoresSafeArea()
            if Demo.screen == "vault-open" {
                VaultOpeningDemo()
            } else {
                switch model.phase {
                case .launching:
                    ProgressView().tint(Theme.textTertiary)
                case .signedOut:
                    SignInView()
                        .transition(.opacity)
                case .signedIn:
                    MainTabs()
                        .transition(.opacity)
                }
            }
        }
        .animation(Motion.fade, value: model.phase)
        .tint(Theme.textPrimary)
    }
}

struct MainTabs: View {
    enum TabID: Hashable { case packs, vault, wallet, profile }
    @State private var selection: TabID = MainTabs.initialTab

    var body: some View {
        TabView(selection: $selection) {
            Tab("Packs", systemImage: "square.stack.3d.up", value: TabID.packs) {
                PacksView()
            }
            Tab("Vault", systemImage: "archivebox", value: TabID.vault) {
                VaultView()
            }
            Tab("Wallet", systemImage: "wallet.bifold", value: TabID.wallet) {
                WalletView()
            }
            Tab("Profile", systemImage: "person.crop.circle", value: TabID.profile) {
                ProfileView()
            }
        }
    }

    private static var initialTab: TabID {
        switch Demo.screen {
        case "vault": .vault
        case "wallet": .wallet
        case "profile", "fairness": .profile
        default: .packs
        }
    }
}
