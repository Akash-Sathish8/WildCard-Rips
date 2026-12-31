import Foundation
import Network
import SwiftUI
import Testing
import UIKit
@testable import Rip

/// A site with models on it, and a record of every request.
nonisolated private final class FakeSite: @unchecked Sendable {
    private let lock = NSLock()
    private var _list: String?
    private var _broken: Bool
    private var _asked: [URL] = []
    private var _listAsks = 0
    private var _held = false

    init(list: String?, broken: Bool = false) { _list = list; _broken = broken }

    var list: String? {
        get { lock.withLock { _list } }
        set { lock.withLock { _list = newValue } }
    }
    /// Stills that don't come.
    var broken: Bool {
        get { lock.withLock { _broken } }
        set { lock.withLock { _broken = newValue } }
    }
    /// Stills on their way: they come once this is false again.
    var held: Bool {
        get { lock.withLock { _held } }
        set { lock.withLock { _held = newValue } }
    }
    var asked: [URL] { lock.withLock { _asked } }
    var listAsks: Int { lock.withLock { _listAsks } }

    func getList() -> Data? {
        lock.withLock { _listAsks += 1 }
        return list.map { Data($0.utf8) }
    }

    func picture(_ url: URL) async -> UIImage? {
        lock.withLock { _asked.append(url) }
        while held { try? await Task.sleep(for: .milliseconds(5)) }
        return broken ? nil : UIImage()
    }
}

/// Waits for something another task does.
@MainActor
private func until(_ what: () -> Bool) async {
    for _ in 0..<400 where !what() { try? await Task.sleep(for: .milliseconds(5)) }
}

@MainActor private let site = URL(string: "https://site.test")!
@MainActor private let some = #"{"a-perfume-100":{"hash":"Ab12"},"lego-a-set":{"hash":"Cd34","box":true}}"#

@MainActor
private func item(_ name: String?) -> ItemCard {
    ItemCard(id: name ?? "1", categoryId: "tech", title: "A Name Nobody Should See On A Tile", subtitle: "", badges: [], facts: [],
             imageUrl: name.flatMap { URL(string: "https://shop.test/bottles/\($0).0123abcd.webp") }, fmvCents: Cents(100))
}

@MainActor
private func stills(_ fake: FakeSite, file: URL? = nil, retries: [Duration] = ItemStills.retries, center: NotificationCenter = NotificationCenter(), now: @escaping () -> Date = { .now }) -> ItemStills {
    ItemStills(site: site, file: file, fetch: { _ in fake.getList() }, load: { await fake.picture($0) }, retries: retries, center: center, now: now)
}

@MainActor
@Suite struct ItemStillsTests {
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
        await until { FileManager.default.fileExists(atPath: file.path()) }
        fake.list = #"{"something-new":{"hash":"Ef56"}}"#
        // The next launch starts from the list kept on the phone, and asks the site again.
        let next = stills(fake, file: file)
        await until { next.list != nil }
        #expect(next.has(item("a-perfume-100")))
        _ = await next.picture(of: item("something-new"))
        for _ in 0..<200 where !next.has(item("something-new")) { try await Task.sleep(for: .milliseconds(10)) }
        #expect(await next.picture(of: item("something-new")).url?.lastPathComponent == "something-new.Ef56.webp")
    }

    @Test func aPacksFrontIsItsBestItemWithAModel() async {
        let s = stills(FakeSite(list: some))
        #expect(await s.front(of: [ModelNamed("something-new"), ModelNamed("lego-a-set")]) == ModelNamed("lego-a-set"))
        #expect(await s.front(of: [ModelNamed("something-new")]) == nil)
    }

    @Test func onlyPlainNamesGoInAnAddress() throws {
        let list = try #require(StillList(Data(#"{"../cup":{"hash":"a"},"cup":{"hash":"../a"},"ok":{"hash":"a1"}}"#.utf8)))
        #expect(list.stills.keys.sorted() == ["ok"])
        #expect(StillList(Data("{}".utf8)) == nil)
    }

    // MARK: When the site doesn't answer

    @Test func aFailedListIsNotAskedForAgainAtOnce() async {
        var time = Date(timeIntervalSince1970: 0)
        let fake = FakeSite(list: nil)
        let s = stills(fake) { time }
        for _ in 0..<5 { #expect(await s.picture(of: item("a-perfume-100")).isGift) }
        #expect(fake.listAsks == 1)
        time += 31
        for _ in 0..<5 { _ = await s.picture(of: item("a-perfume-100")) }
        #expect(fake.listAsks == 2)
        time += 31 // the second wait is a minute
        _ = await s.picture(of: item("a-perfume-100"))
        #expect(fake.listAsks == 2)
        #expect((1...7).map(ItemStills.backoff) == [30, 60, 120, 240, 300, 300, 300])
    }

    @Test func aStaleListIsUsedWhileTheSiteIsLeftAlone() async {
        var time = Date(timeIntervalSince1970: 0)
        let fake = FakeSite(list: some)
        let s = stills(fake) { time }
        _ = await s.picture(of: item("a-perfume-100"))
        fake.list = nil
        time += 7200
        for _ in 0..<5 {
            #expect(await !s.picture(of: item("a-perfume-100")).isGift)
            try? await Task.sleep(for: .milliseconds(20))
        }
        #expect(fake.listAsks == 2)
    }

    @Test func aConnectionThatComesBackAsksAtOnce() async {
        let fake = FakeSite(list: nil)
        let s = stills(fake)
        let connection = Connectivity(stills: s)
        connection.update(true)
        _ = await s.picture(of: item("a-perfume-100"))
        fake.list = some
        connection.update(false)
        await until { s.list != nil }
        #expect(await !s.picture(of: item("a-perfume-100")).isGift)
    }

    // MARK: Deploys

    @Test func aPacksNewFrontIsLookedFor() async {
        var time = Date(timeIntervalSince1970: 0)
        let fake = FakeSite(list: some)
        let s = stills(fake) { time }
        #expect(await s.front(of: [ModelNamed("lego-a-set")]) == ModelNamed("lego-a-set"))
        fake.list = #"{"something-new":{"hash":"Ef56"}}"#
        time += 301
        _ = await s.front(of: [ModelNamed("something-new")])
        await until { s.has(ModelNamed("something-new")) }
        #expect(await s.front(of: [ModelNamed("something-new")]) == ModelNamed("something-new"))
    }

    /// The real session against a real server whose list may be kept for an hour, as the site's may.
    @Test func theListIsCheckedWithTheServerEvenWhenYoung() async throws {
        let server = try await TinyServer()
        defer { server.stop() }
        server.body = Data("one".utf8)
        #expect(await ImagePipeline.fetch(server.url("list"), revalidate: true) == Data("one".utf8))
        server.body = Data("two".utf8)
        #expect(await ImagePipeline.fetch(server.url("list"), revalidate: true) == Data("two".utf8))
        #expect(await ItemStills(site: server.url(""), file: nil).picture(of: item("a-perfume-100")).isGift)
        server.body = Data(some.utf8)
        let s = ItemStills(site: server.url(""), file: nil)
        _ = await s.picture(of: item("a-perfume-100"))
        #expect(s.has(item("a-perfume-100")), "the list was read from the cache, not the server")
    }

    // MARK: Nobody waiting

    @Test func nothingIsLoadedForACallerThatIsGone() async {
        let fake = FakeSite(list: some)
        let s = stills(fake)
        let gone = Task { await s.picture(of: item("a-perfume-100")) }
        gone.cancel()
        _ = await gone.value
        #expect(fake.asked.isEmpty)
    }

    @Test func aRotationThatIsGoneGivesNothing() async {
        let fake = FakeSite(list: some)
        let s = stills(fake)
        fake.held = true
        var shown: [ModelNamed] = []
        let gone = Task { await s.follow([ModelNamed("a-perfume-100"), ModelNamed("lego-a-set")]) { item, _ in shown.append(item) } }
        await until { fake.asked.count == 2 }
        gone.cancel()
        fake.held = false
        await gone.value
        #expect(shown.isEmpty)
    }

    @Test func noListIsAskedForByACallerThatIsGone() async {
        let fake = FakeSite(list: some)
        let s = stills(fake)
        let gone = [Task { _ = await s.picture(of: item("a-perfume-100")) }, Task { _ = await s.front(of: [ModelNamed("a-perfume-100")]) }]
        for task in gone { task.cancel() }
        for task in gone { await task.value }
        try? await Task.sleep(for: .milliseconds(50))
        #expect(fake.listAsks == 0)
    }

    @Test func aSharedLoadGoesOnForTheOtherCaller() async throws {
        let server = try await TinyServer()
        defer { server.stop() }
        server.body = try #require(ItemPicture.gift.image.pngData())
        server.delay = 0.3
        let url = server.url("shared.webp")
        let gone = Task { await ImagePipeline.shared.image(for: url) }
        let other = Task { await ImagePipeline.shared.image(for: url) }
        await until { server.requests == 1 }
        gone.cancel()
        #expect(await other.value != nil)
        #expect(server.requests == 1)
    }

    // MARK: Ahead of the reveal

    @Test func theWonItemsStillIsAskedForWithTheResult() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        let pack = try #require(try await api.packs().first)
        // Every model there is, by the names the mock sends.
        let names = try await api.pack(id: pack.id).odds.compactMap(\.item.modelId)
        let list = "{" + names.map { "\"\($0)\":{\"hash\":\"a1\",\"box\":true}" }.joined(separator: ",") + "}"
        let fake = FakeSite(list: list)
        let model = RipModel(pack: pack, api: api, stills: stills(fake), onBalance: { _ in }, onHoldingsChanged: {})
        await model.buy()?.value
        let won = try #require(model.pull?.item.modelId)
        await until { !fake.asked.isEmpty }
        #expect(fake.asked.map(\.lastPathComponent) == ["\(won).a1.b.webp"])
    }

    // MARK: On the phone

    @Test func theKeptListIsReadAndWrittenOffTheMainThread() async throws {
        let file = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: file) }
        let onMain = OnMain()
        let fake = FakeSite(list: some)
        let first = ItemStills(site: site, file: file, fetch: { _ in fake.getList() }, load: { await fake.picture($0) },
                               write: { onMain.note(); try? $0.write(to: $1) })
        _ = await first.picture(of: item("a-perfume-100"))
        await until { !onMain.seen.isEmpty }
        #expect(onMain.seen == [false])
        // The site is gone. The launch doesn't wait for the file, but a picture does: no gift flash.
        let next = stills(FakeSite(list: nil), file: file)
        #expect(next.list == nil)
        #expect(await !next.picture(of: item("a-perfume-100")).isGift)
    }

    /// A request stuck from before a reconnection answers last, with the older list.
    @Test func anOvertakenListIsNotKept() async {
        let first = Gate(), kept = Kept()
        let old = Data(some.utf8), new = Data(#"{"something-new":{"hash":"Ef56"}}"#.utf8)
        let s = ItemStills(site: site, file: URL.temporaryDirectory.appending(path: "\(UUID().uuidString).json"),
                           fetch: { _ in await first.pass() ? old : new }, load: { _ in nil }, write: { data, _ in kept.add(data) }, center: NotificationCenter())
        let caller = Task { await s.picture(of: item("something-new")) }
        await until { first.waiting }
        s.reconnected()
        await until { !kept.all.isEmpty }
        first.open()
        try? await Task.sleep(for: .milliseconds(100))
        #expect(kept.all == [new])
        #expect(s.has(item("something-new")))
        _ = await caller.value
    }

    @Test func stillsInMemoryAreBoundedByTheirSize() {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        func image() -> UIImage { UIGraphicsImageRenderer(size: CGSize(width: 512, height: 512), format: format).image { $0.fill(CGRect(x: 0, y: 0, width: 512, height: 512)) } }
        let one = StillCache.cost(image())
        #expect(one >= 512 * 512, "bytes, not a count")
        let cache = StillCache(bytes: one * 3)
        let urls = (0..<10).map { URL(string: "https://site.test/\($0)")! }
        for url in urls { cache[url] = image() }
        #expect((1...3).contains(urls.filter { cache[$0] != nil }.count))
    }

    // MARK: AR and the share card

    @Test func inARAnItemWithoutAStillIsTheGiftBox() async {
        let s = stills(FakeSite(list: some, broken: true))
        let pictures = await ARBottle.pictures(of: [item("a-perfume-100"), item("something-new"), item(nil)], stills: s)
        #expect(pictures.count == 3)
        #expect(ARBottle.nodes(pictures).count == 3)
    }

    @Test func aGiftOnTheShareCardGivesWayToTheStill() async throws {
        let api = MockAPIClient(signedIn: true)
        api.latency = .zero
        let packs = try await api.packs()
        let pull = try await api.purchase(packId: packs[0].id, expectedPrice: nil, idempotencyKey: "share-1-12345678").pull
        let other = try await api.purchase(packId: packs[0].id, expectedPrice: nil, idempotencyKey: "share-2-12345678").pull
        let fake = FakeSite(list: "{\"\(try #require(pull.item.modelId))\":{\"hash\":\"a1\"}}", broken: true)
        let s = stills(fake, retries: [.milliseconds(20)])
        let maker = ShareCardMaker()
        let making = Task { await maker.make(pull, link: Links.app, stills: s) }
        await until { maker.card(for: pull) != nil }
        #expect(maker.card(for: pull)?.isGift == true)
        fake.broken = false
        await until { maker.card(for: pull)?.isGift == false }
        #expect(maker.card(for: pull)?.isGift == false)
        making.cancel()
        await making.value
        #expect(maker.card(for: other) == nil, "another pull's card")
    }
}

/// What StillView puts on screen, in a real window.
@MainActor
@Suite(.serialized) struct StillViewTests {
    private final class Screen {
        var seen: [ItemPicture?] = []
        private let window: UIWindow
        private let host: UIHostingController<AnyView>
        private let stills: ItemStills

        init(_ stills: ItemStills) throws {
            self.stills = stills
            window = UIWindow(windowScene: try #require(UIApplication.shared.connectedScenes.first as? UIWindowScene))
            host = UIHostingController(rootView: AnyView(EmptyView()))
            window.rootViewController = host
            window.isHidden = false
        }

        func show(_ item: ItemCard, _ size: StillList.Size = .large, patience: Duration = .milliseconds(400)) {
            host.rootView = AnyView(StillView(item: item, size: size, stills: stills, patience: patience) { picture in
                let _ = self.seen.append(picture)
                Color.clear
            })
            host.view.layoutIfNeeded()
        }

        func clear() { host.rootView = AnyView(EmptyView()) }

        var now: ItemPicture? { seen.last ?? nil }
        func close() { window.isHidden = true }
    }

    @Test func aSlowStillIsTheGiftBoxAndThenItself() async throws {
        let fake = FakeSite(list: some)
        fake.held = true
        let screen = try Screen(stills(fake))
        defer { screen.close() }
        let start = ContinuousClock.now
        screen.show(item("a-perfume-100"))
        #expect(screen.now == nil)
        await until { screen.now != nil }
        #expect(screen.now == .gift)
        #expect((.milliseconds(350)...Duration.seconds(1.5)).contains(ContinuousClock.now - start))
        fake.held = false
        await until { screen.now?.isGift == false }
        #expect(screen.now?.url?.lastPathComponent == "a-perfume-100.Ab12.webp")
    }

    @Test func aQuickStillHasNoGiftFlash() async throws {
        let screen = try Screen(stills(FakeSite(list: some)))
        defer { screen.close() }
        screen.show(item("a-perfume-100"))
        await until { screen.now != nil }
        try await Task.sleep(for: .milliseconds(600))
        #expect(!screen.seen.contains(.gift))
        #expect(screen.now?.isGift == false)
    }

    @Test func aReusedViewNeverShowsTheLastItem() async throws {
        let fake = FakeSite(list: some)
        let screen = try Screen(stills(fake))
        defer { screen.close() }
        screen.show(item("a-perfume-100"), patience: .seconds(60))
        await until { screen.now != nil }
        #expect(screen.now?.isGift == false)
        fake.held = true
        for (next, size) in [("lego-a-set", StillList.Size.large), ("lego-a-set", .boxed)] {
            screen.seen = []
            screen.show(item(next), size, patience: .seconds(60))
            await until { fake.asked.last?.lastPathComponent.contains(size == .boxed ? ".b." : "lego") == true }
            #expect(!screen.seen.isEmpty && screen.seen.allSatisfy { $0 == nil }, "\(size): the last picture stayed")
        }
        fake.held = false
        await until { screen.now != nil }
        #expect(screen.now?.url?.lastPathComponent == "lego-a-set.Cd34.b.webp")
    }

    // MARK: A still that failed

    /// The reviewer's case: a tile's still fails, the site comes back, and Share fetches the same one.
    @Test func aStillThatArrivesAnywhereIsSeenByTheViewsWaitingForIt() async throws {
        let fake = FakeSite(list: some, broken: true)
        let s = stills(fake)
        let tile = try Screen(s), other = try Screen(s)
        defer { tile.close(); other.close() }
        tile.show(item("a-perfume-100"))
        other.show(item("lego-a-set"))
        await until { tile.now == .gift && other.now == .gift && fake.asked.count == 2 }
        try await Task.sleep(for: .milliseconds(500)) // past the patience
        fake.broken = false
        let drawn = other.seen.count
        _ = await s.picture(of: item("a-perfume-100"))
        await until { tile.now?.isGift == false }
        #expect(tile.now?.url?.lastPathComponent == "a-perfume-100.Ab12.webp")
        #expect(fake.asked.count == 3, "the tile didn't fetch it again")
        #expect(other.seen.count == drawn, "another item's tile was drawn again")
    }

    @Test func aFailedStillOnScreenIsTriedAgainByItself() async throws {
        #expect(ItemStills.retries == [.seconds(5), .seconds(15), .seconds(60), .seconds(300)])
        let fake = FakeSite(list: some, broken: true)
        let s = stills(fake, retries: [.milliseconds(50), .milliseconds(100)])
        let one = try Screen(s), two = try Screen(s)
        defer { one.close(); two.close() }
        one.show(item("a-perfume-100"))
        two.show(item("a-perfume-100"))
        let start = ContinuousClock.now
        await until { fake.asked.count >= 6 }
        // Two first loads, then one shared try after 50, 150, 250 and 350 ms: not one for each view.
        #expect(ContinuousClock.now - start >= .milliseconds(330))
        fake.broken = false
        await until { one.now?.isGift == false && two.now?.isGift == false }
        #expect(one.now?.isGift == false && two.now?.isGift == false)
    }

    @Test func tryingAgainStopsWhenTheViewGoesAway() async throws {
        let fake = FakeSite(list: some, broken: true)
        let screen = try Screen(stills(fake, retries: [.milliseconds(30)]))
        screen.show(item("a-perfume-100"))
        await until { fake.asked.count >= 3 }
        #expect(fake.asked.count >= 3)
        screen.clear()
        try await Task.sleep(for: .milliseconds(100))
        let asked = fake.asked.count
        try await Task.sleep(for: .milliseconds(300))
        #expect(fake.asked.count == asked)
        screen.close()
    }

    @Test func aFailedStillIsTriedAtOnceOnReconnectionAndOnReturn() async throws {
        for back in ["connection", "foreground"] {
            let fake = FakeSite(list: some, broken: true)
            let center = NotificationCenter()
            let s = stills(fake, retries: [.seconds(600)], center: center)
            let connection = Connectivity(stills: s)
            let screen = try Screen(s)
            defer { screen.close() }
            screen.show(item("a-perfume-100"))
            await until { screen.now == .gift }
            try await Task.sleep(for: .milliseconds(500))
            fake.broken = false
            if back == "connection" {
                connection.update(true)
                connection.update(false)
            } else {
                center.post(name: UIApplication.willEnterForegroundNotification, object: nil)
            }
            await until { screen.now?.isGift == false }
            #expect(screen.now?.isGift == false, "\(back)")
        }
    }

    /// The list itself didn't come: a view on screen asks for it again, with nobody else needing a picture.
    @Test func aFailedListIsAskedForAgainWhileSomethingIsOnScreen() async throws {
        var ahead: TimeInterval = 0
        let fake = FakeSite(list: nil)
        let screen = try Screen(stills(fake) { .now + ahead })
        defer { screen.close() }
        screen.show(item("a-perfume-100"))
        await until { screen.now == .gift && fake.listAsks == 1 }
        fake.list = some
        ahead = 31
        for _ in 0..<8 where screen.now?.isGift != false { await until { screen.now?.isGift == false } }
        #expect(screen.now?.isGift == false)
    }

    /// The packs' boxes load by the still's address, not only the model's name: a deploy changes one, not the other.
    @Test func packBoxesReloadForANewStill() throws {
        let file = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appending(path: "Rip/Features/Rip/Art/PackArt.swift")
        let text = try String(contentsOf: file, encoding: .utf8)
        #expect(text.contains("FrontKey(best: best, still: shown.first.flatMap { ItemStills.shared.url($0) })"))
        #expect(text.contains(".task(id: items.map { ItemStills.shared.url($0) })"))
    }
}

nonisolated private final class OnMain: @unchecked Sendable {
    private let lock = NSLock()
    private var _seen: [Bool] = []
    var seen: [Bool] { lock.withLock { _seen } }
    func note() { let main = pthread_main_np() != 0; lock.withLock { _seen.append(main) } }
}

nonisolated private final class Kept: @unchecked Sendable {
    private let lock = NSLock()
    private var _all: [Data] = []
    var all: [Data] { lock.withLock { _all } }
    func add(_ data: Data) { lock.withLock { _all.append(data) } }
}

/// Holds the first one through until it is opened, deaf to cancellation; the rest go straight past.
nonisolated private final class Gate: @unchecked Sendable {
    private let lock = NSLock()
    private var passed = 0
    private var isOpen = false
    var waiting: Bool { lock.withLock { passed > 0 } }
    func open() { lock.withLock { isOpen = true } }
    /// True for the first.
    func pass() async -> Bool {
        let first = lock.withLock { passed += 1; return passed == 1 }
        while first, !lock.withLock({ isOpen }) { await Task.detached { try? await Task.sleep(for: .milliseconds(5)) }.value }
        return first
    }
}

/// A web server on this machine that answers everything with `body`, good for an hour.
nonisolated private final class TinyServer: @unchecked Sendable {
    private let lock = NSLock()
    private var _body = Data()
    private var _delay = 0.0
    private var _requests = 0
    private let listener: NWListener
    private let queue = DispatchQueue(label: "tiny-server")

    var body: Data { get { lock.withLock { _body } } set { lock.withLock { _body = newValue } } }
    var delay: Double { get { lock.withLock { _delay } } set { lock.withLock { _delay = newValue } } }
    var requests: Int { lock.withLock { _requests } }

    init() async throws {
        let parameters = NWParameters.tcp
        parameters.requiredInterfaceType = .loopback
        listener = try NWListener(using: parameters, on: .any)
        listener.newConnectionHandler = { [self] in answer($0) }
        listener.start(queue: queue)
        for _ in 0..<400 where (listener.port?.rawValue ?? 0) == 0 { try await Task.sleep(for: .milliseconds(5)) }
    }

    func url(_ path: String) -> URL { URL(string: "http://127.0.0.1:\(listener.port!.rawValue)/\(path)")! }
    func stop() { listener.cancel() }

    private func answer(_ connection: NWConnection) {
        connection.start(queue: queue)
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [self] _, _, _, _ in
            lock.withLock { _requests += 1 }
            queue.asyncAfter(deadline: .now() + delay) { [self] in
                let body = body
                let head = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: public, max-age=3600\r\nETag: \"\(body.hashValue)\"\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
                connection.send(content: Data(head.utf8) + body, isComplete: true, completion: .contentProcessed { _ in connection.cancel() })
            }
        }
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
