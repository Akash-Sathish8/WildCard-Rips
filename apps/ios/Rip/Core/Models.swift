import Foundation

// Mirrors docs/api-contract.md. Change the contract first, then this file.

struct User: Codable, Hashable, Sendable, Identifiable {
    enum Role: String, Codable, Sendable { case user, admin }
    enum KycStatus: String, Codable, Sendable { case none, pending, verified, rejected }

    let id: String
    let email: String
    let displayName: String?
    let role: Role
    let kycStatus: KycStatus
    /// Self-reported at onboarding; KYC verifies it before the first withdrawal or shipment.
    var legalName: LegalName?
    /// Self-reported birthday, `YYYY-MM-DD`.
    var dateOfBirth: String?
    var address: Address?
    /// The state they said they live in at sign-up ("NC").
    var homeRegion: String? = nil
    /// When they confirmed 18+ and accepted the Terms.
    var termsAcceptedAt: Date? = nil
    /// False once the Terms changed after they accepted them: the app asks again. Nil from older servers.
    var termsCurrent: Bool? = nil
    /// Public handle, lower-case. Nil until chosen.
    var username: String? = nil
    /// Whether others can open their collection by username. Nil from older servers means private.
    var collectionPublic: Bool? = nil
    /// Nil until onboarding is finished.
    var onboardedAt: Date?
    let createdAt: Date

    var isOnboarded: Bool { onboardedAt != nil }
    /// The Terms changed since they accepted them (TermsUpdateView).
    var needsTermsUpdate: Bool { termsCurrent == false }
    var isCollectionPublic: Bool { collectionPublic ?? false }
    /// Sign-up's one required step is done: a state on file and the Terms accepted (or the older name + birthday + address).
    var isEligible: Bool {
        (termsAcceptedAt != nil && (homeRegion != nil || address != nil)) || (legalName != nil && dateOfBirth != nil && address != nil)
    }
}

struct LegalName: Codable, Hashable, Sendable {
    let first: String
    let last: String
}

struct Address: Codable, Hashable, Sendable {
    /// Who parcels go to. Asked the first time the user ships.
    var recipientName: String? = nil
    var line1: String
    var line2: String?
    var city: String
    /// Two-letter state code, e.g. "NC".
    var region: String
    var postalCode: String
    var country: String = "US"
    var verified: Bool = false
}

struct ItemFact: Codable, Hashable, Sendable {
    let label: String
    let value: String
}

struct ItemCard: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let categoryId: String
    let title: String
    let subtitle: String
    let badges: [String]
    let facts: [ItemFact]
    let imageUrl: URL?
    let fmvCents: Cents
    /// Attribution the image's license requires ("Photo: name / source / license"), if any.
    var imageCredit: String? = nil
    /// How to lay the card out and draw the item (`display` in the JSON). Read it through `display`.
    var displayInfo: ItemDisplay? = nil

    enum CodingKeys: String, CodingKey {
        case id, categoryId, title, subtitle, badges, facts, imageUrl, fmvCents, imageCredit
        case displayInfo = "display"
    }

    /// The card's layout, the same for every category. A server from before `display` existed
    /// sends none: then the title is the name and the subtitle the detail line.
    var display: ItemDisplay {
        displayInfo ?? ItemDisplay(brand: nil, name: title, detail: subtitle.isEmpty ? nil : subtitle, highlight: nil,
                                   scale: 0.85, heightCm: nil, art: ItemArt(kind: ItemArt.object, hints: [:]))
    }
}

/// How an item card is laid out, the same for every category (docs/api-contract.md `ItemDisplay`).
struct ItemDisplay: Codable, Hashable, Sendable {
    /// Small line above the name ("Creed").
    var brand: String?
    /// The big line ("Aventus").
    var name: String
    /// One line under the name ("Eau de Parfum · 100 ml").
    var detail: String?
    /// The one badge worth putting on the art ("Tester", "2010 batch").
    var highlight: String?
    /// How tall it stands next to others of its category: 1 = full size.
    var scale: Double
    /// Real height in cm (AR).
    var heightCm: Double?
    var art: ItemArt
    /// Width / height as drawn (its photo): frames size to it. Nil (older servers, bottles): a bottle's shape.
    var aspect: Double? = nil
}

/// The art kind and its hints. 'object' is any product's photo; 'bottle' adds the drawn bottle,
/// glass and liquid. Kinds this build doesn't know draw as 'object'.
struct ItemArt: Codable, Hashable, Sendable {
    static let object = "object"
    static let bottle = "bottle"

    var kind: String
    var hints: [String: ArtHint]

    var isBottle: Bool { kind == Self.bottle }
}

/// One art hint: a string, number or flag.
enum ArtHint: Codable, Hashable, Sendable {
    case string(String), number(Double), flag(Bool)

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let b = try? c.decode(Bool.self) { self = .flag(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else { self = .string(try c.decode(String.self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let s): try c.encode(s)
        case .number(let n): try c.encode(n)
        case .flag(let b): try c.encode(b)
        }
    }

    var string: String? { if case .string(let s) = self { s } else { nil } }
    var number: Double? { if case .number(let n) = self { n } else { nil } }
    var flag: Bool? { if case .flag(let b) = self { b } else { nil } }
}

struct BuybackOffer: Codable, Hashable, Sendable {
    let available: Bool
    let offerCents: Cents
    let bps: Int
    let nextChangeAt: Date?
    let nextBps: Int?
}

struct FairnessState: Codable, Hashable, Sendable {
    let serverSeedHash: String
    let clientSeed: String
    let nextNonce: Int
}

struct PoolEntry: Codable, Hashable, Sendable {
    let itemId: String
    let weight: Int
}

struct FairnessProof: Codable, Hashable, Sendable {
    let serverSeedHash: String
    let clientSeed: String
    let nonce: Int
    let hmacHex: String
    let roll: String
    let totalWeight: String
    let selectedIndex: Int
    let serverSeed: String?
    let poolSize: Int
    /// The pool the pull was drawn from. Always on a single pull; on lists only with `include=pool`.
    let poolSnapshot: [PoolEntry]?
    /// The pool unit the draw picked; the buyer gets a new unit of the same product (`awardedItemId`).
    let selectedItemId: String
    /// The unit the buyer received. Nil from an API that predates it.
    var awardedItemId: String? = nil
    /// "award-and-odds" when `provenance` was recorded; "draw" or nil on older pulls, whose proof covers the draw only.
    var scope: String? = nil
    var provenance: PullProvenance? = nil
}

/// What a pull recorded beyond the draw (@rip/fairness PullProvenanceProof): the pool unit drawn,
/// the new unit awarded, and the odds shown. Older pulls have none.
struct PullProvenance: Codable, Hashable, Sendable {
    struct Product: Codable, Hashable, Sendable {
        let categoryId: String
        let productKey: String?
        let title: String
        let hash: String
    }
    struct Unit: Codable, Hashable, Sendable {
        var entryId: String? = nil
        let itemId: String
        let product: Product
    }
    struct Display: Codable, Hashable, Sendable {
        var revisionId: String? = nil
        let revision: Int
        let oddsVersion: String
        let offerVersion: String
        let acceptedOddsVersion: String?
        let acceptedOfferVersion: String?
        let revisionOddsVersion: String?
    }
    let v: Int
    let source: Unit
    let award: Unit
    let display: Display
}

enum PullStatus: String, Codable, Sendable {
    case revealed, vaulted, sold
    case shipRequested = "ship_requested"
    case shipped
}

struct PullView: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let packId: String
    let packName: String
    let status: PullStatus
    let priceCents: Cents
    let fmvAtRevealCents: Cents
    let rarity: Rarity
    let item: ItemCard
    let buyback: BuybackOffer
    let fairness: FairnessProof
    let createdAt: Date
    let soldForCents: Cents?
    /// The odds it was drawn with (absent from servers before volatility = Classic).
    var volatility: Volatility? = nil
}

enum PackStatus: String, Codable, Sendable { case active, paused }

struct PackSummary: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let slug: String
    let name: String
    let description: String?
    let categoryId: String
    let tier: String
    /// The Packs-screen tab: one of its category's shelf ids, or "" for a one-shelf category.
    var shelf: String? = nil
    /// That shelf's label ("For Her"), or the category's name.
    var shelfLabel: String? = nil
    /// Pack box colours for its shelf ("standard", "rose").
    var palette: String? = nil
    let priceCents: Cents
    let imageUrl: URL?
    let status: PackStatus
    let evCents: Cents
    let evRatioBps: Int
    let poolSize: Int
    let chanceAtLeastPricePpm: Int
    let topItems: [ItemCard]
    /// Steady, Classic, Wild (absent from servers before volatility).
    var volatilities: [VolatilityOption]? = nil

    /// `categoryId:shelf`, the key the Packs screen stores and links by ("fragrances:her").
    var shelfKey: String { "\(categoryId):\(shelf ?? "")" }
}

struct OddsRow: Codable, Hashable, Sendable {
    let item: ItemCard
    let rarity: Rarity
    let weight: Int
    /// Classic.
    let probabilityPpm: Int
    /// This item's chance at each level (missing or nil where the level isn't offered).
    var probabilityPpmBy: [String: Int?]? = nil
    /// The chase group ("new" or "retro") whose odds (VolatilityOption.chaseGroups) it shares equally. Nil: everyday.
    var chaseGroup: String? = nil
}

/// The odds a player picks before a rip: same pack and price, different spread of item value
/// across the tiers (docs/api-contract.md `Volatility`). Unknown values decode as Classic.
enum Volatility: String, Codable, Hashable, Sendable, CaseIterable, Identifiable {
    case steady, classic, wild

    var id: String { rawValue }

    var label: String {
        switch self {
        case .steady: "Steady"
        case .classic: "Classic"
        case .wild: "Wild"
        }
    }

    /// One line under the picker.
    var caption: String {
        switch self {
        case .steady: "Most pulls land near the price."
        case .classic: "The standard odds."
        case .wild: "More weight on the top tiers."
        }
    }

    init(from decoder: Decoder) throws {
        self = Volatility(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .classic
    }
}

/// One of a pack's three levels.
struct VolatilityOption: Codable, Hashable, Sendable, Identifiable {
    let id: Volatility
    let label: String
    /// False until the level is solved for this pack's pool.
    let available: Bool
    let evRatioBps: Int
    let chanceAtLeastPricePpm: Int
    /// Hash of this level's odds (FairnessVerifier.oddsVersion); sent back with a purchase. Nil when not offered or from older servers.
    var oddsVersion: String? = nil
    /// Hash of the price and this level's odds and item values as shown; sent back with a purchase. Nil when not offered or from older servers.
    var offerVersion: String? = nil
    /// Fixed chance of any chase item of each group at this level ("1 in N"), split equally between its items. Nil or empty: none.
    var chaseGroups: [ChaseGroupOdds]? = nil
}

/// One chase group's published odds at a level: "Any new console: 1 in 500".
struct ChaseGroupOdds: Codable, Hashable, Sendable {
    let group: String
    let oneIn: Int
    let items: Int
}

struct RarityOdds: Codable, Hashable, Sendable {
    let rarity: Rarity
    let probabilityPpm: Int
}

struct EvBand: Codable, Hashable, Sendable {
    let targetBps: Int
    let lowBps: Int
    let highBps: Int
}

struct PackDetail: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let slug: String
    let name: String
    let description: String?
    let categoryId: String
    let tier: String
    var shelf: String? = nil
    var shelfLabel: String? = nil
    var palette: String? = nil
    let priceCents: Cents
    let imageUrl: URL?
    let status: PackStatus
    let evCents: Cents
    let evRatioBps: Int
    let poolSize: Int
    let chanceAtLeastPricePpm: Int
    let topItems: [ItemCard]
    let totalWeight: String
    let evBand: EvBand
    let odds: [OddsRow]
    let rarityOdds: [RarityOdds]
    let fairness: FairnessState?
    var volatilities: [VolatilityOption]? = nil
    /// Tier odds at each level (missing or nil where the level isn't offered).
    var rarityOddsBy: [String: [RarityOdds]?]? = nil

    var summary: PackSummary {
        PackSummary(id: id, slug: slug, name: name, description: description, categoryId: categoryId, tier: tier,
                    shelf: shelf, shelfLabel: shelfLabel, palette: palette, priceCents: priceCents, imageUrl: imageUrl, status: status, evCents: evCents, evRatioBps: evRatioBps,
                    poolSize: poolSize, chanceAtLeastPricePpm: chanceAtLeastPricePpm, topItems: topItems, volatilities: volatilities)
    }

    /// The pack's levels (Classic only, from a server before volatility).
    var volatilityOptions: [VolatilityOption] {
        volatilities ?? [VolatilityOption(id: .classic, label: "Classic", available: true, evRatioBps: evRatioBps, chanceAtLeastPricePpm: chanceAtLeastPricePpm)]
    }

    /// The level a rip uses: the player's choice when this pack offers it, else Classic.
    func effectiveLevel(_ chosen: Volatility) -> Volatility {
        volatilityOptions.contains { $0.id == chosen && $0.available } ? chosen : .classic
    }

    /// Tier odds at a level (Classic's when the level isn't there).
    func rarityOdds(at level: Volatility) -> [RarityOdds] {
        (rarityOddsBy?[level.rawValue] ?? nil) ?? rarityOdds
    }
}

struct WalletTransaction: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let kind: String
    let description: String?
    let amountCents: Cents
    let createdAt: Date
    /// What the row points at (pack, item, pull, shipment...). Older APIs: missing.
    var detail: WalletRowDetail? = nil
}

/// GET /wallet's per-row `detail`: ids only for what exists.
struct WalletRowDetail: Codable, Hashable, Sendable {
    var packName: String? = nil
    var itemTitle: String? = nil
    var pullId: String? = nil
    var shipmentId: String? = nil
    var depositId: String? = nil
    var withdrawalId: String? = nil
}

/// A category as the apps see it (GET /categories, and with GET /packs): what an item is called,
/// the Packs-screen shelves and how items are drawn. Everything category-specific comes from here.
struct Category: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let displayName: String
    var noun: Noun? = nil
    /// Tabs on the Packs screen. Empty: one tab, labelled with displayName.
    var shelves: [Shelf]? = nil
    var art: String? = nil
    /// False: its packs can't be opened yet ("Not available yet"). Missing (an older API) means true.
    var rippable: Bool? = nil
    /// What fixed-odds chase items are called next to their odds ("console"). Nil from older servers.
    var chaseNoun: Noun? = nil

    struct Shelf: Codable, Hashable, Sendable {
        let id: String
        let label: String
        var palette: String? = nil
    }
}

/// What items are called in copy, lower case: one "bottle", many "bottles".
struct Noun: Codable, Hashable, Sendable {
    let one: String
    let many: String

    static let item = Noun(one: "item", many: "items")

    /// "1 bottle", "3 bottles".
    func count(_ n: Int) -> String { "\(n) \(n == 1 ? one : many)" }
    /// "a bottle", "an item".
    var withArticle: String { "\(one.first.map { "aeiou".contains($0.lowercased()) } == true ? "an" : "a") \(one)" }
    /// The app-wide noun: the category's when there is one, "item" once there are several.
    static func app(_ categories: [Category]) -> Noun {
        categories.count == 1 ? (categories[0].noun ?? .item) : .item
    }
}

// MARK: - Responses

struct MeResponse: Codable, Sendable { let user: User; let balanceCents: Cents; let fairness: FairnessState }
/// Email sign-in and password reset, step 1. The same for every email (it never says whether one has an account).
struct AuthStartResponse: Codable, Sendable {
    let ok: Bool
    /// The local API and the mock hand back the code (no inbox in development). Never sent in production.
    let devCode: String?
    /// A demo account (a login name, not an email) is signed in at once: no code step.
    var token: String? = nil
    var user: User? = nil
}
struct AuthVerifyResponse: Codable, Sendable { let token: String; let user: User }
struct UserResponse: Codable, Sendable { let user: User }

// MARK: - Requests

struct AppleAuthRequest: Encodable, Sendable {
    let identityToken: String
    let rawNonce: String
    let firstName: String?
    let lastName: String?
    /// One-time code the server trades with Apple, so it can revoke access if the account is deleted.
    var authorizationCode: String? = nil
}
struct GoogleAuthRequest: Encodable, Sendable { let idToken: String; let rawNonce: String }
struct ProfileUpdate: Encodable, Sendable, Hashable {
    let legalFirstName: String
    let legalLastName: String
    /// `YYYY-MM-DD`
    let dateOfBirth: String
}
struct EligibilityUpdate: Encodable, Sendable, Hashable {
    /// Two-letter US state.
    let region: String
    let acceptTerms: Bool
}
enum ReportReason: String, Codable, Sendable, CaseIterable, Identifiable {
    case offensiveUsername = "offensive_username"
    case impersonation, spam, other

    var id: String { rawValue }
    var label: String {
        switch self {
        case .offensiveUsername: "Offensive username"
        case .impersonation: "Pretending to be someone"
        case .spam: "Spam"
        case .other: "Something else"
        }
    }
}
struct AddressUpdate: Encodable, Sendable, Hashable {
    let line1: String
    let line2: String?
    let city: String
    let region: String
    let postalCode: String
    /// Only sent when shipping asks for it; a saved name is kept when nil.
    var recipientName: String? = nil
}
struct CategoriesResponse: Codable, Sendable { let categories: [Category] }
struct PacksResponse: Codable, Sendable {
    let packs: [PackSummary]
    var categories: [Category]? = nil
    /// Features on for this viewer (GET /packs). Nil from older servers: all off.
    var features: Features? = nil

    struct Features: Codable, Hashable, Sendable {
        /// The Vault tab: every category in one place.
        var vault: Bool? = nil
    }
}
struct PurchaseResponse: Codable, Sendable { let pull: PullView; let balanceCents: Cents; let replayed: Bool }
struct PullsResponse: Codable, Sendable { let pulls: [PullView] }
struct SellResponse: Codable, Sendable { let pull: PullView; let balanceCents: Cents; let soldForCents: Cents }
struct VaultActionResponse: Codable, Sendable { let pull: PullView }
struct VaultResponse: Codable, Sendable { let items: [PullView]; let totalValueCents: Cents }
/// Someone else's public collection: only the bottle, its rarity and the pack it came from.
struct PublicCollectionItem: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let item: ItemCard
    let rarity: Rarity
    let packName: String
}
struct PublicCollection: Codable, Hashable, Sendable {
    let username: String
    let items: [PublicCollectionItem]
    let totalValueCents: Cents
}
struct WalletResponse: Codable, Sendable {
    let balanceCents: Cents
    let transactions: [WalletTransaction]
    /// Money that can be withdrawn now: the balance minus deposits not yet used on rips.
    var withdrawableCents: Cents? = nil
    /// Deposited money that still has to be spent on boxes before it can be withdrawn.
    var unplayedCents: Cents? = nil
    var kycStatus: User.KycStatus? = nil
    /// Withdrawals are switched off server-side until legal and payments sign off.
    var withdrawalsEnabled: Bool? = nil
    var withdrawals: [Withdrawal]? = nil
    /// How withdrawals are paid: "whop" = to the bank saved in the app, sent at once; "manual" =
    /// people send a bank transfer (details by email).
    var payoutMode: String? = nil
    /// Who checks IDs: "manual" means people check it by email.
    var kycMode: String? = nil
    /// False while there's no way to pay: Add funds says it opens soon. Older APIs: missing (= open).
    var depositsEnabled: Bool? = nil
    /// Where withdrawals go once the ID check passed, e.g. "Chase ••1234". Nil: none saved yet.
    var payoutAccount: PayoutAccountInfo? = nil
}

struct Withdrawal: Codable, Hashable, Sendable, Identifiable {
    /// `returned`: paid, then the payout came back and the money is in the balance again.
    enum Status: String, Codable, Sendable { case requested, paid, rejected, returned }
    let id: String
    let amountCents: Cents
    let status: Status
    let createdAt: Date
    var decidedAt: Date? = nil
    /// `paid` means sent, not in the bank: a bank transfer takes days. The first and last day the bank
    /// should have it (nil until the processor gives them, minutes after sending) and when it arrived (nil while
    /// it is on its way).
    var expectedAt: Date? = nil
    var expectedBy: Date? = nil
    var arrivedAt: Date? = nil

    /// Sent, and the processor hasn't said it arrived.
    var onItsWay: Bool { status == .paid && arrivedAt == nil }

    /// How it reads (web: lib/withdrawals.ts).
    var statusText: String {
        if onItsWay { return "On its way" }
        switch status {
        case .requested: return "Payout in progress"
        case .paid: return "Paid"
        case .rejected: return "Returned to your balance"
        case .returned: return "Came back to your balance"
        }
    }

    /// "in 2–4 days" while it is on its way: the processor's window, counted from today. Inside it,
    /// "within 2 days", then "today". Nil before there is a window and once it has passed.
    func expectedText(now: Date = .now, calendar: Calendar = .current) -> String? {
        guard onItsWay else { return nil }
        func days(to date: Date) -> Int {
            calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)).day ?? 0
        }
        let first = expectedAt.map(days)
        guard let last = expectedBy.map(days) ?? first, last >= 0 else { return nil }
        if last == 0 { return "today" }
        let text = "\(last) \(last == 1 ? "day" : "days")"
        guard let first, first > 0 else { return "within \(text)" }
        return first < last ? "in \(first)–\(text)" : "in \(text)"
    }
}
struct WithdrawalResponse: Codable, Sendable { let withdrawal: Withdrawal; let balanceCents: Cents }
/// `verified`: done. `pending`: the check is running, or the user still has to finish it at
/// `verificationUrl` (a page to finish it on, when the checker has one). `rejected`: it failed.
struct IdentitySessionResponse: Codable, Sendable {
    let status: String
    let verificationUrl: String?
}
/// Where withdrawals are sent, e.g. "Chase ••1234". Saved in the app (BankFormSheet).
struct PayoutAccountInfo: Codable, Hashable, Sendable { let label: String }
/// What a withdrawal costs: Whop's transfer fee comes out of it, and `receiveCents` reaches the bank.
struct WithdrawalQuote: Codable, Hashable, Sendable {
    let amountCents: Cents
    let feeCents: Cents
    let receiveCents: Cents
}
struct WithdrawalQuoteResponse: Codable, Sendable { let quote: WithdrawalQuote? }
struct PayoutAccountResponse: Codable, Sendable { let account: PayoutAccountInfo? }
struct LinkResponse: Codable, Sendable { let url: String }

/// Where a parcel goes, as copied onto the shipment.
struct ShipAddress: Codable, Hashable, Sendable {
    let recipientName: String?
    let line1: String
    let line2: String?
    let city: String
    let region: String
    let postalCode: String

    var oneLine: String { [line1, line2, "\(city), \(region) \(postalCode)"].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ") }
}

struct ShipQuote: Codable, Hashable, Sendable {
    enum Blocked: String, Codable, Sendable {
        case addressRequired = "ADDRESS_REQUIRED"
        case regionBlocked = "SHIP_REGION_BLOCKED"
    }
    let pullId: String
    let valueCents: Cents
    let feeCents: Cents
    let address: ShipAddress?
    let blockedReason: Blocked?
    /// Why the category can't ship to that region ("Fragrance ships by ground only"), when it says.
    var blockedMessage: String? = nil
    /// Hazardous goods (fragrance): ground shipping only.
    var hazmat: Bool? = nil
}
struct ShipQuoteResponse: Codable, Sendable { let quote: ShipQuote }

struct Shipment: Codable, Hashable, Sendable, Identifiable {
    enum Status: String, Codable, Sendable { case requested, shipped, delivered, canceled }
    let id: String
    let pullId: String
    let status: Status
    let feeCents: Cents
    let address: ShipAddress
    let carrier: String?
    let trackingNumber: String?
    let createdAt: Date
    let shippedAt: Date?
    let deliveredAt: Date?
    /// What's in the parcel (nil from a server that predates it).
    var item: ShipmentItem? = nil
}
struct ShipmentItem: Codable, Hashable, Sendable { let title: String; let imageUrl: URL? }
struct ShipResponse: Codable, Sendable { let shipment: Shipment; let pull: PullView; let balanceCents: Cents }
struct ShipmentsResponse: Codable, Sendable { let shipments: [Shipment] }
struct DepositInfo: Codable, Sendable {
    let id: String
    let status: String
    let amountCents: Cents
    /// "card". Older APIs: missing.
    var method: String? = nil
}
/// `checkoutUrl` is Whop's hosted checkout while the deposit still has to be paid; null when it
/// settled at once (mock/fake) or is already paid and waiting to be credited. `checkoutId` is the
/// same checkout for the web's embedded one.
struct DepositResponse: Codable, Sendable {
    let deposit: DepositInfo
    let checkoutUrl: String?
    let balanceCents: Cents
    var checkoutId: String? = nil
}
struct DepositStatusResponse: Codable, Sendable { let deposit: DepositInfo; let balanceCents: Cents }
/// What the Apple Pay sheet charges for a deposit, priced by Whop: the amount (sales tax is inside it, ours to pay).
struct ApplePayQuote: Codable, Sendable { let quoteId: String; let totalCents: Cents; let accountId: String; let environment: String }
/// Whop's word on the sheet's charge: "paid", still going ("pending", "processing"), or a step left.
struct ApplePayCharge: Codable, Sendable { let status: String; let clientSecret: String? }
struct RevealedSeed: Codable, Sendable, Hashable { let serverSeed: String; let serverSeedHash: String; let clientSeed: String; let noncesUsed: Int }
struct RotateResponse: Codable, Sendable { let revealed: RevealedSeed; let next: FairnessState }

struct APIErrorBody: Codable, Sendable {
    struct Inner: Codable, Sendable {
        let code: String
        let message: String
    }
    let error: Inner
}

/// GET /me/deletion: what deleting the account gives up. DELETE /me sends balance and items back,
/// and the server refuses (BALANCE_CHANGED) if either changed since.
struct DeletionPreview: Codable, Hashable, Sendable {
    struct PendingWithdrawal: Codable, Hashable, Sendable { let id: String; let amountCents: Cents }
    let balanceCents: Cents
    let withdrawableCents: Cents
    /// Bottles in the collection plus bottles waiting to ship.
    let items: Int
    /// Of those, bottles waiting to ship (their shipment is canceled).
    let shippingItems: Int
    /// Withdrawals not paid yet: deleting waits for them.
    let pendingWithdrawals: [PendingWithdrawal]
    let withdrawalsEnabled: Bool
    var paymentsHold: Bool?
    var ripFirstCents: Cents?
    var withdrawableLaterCents: Cents?
    var clearsAt: Date?
}
struct DeleteAccountRequest: Codable, Sendable { let expectedBalanceCents: Cents; let expectedItems: Int }
