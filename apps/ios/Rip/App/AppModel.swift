import SwiftUI
import Foundation
import Observation

/// App-wide session state: who is signed in, their balance and fairness seed.
@MainActor
@Observable
final class AppModel {
    /// `onboarding`: signed in, but the legal name, birthday, address or explainer is still to do.
    /// `unreachable`: a saved session, but the server couldn't be reached at launch.
    enum Phase: Equatable { case launching, signedOut, onboarding, signedIn, unreachable }

    let api: APIClient
    private(set) var phase: Phase = .launching
    private(set) var user: User?
    private(set) var balance: Cents = .zero
    private(set) var fairness: FairnessState?
    /// Bumped after anything that changes holdings, so lists can refresh.
    private(set) var holdingsVersion = 0
    /// The categories on sale here (manifests: noun, shelves, art). Empty until loaded.
    private(set) var categories: [Category] = []
    /// What items are called in copy: the category's ("bottle") when there's one, else "item".
    var noun: Noun { Noun.app(categories) }
    /// What one item of `categoryId` is called ("bag", "product"), for screens about that item.
    func noun(for categoryId: String?) -> Noun { categories.first { $0.id == categoryId }?.noun ?? noun }
    /// What `categoryId`'s fixed-odds chase items are called ("console"), next to their odds.
    func chaseNoun(for categoryId: String?) -> Noun { categories.first { $0.id == categoryId }?.chaseNoun ?? Noun(one: "chase item", many: "chase items") }
    /// Whether packs of this category can be opened: only fragrances so far (the API refuses the rest).
    func rippable(_ categoryId: String?) -> Bool { categories.first { $0.id == categoryId }?.rippable != false }

    /// A place a link asked to open (AppRoute). MainTabs switches to its tab; the screen that owns it
    /// opens it and sets this back to nil.
    var route: AppRoute?

    /// False while there's no payment processor (Add funds opens soon); nil until a wallet loads.
    private(set) var depositsEnabled: Bool?
    /// Withdrawals switched on server-side; nil until a wallet loads. Profile shows ID status only then.
    private(set) var withdrawalsEnabled: Bool?

    /// Keep what the app shows everywhere in step with a fresh wallet.
    /// The wallet couldn't be loaded: let the deposit sheet try (the server has the last word).
    func assumeDepositsOpen() { if depositsEnabled == nil { depositsEnabled = true } }

    func noteWallet(_ wallet: WalletResponse) {
        set(balance: wallet.balanceCents)
        depositsEnabled = wallet.depositsEnabled ?? true
        withdrawalsEnabled = wallet.withdrawalsEnabled ?? false
    }

    /// A universal link or `wildcardrips://` link: true when it's one of ours (it's opened).
    @discardableResult
    func open(_ url: URL) -> Bool {
        guard let route = AppRoute(url: url) else { return false }
        self.route = route
        return true
    }

    private let flights: DepositInFlightStore
    private let now: () -> Date
    private let pause: (Duration) async -> Void

    init(
        api: APIClient,
        defaults: UserDefaults = .standard,
        now: @escaping () -> Date = { Date() },
        pause: @escaping (Duration) async -> Void = { try? await Task.sleep(for: $0) }
    ) {
        self.api = api
        self.flights = DepositInFlightStore(defaults: defaults)
        self.now = now
        self.pause = pause
    }

    static func makeDefault() -> AppModel {
        let env = ProcessInfo.processInfo.environment
        #if DEBUG
        let mode = env["RIP_API_MODE"] ?? "mock"
        #else
        // "mock" only in the Beta (TestFlight demo) config; Release leaves it empty, which means live.
        let configured = Bundle.main.object(forInfoDictionaryKey: "RipAPIMode") as? String ?? ""
        let mode = configured.isEmpty ? "live" : configured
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
        // Offline or a server hiccup: the session is still good, so don't send them to sign-in.
        if phase == .launching { phase = user == nil ? .unreachable : Self.phase(for: user) }
    }

    func retryLaunch() async {
        phase = .launching
        await bootstrap()
    }

    /// The server said the session is gone (expired or revoked) partway through.
    func sessionExpired() {
        guard phase == .signedIn || phase == .onboarding || phase == .unreachable else { return }
        user = nil
        restoreDepositsInFlight()
        balance = .zero
        categories = []
        phase = .signedOut
    }

    /// Back in the foreground: the balance may have moved (a deposit credited late).
    func didBecomeActive() async {
        guard phase == .signedIn || phase == .onboarding else { return }
        await refresh()
        await checkDepositsInFlight()
    }

    /// True when the in-memory API is in use (Debug QA); sign-in providers return canned credentials.
    var usesMockAPI: Bool { api is MockAPIClient }

    private static func phase(for user: User?) -> Phase {
        guard let user else { return .signedOut }
        return user.isOnboarded ? .signedIn : .onboarding
    }

    /// Loads the category manifests once (a launch, or the Packs screen's pull to refresh).
    func loadCategories(force: Bool = false) async {
        guard force || categories.isEmpty else { return }
        if let loaded = try? await api.categories() { categories = loaded }
    }

    func refresh() async {
        if categories.isEmpty { Task { await loadCategories() } }
        do {
            let me = try await api.me()
            user = me.user
            balance = me.balanceCents
            fairness = me.fairness
            restoreDepositsInFlight()
            phase = Self.phase(for: me.user)
        } catch APIError.unauthenticated {
            phase = .signedOut
        } catch {
            // Keep the last known state; screens show their own errors.
        }
    }

    func didSignIn(_ user: User) async {
        self.user = user
        restoreDepositsInFlight()
        // Categories are per person now (a hidden category is on for testers and admins).
        async let manifests: Void = loadCategories(force: true)
        await refresh()
        await manifests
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
        restoreDepositsInFlight()
        balance = .zero
        phase = .signedOut
    }

    /// Delete the account for good, then withdraw what the user granted at Google and
    /// forget the Apple ID on this device (the server revokes the Apple token itself).
    func deleteAccount(expecting preview: DeletionPreview) async throws {
        try await api.deleteAccount(expecting: preview)
        if !usesMockAPI {
            await GoogleSignInFlow.disconnect()
            AppleAccount.forget()
        }
        if let user { flights.clear(user.id) }
        user = nil
        restoreDepositsInFlight()
        balance = .zero
        phase = .signedOut
    }

    /// Sign out if the user stopped sharing their Apple ID with Wildcard in Settings.
    /// Checked at launch and when Apple posts its revoked notification.
    @discardableResult
    func endSessionIfAppleRevoked() async -> Bool {
        guard !usesMockAPI, api.isAuthenticated, await AppleAccount.isRevoked() else { return false }
        await signOut()
        return true
    }

    /// A fresh balance read with nothing else changed (no list refresh).
    func set(balance: Cents) {
        self.balance = balance
    }

    /// Deposits that are paid, or may be, and not credited yet. While there is one, no other payment starts.
    /// More than one only when a checkout already open was paid while another deposit was held.
    private(set) var depositsInFlight: [DepositInFlight] = []
    var depositInFlight: DepositInFlight? { depositsInFlight.first }

    /// Hold a deposit as in flight, saved before anything else happens: from here on it may be charged,
    /// whatever becomes of the app. Watched until the server says how it ended. False: another deposit is
    /// held, so this one must not be charged. One that's `paid` already is held as well.
    @discardableResult
    func holdDeposit(_ id: String, paid: Bool = false) -> Bool {
        if depositsInFlight.contains(where: { $0.depositId == id }) { return true }
        guard paid || depositsInFlight.isEmpty else { return false }
        depositsInFlight.append(DepositInFlight(depositId: id, since: now()))
        saveDepositsInFlight()
        watchDepositsInFlight()
        return true
    }

    /// It's credited, or it was certainly never charged.
    func releaseDeposit(_ id: String) {
        guard depositsInFlight.contains(where: { $0.depositId == id }) else { return }
        depositsInFlight.removeAll { $0.depositId == id }
        saveDepositsInFlight()
        if depositsInFlight.isEmpty { flightWatch?.cancel() }
    }

    private func saveDepositsInFlight() {
        if let user { flights.write(depositsInFlight, for: user.id) }
    }

    /// The signed-in account's deposits in flight, as saved on this phone. Signed out: none.
    private func restoreDepositsInFlight() {
        var saved = user.map { flights.read($0.id) } ?? []
        // A clock set back since must not hold them any longer.
        for i in saved.indices { saved[i].since = min(saved[i].since, now()) }
        guard saved.map(\.depositId) != depositsInFlight.map(\.depositId) else { return }
        depositsInFlight = saved
        flightWatch?.cancel()
        if !saved.isEmpty { watchDepositsInFlight() }
    }

    private func watchDepositsInFlight() {
        flightWatch?.cancel()
        flightWatch = Task { [weak self] in
            var checks = 0
            while !Task.isCancelled {
                // Every 3 s for a couple of minutes, then every 15 s.
                await self?.pause(.seconds(checks < 40 ? 3 : 15))
                guard let self, !Task.isCancelled else { return }
                await self.checkDepositsInFlight()
                checks += 1
            }
        }
    }

    /// Ask the server how the deposits in flight ended. No answer (offline) changes nothing.
    func checkDepositsInFlight() async {
        for deposit in depositsInFlight { await check(deposit.depositId) }
    }

    private func check(_ id: String) async {
        var res: DepositStatusResponse?
        do {
            res = try await api.depositStatus(id: id)
        } catch let error as APIError where error.code == "NOT_FOUND" {
            // Not one of this server's deposits: nothing will ever settle it, so only time releases it.
        } catch {
            return
        }
        guard let held = depositsInFlight.first(where: { $0.depositId == id }) else { return }
        switch res?.deposit.status {
        case "succeeded":
            releaseDeposit(id)
            if let res { apply(balance: res.balanceCents) }
        case "failed":
            releaseDeposit(id)
        default:
            if now().timeIntervalSince(held.since) >= DepositInFlight.releaseAfter { releaseDeposit(id) }
        }
    }

    private var flightWatch: Task<Void, Never>?

    /// A checkout was closed, maybe after paying. Keep checking for a couple of minutes so the balance
    /// updates on its own.
    func watchDeposit(_ id: String) {
        depositWatch?.cancel()
        depositWatch = Task { [weak self] in
            for _ in 0..<40 {
                await self?.pause(.seconds(3))
                guard let self, !Task.isCancelled else { return }
                guard let res = try? await self.api.depositStatus(id: id) else { continue }
                if res.deposit.status == "succeeded" { self.apply(balance: res.balanceCents); return }
                if res.deposit.status == "failed" { return }
            }
        }
    }

    private var depositWatch: Task<Void, Never>?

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
