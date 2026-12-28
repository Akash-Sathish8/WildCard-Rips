import Foundation

/// HTTP client for apps/api. Bearer token lives in the Keychain.
@MainActor
final class LiveAPIClient: APIClient {
    private let baseURL: URL
    private let session: URLSession
    private let keychain = Keychain(service: "dev.akash.Rip.session")
    private var token: String?
    /// Dev-only region header for the local server (GEOIP_PROVIDER=header). Release sends none:
    /// in production the region comes from the network, never from the app.
    #if DEBUG
    var devRegion: String? = "US-NC"
    #else
    let devRegion: String? = nil
    #endif

    private static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let c = try decoder.singleValueContainer()
            let s = try c.decode(String.self)
            if let date = ISO8601.withFraction.date(from: s) ?? ISO8601.plain.date(from: s) { return date }
            throw DecodingError.dataCorruptedError(in: c, debugDescription: "Bad date \(s)")
        }
        return d
    }()

    init(baseURL: URL, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.session = session
        self.token = keychain.read("token")
        #if DEBUG
        // tools/parity: start signed in as the parity account, so the app and the web app
        // capture the same data. Debug builds only.
        if let injected = ProcessInfo.processInfo.environment["RIP_SESSION_TOKEN"], !injected.isEmpty {
            self.token = injected
        }
        #endif
    }

    var isAuthenticated: Bool { token != nil }

    // MARK: Auth

    func startEmailAuth(email: String, password: String) async throws -> AuthStartResponse {
        let res: AuthStartResponse = try await send("POST", "/auth/email/start", body: ["email": email, "password": password], authed: false)
        // A demo account comes back signed in.
        if let token = res.token, let user = res.user { _ = signedIn(AuthVerifyResponse(token: token, user: user)) }
        return res
    }

    func verifyEmailAuth(email: String, code: String, password: String?) async throws -> AuthVerifyResponse {
        var body = ["email": email, "code": code]
        if let password, !password.isEmpty { body["password"] = password }
        return signedIn(try await send("POST", "/auth/email/verify", body: body, authed: false))
    }

    func startPasswordReset(email: String) async throws -> AuthStartResponse {
        try await send("POST", "/auth/password/reset/start", body: ["email": email], authed: false)
    }

    func finishPasswordReset(email: String, code: String, newPassword: String) async throws -> AuthVerifyResponse {
        signedIn(try await send("POST", "/auth/password/reset/finish", body: ["email": email, "code": code, "newPassword": newPassword], authed: false))
    }

    func signInWithApple(_ request: AppleAuthRequest) async throws -> AuthVerifyResponse {
        signedIn(try await send("POST", "/auth/apple", body: request, authed: false))
    }

    func signInWithGoogle(idToken: String, rawNonce: String) async throws -> AuthVerifyResponse {
        signedIn(try await send("POST", "/auth/google", body: GoogleAuthRequest(idToken: idToken, rawNonce: rawNonce), authed: false))
    }

    private func signedIn(_ res: AuthVerifyResponse) -> AuthVerifyResponse {
        token = res.token
        keychain.write("token", res.token)
        return res
    }

    func logout() async {
        let _: EmptyOK? = try? await send("POST", "/auth/logout")
        token = nil
        keychain.delete("token")
    }

    func deletionPreview() async throws -> DeletionPreview { try await send("GET", "/me/deletion") }

    func deleteAccount(expecting preview: DeletionPreview) async throws {
        let body = DeleteAccountRequest(expectedBalanceCents: preview.balanceCents, expectedItems: preview.items)
        let _: EmptyOK = try await send("DELETE", "/me", body: body)
        token = nil
        keychain.delete("token")
    }

    // MARK: Onboarding

    func saveEligibility(_ update: EligibilityUpdate) async throws -> User {
        (try await send("PUT", "/me/eligibility", body: update) as UserResponse).user
    }

    func updateProfile(_ profile: ProfileUpdate) async throws -> User {
        (try await send("PUT", "/me/profile", body: profile) as UserResponse).user
    }

    func updateAddress(_ address: AddressUpdate) async throws -> User {
        (try await send("PUT", "/me/address", body: address) as UserResponse).user
    }

    func completeOnboarding() async throws -> User {
        (try await send("POST", "/me/onboarding/complete") as UserResponse).user
    }

    func acceptTerms() async throws -> User {
        (try await send("POST", "/me/terms") as UserResponse).user
    }

    // MARK: Usernames and public collections

    func setUsername(_ username: String) async throws -> User {
        (try await send("PUT", "/me/username", body: ["username": username]) as UserResponse).user
    }

    func setCollectionPublic(_ isPublic: Bool) async throws -> User {
        (try await send("PUT", "/me/collection/visibility", body: ["public": isPublic]) as UserResponse).user
    }

    func publicCollection(username: String) async throws -> PublicCollection {
        try await send("GET", "/users/\(Self.pathSegment(username))/collection")
    }

    func report(username: String, reason: ReportReason) async throws {
        let _: EmptyOK = try await send("POST", "/users/\(Self.pathSegment(username))/report", body: ["reason": reason.rawValue])
    }

    private static func pathSegment(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/?#"))) ?? s
    }

    // MARK: Reads

    func me() async throws -> MeResponse { try await send("GET", "/me") }
    func categories() async throws -> [Category] { (try await send("GET", "/categories") as CategoriesResponse).categories }
    func packs() async throws -> [PackSummary] { (try await send("GET", "/packs") as PacksResponse).packs }
    func packsWithFeatures() async throws -> PacksResponse { try await send("GET", "/packs") }
    func pack(id: String) async throws -> PackDetail { try await send("GET", "/packs/\(id)") }
    // The fairness screen verifies each pull, so it needs every pull's pool snapshot.
    func pulls(limit: Int) async throws -> [PullView] { (try await send("GET", "/pulls?limit=\(limit)&include=pool") as PullsResponse).pulls }
    func pull(id: String) async throws -> PullView { try await send("GET", "/pulls/\(id)") }
    func vault() async throws -> VaultResponse { try await send("GET", "/vault") }
    func wallet() async throws -> WalletResponse { try await send("GET", "/wallet") }

    // MARK: Money movements (idempotent)

    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String, volatility: Volatility) async throws -> PurchaseResponse {
        try await purchase(packId: packId, expectedPrice: expectedPrice, idempotencyKey: idempotencyKey, volatility: volatility, expectedOddsVersion: nil)
    }

    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String, volatility: Volatility, expectedOddsVersion: String?) async throws -> PurchaseResponse {
        try await purchase(packId: packId, expectedPrice: expectedPrice, idempotencyKey: idempotencyKey, volatility: volatility, expectedOddsVersion: expectedOddsVersion, expectedOfferVersion: nil)
    }

    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String, volatility: Volatility, expectedOddsVersion: String?, expectedOfferVersion: String?) async throws -> PurchaseResponse {
        var body: [String: String] = [:]
        if let expectedPrice { body["expectedPriceCents"] = String(expectedPrice.value) }
        // Classic goes unsent: the same request as before volatility, so older servers accept it.
        if volatility != .classic { body["volatility"] = volatility.rawValue }
        if let expectedOddsVersion { body["expectedOddsVersion"] = expectedOddsVersion }
        // Unsent when the server gave none (an older server): the same request as before.
        if let expectedOfferVersion { body["expectedOfferVersion"] = expectedOfferVersion }
        return try await send("POST", "/packs/\(packId)/purchase", body: body, idempotencyKey: idempotencyKey)
    }

    func sell(pullId: String, expectedOffer: Cents?, idempotencyKey: String) async throws -> SellResponse {
        var body: [String: String] = [:]
        if let expectedOffer { body["expectedOfferCents"] = String(expectedOffer.value) }
        return try await send("POST", "/pulls/\(pullId)/sell", body: body, idempotencyKey: idempotencyKey)
    }

    func keepInVault(pullId: String) async throws -> PullView {
        (try await send("POST", "/pulls/\(pullId)/vault") as VaultActionResponse).pull
    }

    func deposit(amount: Cents, idempotencyKey: String) async throws -> DepositResponse {
        try await send("POST", "/wallet/deposit", body: ["amountCents": String(amount.value)], idempotencyKey: idempotencyKey)
    }

    func depositStatus(id: String) async throws -> DepositStatusResponse { try await send("GET", "/wallet/deposits/\(id)") }

    func applePayQuote(depositId: String) async throws -> ApplePayQuote {
        try await send("POST", "/wallet/deposits/\(depositId)/apple-pay/quote")
    }

    func payWithApplePay(depositId: String, quoteId: String, confirmationToken: String) async throws -> ApplePayCharge {
        try await send("POST", "/wallet/deposits/\(depositId)/apple-pay", body: ["quoteId": quoteId, "confirmationToken": confirmationToken])
    }

    func withdrawalQuote(amount: Cents) async throws -> WithdrawalQuote? {
        (try await send("GET", "/wallet/withdrawals/quote?amountCents=\(amount.value)") as WithdrawalQuoteResponse).quote
    }

    func saveBank(routingNumber: String, accountNumber: String, accountType: String) async throws -> PayoutAccountInfo {
        let body = ["routingNumber": routingNumber, "accountNumber": accountNumber, "accountType": accountType]
        guard let account = (try await send("PUT", "/me/payout-account/bank", body: body) as PayoutAccountResponse).account else {
            throw APIError.network("no account")
        }
        return account
    }

    func requestWithdrawal(amount: Cents, idempotencyKey: String) async throws -> WithdrawalResponse {
        try await send("POST", "/wallet/withdrawals", body: ["amountCents": String(amount.value)], idempotencyKey: idempotencyKey)
    }

    func startIdentityCheck() async throws -> IdentitySessionResponse { try await send("POST", "/me/identity/session") }

    func payoutAccount() async throws -> PayoutAccountInfo? {
        (try await send("GET", "/me/payout-account") as PayoutAccountResponse).account
    }

    func payoutAccountLinkURL() async throws -> URL {
        let res: LinkResponse = try await send("POST", "/me/payout-account/link")
        guard let url = URL(string: res.url) else { throw APIError.network("bad link") }
        return url
    }

    // MARK: Shipping

    func shipQuote(pullId: String) async throws -> ShipQuote {
        (try await send("GET", "/pulls/\(pullId)/ship-quote") as ShipQuoteResponse).quote
    }

    func ship(pullId: String, expectedFee: Cents?, idempotencyKey: String) async throws -> ShipResponse {
        var body: [String: String] = [:]
        if let expectedFee { body["expectedFeeCents"] = String(expectedFee.value) }
        return try await send("POST", "/pulls/\(pullId)/ship", body: body, idempotencyKey: idempotencyKey)
    }

    func shipments() async throws -> [Shipment] { (try await send("GET", "/shipments") as ShipmentsResponse).shipments }

    func setClientSeed(_ seed: String) async throws -> FairnessState {
        try await send("POST", "/fairness/client-seed", body: ["clientSeed": seed])
    }

    func rotateSeed() async throws -> RotateResponse { try await send("POST", "/fairness/rotate") }

    // MARK: Transport

    private struct EmptyOK: Decodable {}

    private func send<T: Decodable>(
        _ method: String,
        _ path: String,
        body: (any Encodable)? = nil,
        idempotencyKey: String? = nil,
        authed: Bool = true
    ) async throws -> T {
        guard let url = URL(string: path, relativeTo: baseURL) else { throw APIError.network("bad url") }
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONEncoder().encode(body)
        } else if method == "POST" || method == "PUT" {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = Data("{}".utf8)
        }
        if let idempotencyKey { req.setValue(idempotencyKey, forHTTPHeaderField: "Idempotency-Key") }
        // Whether this request carried a session: only then can a 401 mean that session ended.
        let sentToken = authed ? token : nil
        if let sentToken { req.setValue("Bearer \(sentToken)", forHTTPHeaderField: "Authorization") }
        if let devRegion { req.setValue(devRegion, forHTTPHeaderField: "X-Dev-Region") }
        // Which app is asking: the checkout comes back to the app's URL, not the web's.
        req.setValue("ios", forHTTPHeaderField: "X-Rip-Client")

        // A keyed write is safe to resend with the same key: the server does it once or replays it.
        // When the API is busy (503) or the connection drops, try twice more with jitter first.
        var data = Data()
        var status = 0
        for attempt in 0...2 {
            do {
                let (d, response) = try await session.data(for: req)
                data = d
                status = (response as? HTTPURLResponse)?.statusCode ?? 0
                if status == 503, idempotencyKey != nil, attempt < 2 {
                    try await Task.sleep(for: .milliseconds(Int(Double(attempt + 1) * Double.random(in: 300...900))))
                    continue
                }
                break
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                if idempotencyKey != nil, attempt < 2 {
                    try await Task.sleep(for: .milliseconds(Int(Double(attempt + 1) * Double.random(in: 300...900))))
                    continue
                }
                throw APIError.network(error.localizedDescription)
            }
        }
        guard (200..<300).contains(status) else {
            // A 401 on a call that carried the session means the session is gone. Signed out
            // (browsing) there's no session to end; on sign-in calls (wrong or expired code)
            // it's an ordinary error to show inline.
            if status == 401, authed {
                if let sentToken, token == sentToken {
                    token = nil
                    keychain.delete("token")
                    NotificationCenter.default.post(name: .ripSessionExpired, object: nil)
                }
                throw APIError.unauthenticated
            }
            if let env = try? Self.decoder.decode(APIErrorBody.self, from: data) {
                // The Terms changed under an open app: AppModel refreshes and RootView asks again.
                if env.error.code == "TERMS_REQUIRED" { NotificationCenter.default.post(name: .ripTermsRequired, object: nil) }
                throw APIError.server(status: status, code: env.error.code, message: env.error.message)
            }
            throw APIError.server(status: status, code: "HTTP_\(status)", message: "Request failed (\(status)).")
        }
        do {
            return try Self.decoder.decode(T.self, from: data)
        } catch {
            throw APIError.decoding(String(describing: error))
        }
    }
}

enum ISO8601 {
    nonisolated(unsafe) static let withFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    nonisolated(unsafe) static let plain = ISO8601DateFormatter()
}

extension Notification.Name {
    /// Posted when an authed request comes back 401: the saved session is gone.
    static let ripSessionExpired = Notification.Name("ripSessionExpired")
    static let ripTermsRequired = Notification.Name("ripTermsRequired")
}
