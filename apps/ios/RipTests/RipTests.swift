import Foundation
import Testing
import UIKit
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

    /// Same vector as packages/fairness (oddsVersionOf) and core: sha256 of "a:1\nb:2\n".
    @Test func oddsVersionMatchesServer() {
        let entries = [PoolEntry(itemId: "b", weight: 2), PoolEntry(itemId: "a", weight: 1)]
        #expect(FairnessVerifier.oddsVersion(entries) == "6408fdc5c36df5df57957e7b230e4b48c55b06ce849303e855d52f1356f2980e")
        #expect(FairnessVerifier.oddsVersion(entries.reversed()) == FairnessVerifier.oddsVersion(entries))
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

    @Test func missingPoolIsNotCheckedNotFailed() throws {
        let pool = (0..<4).map { PoolEntry(itemId: "item-\($0)", weight: $0 + 1) }
        let seed = String(repeating: "0f", count: 32)
        let d = try #require(FairnessVerifier.draw(serverSeed: seed, clientSeed: "abc", nonce: 1, pool: pool))
        // As GET /vault returns it: seed revealed, no pool.
        let listed = FairnessProof(serverSeedHash: FairnessVerifier.sha256Hex(seed), clientSeed: "abc", nonce: 1, hmacHex: d.hmacHex,
                                   roll: String(d.roll), totalWeight: String(d.totalWeight), selectedIndex: d.selectedIndex,
                                   serverSeed: seed, poolSize: 4, poolSnapshot: nil, selectedItemId: d.selectedItemId)
        let report = FairnessVerifier.verify(listed, serverSeed: seed)
        #expect(report.commitmentMatches)
        #expect(report.hmacMatches == nil && report.rollMatches == nil && report.winnerMatches == nil)
        #expect(report.isIncomplete && !report.isFailed && !report.isValid)
        // A wrong seed still fails on the commitment alone.
        #expect(FairnessVerifier.verify(listed, serverSeed: String(repeating: "1f", count: 32)).isFailed)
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

    @Test func shippingAsksForANameThenChargesUnderOneHundred() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        let pack = try #require(try await api.packs().first { $0.priceCents == Cents(1_500) })
        let bought = try await api.purchase(packId: pack.id, expectedPrice: nil, idempotencyKey: "buy-ship-1234")
        #expect(try await api.shipQuote(pullId: bought.pull.id).blockedReason == .addressRequired)

        _ = try await api.updateAddress(AddressUpdate(line1: "1 Main St", line2: nil, city: "Juneau", region: "AK", postalCode: "99801", recipientName: "Pat Doe"))
        #expect(try await api.shipQuote(pullId: bought.pull.id).blockedReason == .regionBlocked)

        // A later edit without a name keeps the saved one.
        _ = try await api.updateAddress(AddressUpdate(line1: "100 E Franklin St", line2: nil, city: "Chapel Hill", region: "NC", postalCode: "27514"))
        let quote = try await api.shipQuote(pullId: bought.pull.id)
        #expect(quote.blockedReason == nil)
        #expect(quote.address?.recipientName == "Pat Doe")
        #expect(quote.feeCents == (bought.pull.item.fmvCents > Shipping.freeOver ? .zero : Cents(999)))

        let shipped = try await api.ship(pullId: bought.pull.id, expectedFee: quote.feeCents, idempotencyKey: "ship-12345678")
        #expect(shipped.pull.status == .shipRequested)
        #expect(shipped.balanceCents == bought.balanceCents - quote.feeCents)
        #expect(try await api.vault().items.allSatisfy { $0.id != bought.pull.id })
        #expect(try await api.shipments().count == 1)
    }

    @Test func depositsMustBePlayedBeforeTheyCanBeWithdrawn() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        api.withdrawalsEnabled = true
        var wallet = try await api.wallet()
        #expect(wallet.withdrawableCents == .zero) // the starting $1,000 is a deposit
        await #expect(throws: APIError.self) { _ = try await api.requestWithdrawal(amount: Cents(1_000), idempotencyKey: "wd-12345678") }

        // The ID check asks for what sign-up skipped (the legal name and birthday) before it runs.
        await #expect(throws: APIError.server(status: 409, code: "IDENTITY_DETAILS_REQUIRED", message: "Add your legal name, birthday and address first.")) {
            _ = try await api.startIdentityCheck()
        }
        _ = try await api.updateProfile(ProfileUpdate(legalFirstName: "Jordan", legalLastName: "Ellis", dateOfBirth: "1990-04-12"))
        _ = try await api.startIdentityCheck()
        let pack = try #require(try await api.packs().first)
        let bought = try await api.purchase(packId: pack.id, expectedPrice: nil, idempotencyKey: "buy-wd-12345")
        let sold = try await api.sell(pullId: bought.pull.id, expectedOffer: nil, idempotencyKey: "sell-wd-1234")
        wallet = try await api.wallet()
        #expect(wallet.withdrawableCents == sold.soldForCents)
        #expect(wallet.unplayedCents == Cents(100_000) - pack.priceCents)
    }

    @Test func firstDepositAsksForTheLegalNameBirthdayAndAddress() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        api.hasDeposited = false
        await #expect(throws: APIError.server(status: 409, code: "IDENTITY_DETAILS_REQUIRED", message: "Add your legal name, birthday and address first.")) {
            _ = try await api.deposit(amount: Cents(2_500), idempotencyKey: "dep-first-001")
        }
        _ = try await api.updateProfile(ProfileUpdate(legalFirstName: "Jordan", legalLastName: "Ellis", dateOfBirth: "1990-04-12"))
        #expect(try await api.deposit(amount: Cents(2_500), idempotencyKey: "dep-first-001").deposit.status == "succeeded")
    }

    @Test func walletDecodesPayoutModeAndTheSavedBank() throws {
        let json = #"{"balanceCents":"0","transactions":[],"payoutMode":"whop","kycMode":"manual","payoutAccount":{"label":"Chase ••1234"}}"#
        let wallet = try JSONDecoder().decode(WalletResponse.self, from: Data(json.utf8))
        #expect(wallet.payoutMode == "whop")
        #expect(wallet.kycMode == "manual")
        #expect(wallet.payoutAccount?.label == "Chase ••1234")
        // Older APIs (and an older USDC wallet) still decode.
        let old = #"{"balanceCents":"0","transactions":[],"payoutMethods":["usdc_solana"],"linkedWallets":[]}"#
        #expect(try JSONDecoder().decode(WalletResponse.self, from: Data(old.utf8)).payoutAccount == nil)
    }

    @Test func withdrawalQuoteDecodes() throws {
        let json = #"{"quote":{"amountCents":"5000","feeCents":"150","receiveCents":"4850"}}"#
        let quote = try #require(try JSONDecoder().decode(WithdrawalQuoteResponse.self, from: Data(json.utf8)).quote)
        #expect(quote.receiveCents == Cents(4_850))
        #expect(try JSONDecoder().decode(WithdrawalQuoteResponse.self, from: Data(#"{"quote":null}"#.utf8)).quote == nil)
    }

    /// web: lib/withdrawals.ts. Sent is "On its way" until the processor says it arrived.
    @Test func withdrawalSaysWhereItIs() {
        let day = Date(timeIntervalSince1970: 1_797_346_800) // 2026-12-15 15:00 UTC
        let sent = Withdrawal(id: "w", amountCents: Cents(1_290), status: .paid, createdAt: day, expectedAt: day, expectedBy: day.addingTimeInterval(4 * 86_400), arrivedAt: nil)
        #expect(sent.statusText == "On its way")
        func on(_ offset: Double) -> String? { sent.expectedText(now: day.addingTimeInterval(offset * 86_400)) }
        #expect(on(-3) == "in 3–7 days")
        #expect(on(0) == "within 4 days")
        #expect(on(3) == "within 1 day")
        #expect(on(4) == "today")
        #expect(on(5) == nil)
        let arrived = Withdrawal(id: "w", amountCents: Cents(1_290), status: .paid, createdAt: day, expectedAt: day, arrivedAt: day)
        #expect(arrived.statusText == "Paid")
        #expect(arrived.expectedText(now: day) == nil)
        // No arrival recorded: on its way (the API sends both since 2026-12-13).
        let old = Withdrawal(id: "w", amountCents: Cents(1_290), status: .paid, createdAt: day)
        #expect(old.statusText == "On its way")
        #expect(Withdrawal(id: "w", amountCents: Cents(1_290), status: .requested, createdAt: day).statusText == "Payout in progress")
        #expect(Withdrawal(id: "w", amountCents: Cents(1_290), status: .returned, createdAt: day).statusText == "Came back to your balance")
    }

    @Test func checkoutReturnSaysHowItWent() throws {
        let paid = try #require(URL(string: "wildcardrips://wallet/return?payment=pay_1&status=succeeded"))
        #expect(CheckoutReturn.matches(paid))
        #expect(CheckoutReturn.outcome(paid) == .paid)
        let web = try #require(URL(string: "https://app.ripwildcard.com/wallet/return?status=failed"))
        #expect(CheckoutReturn.matches(web))
        #expect(CheckoutReturn.outcome(web) == .declined)
        #expect(CheckoutReturn.matches(try #require(URL(string: "https://ripwildcard.com/wallet/return?status=succeeded"))))
        #expect(CheckoutReturn.outcome(try #require(URL(string: "wildcardrips://wallet/return?status=canceled"))) == .closed)
        #expect(!CheckoutReturn.matches(try #require(URL(string: "https://whop.com/checkout/abc"))))
    }

    @Test func depositsStopAtTheServersCap() async throws {
        #expect(Cents.maxDeposit == Cents(250_000))
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        await #expect(throws: APIError.self) { _ = try await api.deposit(amount: Cents(250_001), idempotencyKey: "dep-12345678") }
        #expect(try await api.deposit(amount: Cents(250_000), idempotencyKey: "dep-87654321").deposit.status == "succeeded")
    }

    @Test func depositDecodesWhopsCheckout() throws {
        let json = #"{"deposit":{"id":"d1","status":"pending","amountCents":"2500","method":"card"},"checkoutUrl":"https://whop.com/checkout/ch_1","checkoutId":"ch_1","balanceCents":"0"}"#
        let res = try JSONDecoder().decode(DepositResponse.self, from: Data(json.utf8))
        #expect(res.checkoutId == "ch_1")
        let settled = #"{"deposit":{"id":"d1","status":"succeeded","amountCents":"2500"},"checkoutUrl":null,"balanceCents":"2500"}"#
        #expect(try JSONDecoder().decode(DepositResponse.self, from: Data(settled.utf8)).checkoutId == nil)
    }

    @Test func everyPackOffersThreeLevelsOnTheirOwnPayouts() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        for summary in try await api.packs() {
            let detail = try await api.pack(id: summary.id)
            let levels = Dictionary(uniqueKeysWithValues: detail.volatilityOptions.map { ($0.id, $0) })
            #expect(levels.count == 3 && levels.values.allSatisfy(\.available), "\(detail.slug)")
            #expect(abs(levels[.steady]!.evRatioBps - (detail.evBand.targetBps - 200)) <= 10, "\(detail.slug) steady \(levels[.steady]!.evRatioBps)")
            #expect(abs(levels[.wild]!.evRatioBps - detail.evBand.targetBps) <= 10, "\(detail.slug) wild \(levels[.wild]!.evRatioBps)")
            let legendary = { (l: Volatility) in detail.rarityOdds(at: l).first { $0.rarity == .legendary }!.probabilityPpm }
            // Wild and Classic share the pack target, so their legendary odds can land either way; Steady stays the calmest.
            #expect(legendary(.steady) <= legendary(.classic) && legendary(.steady) <= legendary(.wild), "\(detail.slug)")
        }
    }

    @Test func aWildRipDrawsWithWildOdds() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        let pack = try await api.packs().first { $0.slug == "niche-reserve" }!
        let bought = try await api.purchase(packId: pack.id, expectedPrice: pack.priceCents, idempotencyKey: "buy-wild-1234", volatility: .wild)
        #expect(bought.pull.volatility == .wild)
        let classic = try await api.pack(id: pack.id).odds.reduce(0) { $0 + $1.weight }
        #expect(bought.pull.fairness.totalWeight != String(classic))
    }

    @Test func packsSitNearNinetyPercent() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        for pack in try await api.packs() {
            #expect((8_400...9_500).contains(pack.evRatioBps), "\(pack.name) EV \(pack.evRatioBps)")
        }
    }
}

@Suite struct FragranceArtTests {
    private func card(size: Int, condition: String = "Sealed", family: String = "Woody", brand: String = "Creed", name: String = "Aventus", fill: Double = 1) -> ItemCard {
        ItemCard(
            id: "x", categoryId: "fragrances", title: "\(brand) \(name)", subtitle: "Eau de Parfum · \(size) ml",
            badges: [], facts: [
                ItemFact(label: "Brand", value: brand), ItemFact(label: "Fragrance", value: name),
                ItemFact(label: "Concentration", value: "Eau de Parfum"), ItemFact(label: "Size", value: "\(size) ml"),
                ItemFact(label: "Condition", value: condition), ItemFact(label: "Family", value: family),
            ], imageUrl: nil, fmvCents: Cents(100),
            displayInfo: ItemDisplay(brand: brand, name: name, detail: nil, highlight: nil, scale: MockCatalog.bottleScale(ml: size), heightCm: nil,
                                     art: ItemArt(kind: ItemArt.bottle, hints: ["seed": .string("\(brand)|\(name)"), "family": .string(family.lowercased()),
                                                                               "fill": .number(fill), "travel": .flag(size <= 15)]))
        )
    }

    @Test func readsTheDisplayTheServerSends() {
        let c = card(size: 100)
        #expect(c.display.brand == "Creed")
        #expect(c.display.name == "Aventus")
        #expect(c.isBottle)
        #expect(c.bottle.fill == 1)
        #expect(card(size: 100, fill: 0.8).bottle.fill == 0.8)
    }

    @Test func itemsWithoutDisplayStillLayOut() {
        let bare = ItemCard(id: "x", categoryId: "watches", title: "Rolex Submariner", subtitle: "41 mm", badges: [], facts: [], imageUrl: nil, fmvCents: Cents(100))
        #expect(bare.display.name == "Rolex Submariner")
        #expect(bare.display.detail == "41 mm")
        #expect(!bare.isBottle)
    }

    @Test func decodesDisplayAndUnknownArtKinds() throws {
        let json = #"{"id":"1","categoryId":"watches","title":"T","subtitle":"","badges":[],"facts":[],"imageUrl":null,"fmvCents":"100","display":{"brand":"Rolex","name":"Sub","detail":null,"highlight":null,"scale":0.7,"heightCm":4.1,"art":{"kind":"hologram","hints":{"tint":"steel","n":2,"on":true}}}}"#
        let c = try JSONDecoder().decode(ItemCard.self, from: Data(json.utf8))
        #expect(c.display.brand == "Rolex")
        #expect(c.display.art.hints["n"]?.number == 2)
        #expect(c.display.art.hints["on"]?.flag == true)
        #expect(!c.isBottle)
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
                #expect(c.display.brand != nil && c.display.art.hints["family"]?.string != nil && c.isBottle, "\(c.title)")
            }
        }
    }
}

@Suite struct CatalogTests {
    @Test func eachShelfOnlyCarriesItsAudience() {
        let packs = MockCatalog.packs
        #expect(Set(packs.map(\.audience)) == ["him", "her"])
        for pack in packs {
            let other = pack.audience == "him" ? "women" : "men"
            #expect(!pack.pool.contains { $0.item.gender == other }, "\(pack.slug) carries \(other)'s bottles")
        }
    }

    @Test func catalogIsLargeAndWellFormed() {
        let packs = MockCatalog.packs
        #expect(packs.count >= 5)
        let items = packs.flatMap { $0.pool.map(\.item) }
        let unique = Set(items.map(\.key))
        #expect(unique.count >= 600, "only \(unique.count) bottles")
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

// MARK: - Onboarding

@Suite struct BirthdayTests {
    private let utc: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }()
    private func day(_ iso: String) -> Date { Birthday.date(fromISO: iso, calendar: utc)! }

    @Test func pickerStopsAtEighteenYearsAgo() {
        let range = Birthday.range(today: day("2026-11-09"), calendar: utc)
        #expect(Birthday.iso(range.upperBound, calendar: utc) == "2008-11-09")
        #expect(Birthday.iso(range.lowerBound, calendar: utc) == "1900-01-01")
    }

    @Test func ageByTheCalendar() {
        let today = day("2026-11-09")
        #expect(Birthday.age(of: day("2008-11-09"), on: today, calendar: utc) == 18)
        #expect(Birthday.age(of: day("2008-11-10"), on: today, calendar: utc) == 17)
        // Leap-day birthdays: like the server, the picker treats them as 18 on March 1, not February 28.
        #expect(!Birthday.range(today: day("2018-02-28"), calendar: utc).contains(day("2000-02-29")))
        #expect(Birthday.range(today: day("2018-03-01"), calendar: utc).contains(day("2000-02-29")))
    }

    @Test func storesTheCalendarDateNotUTC() {
        // 11pm on June 15 in Los Angeles is already June 16 in UTC; the birthday is still the 15th.
        var la = Calendar(identifier: .gregorian)
        la.timeZone = TimeZone(identifier: "America/Los_Angeles")!
        let lateEvening = la.date(from: DateComponents(year: 1995, month: 6, day: 15, hour: 23))!
        #expect(Birthday.iso(lateEvening, calendar: la) == "1995-06-15")
        #expect(Birthday.date(fromISO: "1995-06-15", calendar: la).map { Birthday.iso($0, calendar: la) } == "1995-06-15")
        #expect(Birthday.date(fromISO: "06/15/1995") == nil)
    }
}

@Suite struct OnboardingStepTests {
    private func user(eligible: Bool = false, legacy: Bool = false, done: Bool = false) -> User {
        var u = User(id: "u", email: "a@b.c", displayName: nil, role: .user, kycStatus: .none, createdAt: .now)
        if eligible { u.homeRegion = "NC"; u.termsAcceptedAt = .now }
        if legacy {
            u.legalName = LegalName(first: "A", last: "B"); u.dateOfBirth = "1990-01-01"
            u.address = Address(line1: "1 Main St", city: "Durham", region: "NC", postalCode: "27701")
        }
        if done { u.onboardedAt = .now }
        return u
    }

    @Test func resumesAtTheFirstMissingStep() {
        #expect(OnboardingStep.first(for: nil) == .account)
        #expect(OnboardingStep.first(for: user()) == .eligibility)
        #expect(OnboardingStep.first(for: user(eligible: true)) == .howItWorks)
        // Accounts from the old sign-up (name, birthday, address) don't see the new step.
        #expect(OnboardingStep.first(for: user(legacy: true)) == .howItWorks)
    }

    @Test func progressSkipsTheAccountStep() {
        #expect(OnboardingStep.account.progressIndex == nil)
        #expect(OnboardingStep.eligibility.progressIndex == 0)
        #expect(OnboardingStep.howItWorks.progressIndex == 1)
        #expect(OnboardingStep.progressCount == 2)
    }

    @Test func zipAndStates() {
        #expect(PostalCode.isValid("27514"))
        #expect(PostalCode.isValid("27514-1234"))
        #expect(!PostalCode.isValid("2751"))
        #expect(!PostalCode.isValid("27514-12"))
        #expect(USState.all.count == 51)
        #expect(USState.code(forName: "North Carolina") == "NC")
        #expect(USState.code(forName: "nc") == "NC")
        #expect(USState.named("WA") == "Washington")
    }
}

@MainActor
@Suite struct MockOnboardingTests {
    @Test func newAccountNeedsOnlyAStateAndTheTerms() async throws {
        let api = MockAPIClient(start: .signedOut)
        api.latency = .zero
        let signedIn = try await api.signInWithApple(AppleAuthRequest(identityToken: "mock", rawNonce: "n", firstName: "Jordan", lastName: "Ellis"))
        #expect(!signedIn.user.isOnboarded)
        #expect(signedIn.user.displayName == "Jordan Ellis")
        #expect(OnboardingStep.first(for: signedIn.user) == .eligibility)

        await #expect(throws: APIError.self) { try await api.completeOnboarding() }
        await #expect(throws: APIError.server(status: 400, code: "VALIDATION", message: "Confirm you are 18 or older and accept the Terms.")) {
            try await api.saveEligibility(EligibilityUpdate(region: "NC", acceptTerms: false))
        }

        let eligible = try await api.saveEligibility(EligibilityUpdate(region: "nc", acceptTerms: true))
        #expect(eligible.homeRegion == "NC")
        #expect(eligible.termsAcceptedAt != nil)
        #expect(eligible.legalName == nil && eligible.address == nil)
        #expect(OnboardingStep.first(for: eligible) == .howItWorks)

        let done = try await api.completeOnboarding()
        #expect(done.isOnboarded)
        #expect(try await api.me().user.isOnboarded)
    }

    @Test func refusesBlockedStates() async throws {
        let api = MockAPIClient(start: .fresh)
        api.latency = .zero
        do {
            _ = try await api.saveEligibility(EligibilityUpdate(region: "WA", acceptTerms: true))
            Issue.record("Washington should be blocked")
        } catch let e as APIError {
            #expect(e.code == "REGION_BLOCKED")
        }
        do {
            _ = try await api.updateAddress(AddressUpdate(line1: "1 Pike St", line2: nil, city: "Seattle", region: "WA", postalCode: "98101"))
            Issue.record("Washington should be blocked")
        } catch let e as APIError {
            #expect(e.code == "REGION_BLOCKED")
        }
    }

    @Test func emailJudgesThePasswordAfterTheCode() async throws {
        let api = MockAPIClient(start: .signedOut)
        api.latency = .zero
        await #expect(throws: APIError.self) { try await api.startEmailAuth(email: "a@b.co", password: "short") }
        _ = try await api.startEmailAuth(email: "a@b.co", password: "long enough")
        _ = try await api.verifyEmailAuth(email: "a@b.co", code: "424242", password: "long enough")
        await api.logout()
        // Start answers the same; the wrong password shows up once the code is right.
        let wrong = try await api.startEmailAuth(email: "a@b.co", password: "wrong password")
        #expect(wrong.ok)
        await #expect(throws: APIError.server(status: 401, code: "WRONG_PASSWORD", message: "Wrong password. Try again.")) {
            try await api.verifyEmailAuth(email: "a@b.co", code: "424242", password: "wrong password")
        }
        _ = try await api.startEmailAuth(email: "A@b.co", password: "long enough")
        _ = try await api.verifyEmailAuth(email: "a@b.co", code: "424242", password: "long enough")
        #expect(api.isAuthenticated)
    }

    @Test func forgotPasswordSetsANewOneWithAnEightDigitCode() async throws {
        let api = MockAPIClient(start: .signedOut)
        api.latency = .zero
        _ = try await api.startEmailAuth(email: "a@b.co", password: "long enough")
        _ = try await api.verifyEmailAuth(email: "a@b.co", code: "424242", password: "long enough")
        await api.logout()
        // An unknown email gets the same answer, and no code.
        #expect(try await api.startPasswordReset(email: "nobody@b.co").devCode == nil)
        let started = try await api.startPasswordReset(email: "a@b.co")
        let code = try #require(started.devCode)
        #expect(code.count == 8)
        await #expect(throws: APIError.self) { try await api.finishPasswordReset(email: "a@b.co", code: code, newPassword: "short") }
        _ = try await api.finishPasswordReset(email: "a@b.co", code: code, newPassword: "a brand new password")
        #expect(api.isAuthenticated)
        await api.logout()
        _ = try await api.startEmailAuth(email: "a@b.co", password: "a brand new password")
        _ = try await api.verifyEmailAuth(email: "a@b.co", code: "424242", password: "a brand new password")
        #expect(api.isAuthenticated)
    }

    @Test func deletingAnAccountEndsTheSessionAndFreesTheEmail() async throws {
        let api = MockAPIClient(start: .signedOut)
        api.latency = .zero
        _ = try await api.startEmailAuth(email: "a@b.co", password: "long enough")
        _ = try await api.verifyEmailAuth(email: "a@b.co", code: "424242", password: "long enough")
        try await api.deleteAccount(expecting: try await api.deletionPreview())
        #expect(!api.isAuthenticated)
        await #expect(throws: APIError.unauthenticated) { try await api.me() }
        // The email signs up again as a new account, with any password.
        _ = try await api.startEmailAuth(email: "a@b.co", password: "another password")
        _ = try await api.verifyEmailAuth(email: "a@b.co", code: "424242", password: "another password")
        #expect(api.isAuthenticated)
    }

    @Test func deleteConfirmationSaysExactlyWhatIsGivenUp() {
        #expect(DeleteAccountCopy.message(balance: .zero, bottles: 0) == "Your account will be gone for good. This can't be undone.")
        #expect(DeleteAccountCopy.message(balance: Cents(7_500), bottles: 0).hasPrefix("You'll give up your $75.00 balance. "))
        #expect(DeleteAccountCopy.message(balance: .zero, bottles: 1).hasPrefix("You'll give up 1 bottle in your collection. "))
        #expect(DeleteAccountCopy.message(balance: .zero, bottles: 2, noun: Noun(one: "watch", many: "watches")).hasPrefix("You'll give up 2 watches in your collection. "))
        #expect(DeleteAccountCopy.message(balance: Cents(1_250), bottles: 3).hasPrefix("You'll give up your $12.50 balance and 3 bottles in your collection. "))
        #expect(DeleteAccountCopy.message(balance: .zero, bottles: 2, shipping: 1).hasPrefix("You'll give up 2 bottles in your collection (1 waiting to ship, canceled without a fee refund). "))
    }

    @Test func deleteConfirmationWaitsForWithdrawals() {
        let preview = DeletionPreview(
            balanceCents: Cents(1_500), withdrawableCents: Cents(1_500), items: 0, shippingItems: 0,
            pendingWithdrawals: [], withdrawalsEnabled: false
        )
        #expect(DeleteAccountCopy.blocker(preview) == nil)
        var small = DeletionPreview(
            balanceCents: Cents(999), withdrawableCents: Cents(999), items: 0, shippingItems: 0,
            pendingWithdrawals: [], withdrawalsEnabled: true
        )
        #expect(DeleteAccountCopy.blocker(small) == nil)
        #expect(DeleteAccountCopy.message(small, noun: Noun(one: "item", many: "items")).contains("$9.99 can't be withdrawn"))
        small.paymentsHold = true
        #expect(DeleteAccountCopy.blocker(small)?.contains("under review") == true)
        var on = DeletionPreview(
            balanceCents: Cents(1_500), withdrawableCents: Cents(1_500), items: 0, shippingItems: 0,
            pendingWithdrawals: [], withdrawalsEnabled: true
        )
        #expect(DeleteAccountCopy.blocker(on) == "Withdraw your $15.00 first, then delete your account.")
        on.ripFirstCents = Cents(1_500)
        #expect(DeleteAccountCopy.blocker(on)?.contains("support@ripwildcard.com") == true)
        let pending = DeletionPreview(
            balanceCents: Cents(1_500), withdrawableCents: Cents(1_500), items: 0, shippingItems: 0,
            pendingWithdrawals: [.init(id: "w", amountCents: Cents(1_000))], withdrawalsEnabled: true
        )
        #expect(DeleteAccountCopy.blocker(pending) == "Your $10.00 withdrawal is on its way. Delete your account once it arrives.")
    }

    @Test func deletingRefusesWhenTheBalanceChanged() async throws {
        let api = MockAPIClient(start: .signedOut)
        api.latency = .zero
        _ = try await api.startEmailAuth(email: "c@d.co", password: "long enough")
        _ = try await api.verifyEmailAuth(email: "c@d.co", code: "424242", password: "long enough")
        let shown = try await api.deletionPreview()
        let stale = DeletionPreview(
            balanceCents: shown.balanceCents + Cents(100), withdrawableCents: shown.withdrawableCents, items: shown.items,
            shippingItems: shown.shippingItems, pendingWithdrawals: shown.pendingWithdrawals, withdrawalsEnabled: shown.withdrawalsEnabled
        )
        await #expect(throws: APIError.server(status: 409, code: "BALANCE_CHANGED", message: "Your balance or collection just changed. Check it and try again.")) {
            try await api.deleteAccount(expecting: stale)
        }
        #expect(api.isAuthenticated)
    }

    @Test func existingDemoAccountsStartOnboarded() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        #expect(try await api.me().user.isOnboarded)
    }
}

@Suite struct ShelfLayoutTests {
    @Test func bottlesStandAsTallAsTheirSize() {
        // The category sends the scale (fragrance: from the size); the shelf keeps it in range.
        #expect(MockCatalog.bottleScale(ml: 8) < MockCatalog.bottleScale(ml: 50))
        #expect(MockCatalog.bottleScale(ml: 100) == MockCatalog.bottleScale(ml: 75))
        #expect(ShelfLayout.scale(0.5) == 0.5)
        #expect(ShelfLayout.scale(3) == ShelfLayout.maxScale)
        #expect(ShelfLayout.scale(nil) < 1)
    }

    @Test func aCollectionFillsShelvesOfFourInOrder() {
        #expect(ShelfLayout.shelves([Int]()).isEmpty)
        #expect(ShelfLayout.shelves(Array(0..<3)).map(\.count) == [3])
        #expect(ShelfLayout.shelves(Array(0..<4)).map(\.count) == [4])
        #expect(ShelfLayout.shelves(Array(0..<5)).map(\.count) == [4, 1])
        #expect(ShelfLayout.shelves(Array(0..<24)).map(\.count) == [4, 4, 4, 4, 4, 4])
        #expect(ShelfLayout.shelves(Array(0..<23)).flatMap { $0 } == Array(0..<23))
    }

    @Test func aNewBottleMovesNothingAlreadyOnAShelf() {
        // Bottle n always stands on shelf n / 4, in place n % 4, however many come after it.
        let few = ShelfLayout.shelves(Array(0..<6))
        let more = ShelfLayout.shelves(Array(0..<19))
        for (shelf, bottles) in few.enumerated() {
            #expect(Array(more[shelf].prefix(bottles.count)) == bottles)
        }
    }

    @Test func theWallAlwaysShowsShelves() {
        #expect(ShelfLayout.shelfCount(bottles: 0) == ShelfLayout.minimumShelves)
        #expect(ShelfLayout.shelfCount(bottles: 5) == ShelfLayout.minimumShelves)
        #expect(ShelfLayout.shelfCount(bottles: 12) == 3)
        #expect(ShelfLayout.shelfCount(bottles: 13) == 4)
        #expect(ShelfLayout.shelfCount(bottles: 24) == 6)
    }

    @Test func theShelvesScaleWithTheirWidth() {
        for width in [320.0, 402.0, 440.0] {
            let m = ShelfMetrics(width: width)
            #expect(m.base > m.bay && m.base < m.bay + m.topDepth)
            #expect(m.rowHeight == m.bay + m.topDepth + m.edge)
            var previousRight = CGFloat(0)
            for place in 0..<ShelfLayout.perShelf {
                // The largest size, the worst case, in every place.
                let scale = ShelfLayout.maxScale
                let c = m.center(place: place, scale: scale)
                let left = c.x - m.bottleWidth(scale: scale) / 2
                let right = c.x + m.bottleWidth(scale: scale) / 2
                // On the board, clear of its neighbour, and under the shelf above.
                #expect(left >= m.inset && right <= m.inset + m.shelfWidth)
                #expect(left >= previousRight)
                #expect(c.y - m.height(scale: scale) / 2 > 0)
                #expect(abs(c.y + m.height(scale: scale) / 2 - m.base) < 0.001)
                previousRight = right
            }
        }
    }
}

@Suite struct SessionResilienceTests {
    /// Every call fails the way it does with no connection; the saved session is still there.
    @MainActor final class OfflineAPI: APIClient {
        var isAuthenticated: Bool { true }
        private func offline<T>() throws -> T { throw APIError.network("offline") }
        func startEmailAuth(email: String, password: String) async throws -> AuthStartResponse { try offline() }
        func verifyEmailAuth(email: String, code: String, password: String?) async throws -> AuthVerifyResponse { try offline() }
        func startPasswordReset(email: String) async throws -> AuthStartResponse { try offline() }
        func finishPasswordReset(email: String, code: String, newPassword: String) async throws -> AuthVerifyResponse { try offline() }
        func signInWithApple(_ request: AppleAuthRequest) async throws -> AuthVerifyResponse { try offline() }
        func signInWithGoogle(idToken: String, rawNonce: String) async throws -> AuthVerifyResponse { try offline() }
        func logout() async {}
        func deleteAccount(expecting preview: DeletionPreview) async throws { throw APIError.network("offline") }
        func deletionPreview() async throws -> DeletionPreview { try offline() }
        func saveEligibility(_ update: EligibilityUpdate) async throws -> User { try offline() }
        func updateProfile(_ profile: ProfileUpdate) async throws -> User { try offline() }
        func updateAddress(_ address: AddressUpdate) async throws -> User { try offline() }
        func completeOnboarding() async throws -> User { try offline() }
        func acceptTerms() async throws -> User { try offline() }
        func setUsername(_ username: String) async throws -> User { try offline() }
        func setCollectionPublic(_ isPublic: Bool) async throws -> User { try offline() }
        func publicCollection(username: String) async throws -> PublicCollection { try offline() }
        func report(username: String, reason: ReportReason) async throws { throw APIError.network("offline") }
        func me() async throws -> MeResponse { try offline() }
        func categories() async throws -> [Rip.Category] { try offline() }
        func packs() async throws -> [PackSummary] { try offline() }
        func pack(id: String) async throws -> PackDetail { try offline() }
        func purchase(packId: String, expectedPrice: Cents?, idempotencyKey: String, volatility: Volatility) async throws -> PurchaseResponse { try offline() }
        func pulls(limit: Int) async throws -> [PullView] { try offline() }
        func pull(id: String) async throws -> PullView { try offline() }
        func sell(pullId: String, expectedOffer: Cents?, idempotencyKey: String) async throws -> SellResponse { try offline() }
        func keepInVault(pullId: String) async throws -> PullView { try offline() }
        func vault() async throws -> VaultResponse { try offline() }
        func wallet() async throws -> WalletResponse { try offline() }
        func deposit(amount: Cents, idempotencyKey: String) async throws -> DepositResponse { try offline() }
        func depositStatus(id: String) async throws -> DepositStatusResponse { try offline() }
        func applePayQuote(depositId: String) async throws -> ApplePayQuote { try offline() }
        func payWithApplePay(depositId: String, quoteId: String, confirmationToken: String) async throws -> ApplePayCharge { try offline() }
        func requestWithdrawal(amount: Cents, idempotencyKey: String) async throws -> WithdrawalResponse { try offline() }
        func withdrawalQuote(amount: Cents) async throws -> WithdrawalQuote? { try offline() }
        func startIdentityCheck() async throws -> IdentitySessionResponse { try offline() }
        func saveBank(routingNumber: String, accountNumber: String, accountType: String) async throws -> PayoutAccountInfo { try offline() }
        func payoutAccount() async throws -> PayoutAccountInfo? { try offline() }
        func payoutAccountLinkURL() async throws -> URL { try offline() }
        func shipQuote(pullId: String) async throws -> ShipQuote { try offline() }
        func ship(pullId: String, expectedFee: Cents?, idempotencyKey: String) async throws -> ShipResponse { try offline() }
        func shipments() async throws -> [Shipment] { try offline() }
        func setClientSeed(_ seed: String) async throws -> FairnessState { try offline() }
        func rotateSeed() async throws -> RotateResponse { try offline() }
    }

    @Test @MainActor func offlineLaunchKeepsTheSession() async {
        let model = AppModel(api: OfflineAPI())
        await model.bootstrap()
        #expect(model.phase == .unreachable) // not sent to sign-in
        model.sessionExpired()
        #expect(model.phase == .signedOut)
    }

    @Test func onlyARefusalStartsANewPurchase() {
        // A new idempotency key is safe only when the server refused; otherwise the purchase
        // may have gone through and a retry must get the same pull back, not buy another.
        #expect(APIError.server(status: 409, code: "PRICE_CHANGED", message: "").isDefiniteRefusal)
        #expect(APIError.server(status: 402, code: "INSUFFICIENT_FUNDS", message: "").isDefiniteRefusal)
        #expect(APIError.unauthenticated.isDefiniteRefusal)
        #expect(!APIError.server(status: 500, code: "INTERNAL", message: "").isDefiniteRefusal)
        #expect(!APIError.network("timed out").isDefiniteRefusal)
        #expect(!APIError.decoding("missing key").isDefiniteRefusal)
    }
}


// MARK: - Usernames and public collections

@Suite struct UsernameTests {
    @Test func formatMatchesTheServer() {
        #expect(Username.normalize("  @Scent_Hunter.92 ") == "scent_hunter.92")
        #expect(Username.formatProblem("scent_hunter.92") == nil)
        for bad in ["ab", String(repeating: "a", count: 21), "has space", ".dot", "dot.", "two..dots", "émile"] {
            #expect(Username.formatProblem(bad) != nil, "\(bad)")
        }
    }

    @Test func blocksReservedAndOffensiveButNotOrdinaryWords() {
        for bad in ["admin", "wild.card", "support_", "fuckboy", "sh1tlord", "sex", "c.u.m"] { #expect(Username.isBlocked(bad), "\(bad)") }
        for ok in ["grapefruit", "spicy_oud", "analyst", "essex.boy", "cucumber", "dickens_fan"] { #expect(!Username.isBlocked(ok), "\(ok)") }
    }
}

@MainActor
@Suite struct MockCollectorTests {
    @Test func usernameVisibilityAndReports() async throws {
        let api = MockAPIClient(start: .onboarded)
        api.latency = .zero
        await #expect(throws: APIError.server(status: 409, code: "INVALID_STATE", message: "Choose a username first.")) {
            try await api.setCollectionPublic(true)
        }
        await #expect(throws: APIError.server(status: 409, code: "USERNAME_TAKEN", message: "That username is taken.")) {
            try await api.setUsername("Scent.Hunter")
        }
        let named = try await api.setUsername("@Jordan.E")
        #expect(named.username == "jordan.e")
        #expect(try await api.setCollectionPublic(true).isCollectionPublic)

        let other = try await api.publicCollection(username: "scent.hunter")
        #expect(!other.items.isEmpty)
        #expect(other.totalValueCents == other.items.reduce(.zero) { $0 + $1.item.fmvCents })
        await #expect(throws: APIError.self) { try await api.publicCollection(username: "nobody") }

        try await api.report(username: "scent.hunter", reason: .offensiveUsername)
        #expect(api.reports.count == 1)
        await #expect(throws: APIError.self) { try await api.report(username: "jordan.e", reason: .spam) }
    }
}

/// Wildcard Brand Kit v1 (brand/wildcard-kit-v1/IMPLEMENTATION.md): the fonts are bundled and
/// register, and the values the web mirrors stay exact.
@Suite struct BrandKitTests {
    @Test func brandFontsRegister() throws {
        let face = try #require(UIFont(name: Brand.face, size: 17))
        #expect(face.familyName == "Inter Tight")
        #expect(Brand.fontsLoaded)
        // The helpers hand back the real face at the brand weights, not the system fallback.
        func weight(_ font: UIFont) -> Double? {
            (CTFontCopyVariation(font as CTFont) as? [NSNumber: NSNumber])?[NSNumber(value: 0x7767_6874)]?.doubleValue
        }
        #expect(Brand.displayFont(20).familyName == "Inter Tight")
        #expect(weight(Brand.displayFont(20)) == 700)
        #expect(Brand.stampFont(20).familyName == "Inter Tight")
        #expect(weight(Brand.stampFont(20)) == 800)
        // Dynamic Type scaling keeps the weight.
        let scaled = Brand.scaled(Brand.displayFont(20), style: .largeTitle, dynamicTypeSize: .xxxLarge)
        #expect(scaled.pointSize > 20)
        #expect(weight(scaled) == 700)
    }

    @Test func vaultFinishesShareTheKitBody() {
        for finish in [VaultFinish.steel, .bronze, .gold, .obsidian] {
            #expect(finish.frameA == 0x14201A && finish.frameB == 0x070C09)
            #expect(finish.faceA == 0x111A15 && finish.faceB == 0x050806)
        }
        #expect(VaultFinish.forPack(tier: "minis", price: nil).edge == 0x8FA89A)
        #expect(VaultFinish.forPack(tier: "starter", price: nil).edge == 0x5CE1E6)
        #expect(VaultFinish.forPack(tier: "core", price: nil).edge == 0xE9FF8A)
        #expect(VaultFinish.forPack(tier: "elite", price: nil).edge == 0x7CFFC4)
    }

    @Test func packTiersTakeKitColours() {
        #expect(PackTheme.forTier("minis").numeral == "2")
        #expect(PackTheme.forTier("starter").numeral == "J")
        #expect(PackTheme.forTier("unknown").numeral == "J")
        #expect(PackTheme.forTier("core").numeral == "K")
        #expect(PackTheme.forTier("elite").holo)
        #expect(!PackTheme.forTier("core").holo)
    }
}

@Suite struct VanityBoxTests {
    /// For Her is the same box in pearl: the same numerals, its own tier lights, rose gold on Ace,
    /// on the same black page as For Him (one look; web: art/packTheme.ts vanityTheme, lib/look.ts).
    @Test func forHerIsTheSameBoxInPearl() {
        for tier in ["minis", "starter", "core", "elite"] {
            let her = PackTheme.forTier(tier, palette: "rose")
            #expect(her.numeral == PackTheme.forTier(tier).numeral)
            #expect(her.vanity)
            #expect(!PackTheme.forTier(tier).vanity)
        }
        #expect(PackTheme.forTier("elite", palette: "rose").goldFoil)
        #expect(!PackTheme.forTier("core", palette: "rose").goldFoil)
        #expect(!PackTheme.forTier("elite", palette: "rose").holo)
        // One look: For Her no longer turns the app light.
        #expect(PackLook.scheme("rose") == .dark)
        #expect(PackLook.scheme(nil) == .dark)
    }
}
