import Foundation
import Observation

/// Server side of one rip: buy on entry, then sell or vault. Owns the
/// idempotency keys so retries after a network blip never double-charge.
@MainActor
@Observable
final class RipModel {
    enum Purchase: Equatable {
        case idle
        case buying
        case bought(PullView)
        case failed(APIError)
    }

    enum Decision: Equatable {
        case none
        case working(Kind)
        case sold(Cents)
        case vaulted
        case shipped
        case failed(APIError)

        enum Kind: Equatable { case sell, vault }
    }

    let pack: PackSummary
    /// The odds the player picked on the pack page.
    let volatility: Volatility
    private let api: APIClient
    private let stills: ItemStills
    private let onBalance: (Cents) -> Void
    private let onHoldingsChanged: () -> Void

    private(set) var purchase: Purchase = .idle
    private(set) var decision: Decision = .none
    private var purchaseKey = IdempotencyKey.make("purchase")
    private var sellKey = IdempotencyKey.make("sell")
    /// The purchase in flight. Owned here, not by the view: closing the rip mid-purchase must not
    /// cancel the request (the server buys anyway), so the balance and collection still update.
    private var purchaseTask: Task<Void, Never>?

    /// The odds the player was shown for this level; the server refuses with ODDS_CHANGED if they moved.
    var oddsVersion: String? { pack.volatilities?.first { $0.id == volatility }?.oddsVersion }
    /// The price, odds and item values shown for this level; refused the same way if any of them moved.
    var offerVersion: String? { pack.volatilities?.first { $0.id == volatility }?.offerVersion }

    init(pack: PackSummary, volatility: Volatility = .classic, api: APIClient, stills: ItemStills = .shared, onBalance: @escaping (Cents) -> Void, onHoldingsChanged: @escaping () -> Void) {
        self.volatility = volatility
        self.pack = pack
        self.api = api
        self.stills = stills
        self.onBalance = onBalance
        self.onHoldingsChanged = onHoldingsChanged
    }

    var pull: PullView? {
        if case let .bought(p) = purchase { return p }
        return nil
    }

    var purchaseError: APIError? {
        if case let .failed(e) = purchase { return e }
        return nil
    }

    /// Buy once, from idle only (the rip opening, or Open another after reset).
    @discardableResult
    func buy() -> Task<Void, Never>? {
        guard purchase == .idle else { return nil }
        return startPurchase()
    }

    /// Try a failed purchase again (reusing the key unless the server refused).
    @discardableResult
    func retry() -> Task<Void, Never>? {
        guard purchaseError != nil else { return nil }
        return startPurchase()
    }

    private func startPurchase() -> Task<Void, Never> {
        purchase = .buying
        let task = Task { await self.performPurchase() }
        purchaseTask = task
        return task
    }

    private func performPurchase() async {
        do {
            let res = try await api.purchase(packId: pack.id, expectedPrice: pack.priceCents, idempotencyKey: purchaseKey, volatility: volatility, expectedOddsVersion: oddsVersion, expectedOfferVersion: offerVersion)
            // Its picture, as the vault shows it, before the reveal needs it.
            stills.preload(res.pull.item, .boxed)
            purchase = .bought(res.pull)
            onBalance(res.balanceCents)
        } catch let e as APIError {
            purchase = .failed(e)
            // A new key only when the server answered with a refusal (4xx): nothing was bought.
            // A dropped connection, a 5xx or a response we couldn't read may follow a completed
            // purchase, so a retry must reuse the key and get that same pull back.
            if e.isDefiniteRefusal { purchaseKey = IdempotencyKey.make("purchase") }
        } catch {
            purchase = .failed(.network(error.localizedDescription))
        }
    }

    func sell() async {
        guard let pull, decision == .none || isDecisionError else { return }
        decision = .working(.sell)
        do {
            let res = try await api.sell(pullId: pull.id, expectedOffer: pull.buyback.offerCents, idempotencyKey: sellKey)
            purchase = .bought(res.pull)
            decision = .sold(res.soldForCents)
            onBalance(res.balanceCents)
        } catch let e as APIError {
            if e.code == "PRICE_CHANGED", let fresh = try? await api.pull(id: pull.id) {
                // The offer window rolled over; show the new number and let the user confirm again.
                purchase = .bought(fresh)
            }
            // A definite refusal changed nothing, so the next try is a new request (as on the web).
            if e.isDefiniteRefusal { sellKey = IdempotencyKey.make("sell") }
            decision = .failed(e)
        } catch {
            decision = .failed(.network(error.localizedDescription))
        }
    }

    func keepInVault() async {
        guard let pull, decision == .none || isDecisionError else { return }
        decision = .working(.vault)
        do {
            let updated = try await api.keepInVault(pullId: pull.id)
            purchase = .bought(updated)
            decision = .vaulted
            onHoldingsChanged()
        } catch let e as APIError {
            decision = .failed(e)
        } catch {
            decision = .failed(.network(error.localizedDescription))
        }
    }

    /// Shipped from the ship sheet (which made the request). Ignored unless it is this rip's pull:
    /// a late response must never land on the next rip.
    @discardableResult
    func markShipped(_ res: ShipResponse) -> Bool {
        guard res.pull.id == pull?.id else { return false }
        purchase = .bought(res.pull)
        decision = .shipped
        onBalance(res.balanceCents)
        onHoldingsChanged()
        return true
    }

    func clearDecisionError() {
        if isDecisionError { decision = .none }
    }

    /// The sell offer's window ran out: fetch the pull so the button shows, and sell sends, the new offer.
    func refreshOffer() async {
        guard let pull, decision == .none || isDecisionError,
              let fresh = try? await api.pull(id: pull.id),
              fresh.id == self.pull?.id, fresh != self.pull, decision == .none || isDecisionError else { return }
        if fresh.buyback.offerCents != pull.buyback.offerCents { sellKey = IdempotencyKey.make("sell") }
        purchase = .bought(fresh)
    }

    /// Start a fresh rip of the same pack.
    func reset() {
        purchase = .idle
        decision = .none
        purchaseKey = IdempotencyKey.make("purchase")
        sellKey = IdempotencyKey.make("sell")
    }

    private var isDecisionError: Bool {
        if case .failed = decision { return true }
        return false
    }
}
