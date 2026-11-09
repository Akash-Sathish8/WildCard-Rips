import Foundation
import Testing
@testable import Rip

@Suite struct MoneyTests {
    @Test func formatsIntegerCents() {
        #expect(Cents(0).formatted == "$0.00")
        #expect(Cents(5).formatted == "$0.05")
        #expect(Cents(123_456).formatted == "$1,234.56")
        #expect(Cents(-2_500).formatted == "-$25.00")
        #expect(Cents(100_000_000).formatted == "$1,000,000.00")
    }

    @Test func parsesDollarInput() {
        #expect(Cents.parse("25") == Cents(2_500))
        #expect(Cents.parse("25.5") == Cents(2_550))
        #expect(Cents.parse("$1,000.05") == Cents(100_005))
        #expect(Cents.parse("1.234") == nil)
        #expect(Cents.parse("abc") == nil)
    }

    @Test func bpsRoundsTowardZeroLikeTheServer() {
        #expect(Cents(999).applying(bps: 9_000) == Cents(899))
        #expect(Cents(36_500).applying(bps: 8_000) == Cents(29_200))
    }

    @Test func decodesMoneyStringsOnly() throws {
        struct Box: Decodable { let c: Cents }
        let ok = try JSONDecoder().decode(Box.self, from: Data(#"{"c":"2500"}"#.utf8))
        #expect(ok.c == Cents(2_500))
        #expect(throws: (any Error).self) { try JSONDecoder().decode(Box.self, from: Data(#"{"c":"25.00"}"#.utf8)) }
        #expect(throws: (any Error).self) { try JSONDecoder().decode(Box.self, from: Data(#"{"c":2500}"#.utf8)) }
    }
}

@Suite struct FairnessTests {
    /// Vectors computed with node:crypto, exactly as packages/core/src/fairness/fairness.ts does it.
    @Test func matchesServerImplementationByteForByte() throws {
        let seed = String(repeating: "ab", count: 32)
        #expect(FairnessVerifier.sha256Hex(seed) == "271a413bd339c5709fdceaec41f14f11e9fbfb5042d72d331c65f32b284cd09a")
        #expect(FairnessVerifier.hex(FairnessVerifier.hmac(serverSeed: seed, clientSeed: "client", nonce: 0))
                == "40095a59419ed3c90ade123e7c09244b5336babc594608cc31e0d3541c88ed35")
        let pool = (0..<10).map { PoolEntry(itemId: "item-\($0)", weight: $0 + 1) }
        let d = try #require(FairnessVerifier.draw(serverSeed: seed, clientSeed: "client", nonce: 0, pool: pool))
        #expect(d.totalWeight == 55)
        #expect(d.roll == 22)
        #expect(d.selectedIndex == 6)
        #expect(d.selectedItemId == "item-6")
    }

    @Test func modMatchesSmallCases() {
        #expect(FairnessVerifier.mod([0x01, 0x00], 7) == 256 % 7)
        #expect(FairnessVerifier.mod([0xFF, 0xFF, 0xFF, 0xFF], 1_000) == 4_294_967_295 % 1_000)
        let big = [UInt8](repeating: 0xFF, count: 32)
        #expect(FairnessVerifier.mod(big, 1) == 0)
        #expect(FairnessVerifier.mod(big, UInt64.max) < UInt64.max)
    }

    @Test func drawIsDeterministicAndVerifies() throws {
        let pool = (0..<10).map { PoolEntry(itemId: "item-\($0)", weight: $0 + 1) }
        let seed = String(repeating: "0f", count: 32)
        let a = try #require(FairnessVerifier.draw(serverSeed: seed, clientSeed: "abc", nonce: 3, pool: pool))
        let b = try #require(FairnessVerifier.draw(serverSeed: seed, clientSeed: "abc", nonce: 3, pool: pool.reversed()))
        #expect(a == b, "canonical ordering makes input order irrelevant")
        let proof = FairnessProof(serverSeedHash: FairnessVerifier.sha256Hex(seed), clientSeed: "abc", nonce: 3, hmacHex: a.hmacHex,
                                  roll: String(a.roll), totalWeight: String(a.totalWeight), selectedIndex: a.selectedIndex,
                                  serverSeed: seed, poolSize: 10, poolSnapshot: FairnessVerifier.canonical(pool), selectedItemId: a.selectedItemId)
        #expect(FairnessVerifier.verify(proof, serverSeed: seed).isValid)
        let tampered = String(repeating: "1f", count: 32)
        #expect(!FairnessVerifier.verify(proof, serverSeed: tampered).isValid)
    }

    @Test func frequenciesFollowWeights() throws {
        let pool = [PoolEntry(itemId: "a", weight: 1), PoolEntry(itemId: "b", weight: 3)]
        let seed = String(repeating: "7a", count: 32)
        var bCount = 0
        for n in 0..<4_000 {
            if try #require(FairnessVerifier.draw(serverSeed: seed, clientSeed: "s", nonce: n, pool: pool)).selectedItemId == "b" { bCount += 1 }
        }
        #expect(abs(Double(bCount) / 4_000 - 0.75) < 0.03)
    }
}

@MainActor
@Suite struct MockServerTests {
    @Test func purchaseIsIdempotentAndMovesMoney() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        let pack = try #require(try await api.packs().first)
        let before = try await api.me().balanceCents
        let first = try await api.purchase(packId: pack.id, expectedPrice: pack.priceCents, idempotencyKey: "key-12345678")
        let replay = try await api.purchase(packId: pack.id, expectedPrice: pack.priceCents, idempotencyKey: "key-12345678")
        #expect(first.pull.id == replay.pull.id)
        #expect(replay.replayed)
        #expect(first.balanceCents == before - pack.priceCents)
    }

    @Test func sellPaysTheOfferOnce() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        let pack = try #require(try await api.packs().first)
        let bought = try await api.purchase(packId: pack.id, expectedPrice: nil, idempotencyKey: "buy-12345678")
        let sold = try await api.sell(pullId: bought.pull.id, expectedOffer: bought.pull.buyback.offerCents, idempotencyKey: "sell-12345678")
        #expect(sold.soldForCents == bought.pull.fmvAtRevealCents) // inside the 100% window
        #expect(sold.balanceCents == bought.balanceCents + sold.soldForCents)
        await #expect(throws: APIError.self) {
            _ = try await api.sell(pullId: bought.pull.id, expectedOffer: nil, idempotencyKey: "sell-other-1234")
        }
    }

    @Test func packsSitNearNinetyPercent() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        for pack in try await api.packs() {
            #expect((8_500...9_500).contains(pack.evRatioBps), "\(pack.name) EV \(pack.evRatioBps)")
        }
    }
}

@Suite struct FragranceArtTests {
    private func card(size: Int, condition: String = "Sealed", family: String = "Woody", brand: String = "Creed", name: String = "Aventus") -> ItemCard {
        ItemCard(
            id: "x", categoryId: "fragrances", title: "\(brand) \(name)", subtitle: "Eau de Parfum · \(size) ml",
            badges: [], facts: [
                ItemFact(label: "Brand", value: brand), ItemFact(label: "Fragrance", value: name),
                ItemFact(label: "Concentration", value: "Eau de Parfum"), ItemFact(label: "Size", value: "\(size) ml"),
                ItemFact(label: "Condition", value: condition), ItemFact(label: "Family", value: family),
            ], imageUrl: nil, fmvCents: Cents(100)
        )
    }

    @Test func readsFactsTheServerSends() {
        let c = card(size: 100)
        #expect(c.brand == "Creed")
        #expect(c.fragranceName == "Aventus")
        #expect(c.sizeMl == 100)
        #expect(c.fillFraction == 1)
        #expect(card(size: 100, condition: "Partial, 80% full").fillFraction == 0.8)
    }

    @Test func sameLineSameBottleAcrossSizes() {
        #expect(card(size: 100).bottle.silhouette == card(size: 250).bottle.silhouette)
        #expect(card(size: 100).bottle.cap == card(size: 50).bottle.cap)
        #expect(card(size: 10).bottle.silhouette == .travel)
    }

    @Test func mockCardsCarryEveryFactTheArtNeeds() {
        for pack in MockCatalog.packs {
            for entry in pack.pool {
                let c = MockCatalog.card(for: entry.item, id: entry.item.key)
                #expect(c.brand != nil && c.fragranceName != nil && c.sizeMl != nil && c.family != nil, "\(c.title)")
            }
        }
    }
}

@Suite struct TwirlTests {
    @Test func everyRevealSpinEndsFaceUpAndLandsQuickly() {
        for rarity in Rarity.allCases {
            guard let plan = SpinPlan.reveal(rarity) else { continue }
            #expect(plan.degrees.truncatingRemainder(dividingBy: 360) == 180, "\(rarity) must end on the front")
            let faceUp = plan.time(toPass: plan.degrees - 90)
            #expect(faceUp > 0.2 && faceUp < 0.8, "\(rarity) face lands at \(faceUp)s")
        }
        // The rise ends face down: a whole number of turns.
        #expect(SpinPlan.rise.degrees.truncatingRemainder(dividingBy: 360) == 0)
    }

    @Test func biggerHitsSpinMore() {
        let rare = SpinPlan.reveal(.rare)!.degrees
        let legendary = SpinPlan.reveal(.legendary)!.degrees
        #expect(legendary > rare)
        #expect(SpinPlan.reveal(.common) == nil)
    }
}

@Suite struct CatalogTests {
    @Test func catalogIsLargeAndWellFormed() {
        let packs = MockCatalog.packs
        #expect(packs.count >= 5)
        let items = packs.flatMap { $0.pool.map(\.item) }
        let unique = Set(items.map(\.key))
        #expect(unique.count >= 1_000, "only \(unique.count) bottles")
        for pack in packs {
            // Keys are unique within a pack, so item ids and odds rows never collide.
            #expect(Set(pack.pool.map(\.item.key)).count == pack.pool.count, "\(pack.slug) has duplicate keys")
            #expect(pack.pool.allSatisfy { $0.weight > 0 && $0.item.fmv > 0 }, "\(pack.slug) has an empty weight or price")
        }
    }

    @Test func titlesNeverRepeatTheBrand() {
        let coach = MockCatalog.Fragrance(key: "coach-coach-edp-90", brand: "Coach", name: "Coach", conc: .edp, ml: 90, condition: .sealed, family: "floral", fmv: 8_999)
        #expect(coach.title == "Coach EDP 90 ml")
    }
}
