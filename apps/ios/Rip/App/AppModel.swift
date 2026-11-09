import Foundation
import Observation

/// App-wide session state: who is signed in, their balance and fairness seed.
@MainActor
@Observable
final class AppModel {
    /// `onboarding`: signed in, but the legal name, birthday, address or explainer is still to do.
    enum Phase: Equatable { case launching, signedOut, onboarding, signedIn }

    let api: APIClient
    private(set) var phase: Phase = .launching
    private(set) var user: User?
    private(set) var balance: Cents = .zero
    private(set) var fairness: FairnessState?
    /// Bumped after anything that changes holdings, so lists can refresh.
    private(set) var holdingsVersion = 0

    init(api: APIClient) {
        self.api = api
    }

    static func makeDefault() -> AppModel {
        let env = ProcessInfo.processInfo.environment
        #if DEBUG
        let mode = env["RIP_API_MODE"] ?? "mock"
        #else
        let mode = "live"
        #endif
        if mode == "live" {
            let raw = env["RIP_API_BASE_URL"] ?? (Bundle.main.object(forInfoDictionaryKey: "RipAPIBaseURL") as? String) ?? "http://localhost:4000"
            return AppModel(api: LiveAPIClient(baseURL: URL(string: raw)!))
        }
        let mock = MockAPIClient(start: Demo.mockStart)
        #if DEBUG
        if let r = Demo.value("DEMO_RARITY").flatMap(Rarity.init(rawValue:)) { mock.forcedRarity = r }
        if let key = Demo.value("DEMO_ITEM") { mock.forcedItemKey = key }
        #endif
        return AppModel(api: mock)
    }

    func bootstrap() async {
        #if DEBUG
        if let mock = api as? MockAPIClient { await mock.prepareDemo() }
        #endif
        guard api.isAuthenticated else { phase = .signedOut; return }
        if await endSessionIfAppleRevoked() { return }
        await refresh()
        if phase == .launching { phase = Self.phase(for: user) }
    }

    /// True when the in-memory API is in use (Debug QA); sign-in providers return canned credentials.
    var usesMockAPI: Bool { api is MockAPIClient }

    private static func phase(for user: User?) -> Phase {
        guard let user else { return .signedOut }
        return user.isOnboarded ? .signedIn : .onboarding
    }

    func refresh() async {
        do {
            let me = try await api.me()
            user = me.user
            balance = me.balanceCents
            fairness = me.fairness
            phase = Self.phase(for: me.user)
        } catch APIError.unauthenticated {
            phase = .signedOut
        } catch {
            // Keep the last known state; screens show their own errors.
        }
    }

    func didSignIn(_ user: User) async {
        self.user = user
        await refresh()
        if phase == .signedOut || phase == .launching { phase = Self.phase(for: user) }
    }

    /// A saved onboarding step. Stays in the flow; `finishOnboarding` leaves it.
    func update(user: User) {
        self.user = user
    }

    func finishOnboarding(_ user: User) {
        self.user = user
        phase = .signedIn
    }

    func signOut() async {
        await api.logout()
        if !usesMockAPI {
            GoogleSignInFlow.signOut()
            AppleAccount.forget()
        }
        user = nil
        balance = .zero
        phase = .signedOut
    }

    /// Delete the account for good, then withdraw what the user granted at Google and
    /// forget the Apple ID on this device (the server revokes the Apple token itself).
    func deleteAccount() async throws {
        try await api.deleteAccount()
        if !usesMockAPI {
            await GoogleSignInFlow.disconnect()
            AppleAccount.forget()
        }
        user = nil
        balance = .zero
        phase = .signedOut
    }

    /// Sign out if the user stopped sharing their Apple ID with WildCard in Settings.
    /// Checked at launch and when Apple posts its revoked notification.
    @discardableResult
    func endSessionIfAppleRevoked() async -> Bool {
        guard !usesMockAPI, api.isAuthenticated, await AppleAccount.isRevoked() else { return false }
        await signOut()
        return true
    }

    func apply(balance: Cents) {
        self.balance = balance
        holdingsVersion += 1
    }

    func holdingsChanged() {
        holdingsVersion += 1
    }

    func apply(fairness: FairnessState) {
        self.fairness = fairness
    }
}
