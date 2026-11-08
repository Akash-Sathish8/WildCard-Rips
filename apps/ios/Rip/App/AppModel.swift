import Foundation
import Observation

/// App-wide session state: who is signed in, their balance and fairness seed.
@MainActor
@Observable
final class AppModel {
    enum Phase: Equatable { case launching, signedOut, signedIn }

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
        let mock = MockAPIClient(signedIn: Demo.screen != nil && Demo.screen != "signin")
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
        await refresh()
        if phase == .launching { phase = user == nil ? .signedOut : .signedIn }
    }

    func refresh() async {
        do {
            let me = try await api.me()
            user = me.user
            balance = me.balanceCents
            fairness = me.fairness
            phase = .signedIn
        } catch APIError.unauthenticated {
            phase = .signedOut
        } catch {
            // Keep the last known state; screens show their own errors.
        }
    }

    func didSignIn(_ user: User) async {
        self.user = user
        await refresh()
        phase = .signedIn
    }

    func signOut() async {
        await api.logout()
        user = nil
        balance = .zero
        phase = .signedOut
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
