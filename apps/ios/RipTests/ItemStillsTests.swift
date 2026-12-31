import Foundation
import Testing
import UIKit
@testable import Rip

/// A site with models on it, and a record of every picture asked for.
nonisolated private final class FakeSite: @unchecked Sendable {
    private let lock = NSLock()
    private var _list: String?
    private var _asked: [URL] = []
    /// Stills that don't come.
    let broken: Bool

    init(list: String?, broken: Bool = false) { _list = list; self.broken = broken }

    var list: String? {
        get { lock.withLock { _list } }
        set { lock.withLock { _list = newValue } }
    }
    var asked: [URL] { lock.withLock { _asked } }

    func picture(_ url: URL) -> UIImage? {
        lock.withLock { _asked.append(url) }
        return broken ? nil : UIImage()
    }
}

@MainActor
@Suite struct ItemStillsTests {
    private let site = URL(string: "https://site.test")!
    private let some = #"{"a-perfume-100":{"hash":"Ab12"},"lego-a-set":{"hash":"Cd34","box":true}}"#

    private func item(_ name: String?) -> ItemCard {
        ItemCard(id: "1", categoryId: "tech", title: "A Name Nobody Should See On A Tile", subtitle: "", badges: [], facts: [],
                 imageUrl: name.flatMap { URL(string: "https://shop.test/bottles/\($0).0123abcd.webp") }, fmvCents: Cents(100))
    }

    private func stills(_ fake: FakeSite, file: URL? = nil) -> ItemStills {
        ItemStills(site: site, file: file, fetch: { _ in fake.list.map { Data($0.utf8) } }, load: { fake.picture($0) })
    }

    @Test func anItemIsItsOwnModelsStill() async {
        let fake = FakeSite(list: some)
        let s = stills(fake)
        #expect(await s.picture(of: item("a-perfume-100")).url?.absoluteString == "https://site.test/assets/stills/a-perfume-100.Ab12.webp")
        #expect(await s.picture(of: item("a-perfume-100"), .small).url?.lastPathComponent == "a-perfume-100.Ab12.s.webp")
        #expect(await s.picture(of: item("lego-a-set"), .boxed).url?.lastPathComponent == "lego-a-set.Cd34.b.webp")
        #expect(await s.picture(of: item("a-perfume-100"), .boxed).url?.lastPathComponent == "a-perfume-100.Ab12.webp")
    }

    @Test func withoutAModelItIsTheGiftBox() async {
        let fake = FakeSite(list: some)
        let s = stills(fake)
        #expect(await s.picture(of: item("something-new")) == .gift)
        #expect(await s.picture(of: item(nil)) == .gift)
        #expect(s.ready(item(nil)) == .gift)
        #expect(fake.asked.isEmpty, "the shop's photo is never asked for")
    }

    @Test func whenNothingCanBeFetchedItIsTheGiftBox() async {
        #expect(await stills(FakeSite(list: nil)).picture(of: item("a-perfume-100")) == .gift)
        #expect(await stills(FakeSite(list: "<!doctype html>")).picture(of: item("a-perfume-100")) == .gift)
        let broken = FakeSite(list: some, broken: true)
        #expect(await stills(broken).picture(of: item("a-perfume-100")) == .gift)
        #expect(broken.asked.allSatisfy { $0.host() == "site.test" })
    }

    @Test func theGiftBoxShipsInTheApp() {
        #expect(UIImage(named: "GiftBox")?.size.width == 640)
    }

    /// The site's list grows; the app doesn't change.
    @Test func aModelAddedToTheSiteShowsWithNoNewBuild() async throws {
        let file = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: file) }
        let fake = FakeSite(list: some)
        #expect(await stills(fake, file: file).picture(of: item("something-new")).isGift)
        fake.list = #"{"something-new":{"hash":"Ef56"}}"#
        // The next launch starts from the list kept on the phone, and asks the site again.
        let next = stills(fake, file: file)
        #expect(next.has(item("a-perfume-100")))
        _ = await next.picture(of: item("something-new"))
        for _ in 0..<200 where !next.has(item("something-new")) { try await Task.sleep(for: .milliseconds(10)) }
        #expect(await next.picture(of: item("something-new")).url?.lastPathComponent == "something-new.Ef56.webp")
    }

    @Test func aPacksFrontIsItsBestItemWithAModel() async {
        let s = stills(FakeSite(list: some))
        #expect(await s.front(of: [ModelNamed("something-new"), ModelNamed("lego-a-set")])?.url?.lastPathComponent == "lego-a-set.Cd34.webp")
        #expect(await s.front(of: [ModelNamed("something-new")]) == nil)
    }

    @Test func onlyPlainNamesGoInAnAddress() throws {
        let list = try #require(StillList(Data(#"{"../cup":{"hash":"a"},"cup":{"hash":"../a"},"ok":{"hash":"a1"}}"#.utf8)))
        #expect(list.stills.keys.sorted() == ["ok"])
        #expect(StillList(Data("{}".utf8)) == nil)
    }
}

/// Reads the app's own source: an item has one way to the screen, and it can't be a name tile.
@Suite struct NoNameTilesTests {
    private func sources() throws -> [(name: String, text: String)] {
        let app = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "Rip")
        let files = FileManager.default.enumerator(at: app, includingPropertiesForKeys: nil)?.compactMap { $0 as? URL } ?? []
        let swift = try files.filter { $0.pathExtension == "swift" }.map { ($0.lastPathComponent, try String(contentsOf: $0, encoding: .utf8)) }
        try #require(swift.count > 50)
        return swift
    }

    private func code(_ text: String) -> String {
        text.split(separator: "\n").filter { !$0.trimmingCharacters(in: .whitespaces).hasPrefix("//") }.joined(separator: "\n")
    }

    @Test func nothingElseReadsTheShopsPhoto() throws {
        // Models.swift declares it; the mock server sends it; How it works makes one from a model's name.
        let allowed: Set = ["ItemStills.swift", "Models.swift", "MockCatalog.swift", "MockAPIClient.swift", "HowItWorksView.swift"]
        for (name, text) in try sources() where !allowed.contains(name) {
            #expect(!code(text).contains("imageUrl"), "\(name): show an item with ItemVisual or ItemStills")
            #expect(!code(text).contains("AsyncImage"), "\(name): show an item with ItemVisual or ItemStills")
        }
        let loaders = try sources().filter { code($0.text).contains("ImagePipeline.shared.image(") }.map(\.name)
        #expect(loaders == ["ItemStills.swift"])
    }

    @Test func anItemIsNeverAWordOrASymbol() throws {
        let all = Dictionary(try sources().map { ($0.name, code($0.text)) }, uniquingKeysWith: { a, _ in a })
        for name in ["ItemVisual.swift", "BottleThumb.swift", "ItemStills.swift"] {
            let text = try #require(all[name])
            for tile in ["Text(", "Label(", "systemName:", "systemImage:"] { #expect(!text.contains(tile), "\(name): \(tile)") }
        }
        let share = try #require(all["SharePull.swift"]?.components(separatedBy: "struct SharePullCard").last)
        #expect(!share.contains("systemName:"))
        let parcel = try #require(all["ShippingGate.swift"]?.components(separatedBy: "struct ShipmentThumb").last)
        #expect(!parcel.contains("systemName:") && !parcel.contains("Text("))
    }

    @Test func theWantListIsCalledFavorites() throws {
        for (name, text) in try sources() {
            #expect(code(text).range(of: #"\bwant ?list\b|\bwish ?list\b|"Wants?""#, options: [.regularExpression, .caseInsensitive]) == nil, "\(name): say Favorites")
        }
    }
}
