import Foundation

/// A deposit the player paid, or may have paid, that isn't credited yet. Kept on the phone, so closing the
/// app never forgets it: Add funds says it's processing instead of offering a second payment (web:
/// pendingDeposit.ts). Ids only: nothing secret.
struct DepositInFlight: Codable, Equatable {
    let depositId: String
    var since: Date

    /// The server never closes a deposit nobody paid, so a charge that never happened would hold Add funds
    /// for good. The server checks Whop's own payments every 5 minutes for any it missed over 10 minutes
    /// ago; one it still calls pending after this long wasn't taken, as far as Whop has said.
    static let releaseAfter: TimeInterval = 20 * 60
}

/// The deposits in flight, per account: another account on this phone never sees them, or loses them.
struct DepositInFlightStore {
    let defaults: UserDefaults
    private func key(_ userId: String) -> String { "wallet.depositsInFlight.\(userId)" }

    func read(_ userId: String) -> [DepositInFlight] {
        defaults.data(forKey: key(userId)).flatMap { try? JSONDecoder().decode([DepositInFlight].self, from: $0) } ?? []
    }

    func write(_ deposits: [DepositInFlight], for userId: String) {
        if deposits.isEmpty { return clear(userId) }
        defaults.set(try? JSONEncoder().encode(deposits), forKey: key(userId))
    }

    func clear(_ userId: String) { defaults.removeObject(forKey: key(userId)) }
}

/// What Whop's answer to an Apple Pay charge means (web: walletPayStatus.ts). Anything not known to be
/// final is still in flight, so the money may still move.
enum ApplePayOutcome {
    /// Final, and nothing was taken.
    private static let declined: Set = ["failed", "canceled", "cancelled", "void", "uncollectible", "declined", "requires_payment_method"]

    static func isDecline(_ status: String) -> Bool { declined.contains(status.lowercased()) }

    /// The bank wants a step of the player (3-D Secure) before anything is charged, and Whop gave the secret
    /// that opens it (web: mayNeedStep). The app can't open it, so the payment would never finish by itself.
    static func needsStep(_ charge: ApplePayCharge) -> Bool {
        charge.status.lowercased() == "requires_action" && charge.clientSecret != nil
    }

    /// After the charge request went out, only a clear refusal means nothing was charged: a 4xx, or the
    /// API's own "busy" and "maintenance", both sent before any charge. Not a request that timed out on the
    /// way (408), nor "already settled", which may be this very payment credited before the answer came.
    static func mayHaveCharged(_ error: any Error) -> Bool {
        guard let error = error as? APIError else { return true }
        if case let .server(status, code, _) = error {
            if status == 408 || code == "INVALID_STATE" { return true }
            if status == 503, code == "BUSY" || code == "MAINTENANCE" { return false }
        }
        return !error.isDefiniteRefusal
    }
}
