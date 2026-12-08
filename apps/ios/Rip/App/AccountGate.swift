import SwiftUI

/// Browsing is open to everyone: packs, odds and Provable Odds need no account. One is asked for
/// only when it's needed (a rip, adding funds, the personal tabs). `requireAccount { … }` runs the
/// action at once for a player who's all set; otherwise it shows the sign-in sheet (account, then
/// state + 18+) and runs the action once they're through, with a fresh balance.
struct RequireAccountAction {
    let action: (_ reason: GateReason, _ then: (() -> Void)?) -> Void
    init(_ action: @escaping (_ reason: GateReason, _ then: (() -> Void)?) -> Void) { self.action = action }
    func callAsFunction(_ reason: GateReason = .rip, then: (() -> Void)? = nil) { action(reason, then) }
}

/// What the visitor was doing when the sign-in sheet asked: its title says so.
enum GateReason: Sendable {
    case rip, funds, account
    var title: String {
        switch self {
        case .rip: "Sign in to rip"
        case .funds: "Sign in to add funds"
        case .account: "Sign in"
        }
    }
}

extension EnvironmentValues {
    /// Outside MainTabs (previews) there's no gate: the action just runs.
    @Entry var requireAccount = RequireAccountAction { $1?() }
}

extension View {
    /// Installs `requireAccount` for everything inside, and the sheet it shows.
    func accountGate() -> some View { modifier(AccountGateModifier()) }
}

private struct AccountGateModifier: ViewModifier {
    @Environment(AppModel.self) private var app
    @State private var presented = false
    @State private var pending: (() -> Void)?
    @State private var finished = false
    @State private var reason: GateReason = .account

    func body(content: Content) -> some View {
        content
            .environment(\.requireAccount, RequireAccountAction { why, intent in
                if app.phase == .signedIn {
                    intent?()
                    return
                }
                reason = why
                pending = intent
                finished = false
                presented = true
            })
            .sheet(isPresented: $presented, onDismiss: {
                // Run the action only after the sheet is gone, so whatever it presents
                // (the rip, the pay sheet) isn't refused for a sheet still on screen.
                let intent = finished ? pending : nil
                pending = nil
                finished = false
                intent?()
            }) {
                AccountGateSheet(reason: reason) {
                    finished = true
                    presented = false
                }
                .preferredColorScheme(.dark)
            }
            .task {
                #if DEBUG
                // DEMO_SCREEN=signin / onboarding: the sign-in sheet open over Packs, at its step.
                if Demo.screen == "signin" || Demo.screen == "onboarding", Demo.once("account-gate") {
                    try? await Task.sleep(for: .milliseconds(300))
                    presented = true
                }
                #endif
            }
    }
}

/// Account, then (if missing) state + 18+, then straight back. No tour: How it works stays on
/// Packs and in Profile.
private struct AccountGateSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let reason: GateReason
    let onDone: () -> Void
    @State private var error: String?
    @State private var done = false

    private enum Stage: Equatable { case account, eligibility, finishing, ready }

    private var stage: Stage {
        switch app.phase {
        case .signedIn: return .ready
        case .signedOut, .launching: return .account
        case .onboarding, .unreachable:
            guard let user = app.user else { return .account }
            return user.isEligible ? .finishing : .eligibility
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                switch stage {
                case .account:
                    AccountStep(presentation: .sheet, reason: reason)
                case .eligibility:
                    EligibilityStep { user in
                        app.update(user: user)
                        Task { await finish() }
                    }
                case .finishing, .ready:
                    finishing
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { SheetCloseItem { dismiss() } }
        }
        .animation(Motion.fade, value: stage)
        .task(id: stage) {
            switch stage {
            case .finishing: await finish()
            case .ready: complete()
            default: break
            }
        }
    }

    @ViewBuilder
    private var finishing: some View {
        if let error {
            ContentUnavailableView {
                Label("Couldn't finish", systemImage: "exclamationmark.circle")
            } description: {
                Text(error)
            } actions: {
                Button("Try again") { Task { await finish() } }.buttonStyle(.primary)
            }
            .background(Theme.background)
        } else {
            ProgressView()
                .tint(Theme.textTertiary)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Theme.background)
        }
    }

    /// The account and its state are in: mark sign-up done, read the real balance, and go back.
    private func finish() async {
        error = nil
        do {
            let user = try await app.api.completeOnboarding()
            app.finishOnboarding(user)
            await app.refresh()
            Haptics.shared.success()
            complete()
        } catch {
            Haptics.shared.error()
            // The state or the Terms are missing on the server: re-read the user, which brings
            // the eligibility step back if that's what's missing.
            await app.refresh()
            if stage == .finishing { self.error = error.localizedDescription }
        }
    }

    private func complete() {
        guard !done else { return }
        done = true
        onDone()
    }
}

/// The bar's account pill: the balance (tap to add funds) once there's an account, "Sign in"
/// while browsing signed out.
struct AccountPill: View {
    let balance: Cents
    var action: (() -> Void)? = nil
    @Environment(AppModel.self) private var app
    @Environment(\.requireAccount) private var requireAccount
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        if app.phase == .signedOut {
            Button { requireAccount(.account) } label: {
                Text("Sign in")
                    .font(.ripSubheadline.weight(.semibold))
                    .foregroundStyle(Theme.textPrimary.fixed(scheme))
                    .lineLimit(1)
                    .fixedSize()
                    .padding(.horizontal, 16)
                    .frame(minHeight: 44)
                    .background(Theme.surfaceRaised.fixed(scheme), in: .capsule)
                    .overlay { Capsule().strokeBorder(Theme.line.fixed(scheme)) }
            }
            .buttonStyle(.pressable)
            .accessibilityIdentifier("account-sign-in")
        } else {
            BalancePill(balance: balance, action: action.map { action in { requireAccount(.funds, then: action) } })
        }
    }
}

/// Collection, Wallet and Profile while browsing signed out: what's here, and Sign in.
struct SignedOutTab: View {
    enum Kind { case collection, wallet, profile }
    let kind: Kind
    @Environment(AppModel.self) private var app
    @Environment(\.requireAccount) private var requireAccount
    @State private var showHowItWorks = false
    /// Someone's shelves from a shared link: public, so no account needed.
    @State private var collector: CollectorRoute?

    var body: some View {
        NavigationStack {
            ContentUnavailableView {
                Label(heading, systemImage: icon)
            } description: {
                Text(description)
            } actions: {
                Button("Sign in") { requireAccount(.account) }
                    .buttonStyle(.primary)
                if kind == .profile {
                    Button("How it works") { showHowItWorks = true }
                        .buttonStyle(.textAction)
                        .font(.ripSubheadline.weight(.semibold))
                        .foregroundStyle(Theme.textSecondary)
                        .frame(minHeight: 44)
                    HStack(spacing: 20) {
                        Link("Terms", destination: Links.terms)
                        Link("Privacy Policy", destination: Links.privacy)
                    }
                    .font(.ripFootnote.weight(.medium))
                    .foregroundStyle(Theme.textTertiary)
                    .frame(minHeight: 44)
                }
            }
            .tint(Theme.positive)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.background)
            .brandNavigationTitle(title)
            .sheet(isPresented: $showHowItWorks) {
                NavigationStack {
                    HowItWorksView(presentation: .sheet) { showHowItWorks = false }
                }
            }
            .navigationDestination(item: $collector) { PublicCollectionView(username: $0.username) }
            .onChange(of: app.route, initial: true) { consumeRoute() }
        }
    }

    /// Signed out, a link to someone's shelves opens them; How it works opens on Profile.
    private func consumeRoute() {
        switch (kind, app.route) {
        case let (.collection, .collection(_, name?)):
            app.route = nil
            if Username.formatProblem(name) == nil { collector = CollectorRoute(username: Username.normalize(name)) }
        case (.profile, .profile(.howItWorks?)):
            app.route = nil
            showHowItWorks = true
        default:
            break
        }
    }

    private var title: String {
        switch kind {
        case .collection: "Collection"
        case .wallet: "Wallet"
        case .profile: "Profile"
        }
    }

    private var icon: String {
        switch kind {
        case .collection: "cabinet"
        case .wallet: "wallet.bifold"
        case .profile: "person.crop.circle"
        }
    }

    private var heading: String {
        switch kind {
        case .collection: "Your \(app.noun.many)"
        case .wallet: "Your wallet"
        case .profile: "Your account"
        }
    }

    private var description: LocalizedStringKey {
        switch kind {
        case .collection: "Everything you pull lands here."
        case .wallet: "Add funds and cash out here."
        case .profile: "Sign in to see your account. 18+. Availability varies by state."
        }
    }
}
