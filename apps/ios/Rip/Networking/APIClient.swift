import Foundation

enum APIError: Error, Equatable, LocalizedError {
    /// The server returned the contract's error envelope.
    case server(status: Int, code: String, message: String)
    case unauthenticated
    case network(String)
    case decoding(String)

    var code: String? {
        if case let .server(_, code, _) = self { return code }
        if case .unauthenticated = self { return "UNAUTHENTICATED" }
        return nil
    }

    var errorDescription: String? {
        switch self {
        case let .server(_, _, message): message
        case .unauthenticated: "Please sign in again."
        case .network: "Can't reach the server. Check your connection and try again."
        case .decoding: "Something went wrong reading the response."
        }
    }
}

/// Everything the app needs from the server. `LiveAPIClient` talks HTTP;
/// `MockAPIClient` runs the same rules in memory for previews and offline work.
@MainActor
protocol APIClient: AnyObject {
    var isAuthenticated: Bool { get }

    func startEmailAuth(email: String) async throws -> AuthStartResponse
    func verifyEmailAuth(email: String, code: String) async throws -> AuthVerifyResponse
    func logout() async

    func me() async throws -> MeResponse
    func categories() async throws -> [Category]
    func packs() async throws -> [PackSummary]
    func pack(id: String) async throws -> PackDetail

    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String) async throws -> PurchaseResponse
    func pulls(limit: Int) async throws -> [PullView]
    func pull(id: String) async throws -> PullView
    func sell(pullId: String, expectedOffer: Cents?, idempotencyKey: String) async throws -> SellResponse
    func keepInVault(pullId: String) async throws -> PullView
    func vault() async throws -> VaultResponse

    func wallet() async throws -> WalletResponse
    func deposit(amount: Cents, idempotencyKey: String) async throws -> DepositResponse

    func setClientSeed(_ seed: String) async throws -> FairnessState
    func rotateSeed() async throws -> RotateResponse
}

enum IdempotencyKey {
    static func make(_ scope: String) -> String { "\(scope)-\(UUID().uuidString.lowercased())" }
}
