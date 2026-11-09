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
    let createdAt: Date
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

    // Fragrance facts (brand, size, family, ...) are read in BottleArt.swift.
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
    let poolSnapshot: [PoolEntry]
    let selectedItemId: String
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
}

enum PackStatus: String, Codable, Sendable { case active, paused }

/// Which shelf a pack sits on: the For Him tab or the For Her tab.
enum PackAudience: String, Codable, Hashable, Sendable, CaseIterable {
    case him, her

    var label: String {
        switch self {
        case .him: "For Him"
        case .her: "For Her"
        }
    }
}

struct PackSummary: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let slug: String
    let name: String
    let description: String?
    let categoryId: String
    let tier: String
    let audience: PackAudience
    let priceCents: Cents
    let imageUrl: URL?
    let status: PackStatus
    let evCents: Cents
    let evRatioBps: Int
    let poolSize: Int
    let chanceAtLeastPricePpm: Int
    let topItems: [ItemCard]
}

struct OddsRow: Codable, Hashable, Sendable {
    let item: ItemCard
    let rarity: Rarity
    let weight: Int
    let probabilityPpm: Int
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
    let audience: PackAudience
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

    var summary: PackSummary {
        PackSummary(id: id, slug: slug, name: name, description: description, categoryId: categoryId, tier: tier, audience: audience,
                    priceCents: priceCents, imageUrl: imageUrl, status: status, evCents: evCents, evRatioBps: evRatioBps,
                    poolSize: poolSize, chanceAtLeastPricePpm: chanceAtLeastPricePpm, topItems: topItems)
    }
}

struct WalletTransaction: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let kind: String
    let description: String?
    let amountCents: Cents
    let createdAt: Date
}

struct Category: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let displayName: String
}

// MARK: - Responses

struct MeResponse: Codable, Sendable { let user: User; let balanceCents: Cents; let fairness: FairnessState }
struct AuthStartResponse: Codable, Sendable { let ok: Bool; let devCode: String? }
struct AuthVerifyResponse: Codable, Sendable { let token: String; let user: User }
struct CategoriesResponse: Codable, Sendable { let categories: [Category] }
struct PacksResponse: Codable, Sendable { let packs: [PackSummary] }
struct PurchaseResponse: Codable, Sendable { let pull: PullView; let balanceCents: Cents; let replayed: Bool }
struct PullsResponse: Codable, Sendable { let pulls: [PullView] }
struct SellResponse: Codable, Sendable { let pull: PullView; let balanceCents: Cents; let soldForCents: Cents }
struct VaultActionResponse: Codable, Sendable { let pull: PullView }
struct VaultResponse: Codable, Sendable { let items: [PullView]; let totalValueCents: Cents }
struct WalletResponse: Codable, Sendable { let balanceCents: Cents; let transactions: [WalletTransaction] }
struct DepositInfo: Codable, Sendable { let id: String; let status: String; let amountCents: Cents }
struct DepositResponse: Codable, Sendable { let deposit: DepositInfo; let clientSecret: String?; let balanceCents: Cents }
struct RevealedSeed: Codable, Sendable, Hashable { let serverSeed: String; let serverSeedHash: String; let clientSeed: String; let noncesUsed: Int }
struct RotateResponse: Codable, Sendable { let revealed: RevealedSeed; let next: FairnessState }

struct APIErrorBody: Codable, Sendable {
    struct Inner: Codable, Sendable {
        let code: String
        let message: String
    }
    let error: Inner
}
