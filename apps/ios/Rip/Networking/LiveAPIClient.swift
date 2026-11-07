import Foundation

/// HTTP client for apps/api. Bearer token lives in the Keychain.
@MainActor
final class LiveAPIClient: APIClient {
    private let baseURL: URL
    private let session: URLSession
    private let keychain = Keychain(service: "dev.akash.Rip.session")
    private var token: String?
    /// Dev-only region header (the server ignores it outside GEOIP_PROVIDER=header).
    var devRegion: String? = "US-NC"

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
    }

    var isAuthenticated: Bool { token != nil }

    // MARK: Auth

    func startEmailAuth(email: String) async throws -> AuthStartResponse {
        try await send("POST", "/auth/email/start", body: ["email": email], authed: false)
    }

    func verifyEmailAuth(email: String, code: String) async throws -> AuthVerifyResponse {
        let res: AuthVerifyResponse = try await send("POST", "/auth/email/verify", body: ["email": email, "code": code], authed: false)
        token = res.token
        keychain.write("token", res.token)
        return res
    }

    func logout() async {
        let _: EmptyOK? = try? await send("POST", "/auth/logout")
        token = nil
        keychain.delete("token")
    }

    // MARK: Reads

    func me() async throws -> MeResponse { try await send("GET", "/me") }
    func categories() async throws -> [Category] { (try await send("GET", "/categories") as CategoriesResponse).categories }
    func packs() async throws -> [PackSummary] { (try await send("GET", "/packs") as PacksResponse).packs }
    func pack(id: String) async throws -> PackDetail { try await send("GET", "/packs/\(id)") }
    func pulls(limit: Int) async throws -> [PullView] { (try await send("GET", "/pulls?limit=\(limit)") as PullsResponse).pulls }
    func pull(id: String) async throws -> PullView { try await send("GET", "/pulls/\(id)") }
    func vault() async throws -> VaultResponse { try await send("GET", "/vault") }
    func wallet() async throws -> WalletResponse { try await send("GET", "/wallet") }

    // MARK: Money movements (idempotent)

    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String) async throws -> PurchaseResponse {
        var body: [String: String] = [:]
        if let expectedPrice { body["expectedPriceCents"] = String(expectedPrice.value) }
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

    func setClientSeed(_ seed: String) async throws -> FairnessState {
        try await send("POST", "/fairness/client-seed", body: ["clientSeed": seed])
    }

    func rotateSeed() async throws -> RotateResponse { try await send("POST", "/fairness/rotate") }

    // MARK: Transport

    private struct EmptyOK: Decodable {}

    private func send<T: Decodable>(
        _ method: String,
        _ path: String,
        body: [String: String]? = nil,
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
        } else if method == "POST" {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = Data("{}".utf8)
        }
        if let idempotencyKey { req.setValue(idempotencyKey, forHTTPHeaderField: "Idempotency-Key") }
        if authed, let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let devRegion { req.setValue(devRegion, forHTTPHeaderField: "X-Dev-Region") }

        let (data, response): (Data, URLResponse)
        do {
            (data, response) = try await session.data(for: req)
        } catch {
            throw APIError.network(error.localizedDescription)
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            // A 401 on an authed call means the session is gone. On sign-in calls
            // (wrong or expired code) it's an ordinary error to show inline.
            if status == 401, authed { token = nil; keychain.delete("token"); throw APIError.unauthenticated }
            if let env = try? Self.decoder.decode(APIErrorBody.self, from: data) {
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
