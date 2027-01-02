import Foundation

/// An in-memory server that follows the same rules as apps/api: provably fair
/// HMAC draws, integer-cent money, buyback decay, idempotent purchases. Used
/// for previews, offline work and screenshot QA. Never shipped as the live backend.
@MainActor
final class MockAPIClient: APIClient {
    private struct StoredPull {
        var view: PullView
        let fmv: Cents
        let createdAt: Date
    }

    /// Where the account starts. Every QA screen except onboarding starts `.onboarded`.
    /// `.eligible`: state and Terms saved, the explainer still to go.
    enum Start: Sendable { case signedOut, fresh, eligible, onboarded }

    private let catalog = MockCatalog.packs
    private var account: User?
    /// Email accounts made this session (the mock keeps them in plain text; it's in-memory QA only).
    private var passwords: [String: String] = [:]
    private var pendingPassword: (email: String, password: String)?
    private var signedIn: Bool { account != nil }
    private var balance = Cents(100_000)
    private var transactions: [WalletTransaction] = []
    private var deposits: [String: DepositInfo] = [:]
    private var serverSeed = MockAPIClient.randomHex(32)
    private var clientSeed = String(UUID().uuidString.prefix(12)).lowercased().replacingOccurrences(of: "-", with: "")
    private var nonce = 0
    private var pulls: [String: StoredPull] = [:]
    private var order: [String] = []
    private var idempotent: [String: PurchaseResponse] = [:]
    private var sold: [String: SellResponse] = [:]
    /// Deposited money not yet spent on boxes (it can't be withdrawn until it is).
    private var unplayed = Cents(100_000)
    private var kyc: User.KycStatus = .none
    /// Starts true (the demo balance is a deposit). False: the next deposit asks for the legal name,
    /// birthday and address first, as the API does for a new account.
    var hasDeposited = true
    /// How Whop answers an Apple Pay charge. Set: deposits wait for Whop (pending, with a checkout) as in
    /// production. Nil: they settle at once.
    enum ApplePayAnswer { case status(String), needsStep(secret: String), error(any Error) }
    var applePayAnswer: ApplePayAnswer?
    enum PayStep { case deposit, quote, charge }
    /// Runs once, while the next request of that kind is with the server and not answered yet.
    var during: (step: PayStep, run: () async -> Void)?
    private func pauseDuring(_ step: PayStep) async {
        guard let during, during.step == step else { return }
        self.during = nil
        await during.run()
    }
    /// Deposit status reads fail like this (offline).
    var depositStatusError: APIError?
    /// The deposit of every Apple Pay charge the server was asked for, in order.
    private(set) var applePayCharges: [String] = []
    private var depositsByKey: [String: String] = [:]
    var depositCount: Int { deposits.count }
    private var shipmentList: [Shipment] = []
    private var shipped: [String: ShipResponse] = [:]
    private var withdrawalList: [Withdrawal] = []
    private var withdrawn: [String: WithdrawalResponse] = [:]
    /// Off by default.
    var withdrawalsEnabled = Demo.withdrawalsOn
    private var now: () -> Date = { Demo.now }

    /// DEBUG only: steer demo pulls to a rarity by consuming nonces until one lands there.
    /// Every pull still carries a valid proof for the nonce it actually used.
    var forcedRarity: Rarity?
    /// QA only: re-roll (with fresh nonces, so proofs stay valid) until this fragrance key is drawn.
    var forcedItemKey: String?
    var latency: Duration = .milliseconds(350)

    convenience init(signedIn: Bool = false) {
        self.init(start: signedIn ? .onboarded : .signedOut)
    }

    init(start: Start) {
        account = Self.account(start)
        passwords[Self.demoEmail] = "wildcard-demo"
        transactions.append(WalletTransaction(id: UUID().uuidString, kind: "deposit", description: "Added funds", amountCents: balance, createdAt: Date().addingTimeInterval(-86_400)))
    }

    var isAuthenticated: Bool { signedIn }

    // MARK: Auth

    /// Like the server: the same answer for every email; the password is judged once the code is right.
    func startEmailAuth(email: String, password: String) async throws -> AuthStartResponse {
        try await pause()
        let email = email.lowercased()
        guard email.contains("@") else { throw APIError.server(status: 400, code: "VALIDATION", message: "Enter a valid email address.") }
        guard password.count >= 8 else { throw APIError.server(status: 400, code: "VALIDATION", message: "Password needs at least 8 characters.") }
        pendingPassword = (email, password)
        return AuthStartResponse(ok: true, devCode: "424242")
    }

    func verifyEmailAuth(email: String, code: String, password: String?) async throws -> AuthVerifyResponse {
        try await pause()
        guard code == "424242" else { throw APIError.server(status: 400, code: "VALIDATION", message: "That code is incorrect or expired.") }
        if let pending = pendingPassword, pending.email == email.lowercased() {
            pendingPassword = nil
            if let saved = passwords[pending.email] {
                guard saved == pending.password else { throw APIError.server(status: 401, code: "WRONG_PASSWORD", message: "Wrong password. Try again.") }
            } else if let password {
                // Like the server: a first password is saved only when it is typed again with the code.
                guard password == pending.password else {
                    throw APIError.server(status: 401, code: "WRONG_PASSWORD", message: "That code was sent for a different password. Type your password again for a new code.")
                }
                passwords[pending.email] = pending.password
            }
        }
        return signIn(email: email, displayName: nil)
    }

    func startPasswordReset(email: String) async throws -> AuthStartResponse {
        try await pause()
        let email = email.lowercased()
        guard email.contains("@") else { throw APIError.server(status: 400, code: "VALIDATION", message: "Enter a valid email address.") }
        return AuthStartResponse(ok: true, devCode: passwords[email] == nil ? nil : Self.resetCode)
    }

    func finishPasswordReset(email: String, code: String, newPassword: String) async throws -> AuthVerifyResponse {
        try await pause()
        let email = email.lowercased()
        guard newPassword.count >= 8 else { throw APIError.server(status: 400, code: "VALIDATION", message: "Password needs at least 8 characters.") }
        guard code == Self.resetCode, passwords[email] != nil else {
            throw APIError.server(status: 401, code: "UNAUTHENTICATED", message: "That code is invalid or expired")
        }
        passwords[email] = newPassword
        return signIn(email: email, displayName: nil)
    }

    private static let resetCode = "42424242"

    func signInWithApple(_ request: AppleAuthRequest) async throws -> AuthVerifyResponse {
        try await pause()
        let name = [request.firstName, request.lastName].compactMap { $0 }.joined(separator: " ")
        return signIn(email: "jordan@privaterelay.appleid.com", displayName: name.isEmpty ? nil : name)
    }

    func signInWithGoogle(idToken: String, rawNonce: String) async throws -> AuthVerifyResponse {
        try await pause()
        return signIn(email: "jordan.ellis@gmail.com", displayName: "Jordan Ellis")
    }

    func logout() async { account = nil }

    func deletionPreview() async throws -> DeletionPreview {
        try await pause(short: true)
        _ = try current()
        let held = order.compactMap { refreshed($0) }
        let shipping = held.filter { $0.status == .shipRequested }.count
        let items = held.filter { $0.status == .revealed || $0.status == .vaulted }.count + shipping
        let pending = withdrawalList.filter { $0.status == .requested }.map { DeletionPreview.PendingWithdrawal(id: $0.id, amountCents: $0.amountCents) }
        return DeletionPreview(
            balanceCents: balance, withdrawableCents: withdrawable, items: items, shippingItems: shipping,
            pendingWithdrawals: pending, withdrawalsEnabled: withdrawalsEnabled
        )
    }

    func deleteAccount(expecting preview: DeletionPreview) async throws {
        let now = try await deletionPreview()
        if !now.pendingWithdrawals.isEmpty {
            throw APIError.server(status: 409, code: "WITHDRAW_FIRST", message: "Your withdrawal is in progress. Delete your account once it settles.")
        }
        guard now.balanceCents == preview.balanceCents, now.items == preview.items else {
            throw APIError.server(status: 409, code: "BALANCE_CHANGED", message: "Your balance or collection just changed. Check it and try again.")
        }
        try await pause()
        let user = try current()
        passwords[user.email] = nil
        account = nil
        balance = .zero; unplayed = .zero
        transactions = []
        pulls = [:]
        order = []
    }

    // MARK: Onboarding (same rules as apps/api/src/profile.ts)

    func saveEligibility(_ update: EligibilityUpdate) async throws -> User {
        try await pause()
        var user = try current()
        let region = update.region.uppercased()
        guard USState.all.contains(where: { $0.code == region }) else { throw APIError.server(status: 400, code: "VALIDATION", message: "Choose a US state.") }
        guard update.acceptTerms else {
            throw APIError.server(status: 400, code: "VALIDATION", message: "Confirm you are 18 or older and accept the Terms.")
        }
        if Self.blockedStates.contains(region) {
            throw APIError.server(status: 451, code: "REGION_BLOCKED", message: "Not available in your state yet.")
        }
        user.homeRegion = region
        user.termsAcceptedAt = now()
        user.termsCurrent = true
        account = user
        return user
    }

    func updateProfile(_ profile: ProfileUpdate) async throws -> User {
        try await pause()
        var user = try current()
        let first = profile.legalFirstName.trimmingCharacters(in: .whitespaces)
        let last = profile.legalLastName.trimmingCharacters(in: .whitespaces)
        guard !first.isEmpty, !last.isEmpty else { throw APIError.server(status: 400, code: "VALIDATION", message: "Enter your first and last name.") }
        guard let dob = Birthday.date(fromISO: profile.dateOfBirth), let age = Birthday.age(of: dob, on: now()), (0...120).contains(age) else {
            throw APIError.server(status: 400, code: "VALIDATION", message: "Enter a real birthday.")
        }
        guard age >= Birthday.minimumAge else {
            throw APIError.server(status: 403, code: "AGE_RESTRICTED", message: "You must be 18 or older.")
        }
        user.legalName = LegalName(first: first, last: last)
        user.dateOfBirth = profile.dateOfBirth
        account = user
        return user
    }

    func updateAddress(_ address: AddressUpdate) async throws -> User {
        try await pause()
        var user = try current()
        let region = address.region.uppercased()
        guard USState.all.contains(where: { $0.code == region }) else { throw APIError.server(status: 400, code: "VALIDATION", message: "Choose a US state.") }
        guard PostalCode.isValid(address.postalCode) else { throw APIError.server(status: 400, code: "VALIDATION", message: "Enter a 5-digit ZIP.") }
        if Self.blockedStates.contains(region) {
            throw APIError.server(status: 451, code: "REGION_BLOCKED", message: "Not available in your state yet.")
        }
        let name = address.recipientName?.trimmingCharacters(in: .whitespaces)
        user.address = Address(
            recipientName: (name?.isEmpty == false ? name : nil) ?? user.address?.recipientName,
            line1: address.line1, line2: address.line2, city: address.city, region: region, postalCode: address.postalCode
        )
        account = user
        return user
    }

    func completeOnboarding() async throws -> User {
        try await pause(short: true)
        var user = try current()
        guard user.isEligible else {
            throw APIError.server(status: 403, code: "ONBOARDING_REQUIRED", message: "Choose your state and accept the Terms first.")
        }
        if user.onboardedAt == nil { user.onboardedAt = now() }
        account = user
        return user
    }

    func acceptTerms() async throws -> User {
        try await pause(short: true)
        var user = try current()
        user.termsAcceptedAt = now()
        user.termsCurrent = true
        account = user
        return user
    }

    // MARK: Usernames and public collections (same rules as apps/api/src/community.ts)

    func setUsername(_ username: String) async throws -> User {
        try await pause(short: true)
        var user = try current()
        let name = Username.normalize(username)
        if let problem = Username.formatProblem(name) { throw APIError.server(status: 400, code: "VALIDATION", message: problem) }
        if Username.isBlocked(name) { throw APIError.server(status: 422, code: "USERNAME_NOT_ALLOWED", message: "That username isn’t available.") }
        if Self.collectors[name] != nil { throw APIError.server(status: 409, code: "USERNAME_TAKEN", message: "That username is taken.") }
        user.username = name
        account = user
        return user
    }

    func setCollectionPublic(_ isPublic: Bool) async throws -> User {
        try await pause(short: true)
        var user = try current()
        if isPublic && user.username == nil { throw APIError.server(status: 409, code: "INVALID_STATE", message: "Choose a username first.") }
        user.collectionPublic = isPublic
        account = user
        return user
    }

    func publicCollection(username: String) async throws -> PublicCollection {
        try await pause(short: true)
        _ = try current()
        let name = Username.normalize(username)
        if let me = account, me.username == name, me.isCollectionPublic {
            let items = try await vault().items.map { PublicCollectionItem(id: $0.id, item: $0.item, rarity: $0.rarity, packName: $0.packName) }
            return PublicCollection(username: name, items: items, totalValueCents: items.reduce(.zero) { $0 + $1.item.fmvCents })
        }
        guard let picks = Self.collectors[name] else {
            throw APIError.server(status: 404, code: "NOT_FOUND", message: "No public collection with that username.")
        }
        let items = picks.compactMap { pick -> PublicCollectionItem? in
            let (slug, rank) = pick
            guard let pack = catalog.first(where: { $0.slug == slug }), !pack.pool.isEmpty else { return nil }
            let i = min(rank, pack.pool.count - 1)
            let card = MockCatalog.card(for: pack.pool[i].item, id: itemId(pack, i))
            return PublicCollectionItem(id: "\(name)-\(slug)-\(i)", item: card, rarity: MockCatalog.rarity(fmv: card.fmvCents, price: Cents(pack.price)), packName: pack.name)
        }
        return PublicCollection(username: name, items: items, totalValueCents: items.reduce(.zero) { $0 + $1.item.fmvCents })
    }

    func report(username: String, reason: ReportReason) async throws {
        try await pause(short: true)
        let me = try current()
        let name = Username.normalize(username)
        if me.username == name { throw APIError.server(status: 409, code: "INVALID_STATE", message: "You can’t report yourself.") }
        guard Self.collectors[name] != nil else { throw APIError.server(status: 404, code: "NOT_FOUND", message: "No public collection with that username.") }
        reports.append((name, reason))
    }

    /// Reports filed this session (the real server logs them for review).
    private(set) var reports: [(username: String, reason: ReportReason)] = []

    /// Other collectors in the demo, with public collections: (pack slug, rank in the pool, 0 = best).
    static let collectors: [String: [(String, Int)]] = [
        "scent.hunter": [("niche-reserve", 0), ("niche-reserve", 6), ("designer-edit", 2), ("designer-edit", 30), ("daily-wear", 12), ("minis", 40)],
        "oud_queen": [("her-niche-reserve", 1), ("her-designer-edit", 4), ("her-daily-wear", 9), ("her-minis", 20)],
    ]

    // MARK: Reads

    func me() async throws -> MeResponse {
        try await pause(short: true)
        return MeResponse(user: try current(), balanceCents: balance, fairness: fairness)
    }

    func categories() async throws -> [Category] { [MockCatalog.manifest] }

    func packs() async throws -> [PackSummary] {
        try await pause(short: true)
        return catalog.map { detail(for: $0).summary }
    }

    func pack(id: String) async throws -> PackDetail {
        try await pause(short: true)
        guard let p = catalog.first(where: { $0.id == id }) else { throw notFound() }
        return detail(for: p)
    }

    func pulls(limit: Int) async throws -> [PullView] {
        try await pause(short: true)
        return order.reversed().prefix(limit).compactMap { refreshed($0) }
    }

    func pull(id: String) async throws -> PullView {
        guard let v = refreshed(id) else { throw notFound() }
        return v
    }

    func vault() async throws -> VaultResponse {
        try await pause(short: true)
        let items = order.reversed().compactMap { refreshed($0) }.filter { $0.status == .revealed || $0.status == .vaulted }
        return VaultResponse(items: items, totalValueCents: items.reduce(.zero) { $0 + $1.item.fmvCents })
    }

    func wallet() async throws -> WalletResponse {
        try await pause(short: true)
        return WalletResponse(
            balanceCents: balance, transactions: transactions.reversed(),
            withdrawableCents: withdrawable, unplayedCents: min(unplayed, balance), kycStatus: kyc,
            withdrawalsEnabled: withdrawalsEnabled, withdrawals: withdrawalList.reversed()
        )
    }

    private var withdrawable: Cents { balance > unplayed ? balance - unplayed : .zero }

    // MARK: Shipping

    private static let shippingFee = Rules.shippingFee
    private static let airOnly: Set<String> = ["AK", "HI", "PR", "VI", "GU", "AS", "MP", "UM"]

    func shipQuote(pullId: String) async throws -> ShipQuote {
        try await pause(short: true)
        guard let pull = refreshed(pullId) else { throw notFound() }
        let addr = try current().address
        let blocked: ShipQuote.Blocked? = (addr?.recipientName == nil) ? .addressRequired : (Self.airOnly.contains(addr!.region) ? .regionBlocked : nil)
        return ShipQuote(
            pullId: pullId, valueCents: pull.item.fmvCents,
            feeCents: Self.shippingFee,
            address: addr.map { ShipAddress(recipientName: $0.recipientName, line1: $0.line1, line2: $0.line2, city: $0.city, region: $0.region, postalCode: $0.postalCode) },
            blockedReason: blocked,
            blockedMessage: blocked == .regionBlocked ? "Fragrance ships by ground only" : nil,
            hazmat: true
        )
    }

    func ship(pullId: String, expectedFee: Cents?, idempotencyKey: String) async throws -> ShipResponse {
        try await pause()
        if let replay = shipped[idempotencyKey] { return replay }
        guard let stored = pulls[pullId], let pull = refreshed(pullId) else { throw notFound() }
        guard pull.status == .revealed || pull.status == .vaulted else {
            throw APIError.server(status: 409, code: "INVALID_STATE", message: "This bottle can't be shipped.")
        }
        guard let addr = try current().address, let name = addr.recipientName else {
            throw APIError.server(status: 409, code: "ADDRESS_REQUIRED", message: "Add a shipping address first.")
        }
        guard !Self.airOnly.contains(addr.region) else {
            throw APIError.server(status: 451, code: "SHIP_REGION_BLOCKED", message: "Fragrance ships by ground only, so we can't ship to this state.")
        }
        let fee = Self.shippingFee
        if let expectedFee, expectedFee != fee {
            throw APIError.server(status: 409, code: "PRICE_CHANGED", message: "The shipping fee changed.")
        }
        guard balance >= fee else {
            throw APIError.server(status: 402, code: "INSUFFICIENT_FUNDS", message: "Not enough balance for shipping.")
        }
        let shipmentId = UUID().uuidString.lowercased()
        if fee > .zero {
            balance = balance - fee
            transactions.append(WalletTransaction(id: UUID().uuidString, kind: "shipping_fee", description: "Shipping", amountCents: Cents(-fee.value), createdAt: now(),
                                                  detail: WalletRowDetail(itemTitle: pull.item.title, pullId: pullId, shipmentId: shipmentId)))
        }
        pulls[pullId]?.view = copy(stored.view, status: .shipRequested)
        let shipment = Shipment(
            id: shipmentId, pullId: pullId, status: .requested, feeCents: fee,
            address: ShipAddress(recipientName: name, line1: addr.line1, line2: addr.line2, city: addr.city, region: addr.region, postalCode: addr.postalCode),
            carrier: nil, trackingNumber: nil, createdAt: now(), shippedAt: nil, deliveredAt: nil,
            item: ShipmentItem(title: pull.item.title, imageUrl: pull.item.imageUrl)
        )
        shipmentList.append(shipment)
        let res = ShipResponse(shipment: shipment, pull: refreshed(pullId)!, balanceCents: balance)
        shipped[idempotencyKey] = res
        return res
    }

    func shipments() async throws -> [Shipment] {
        try await pause(short: true)
        return shipmentList.reversed()
    }

    // MARK: Withdrawals

    func requestWithdrawal(amount: Cents, idempotencyKey: String) async throws -> WithdrawalResponse {
        try await pause()
        if let replay = withdrawn[idempotencyKey] { return replay }
        guard withdrawalsEnabled else { throw APIError.server(status: 451, code: "FEATURE_DISABLED", message: "Withdrawals are closed.") }
        guard kyc == .verified else { throw APIError.server(status: 403, code: "KYC_REQUIRED", message: "Verify your ID before your first withdrawal.") }
        guard amount >= Cents(1_000) else { throw APIError.server(status: 400, code: "VALIDATION", message: "The minimum withdrawal is $10.") }
        guard amount <= withdrawable else {
            throw APIError.server(status: 402, code: "INSUFFICIENT_FUNDS", message: "That is more than you can withdraw right now.")
        }
        balance = balance - amount
        transactions.append(WalletTransaction(id: UUID().uuidString, kind: "withdrawal_requested", description: "Withdrawal", amountCents: Cents(-amount.value), createdAt: now()))
        let w = Withdrawal(id: UUID().uuidString.lowercased(), amountCents: amount, status: .requested, createdAt: now())
        withdrawalList.append(w)
        let res = WithdrawalResponse(withdrawal: w, balanceCents: balance)
        withdrawn[idempotencyKey] = res
        return res
    }

    func startIdentityCheck() async throws -> IdentitySessionResponse {
        try await pause()
        guard withdrawalsEnabled else { throw APIError.server(status: 451, code: "FEATURE_DISABLED", message: "Withdrawals are closed.") }
        if kyc != .verified {
            // As the API does: sign-up skips these, so the app asks for them first.
            let user = try current()
            if user.legalName == nil || user.dateOfBirth == nil || user.address == nil {
                throw APIError.server(status: 409, code: "IDENTITY_DETAILS_REQUIRED", message: "Add your legal name, birthday and address first.")
            }
        }
        kyc = .verified
        return IdentitySessionResponse(status: "verified", verificationUrl: nil)
    }

    func payoutAccount() async throws -> PayoutAccountInfo? {
        try await pause(short: true)
        return kyc == .verified ? PayoutAccountInfo(label: "Test bank ••••0000") : nil
    }

    func payoutAccountLinkURL() async throws -> URL {
        throw APIError.server(status: 409, code: "INVALID_STATE", message: "The demo already has a bank linked.")
    }

    func saveBank(routingNumber: String, accountNumber: String, accountType: String) async throws -> PayoutAccountInfo {
        try await pause()
        return PayoutAccountInfo(label: "Bank ••\(accountNumber.suffix(4))")
    }

    /// The demo charges no transfer fee: nothing to show.
    func withdrawalQuote(amount: Cents) async throws -> WithdrawalQuote? { nil }

    // MARK: Money

    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String, volatility: Volatility) async throws -> PurchaseResponse {
        try await purchase(packId: packId, expectedPrice: expectedPrice, idempotencyKey: idempotencyKey, volatility: volatility, expectedOddsVersion: nil)
    }

    func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String, volatility: Volatility, expectedOddsVersion: String?) async throws -> PurchaseResponse {
        try await pause()
        if let replay = idempotent[idempotencyKey] {
            return PurchaseResponse(pull: refreshed(replay.pull.id) ?? replay.pull, balanceCents: balance, replayed: true)
        }
        guard let pack = catalog.first(where: { $0.id == packId }) else { throw notFound() }
        let price = Cents(pack.price)
        if let expectedPrice, expectedPrice != price {
            throw APIError.server(status: 409, code: "PRICE_CHANGED", message: "The price changed to \(price.formatted).")
        }
        guard balance >= price else {
            throw APIError.server(status: 402, code: "INSUFFICIENT_FUNDS", message: "Not enough balance for this pack.")
        }

        guard let pool = poolEntries(pack, volatility) else {
            throw APIError.server(status: 400, code: "VALIDATION", message: "\(volatility.label) odds aren't available for this pack right now.")
        }
        if let expectedOddsVersion, expectedOddsVersion != FairnessVerifier.oddsVersion(pool) {
            throw APIError.server(status: 409, code: "ODDS_CHANGED", message: "The odds just changed. Check them and open again.")
        }
        // A rarity this pack doesn't have today isn't waited for.
        let wanted = pool.contains { rarityOf(itemId: $0.itemId, pack: pack) == forcedRarity } ? forcedRarity : nil
        var draw: FairnessVerifier.Draw
        var usedNonce: Int
        var attempts = 0
        repeat {
            usedNonce = nonce
            nonce += 1
            draw = FairnessVerifier.draw(serverSeed: serverSeed, clientSeed: clientSeed, nonce: usedNonce, pool: pool)!
            attempts += 1
        } while attempts < 20_000 && (
            (wanted != nil && rarityOf(itemId: draw.selectedItemId, pack: pack) != wanted)
            || (forcedItemKey != nil && itemFor(itemId: draw.selectedItemId, pack: pack).key != forcedItemKey)
        )

        let fragrance = itemFor(itemId: draw.selectedItemId, pack: pack)
        balance = balance - price
        unplayed = unplayed > price ? unplayed - price : .zero
        let pullId = UUID().uuidString.lowercased()
        let card = MockCatalog.card(for: fragrance, id: "\(draw.selectedItemId)")
        transactions.append(WalletTransaction(
            id: UUID().uuidString, kind: "pack_purchase", description: "\(pack.name) pack", amountCents: Cents(-price.value), createdAt: now(),
            detail: WalletRowDetail(packName: pack.name, itemTitle: card.title, pullId: pullId)
        ))
        let created = now()
        let proof = FairnessProof(
            serverSeedHash: FairnessVerifier.sha256Hex(serverSeed), clientSeed: clientSeed, nonce: usedNonce,
            hmacHex: draw.hmacHex, roll: String(draw.roll), totalWeight: String(draw.totalWeight),
            selectedIndex: draw.selectedIndex, serverSeed: nil, poolSize: pool.count,
            poolSnapshot: FairnessVerifier.canonical(pool), selectedItemId: draw.selectedItemId
        )
        let view = PullView(
            id: pullId, packId: pack.id, packName: pack.name, status: .revealed, priceCents: price,
            fmvAtRevealCents: card.fmvCents, rarity: MockCatalog.rarity(fmv: card.fmvCents, price: price), item: card,
            buyback: offer(fmv: card.fmvCents, createdAt: created, status: .revealed), fairness: proof,
            createdAt: created, soldForCents: nil, volatility: volatility
        )
        pulls[pullId] = StoredPull(view: view, fmv: card.fmvCents, createdAt: created)
        order.append(pullId)
        let res = PurchaseResponse(pull: view, balanceCents: balance, replayed: false)
        idempotent[idempotencyKey] = res
        return res
    }

    func sell(pullId: String, expectedOffer: Cents?, idempotencyKey: String) async throws -> SellResponse {
        try await pause()
        if let replay = sold[idempotencyKey] { return replay }
        guard let stored = pulls[pullId], let current = refreshed(pullId) else { throw notFound() }
        guard current.buyback.available else {
            throw APIError.server(status: 409, code: "INVALID_STATE", message: "This item can't be sold back.")
        }
        if let expectedOffer, current.buyback.offerCents < expectedOffer {
            throw APIError.server(status: 409, code: "PRICE_CHANGED", message: "The offer is now \(current.buyback.offerCents.formatted).")
        }
        let amount = current.buyback.offerCents
        balance = balance + amount
        transactions.append(WalletTransaction(id: UUID().uuidString, kind: "buyback", description: "Sell-back", amountCents: amount, createdAt: now(),
                                              detail: WalletRowDetail(itemTitle: stored.view.item.title, pullId: pullId)))
        pulls[pullId]?.view = copy(stored.view, status: .sold, soldFor: amount)
        let res = SellResponse(pull: refreshed(pullId)!, balanceCents: balance, soldForCents: amount)
        sold[idempotencyKey] = res
        return res
    }

    func keepInVault(pullId: String) async throws -> PullView {
        try await pause(short: true)
        guard let stored = pulls[pullId] else { throw notFound() }
        if stored.view.status == .revealed { pulls[pullId]?.view = copy(stored.view, status: .vaulted, soldFor: nil) }
        return refreshed(pullId)!
    }

    func deposit(amount: Cents, idempotencyKey: String) async throws -> DepositResponse {
        try await pause()
        guard (Cents.minDeposit.value...Cents.maxDeposit.value).contains(amount.value) else {
            throw APIError.server(status: 400, code: "VALIDATION", message: "Deposit must be between $10.00 and $2,500.00")
        }
        if !hasDeposited {
            let user = try current()
            if user.legalName == nil || user.dateOfBirth == nil || user.address == nil {
                throw APIError.server(status: 409, code: "IDENTITY_DETAILS_REQUIRED", message: "Add your legal name, birthday and address first.")
            }
        }
        hasDeposited = true
        if applePayAnswer != nil {
            await pauseDuring(.deposit)
            let id = depositsByKey[idempotencyKey] ?? UUID().uuidString
            depositsByKey[idempotencyKey] = id
            let info = deposits[id] ?? DepositInfo(id: id, status: "pending", amountCents: amount)
            deposits[id] = info
            let link = info.status == "pending" ? "https://whop.com/checkout/\(id)" : nil
            return DepositResponse(deposit: info, checkoutUrl: link, balanceCents: balance, checkoutId: link == nil ? nil : "ch_\(id)")
        }
        balance = balance + amount
        unplayed = unplayed + amount
        transactions.append(WalletTransaction(id: UUID().uuidString, kind: "deposit", description: "Added funds", amountCents: amount, createdAt: now()))
        let info = DepositInfo(id: UUID().uuidString, status: "succeeded", amountCents: amount)
        deposits[info.id] = info
        return DepositResponse(deposit: info, checkoutUrl: nil, balanceCents: balance)
    }

    /// Whop's webhook: the payment landed (credited once), or the deposit was closed.
    func whopSettles(_ id: String, paid: Bool = true) {
        guard let info = deposits[id], info.status == "pending" else { return }
        deposits[id] = DepositInfo(id: id, status: paid ? "succeeded" : "failed", amountCents: info.amountCents)
        guard paid else { return }
        balance = balance + info.amountCents
        unplayed = unplayed + info.amountCents
    }

    func applePayQuote(depositId: String) async throws -> ApplePayQuote {
        await pauseDuring(.quote)
        if let info = deposits[depositId], info.status == "pending" {
            return ApplePayQuote(quoteId: "quote-\(depositId)", totalCents: info.amountCents, accountId: "biz_mock", environment: "sandbox")
        }
        throw APIError.server(status: 409, code: "INVALID_STATE", message: "This deposit is already settled.")
    }

    func payWithApplePay(depositId: String, quoteId: String, confirmationToken: String) async throws -> ApplePayCharge {
        if deposits[depositId]?.status == "pending", let applePayAnswer {
            applePayCharges.append(depositId)
            await pauseDuring(.charge)
            switch applePayAnswer {
            case let .status(status): return ApplePayCharge(status: status, clientSecret: nil)
            case let .needsStep(secret): return ApplePayCharge(status: "requires_action", clientSecret: secret)
            case let .error(error): throw error
            }
        }
        throw APIError.server(status: 409, code: "INVALID_STATE", message: "This deposit is already settled.")
    }

    func depositStatus(id: String) async throws -> DepositStatusResponse {
        try await pause(short: true)
        if let depositStatusError { throw depositStatusError }
        guard let info = deposits[id] else { throw APIError.server(status: 404, code: "NOT_FOUND", message: "Deposit not found") }
        return DepositStatusResponse(deposit: info, balanceCents: balance)
    }

    // MARK: Fairness

    func setClientSeed(_ seed: String) async throws -> FairnessState {
        try await pause(short: true)
        guard seed.range(of: "^[A-Za-z0-9_-]{1,64}$", options: .regularExpression) != nil else {
            throw APIError.server(status: 400, code: "VALIDATION", message: "Use 1 to 64 letters, numbers, dashes or underscores.")
        }
        clientSeed = seed
        return fairness
    }

    func rotateSeed() async throws -> RotateResponse {
        try await pause()
        let revealed = RevealedSeed(serverSeed: serverSeed, serverSeedHash: FairnessVerifier.sha256Hex(serverSeed), clientSeed: clientSeed, noncesUsed: nonce)
        // Reveal the old seed on every pull that used it.
        for (id, stored) in pulls where stored.view.fairness.serverSeedHash == revealed.serverSeedHash && stored.view.fairness.serverSeed == nil {
            pulls[id]?.view = copy(stored.view, revealedSeed: serverSeed)
        }
        serverSeed = Self.randomHex(32)
        // A fresh client seed on the new pair, like the server.
        clientSeed = String(Self.randomHex(6))
        nonce = 0
        return RotateResponse(revealed: revealed, next: fairness)
    }

    #if DEBUG
    /// Pre-fill state for QA launches: a vault with one pull of each tier and a
    /// revealed seed (so proofs verify), or an empty balance for the error stage.
    func prepareDemo() async {
        let savedLatency = latency
        let savedRarity = forcedRarity
        latency = .zero
        if Demo.seedPulls > 0 {
            let plan: [(String, Rarity)] = [
                ("niche-reserve", .legendary), ("designer-edit", .epic), ("daily-wear", .rare),
                ("designer-edit", .uncommon), ("daily-wear", .common),
            ]
            for (slug, rarity) in plan {
                guard let pack = catalog.first(where: { $0.slug == slug }) else { continue }
                forcedRarity = rarity
                if let res = try? await purchase(packId: pack.id, expectedPrice: nil, idempotencyKey: IdempotencyKey.make("demo")) {
                    _ = try? await keepInVault(pullId: res.pull.id)
                }
            }
            // A bigger collection for a full wall of shelves: unsteered pulls across every pack,
            // paid for with a top-up so the balance on screen stays where the five left it.
            forcedRarity = nil
            for i in 0..<max(0, Demo.seedPulls - plan.count) {
                let pack = catalog[i % catalog.count]
                balance = balance + Cents(pack.price)
                if let res = try? await purchase(packId: pack.id, expectedPrice: nil, idempotencyKey: IdempotencyKey.make("demo")) {
                    _ = try? await keepInVault(pullId: res.pull.id)
                }
            }
            _ = try? await rotateSeed()
        }
        if Demo.ripStage == "error" { balance = .zero; unplayed = .zero }
        // "Pay and rip" is only offered when the balance falls short: leave a little, as a player would.
        if Demo.sheet == "pay" { balance = Cents(2_000); unplayed = balance }
        // Stress: any balance, in cents (e.g. 9999999 for $99,999.99), to check every pill and figure.
        if let raw = Demo.value("DEMO_BALANCE"), let cents = Int64(raw) { balance = Cents(cents); unplayed = balance }
        forcedRarity = savedRarity
        latency = savedLatency
    }
    #endif

    // MARK: Helpers

    private var fairness: FairnessState {
        FairnessState(serverSeedHash: FairnessVerifier.sha256Hex(serverSeed), clientSeed: clientSeed, nextNonce: nonce)
    }

    /// Mirrors the server's default blocked list (spec §8: Washington).
    static let blockedStates: Set<String> = ["WA"]

    private func current() throws -> User {
        guard let account else { throw APIError.unauthenticated }
        return account
    }

    /// Sign-in creates a new account with nothing filled in, so the full onboarding runs.
    private func signIn(email: String, displayName: String?) -> AuthVerifyResponse {
        var user = User(id: Self.userID, email: email.lowercased(), displayName: displayName, role: .user, kycStatus: .none, createdAt: now())
        // The seeded demo account is already set up, as it is on the local API.
        if email.lowercased() == Self.demoEmail, let demo = Self.account(.onboarded, email: Self.demoEmail) {
            user = demo
        }
        account = user
        return AuthVerifyResponse(token: "mock", user: user)
    }

    private static let userID = "00000000-0000-4000-8000-00000000c0de"
    /// Same as the API's seed (apps/api/src/scripts/seed.ts).
    private static let demoEmail = "demo@rip.local"

    private static func account(_ start: Start, email: String = "jordan@example.com") -> User? {
        guard start != .signedOut else { return nil }
        var user = User(id: userID, email: email, displayName: "Jordan Ellis", role: .user, kycStatus: .none, createdAt: Date().addingTimeInterval(-86_400 * 3))
        if start != .fresh {
            user.homeRegion = "NC"
            user.termsAcceptedAt = Date().addingTimeInterval(-86_400 * 3)
            // DEMO_TERMS=outdated: the Terms changed since (TermsUpdateView).
            user.termsCurrent = Demo.value("DEMO_TERMS") != "outdated"
        }
        if start == .onboarded {
            user.address = Address(recipientName: Demo.address == "named" ? "Jordan Ellis" : nil, line1: "100 E Franklin St", line2: "Apt 4", city: "Chapel Hill", region: "NC", postalCode: "27514")
            user.onboardedAt = Date().addingTimeInterval(-86_400 * 3)
        }
        return user
    }

    /// "<slug>:<index>:<key>". The index makes lookups O(1); pools run to hundreds of items.
    private func itemId(_ pack: MockCatalog.Pack, _ index: Int) -> String {
        "\(pack.slug):\(index):\(pack.pool[index].item.key)"
    }

    private func poolEntries(_ pack: MockCatalog.Pack, _ level: Volatility = .classic) -> [PoolEntry]? {
        guard let weights = weights(pack, level) else { return nil }
        return pack.pool.indices.map { PoolEntry(itemId: itemId(pack, $0), weight: weights[$0]) }
    }

    /// Steady and Wild weights per pack, solved once (Classic is the catalog's mockWeight).
    private var levelWeights: [String: [Volatility: [Int]?]] = [:]

    private func weights(_ pack: MockCatalog.Pack, _ level: Volatility) -> [Int]? {
        if level == .classic { return pack.pool.map(\.weight) }
        if let cached = levelWeights[pack.id]?[level] { return cached }
        let solved = VolatilitySolver.weights(values: pack.pool.map(\.item.fmv), price: pack.price, targetBps: pack.targetBps, level: level, centered: pack.centered)
        levelWeights[pack.id, default: [:]][level] = .some(solved)
        return solved
    }

    private func itemFor(itemId: String, pack: MockCatalog.Pack) -> MockCatalog.Fragrance {
        let parts = itemId.split(separator: ":")
        if parts.count == 3, let i = Int(parts[1]), pack.pool.indices.contains(i) { return pack.pool[i].item }
        return pack.pool[0].item
    }

    private func rarityOf(itemId: String, pack: MockCatalog.Pack) -> Rarity {
        MockCatalog.rarity(fmv: Cents(itemFor(itemId: itemId, pack: pack).fmv), price: Cents(pack.price))
    }

    /// Top pulls as the server picks them (core `showcase`): one per product, most valuable first,
    /// led by the bottles only this shelf has, so Colognes and Perfumes don't show the same three.
    private func showcase(pack: MockCatalog.Pack, odds: [OddsRow]) -> [ItemCard] {
        let elsewhere = Set(catalog.filter { $0.audience != pack.audience }.flatMap { $0.pool.map { $0.item.title } })
        var seen = Set<String>()
        let distinct = odds.sorted { $0.item.fmvCents > $1.item.fmvCents }.filter { seen.insert($0.item.title).inserted }
        let own = distinct.filter { !elsewhere.contains($0.item.title) }
        let shared = distinct.filter { elsewhere.contains($0.item.title) }
        return Array((own + shared).prefix(3).map(\.item))
    }

    private func detail(for pack: MockCatalog.Pack) -> PackDetail {
        let price = Cents(pack.price)
        let total = pack.pool.reduce(0) { $0 + $1.weight }
        let weighted = pack.pool.reduce(Int64(0)) { $0 + Int64($1.weight) * $1.item.fmv }
        let ev = Cents(weighted / Int64(total))
        let evBps = Int(weighted * 10_000 / (Int64(total) * pack.price))
        let atLeast = pack.pool.filter { $0.item.fmv >= pack.price }.reduce(0) { $0 + $1.weight }
        let odds = pack.pool.indices.map { i -> OddsRow in
            let entry = pack.pool[i]
            let card = MockCatalog.card(for: entry.item, id: itemId(pack, i))
            return OddsRow(item: card, rarity: MockCatalog.rarity(fmv: card.fmvCents, price: price), weight: entry.weight, probabilityPpm: entry.weight * 1_000_000 / total)
        }.sorted { $0.item.fmvCents > $1.item.fmvCents }
        let rarityOdds = Rarity.allCases.map { r in
            RarityOdds(rarity: r, probabilityPpm: odds.filter { $0.rarity == r }.reduce(0) { $0 + $1.weight } * 1_000_000 / total)
        }
        // Every level's odds, the way the server sends them.
        let values = pack.pool.map(\.item.fmv)
        var options: [VolatilityOption] = []
        var rarityBy: [String: [RarityOdds]?] = [:]
        var ppmBy: [String: [String: Int?]] = [:] // itemId -> level -> ppm
        for level in Volatility.allCases {
            guard let w = weights(pack, level) else {
                options.append(VolatilityOption(id: level, label: level.label, available: false, evRatioBps: 0, chanceAtLeastPricePpm: 0))
                rarityBy[level.rawValue] = .some(nil)
                continue
            }
            let t = w.reduce(0, +)
            let beat = pack.pool.indices.filter { pack.pool[$0].item.fmv >= pack.price }.reduce(0) { $0 + w[$1] }
            options.append(VolatilityOption(id: level, label: level.label, available: true,
                                            evRatioBps: VolatilitySolver.ratioBps(values: values, weights: w, price: pack.price),
                                            chanceAtLeastPricePpm: Int(Int64(beat) * 1_000_000 / Int64(t)),
                                            oddsVersion: poolEntries(pack, level).map(FairnessVerifier.oddsVersion)))
            rarityBy[level.rawValue] = Rarity.allCases.map { r in
                let sum = pack.pool.indices.filter { MockCatalog.rarity(fmv: Cents(pack.pool[$0].item.fmv), price: price) == r }.reduce(Int64(0)) { $0 + Int64(w[$1]) }
                return RarityOdds(rarity: r, probabilityPpm: Int(sum * 1_000_000 / Int64(t)))
            }
            for i in pack.pool.indices { ppmBy[itemId(pack, i), default: [:]][level.rawValue] = Int(Int64(w[i]) * 1_000_000 / Int64(t)) }
        }
        let leveledOdds = odds.map { row -> OddsRow in
            var r = row
            r.probabilityPpmBy = ppmBy[row.item.id]
            return r
        }
        return PackDetail(
            id: pack.id, slug: pack.slug, name: pack.name, description: pack.description, categoryId: "fragrances", tier: pack.tier,
            shelf: pack.audience, shelfLabel: pack.audience == "her" ? "Perfumes" : "Colognes", palette: pack.audience == "her" ? "rose" : "standard",
            priceCents: price, imageUrl: nil, status: .active, evCents: ev, evRatioBps: evBps, poolSize: pack.pool.count,
            chanceAtLeastPricePpm: atLeast * 1_000_000 / total, topItems: showcase(pack: pack, odds: odds),
            totalWeight: String(total), evBand: EvBand(targetBps: pack.targetBps, lowBps: pack.targetBps - 500, highBps: pack.targetBps + 500),
            odds: leveledOdds, rarityOdds: rarityOdds, fairness: signedIn ? fairness : nil,
            volatilities: options, rarityOddsBy: rarityBy
        )
    }

    private func offer(fmv: Cents, createdAt: Date, status: PullStatus) -> BuybackOffer {
        let available = status == .revealed || status == .vaulted
        let elapsed = now().timeIntervalSince(createdAt)
        let steps: [(until: TimeInterval?, bps: Int)] = [(Rules.fullValueWindow, 10_000), (Rules.fullValueWindow + 86_400, 9_000), (nil, 8_000)]
        var bps = 8_000
        var next: Date?
        var nextBps: Int?
        for (i, step) in steps.enumerated() {
            if let until = step.until, elapsed >= until { continue }
            bps = step.bps
            if let until = step.until { next = createdAt.addingTimeInterval(until); nextBps = steps[i + 1].bps }
            break
        }
        return BuybackOffer(available: available, offerCents: available ? fmv.applying(bps: bps) : .zero, bps: bps, nextChangeAt: available ? next : nil, nextBps: available ? nextBps : nil)
    }

    private func refreshed(_ id: String) -> PullView? {
        guard let s = pulls[id] else { return nil }
        let v = s.view
        return PullView(id: v.id, packId: v.packId, packName: v.packName, status: v.status, priceCents: v.priceCents,
                        fmvAtRevealCents: v.fmvAtRevealCents, rarity: v.rarity, item: v.item,
                        buyback: offer(fmv: s.fmv, createdAt: s.createdAt, status: v.status), fairness: v.fairness,
                        createdAt: v.createdAt, soldForCents: v.soldForCents)
    }

    private func copy(_ v: PullView, status: PullStatus? = nil, soldFor: Cents? = nil, revealedSeed: String? = nil) -> PullView {
        let f = v.fairness
        let proof = revealedSeed == nil ? f : FairnessProof(
            serverSeedHash: f.serverSeedHash, clientSeed: f.clientSeed, nonce: f.nonce, hmacHex: f.hmacHex, roll: f.roll,
            totalWeight: f.totalWeight, selectedIndex: f.selectedIndex, serverSeed: revealedSeed, poolSize: f.poolSize,
            poolSnapshot: f.poolSnapshot, selectedItemId: f.selectedItemId,
            awardedItemId: f.awardedItemId, scope: f.scope, provenance: f.provenance)
        return PullView(id: v.id, packId: v.packId, packName: v.packName, status: status ?? v.status, priceCents: v.priceCents,
                        fmvAtRevealCents: v.fmvAtRevealCents, rarity: v.rarity, item: v.item, buyback: v.buyback,
                        fairness: proof, createdAt: v.createdAt, soldForCents: soldFor ?? v.soldForCents)
    }

    private func notFound() -> APIError { .server(status: 404, code: "NOT_FOUND", message: "Not found.") }

    private func pause(short: Bool = false) async throws {
        try await Task.sleep(for: short ? latency / 3 : latency)
    }

    private static func randomHex(_ bytes: Int) -> String {
        var g = SystemRandomNumberGenerator()
        return (0..<bytes).map { _ in String(format: "%02x", UInt8.random(in: 0...255, using: &g)) }.joined()
    }
}
