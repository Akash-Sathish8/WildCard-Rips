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

    /// The server refused the request (4xx, or the session is gone), so it changed nothing.
    var isDefiniteRefusal: Bool {
        switch self {
        case let .server(status, _, _): (400..<500).contains(status)
        case .unauthenticated: true
        case .network, .decoding: false
        }
    }

    var errorDescription: String? {
        switch self {
        case let .server(_, _, message): message
        case .unauthenticated: "Please sign in again."
        case .network: "Can't connect. Check your connection."
        case .decoding: "Something went wrong. Try again."
        }
    }
}

/// Everything the app needs from the server. `LiveAPIClient` talks HTTP;
/// `MockAPIClient` runs the same rules in memory for previews and offline work.
@MainActor
protocol APIClient: AnyObject {
    var isAuthenticated: Bool { get }

    /// Checks the password (or sets it for a new account), then emails a 6-digit code.
    func startEmailAuth(email: String, password: String) async throws -> AuthStartResponse
    func verifyEmailAuth(email: String, code: String) async throws -> AuthVerifyResponse
    func signInWithApple(_ request: AppleAuthRequest) async throws -> AuthVerifyResponse
    func signInWithGoogle(idToken: String, rawNonce: String) async throws -> AuthVerifyResponse
    func logout() async
    /// Deletes the account for good and ends the session. Any balance and vaulted bottles are given up.
    func deleteAccount() async throws

    // Onboarding
    func updateProfile(_ profile: ProfileUpdate) async throws -> User
    func updateAddress(_ address: AddressUpdate) async throws -> User
    func completeOnboarding() async throws -> User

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
    /// Checked after paying by card, until the server has credited the deposit.
    func depositStatus(id: String) async throws -> DepositStatusResponse

    func setClientSeed(_ seed: String) async throws -> FairnessState
    func rotateSeed() async throws -> RotateResponse
}

enum IdempotencyKey {
    static func make(_ scope: String) -> String { "\(scope)-\(UUID().uuidString.lowercased())" }
}
