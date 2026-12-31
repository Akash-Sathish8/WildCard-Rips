import Foundation
import Testing
@testable import Rip

/// Links (universal links and the app scheme) parse to the screen they name; anything else is refused.
@Suite struct RouteTests {
    private func route(_ s: String) -> AppRoute? { AppRoute(url: URL(string: s)!) }

    @Test func packsAndPacks() {
        #expect(route("https://ripwildcard.com/packs") == .packs(shelf: nil))
        #expect(route("https://ripwildcard.com/packs?shelf=her") == .packs(shelf: "her"))
        #expect(route("https://ripwildcard.com/packs?audience=her") == .packs(shelf: "her"))
        #expect(route("https://ripwildcard.com/packs/daily-wear?sheet=fairness") == .pack(slug: "daily-wear", sheet: .fairness))
        #expect(route("https://ripwildcard.com/packs/daily-wear?sheet=nope") == .pack(slug: "daily-wear", sheet: nil))
        #expect(route("wildcardrips://packs/daily-wear") == .pack(slug: "daily-wear", sheet: nil))
        #expect(route("https://ripwildcard.com/") == .packs(shelf: nil))
    }

    @Test func personalTabs() {
        #expect(route("https://ripwildcard.com/collection?sheet=item") == .collection(openNewest: true, collector: nil))
        #expect(route("https://ripwildcard.com/collection?collector=Sam") == .collection(openNewest: false, collector: "sam"))
        #expect(route("https://ripwildcard.com/wallet?sheet=deposit") == .wallet(sheet: .deposit))
        #expect(route("https://ripwildcard.com/profile/fairness") == .profile(.fairness))
        #expect(route("https://ripwildcard.com/profile?sheet=how-it-works") == .profile(.howItWorks))
    }

    @Test func refusesOtherHostsAndTheCheckoutReturn() {
        #expect(route("https://evil.example.com/packs") == nil)
        #expect(route("https://ripwildcard.com/wallet/return?status=ok") == nil)
        #expect(route("https://ripwildcard.com/somewhere") == nil)
        // Links shared before the move still open.
        #expect(route("https://app.ripwildcard.com/packs") == .packs(shelf: nil))
        #expect(route("https://example.com/packs") == nil)
    }

    @Test func browsingNeedsNoAccount() {
        #expect(AppRoute.packs(shelf: nil).needsAccount == false)
        #expect(AppRoute.pack(slug: "x", sheet: nil).needsAccount == false)
        #expect(AppRoute.collection(openNewest: false, collector: "sam").needsAccount)
        #expect(AppRoute.collection(openNewest: true, collector: nil).needsAccount)
        #expect(AppRoute.wallet(sheet: nil).needsAccount)
    }
}

@Suite struct WalletActivityTests {
    private func tx(_ kind: String) -> WalletTransaction {
        WalletTransaction(id: UUID().uuidString, kind: kind, description: nil, amountCents: Cents(100), createdAt: .now)
    }

    @Test func chipsShowOnlyWithMoreThanOneKind() {
        #expect(WalletActivity.filters(for: [tx("pack_purchase"), tx("pack_purchase")]).isEmpty)
        let filters = WalletActivity.filters(for: [tx("pack_purchase"), tx("buyback")])
        #expect(filters.first == .all)
        #expect(filters.contains(.rips) && filters.contains(.sales))
    }

    @Test func kindsMapToTheirFilter() {
        #expect(WalletActivity.filter(for: "pack_purchase") == .rips)
        #expect(WalletActivity.filter(for: "buyback") == .sales)
    }
}

@Suite struct RulesTests {
    @Test func shippingIsFlatRate() {
        #expect(Rules.shippingLabel == "$9.99 shipping")
    }

    @Test func offerCaptionWithoutAWindow() {
        #expect(Rules.sellOfferCaption(bps: 10_000, nextBps: nil, remaining: nil) == "100% of value")
        #expect(Rules.sellOfferCaption(bps: 8_000, nextBps: nil, remaining: nil) == "80% of value")
    }

    @Test func offerCaptionInEachWindow() {
        #expect(Rules.sellOfferCaption(bps: 10_000, nextBps: 9_000, remaining: 102) == "Full value for 1:42 · then 90%")
        #expect(Rules.sellOfferCaption(bps: 9_000, nextBps: 8_000, remaining: 86_400) == "90% of value for 24h 0m · then 80%")
        #expect(Rules.sellOfferCaption(bps: 9_000, nextBps: 8_000, remaining: 23 * 3600 + 5 * 60 + 30) == "90% of value for 23h 5m · then 80%")
        #expect(Rules.sellOfferCaption(bps: 9_000, nextBps: 8_000, remaining: 20) == "90% of value for 1m · then 80%")
    }
}

@Suite struct SeedTests {
    @Test func clientSeedRules() {
        #expect(FairnessVerifier.isValidClientSeed("my-seed_01"))
        #expect(!FairnessVerifier.isValidClientSeed(""))
        #expect(!FairnessVerifier.isValidClientSeed("has space"))
        #expect(!FairnessVerifier.isValidClientSeed(String(repeating: "a", count: 65)))
        #expect(FairnessVerifier.isValidClientSeed(String(repeating: "a", count: 64)))
    }
}

/// Parity with @rip/fairness verifyPull (apps/web/src/features/fairness/verify.test.ts): a pull
/// that recorded provenance also proves the awarded item and the odds shown, each as its own
/// claim; a pull without it verifies on the draw alone, as before.
@Suite struct ProvenanceProofTests {
    private let seed = String(repeating: "0f", count: 32)
    private let pool = (0..<6).map { PoolEntry(itemId: "item-\($0)", weight: $0 + 1) }

    private func legacy() throws -> FairnessProof {
        let d = try #require(FairnessVerifier.draw(serverSeed: seed, clientSeed: "abc", nonce: 2, pool: pool))
        return FairnessProof(serverSeedHash: FairnessVerifier.sha256Hex(seed), clientSeed: "abc", nonce: 2, hmacHex: d.hmacHex,
                             roll: String(d.roll), totalWeight: String(d.totalWeight), selectedIndex: d.selectedIndex,
                             serverSeed: seed, poolSize: pool.count, poolSnapshot: FairnessVerifier.canonical(pool), selectedItemId: d.selectedItemId)
    }

    private func provenance(source: String, award: String = "copy-1", awardHash: String = "aa",
                            revisionOdds: String?? = nil, acceptedOdds: String?? = nil) -> PullProvenance {
        let odds = FairnessVerifier.oddsVersion(pool)
        let product = PullProvenance.Product(categoryId: "fragrances", productKey: "sku-1", title: "Bottle", hash: "aa")
        return PullProvenance(
            v: 1,
            source: .init(entryId: "entry-1", itemId: source, product: product),
            award: .init(itemId: award, product: .init(categoryId: "fragrances", productKey: "sku-1", title: "Bottle", hash: awardHash)),
            display: .init(revisionId: "rev-1", revision: 3, oddsVersion: odds, offerVersion: "offer",
                           acceptedOddsVersion: acceptedOdds ?? odds, acceptedOfferVersion: "offer", revisionOddsVersion: revisionOdds ?? odds))
    }

    private func proven(_ p: PullProvenance, awarded: String? = "copy-1") throws -> FairnessProof {
        var proof = try legacy()
        proof.awardedItemId = awarded
        proof.scope = "award-and-odds"
        proof.provenance = p
        return proof
    }

    @Test func legacyProofStillVerifiesAtDrawScope() throws {
        let report = FairnessVerifier.verify(try legacy(), serverSeed: seed)
        #expect(report.isValid && !report.isFailed)
        #expect(!report.coversAwardAndOdds)
        #expect(report.awardMatches == nil && report.oddsShownMatch == nil)
    }

    @Test func validProvenanceProvesAwardAndOdds() throws {
        let base = try legacy()
        let report = FairnessVerifier.verify(try proven(provenance(source: base.selectedItemId)), serverSeed: seed)
        #expect(report.isValid && report.coversAwardAndOdds)
        #expect(report.winnerMatches == true && report.awardMatches == true && report.oddsShownMatch == true)
    }

    @Test func wrongAwardFailsOnlyTheAwardClaim() throws {
        let base = try legacy()
        let cases = [
            try proven(provenance(source: base.selectedItemId), awarded: "copy-other"),
            try proven(provenance(source: base.selectedItemId), awarded: nil),
            try proven(provenance(source: base.selectedItemId, awardHash: "bb")),
            try proven(provenance(source: "item-not-drawn")),
        ]
        for proof in cases {
            let report = FairnessVerifier.verify(proof, serverSeed: seed)
            #expect(report.commitmentMatches && report.hmacMatches == true && report.rollMatches == true && report.winnerMatches == true)
            #expect(report.awardMatches == false && report.oddsShownMatch == true)
            #expect(report.isFailed && !report.isValid)
        }
    }

    @Test func wrongOddsVersionFailsOnlyTheOddsClaim() throws {
        let base = try legacy()
        let cases = [
            try proven(provenance(source: base.selectedItemId, revisionOdds: .some("00"))),
            try proven(provenance(source: base.selectedItemId, revisionOdds: .some(nil))),
            try proven(provenance(source: base.selectedItemId, acceptedOdds: .some("00"))),
        ]
        for proof in cases {
            let report = FairnessVerifier.verify(proof, serverSeed: seed)
            #expect(report.commitmentMatches && report.hmacMatches == true && report.rollMatches == true && report.winnerMatches == true)
            #expect(report.awardMatches == true && report.oddsShownMatch == false)
            #expect(report.isFailed && !report.isValid)
        }
        // A purchase that sent no versions records nil: the claim rests on the stored revision.
        let none = FairnessVerifier.verify(try proven(provenance(source: base.selectedItemId, acceptedOdds: .some(nil))), serverSeed: seed)
        #expect(none.isValid && none.oddsShownMatch == true)
    }

    @Test func decodesProofsWithAndWithoutProvenance() throws {
        let old = #"{"serverSeedHash":"h","clientSeed":"c","nonce":1,"hmacHex":"m","roll":"1","totalWeight":"2","selectedIndex":0,"serverSeed":null,"poolSize":2,"selectedItemId":"a"}"#
        let a = try JSONDecoder().decode(FairnessProof.self, from: Data(old.utf8))
        #expect(a.provenance == nil && a.awardedItemId == nil && a.scope == nil)
        let new = #"{"serverSeedHash":"h","clientSeed":"c","nonce":1,"hmacHex":"m","roll":"1","totalWeight":"2","selectedIndex":0,"serverSeed":null,"poolSize":2,"selectedItemId":"a","awardedItemId":"b","scope":"award-and-odds","provenance":{"v":1,"source":{"entryId":"e","itemId":"a","product":{"categoryId":"x","productKey":null,"title":"T","hash":"aa"}},"award":{"itemId":"b","product":{"categoryId":"x","productKey":null,"title":"T","hash":"aa"}},"display":{"revisionId":"r","revision":2,"oddsVersion":"o","offerVersion":"f","acceptedOddsVersion":null,"acceptedOfferVersion":null,"revisionOddsVersion":"o"}}}"#
        let b = try JSONDecoder().decode(FairnessProof.self, from: Data(new.utf8))
        #expect(b.awardedItemId == "b" && b.scope == "award-and-odds")
        #expect(b.provenance?.display.revision == 2 && b.provenance?.award.itemId == "b")
    }
}

@MainActor
@Suite struct CollectionSortTests {
    private func pulls() async throws -> [PullView] {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        let packs = try await api.packs()
        var out: [PullView] = []
        for (i, pack) in packs.prefix(4).enumerated() {
            out.append(try await api.purchase(packId: pack.id, expectedPrice: nil, idempotencyKey: "sort-\(i)-12345678").pull)
        }
        return out
    }

    @Test func eachSortOrdersAsItSays() async throws {
        let all = try await pulls()
        let recent = CollectionSort.recent.apply(all)
        #expect(zip(recent, recent.dropFirst()).allSatisfy { $0.createdAt >= $1.createdAt })
        let value = CollectionSort.value.apply(all)
        #expect(zip(value, value.dropFirst()).allSatisfy { $0.item.fmvCents.value >= $1.item.fmvCents.value })
        let rarity = CollectionSort.rarity.apply(all)
        #expect(zip(rarity, rarity.dropFirst()).allSatisfy { $0.rarity.rank >= $1.rarity.rank })
        #expect(Set(rarity.map(\.id)) == Set(all.map(\.id)))
    }

    @Test func aMissingCategoryFallsBackToAll() async throws {
        let all = try await pulls()
        #expect(CollectionSort.filter(all, category: "gone").count == all.count)
        let first = try #require(all.first?.item.categoryId)
        #expect(CollectionSort.filter(all, category: first).allSatisfy { $0.item.categoryId == first })
    }
}

/// The Packs screen's tabs (apps/web/test/shelves.test.ts).
@Suite struct ShelfTests {
    private let him = Category.Shelf(id: "him", label: "For Him")
    private let her = Category.Shelf(id: "her", label: "For Her")
    private let vault = Category.Shelf(id: "vault", label: "Vault")

    private func pack(_ category: String, _ shelf: String) -> PackSummary {
        PackSummary(id: "\(category)-\(shelf)", slug: "\(category)-\(shelf)", name: "Deuce", description: nil, categoryId: category, tier: "deuce",
                    shelf: shelf, priceCents: Cents(500), imageUrl: nil, status: .active, evCents: Cents(400), evRatioBps: 8000, poolSize: 1,
                    chanceAtLeastPricePpm: 100_000, topItems: [])
    }

    private func groups(golfOpen: Bool) -> [String: [String]] {
        let categories = [
            Category(id: "fragrances", displayName: "Fragrances", shelves: [him, her]),
            Category(id: "tech", displayName: "Tech", shelves: [vault]),
            Category(id: "golf", displayName: "Golf", shelves: [vault], rippable: golfOpen),
        ]
        let packs = [pack("fragrances", "him"), pack("fragrances", "her"), pack("tech", "vault"), pack("golf", "vault")]
        let tabs = ShelfTab.tabs(categories: categories, packs: packs)
        #expect(tabs.filter { $0.category == "Tech" }.allSatisfy { $0.packsKey == "tech:vault" })
        return Dictionary(uniqueKeysWithValues: ShelfGroup.groups(tabs).map { ($0.label, $0.tabs.map(\.key)) })
    }

    @Test func whatIsForEveryoneIsOnBothShelvesAndTheVault() {
        #expect(groups(golfOpen: true) == [
            "For Him": ["fragrances:him", "tech:him", "golf:him"],
            "For Her": ["fragrances:her", "tech:her", "golf:her"],
            "Vault": ["tech:vault", "golf:vault"],
        ])
    }

    @Test func oneNotOpenYetStaysInTheVault() {
        #expect(groups(golfOpen: false)["For Her"] == ["fragrances:her", "tech:her"])
    }
}
