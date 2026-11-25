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

    /// Emails a 6-digit code if the email can sign in; answers the same for every email.
    func startEmailAuth(email: String, password: String) async throws -> AuthStartResponse
    /// A wrong password (for an account that has one) is reported here, as `WRONG_PASSWORD`, once the code is right.
    func verifyEmailAuth(email: String, code: String) async throws -> AuthVerifyResponse
    /// Forgot password: emails an 8-digit reset code if the account exists; answers the same either way.
    func startPasswordReset(email: String) async throws -> AuthStartResponse
    /// Sets the new password with the emailed code, ends every other session, and signs in.
    func finishPasswordReset(email: String, code: String, newPassword: String) async throws -> AuthVerifyResponse
    func signInWithApple(_ request: AppleAuthRequest) async throws -> AuthVerifyResponse
    func signInWithGoogle(idToken: String, rawNonce: String) async throws -> AuthVerifyResponse
    func logout() async
    /// Deletes the account for good and ends the session. Gives up exactly what `preview` showed
    /// (balance, vaulted and shipping bottles); BALANCE_CHANGED if that changed since.
    func deleteAccount(expecting preview: DeletionPreview) async throws
    /// What deleting would give up, fetched fresh for the confirmation.
    func deletionPreview() async throws -> DeletionPreview

    // Onboarding
    /// Home state and the 18+ / Terms confirmation: sign-up's one required step.
    func saveEligibility(_ update: EligibilityUpdate) async throws -> User
    /// Legal name and birthday, for ID verification later. No longer part of sign-up.
    func updateProfile(_ profile: ProfileUpdate) async throws -> User
    /// Street address, asked the first time something ships (and editable in Profile).
    func updateAddress(_ address: AddressUpdate) async throws -> User
    func completeOnboarding() async throws -> User
    /// Accept the current Terms after they changed (`User.termsCurrent` false).
    func acceptTerms() async throws -> User

    // Usernames and public collections
    func setUsername(_ username: String) async throws -> User
    func setCollectionPublic(_ isPublic: Bool) async throws -> User
    func publicCollection(username: String) async throws -> PublicCollection
    func report(username: String, reason: ReportReason) async throws

    func me() async throws -> MeResponse
    func categories() async throws -> [Category]
    func packs() async throws -> [PackSummary]
    /// The packs with the viewer's features (the Vault tab). Default: no features.
    func packsWithFeatures() async throws -> PacksResponse
    func pack(id: String) async throws -> PackDetail

    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String, volatility: Volatility) async throws -> PurchaseResponse
    /// With the odds version the player saw: the server refuses with ODDS_CHANGED if the odds moved since.
    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String, volatility: Volatility, expectedOddsVersion: String?) async throws -> PurchaseResponse
    func pulls(limit: Int) async throws -> [PullView]
    func pull(id: String) async throws -> PullView
    func sell(pullId: String, expectedOffer: Cents?, idempotencyKey: String) async throws -> SellResponse
    func keepInVault(pullId: String) async throws -> PullView
    func vault() async throws -> VaultResponse

    // Shipping
    func shipQuote(pullId: String) async throws -> ShipQuote
    func ship(pullId: String, expectedFee: Cents?, idempotencyKey: String) async throws -> ShipResponse
    func shipments() async throws -> [Shipment]

    func wallet() async throws -> WalletResponse
    func deposit(amount: Cents, idempotencyKey: String) async throws -> DepositResponse
    /// `method`: "usdc" or "card" (APIs that list depositMethods). The plain call sends none (= card).
    func deposit(amount: Cents, idempotencyKey: String, method: String?) async throws -> DepositResponse
    /// "I've sent it": the server reads the chain now; returns the deposit as it stands.
    func checkDeposit(id: String) async throws -> DepositStatusResponse
    /// Where withdrawals go: USDC to `address`, or a bank transfer (address nil). Needs a recent sign-in.
    func setPayoutDestination(method: String, address: String?) async throws -> PayoutDestination
    /// Link a wallet: a single-use code and the page (opened in a wallet app's browser) that asks it to sign.
    func startWalletLink() async throws -> WalletLinkStart
    /// "I've sent it" from a linked wallet: the server reads the chain now; returns the balance.
    func checkUsdc() async throws -> BalanceResponse
    /// Checked after paying at the checkout, until the server has credited the deposit.
    func depositStatus(id: String) async throws -> DepositStatusResponse
    /// Charges the card fields' single-use token for this deposit (NMI). A decline is PAYMENT_DECLINED.
    func payDeposit(id: String, token: String, cardholderName: String, billingZip: String) async throws -> DepositStatusResponse
    func requestWithdrawal(amount: Cents, idempotencyKey: String) async throws -> WithdrawalResponse
    /// Starts (with the SSN's last four, the first time) or re-checks the ID check needed before the first withdrawal.
    func startIdentityCheck(ssnLast4: String?) async throws -> IdentitySessionResponse
    /// The bank account or debit card withdrawals go to, if one is linked.
    func payoutAccount() async throws -> PayoutAccountInfo?
    /// Coinflow's page for linking a bank account or debit card.
    func payoutAccountLinkURL() async throws -> URL

    func setClientSeed(_ seed: String) async throws -> FairnessState
    func rotateSeed() async throws -> RotateResponse
}

enum IdempotencyKey {
    static func make(_ scope: String) -> String { "\(scope)-\(UUID().uuidString.lowercased())" }
}

extension APIClient {
    /// Clients without USDC (the mock, test doubles) take every deposit as a card one.
    func deposit(amount: Cents, idempotencyKey: String, method: String?) async throws -> DepositResponse {
        try await deposit(amount: amount, idempotencyKey: idempotencyKey)
    }
    func checkDeposit(id: String) async throws -> DepositStatusResponse { try await depositStatus(id: id) }
    func setPayoutDestination(method: String, address: String?) async throws -> PayoutDestination {
        throw APIError.server(status: 451, code: "FEATURE_DISABLED", message: "USDC withdrawals aren't open yet")
    }
    func startWalletLink() async throws -> WalletLinkStart {
        throw APIError.server(status: 451, code: "FEATURE_DISABLED", message: "Linking a wallet isn't open yet")
    }
    func checkUsdc() async throws -> BalanceResponse { BalanceResponse(balanceCents: try await wallet().balanceCents) }
}

extension APIClient {
    /// A Classic purchase (the default odds).
    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String) async throws -> PurchaseResponse {
        try await purchase(packId: packId, expectedPrice: expectedPrice, idempotencyKey: idempotencyKey, volatility: .classic)
    }

    /// Clients that don't check odds versions ignore it.
    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String, volatility: Volatility, expectedOddsVersion: String?) async throws -> PurchaseResponse {
        try await purchase(packId: packId, expectedPrice: expectedPrice, idempotencyKey: idempotencyKey, volatility: volatility)
    }
}

extension APIClient {
    func packsWithFeatures() async throws -> PacksResponse { PacksResponse(packs: try await packs()) }
}
