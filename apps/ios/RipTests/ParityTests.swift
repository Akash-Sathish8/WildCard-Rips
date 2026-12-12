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
        #expect(route("https://ripwildcard.com/collection?collector=Robby") == .collection(openNewest: false, collector: "robby"))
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
        #expect(AppRoute.collection(openNewest: false, collector: "robby").needsAccount)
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
    @Test func shippingIsFreeOnlyOverOneHundred() {
        #expect(Rules.shippingLabel(value: Cents(10_001)) == "Free shipping")
        #expect(Rules.shippingLabel(value: Cents(10_000)) == "$9.99 shipping")
    }

    @Test func offerCaptionWithoutAWindow() {
        #expect(Rules.sellOfferCaption(bps: 10_000, nextBps: nil, remaining: nil) == "100% of value")
        #expect(Rules.sellOfferCaption(bps: 8_000, nextBps: nil, remaining: nil) == "80% of value")
    }

    @Test func offerCaptionInEachWindow() {
        #expect(Rules.sellOfferCaption(bps: 10_000, nextBps: 9_000, remaining: 102) == "Full value for 1:42 · then 90%")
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

    @Test func showcaseKeysMatchTheWeb() {
        #expect(Showcase.key("Creed Aventus EDP 100 ml") == "creed-aventus-edp-100")
        #expect(Showcase.key("Parfums de Marly Layton EDP 125 ml") == "parfums-de-marly-layton-edp-125")
    }
}
