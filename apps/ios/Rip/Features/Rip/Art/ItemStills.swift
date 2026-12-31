import Combine
import SwiftUI
import UIKit

/// The one way from an item to what is seen of it: the still of its own 3D model, else the gift box.
/// Never the shop's photo, a tile with a name on it, or a symbol: nothing else in the app reads
/// `imageUrl` (RipTests/ItemStillsTests), which is used here only as the item's name, `…/<id>.<hash>.webp`.
/// Same rules as the web's art/items3d.ts.
///
/// Which models there are comes from the site (`/three-items/_stills.json`, written by every web
/// deploy), not from the app: a new model shows up with no new build.
nonisolated protocol Pictured {
    var imageUrl: URL? { get }
}

extension ItemCard: Pictured {}
extension ShipmentItem: Pictured {}

extension Pictured {
    /// The name of the item's 3D model, if it has one.
    nonisolated var modelId: String? {
        guard let id = imageUrl?.lastPathComponent.split(separator: ".").first.map(String.init), StillList.isName(id) else { return nil }
        return id
    }
}

/// An item the app makes up from a model (How it works).
nonisolated struct ModelNamed: Pictured, Hashable {
    let imageUrl: URL?
    init(_ id: String) { imageUrl = URL(string: "\(id).webp") }
}

/// Every model with a still, as the site lists them: `{ "<id>": { "hash": "Ab12cd", "box": true } }`.
nonisolated struct StillList: Equatable, Sendable {
    struct Still: Codable, Equatable, Sendable {
        let hash: String
        /// Comes in a box of its own (LEGO).
        var box: Bool? = nil
    }

    enum Size: Hashable, Sendable {
        case large
        /// For tiles in lists.
        case small
        /// As it comes out of a rip: a LEGO set in its shut box; everything else looks the same.
        case boxed
    }

    let stills: [String: Still]

    /// Nil when it isn't the list (an error page, a cut-off download) or it is empty.
    init?(_ data: Data) {
        guard let all = try? JSONDecoder().decode([String: Still].self, from: data) else { return nil }
        stills = all.filter { Self.isName($0.key) && Self.isName($0.value.hash) }
        if stills.isEmpty { return nil }
    }

    /// Letters, digits, - and _: safe in an address.
    static func isName(_ s: String) -> Bool {
        !s.isEmpty && s.utf8.allSatisfy { c in
            (48...57).contains(c) || (65...90).contains(c) || (97...122).contains(c) || c == 45 || c == 95
        }
    }

    func url(_ id: String, _ size: Size, site: URL) -> URL? {
        guard let still = stills[id] else { return nil }
        let end = switch size {
        case .large: ""
        case .small: ".s"
        case .boxed: still.box == true ? ".b" : ""
        }
        return site.appending(path: "assets/stills/\(id).\(still.hash)\(end).webp")
    }
}

/// What is shown of an item. There is always a picture.
struct ItemPicture: Equatable {
    let image: UIImage
    /// Where the model's still came from; nil for the gift box.
    let url: URL?
    var isGift: Bool { url == nil }
    /// The same for the large and the small still: one takes the other's place unseen.
    var look: String? { url?.lastPathComponent.replacing(".s.webp", with: ".webp") }

    /// The gift box ships in the app, so it is there with no connection. It is the still of the
    /// `wildcard-gift` model (apps/web/three-items-gift).
    static let gift = ItemPicture(image: UIImage(named: "GiftBox")!, url: nil)
}

@Observable @MainActor
final class ItemStills {
    static let shared = ItemStills()

    /// Nil until the copy kept on the phone is read, or the site has been reached once.
    private(set) var list: StillList?

    @ObservationIgnored private let site: URL
    @ObservationIgnored private let file: URL?
    @ObservationIgnored private let fetch: @Sendable (URL) async -> Data?
    @ObservationIgnored private let load: @Sendable (URL) async -> UIImage?
    @ObservationIgnored private let cached: (URL) -> UIImage?
    @ObservationIgnored private let write: @Sendable (Data, URL) -> Void
    @ObservationIgnored private let now: () -> Date
    /// The phone's copy being read; whoever wants a picture waits for it.
    @ObservationIgnored private var reading: Task<Void, Never>?
    @ObservationIgnored private var asking: Task<Void, Never>?
    /// Which request is the current one: an older one, overtaken by a reconnection, changes nothing.
    @ObservationIgnored private var turn = 0
    @ObservationIgnored private var checkedAt = Date.distantPast
    @ObservationIgnored private var failures = 0
    /// The last answer wasn't the list. False while the first one is awaited.
    @ObservationIgnored private var listFailed = false
    @ObservationIgnored private var retryAt = Date.distantPast
    /// The list being kept on the phone: one write after the other, so the newest is the one left.
    @ObservationIgnored private var keeping: Task<Void, Never>?
    /// The stills being loaded or waiting their turn, by address, and the turns in order.
    @ObservationIgnored private var loads: [URL: Loading] = [:]
    @ObservationIgnored private var queue: [URL] = []
    @ObservationIgnored private var running = 0
    /// The stills whose last load failed, by address, whether or not anything on screen wants them.
    @ObservationIgnored private var missing: [URL: Missing] = [:]
    /// The models a gift box stood in for, until a still of theirs comes.
    @ObservationIgnored private var stoodIn: Set<String> = []
    @ObservationIgnored private let retries: [Duration]
    @ObservationIgnored private var returning: AnyCancellable?

    private typealias Caller = CheckedContinuation<UIImage?, Never>

    private final class Loading {
        var waiting: [UUID: Caller] = [:]
        var started = false
    }

    /// One still that didn't come: when it may be tried again, everyone showing something else for
    /// it, and the one task that tries while there is anyone.
    private final class Missing {
        var failures = 0
        var due = ContinuousClock.now
        var waiting: [UUID: Caller] = [:]
        /// Those of them somebody is waiting for.
        var urgent: Set<UUID> = []
        var retry: Task<Void, Never>?
    }

    /// How many tiles' stills are on their way at once, however many are wanted. One somebody is
    /// waiting for (an opened item, the reveal, Share) doesn't queue with them.
    nonisolated static let atOnce = 6

    /// How long a missing still is left alone each time, also by a view that comes back; the last one repeats.
    nonisolated static let retries: [Duration] = [.seconds(5), .seconds(15), .seconds(60), .seconds(300)]

    /// How old the list gets before the site is asked again, and before an item that isn't in it
    /// (or whose still is gone) asks early: a deploy replaces both.
    private static let fresh: TimeInterval = 3600
    private static let early: TimeInterval = 300

    /// How long the site is left alone after it didn't answer: 30 s, 1 min, 2 min, 4 min, then 5.
    nonisolated static func backoff(failures: Int) -> TimeInterval { min(300, 30 * pow(2, Double(max(failures, 1) - 1))) }

    private convenience init() {
        // DEMO_STILLS_SITE: another list and stills, or none (Debug only).
        if let demo = Demo.value("DEMO_STILLS_SITE").flatMap(URL.init(string:)) {
            self.init(site: demo, file: nil)
        } else {
            self.init(site: Links.site, file: URL.cachesDirectory.appending(path: "stills.json"))
        }
    }

    init(site: URL, file: URL?,
         fetch: @escaping @Sendable (URL) async -> Data? = { await ImagePipeline.fetch($0, revalidate: true) },
         load: @escaping @Sendable (URL) async -> UIImage? = { await ImagePipeline.shared.image(for: $0) },
         cached: @escaping (URL) -> UIImage? = { ImagePipeline.shared.cached($0) },
         write: @escaping @Sendable (Data, URL) -> Void = { try? $0.write(to: $1, options: .atomic) },
         retries: [Duration] = ItemStills.retries,
         center: NotificationCenter = .default,
         now: @escaping () -> Date = { .now }) {
        self.site = site
        self.file = file
        self.fetch = fetch
        self.load = load
        self.cached = cached
        self.write = write
        self.retries = retries
        self.now = now
        // Back from the background: what is missing on screen is tried at once.
        returning = center.publisher(for: UIApplication.willEnterForegroundNotification).sink { [weak self] _ in
            MainActor.assumeIsolated { self?.returned() }
        }
        if let file {
            reading = Task {
                let kept = await Self.read(file)
                if list == nil { list = kept }
                reading = nil
            }
        }
    }

    @concurrent nonisolated private static func read(_ file: URL) async -> StillList? {
        (try? Data(contentsOf: file)).flatMap(StillList.init)
    }

    @concurrent nonisolated private static func decode(_ data: Data) async -> StillList? { StillList(data) }

    @concurrent nonisolated private static func keep(_ data: Data, _ file: URL, _ write: @Sendable (Data, URL) -> Void) async { write(data, file) }

    /// Where the item's own still is; nil when it has none (or the list isn't in yet).
    func url(_ item: some Pictured, _ size: StillList.Size = .large) -> URL? {
        item.modelId.flatMap { list?.url($0, size, site: site) }
    }

    /// Whether the item has a model of its own.
    func has(_ item: some Pictured) -> Bool { url(item) != nil }

    /// What is shown from the first frame: the still when it is in memory; the same item's at another
    /// size; the gift box when it has no still, the last load failed or is slow, or the list
    /// couldn't be fetched. Nil only for a first load.
    func ready(_ item: some Pictured, _ size: StillList.Size = .large) -> ItemPicture? {
        guard let id = item.modelId else { return .gift }
        guard let list else { return listFailed ? .gift : nil }
        let sizes: [StillList.Size] = switch size {
        case .large: [.large, .small, .boxed]
        case .small: [.small, .large, .boxed]
        case .boxed: [.boxed, .large, .small]
        }
        for size in sizes {
            if let url = list.url(id, size, site: site), let image = cached(url) { return ItemPicture(image: image, url: url) }
        }
        return stoodIn.contains(id) || list.stills[id] == nil ? .gift : nil
    }

    /// A gift box is on screen for it: whatever opens from there starts with one too.
    func standIn(for item: some Pictured) {
        if let id = item.modelId { stoodIn.insert(id) }
    }

    /// The item's still, or the gift box when it has no model or its still can't be fetched.
    func picture(of item: some Pictured, _ size: StillList.Size = .large, urgent: Bool = false) async -> ItemPicture {
        guard item.modelId != nil else { return .gift }
        await listed()
        // Nobody is waiting for it any more: don't start a download.
        guard !Task.isCancelled else { return .gift }
        guard let url = url(item, size) else {
            askAgain(after: Self.early)
            return .gift
        }
        // It failed a moment ago: wait for its turn.
        if let entry = missing[url], ContinuousClock.now < entry.due { return .gift }
        return await still(url, urgent: urgent).map { ItemPicture(image: $0, url: url) } ?? .gift
    }

    /// The one place a still is loaded: in turn, once for everyone who wants it. Nil when it doesn't
    /// come or the caller is gone; one nobody waits for any more loses its turn.
    private func still(_ url: URL, urgent: Bool) async -> UIImage? {
        let id = UUID()
        return await withTaskCancellationHandler {
            await withCheckedContinuation { caller in
                guard !Task.isCancelled else { return caller.resume(returning: nil) }
                if loads[url] == nil {
                    loads[url] = Loading()
                    queue.append(url)
                }
                loads[url]?.waiting[id] = caller
                if urgent, loads[url]?.started == false {
                    queue.removeAll { $0 == url }
                    begin(url)
                } else {
                    startLoads()
                }
            }
        } onCancel: {
            Task { @MainActor in
                guard let entry = self.loads[url], let caller = entry.waiting.removeValue(forKey: id) else { return }
                caller.resume(returning: nil)
                if entry.waiting.isEmpty, !entry.started {
                    self.loads[url] = nil
                    self.queue.removeAll { $0 == url }
                }
            }
        }
    }

    private func startLoads() {
        while running < Self.atOnce, !queue.isEmpty {
            running += 1
            begin(queue.removeFirst()) { self.running -= 1 }
        }
    }

    private func begin(_ url: URL, ended: @escaping () -> Void = {}) {
        loads[url]?.started = true
        Task {
            let image = await load(url)
            ended()
            if let image { arrived(image, at: url) } else { failed(url) }
            for caller in loads.removeValue(forKey: url)?.waiting.values.map({ $0 }) ?? [] { caller.resume(returning: image) }
            startLoads()
        }
    }

    private func failed(_ url: URL) {
        let entry = missing[url] ?? Missing()
        missing[url] = entry
        entry.due = .now + retries[min(entry.failures, retries.count - 1)]
        entry.failures += 1
        stoodIn.insert(Self.model(url))
        // A deploy may have replaced it.
        askAgain(after: Self.early)
    }

    private func arrived(_ image: UIImage, at url: URL) {
        stoodIn.remove(Self.model(url))
        guard let entry = missing.removeValue(forKey: url) else { return }
        entry.retry?.cancel()
        for caller in entry.waiting.values { caller.resume(returning: image) }
    }

    /// `<id>.<hash>.webp`
    private static func model(_ url: URL) -> String { String(url.lastPathComponent.prefix { $0 != "." }) }

    /// For as long as something is on screen: the item's picture, then its still when that arrives
    /// after a gift box had to stand in. Returns once what was shown is final for this list.
    func follow(_ item: some Pictured, _ size: StillList.Size = .large, urgent: Bool = false, show: (ItemPicture) -> Void) async {
        while !Task.isCancelled {
            let picture = await picture(of: item, size, urgent: urgent)
            guard !Task.isCancelled else { return }
            show(picture)
            guard picture.isGift, item.modelId != nil else { return }
            if let url = url(item, size) {
                if let image = await arrival(of: url, urgent: urgent) { show(ItemPicture(image: image, url: url)) }
                return
            }
            // Not in the list: final. No list yet: it is asked for again when the site has been left alone long enough.
            guard list == nil else { return }
            repeat { try? await Task.sleep(for: .seconds(min(5, max(1, retryAt.timeIntervalSince(now()))))) }
            while !Task.isCancelled && now() < retryAt
        }
    }

    /// Follows several at once (a pack's window), giving only the stills.
    func follow(_ items: [ModelNamed], show: @escaping (ModelNamed, UIImage) -> Void) async {
        let all = items.map { item in
            Task { await follow(item) { if !$0.isGift { show(item, $0.image) } } }
        }
        await withTaskCancellationHandler {
            for one in all { await one.value }
        } onCancel: {
            for one in all { one.cancel() }
        }
    }

    /// Waits for a still that didn't come, while it is tried again. Nil when the caller is gone.
    private func arrival(of url: URL, urgent: Bool) async -> UIImage? {
        if let image = cached(url) { return image }
        let id = UUID()
        return await withTaskCancellationHandler {
            await withCheckedContinuation { caller in
                guard !Task.isCancelled else { return caller.resume(returning: nil) }
                let entry = missing[url] ?? Missing()
                missing[url] = entry
                entry.waiting[id] = caller
                if urgent { entry.urgent.insert(id) }
                if entry.retry == nil { entry.retry = retrying(url, entry) }
            }
        } onCancel: {
            Task { @MainActor in self.leave(url, id) }
        }
    }

    private func leave(_ url: URL, _ id: UUID) {
        guard let entry = missing[url], let caller = entry.waiting.removeValue(forKey: id) else { return }
        caller.resume(returning: nil)
        entry.urgent.remove(id)
        guard entry.waiting.isEmpty else { return }
        // When it may be tried again is kept for whoever wants it next.
        entry.retry?.cancel()
        entry.retry = nil
    }

    private func retrying(_ url: URL, _ entry: Missing) -> Task<Void, Never> {
        Task {
            while !Task.isCancelled {
                if ContinuousClock.now < entry.due {
                    try? await Task.sleep(until: entry.due)
                } else if await still(url, urgent: !entry.urgent.isEmpty) != nil { return }
            }
        }
    }

    /// All of them at once, `atOnce` at a time; those not on screen when they next are.
    private func retryMissing() {
        for (url, entry) in missing {
            entry.failures = 0
            entry.due = .now
            guard !entry.waiting.isEmpty else { continue }
            entry.retry?.cancel()
            entry.retry = retrying(url, entry)
        }
    }

    /// Fetches the still ahead of its view: the won item's, while the vault is still shut.
    func preload(_ item: some Pictured, _ size: StillList.Size) {
        Task { _ = await picture(of: item, size, urgent: true) }
    }

    /// The item on a pack's box: its best one with a model. Nil (the box shows its seal) when none
    /// has one: a gift box is never what a pack promises. With no list yet, the best one, to wait for.
    func front(of best: [ModelNamed]) async -> ModelNamed? {
        guard let top = best.first else { return nil }
        await listed()
        guard !Task.isCancelled else { return nil }
        // The best one missing: it may be newer than the list.
        if !has(top) { askAgain(after: Self.early) }
        return list == nil ? top : best.first(where: { has($0) })
    }

    /// The connection is back: ask now, whatever the backoff, and don't wait for a request stuck
    /// from before. A list that comes in redraws what is on screen (`StillView`).
    func reconnected() {
        retryMissing()
        guard list == nil || failures > 0 || asking != nil else { return }
        asking?.cancel()
        asking = nil
        askNow()
    }

    /// The app is on screen again. A request already on its way is left to finish.
    private func returned() {
        retryMissing()
        if asking == nil, list == nil || failures > 0 { askNow() }
    }

    private func askNow() {
        failures = 0
        retryAt = .distantPast
        startAsking()
    }

    /// Asks for the list as the app starts, before a screen needs it.
    func start() { startAsking() }

    /// Waits for a list when there is none; one that is there is used as it is, and renewed behind.
    private func listed() async {
        await reading?.value
        // Nobody is waiting for it any more: don't ask.
        guard !Task.isCancelled else { return }
        guard list == nil else { return askAgain(after: Self.fresh) }
        startAsking()
        // One overtaken by a reconnection ends early: wait for the one that took its place.
        while list == nil, let asking { await asking.value }
    }

    private func askAgain(after age: TimeInterval) {
        guard list != nil, now().timeIntervalSince(checkedAt) > age else { return }
        startAsking()
    }

    private func startAsking() {
        guard asking == nil, now() >= retryAt else { return }
        turn += 1
        let mine = turn
        asking = Task {
            let data = await fetch(site.appending(path: "three-items/_stills.json"))
            let new: StillList? = if let data { await Self.decode(data) } else { nil }
            guard mine == turn else { return }
            asking = nil
            guard let data, let new else {
                failures += 1
                listFailed = true
                retryAt = now().addingTimeInterval(Self.backoff(failures: failures))
                return
            }
            failures = 0
            listFailed = false
            checkedAt = now()
            if new != list { list = new }
            if let file {
                keeping = Task { [before = keeping] in
                    await before?.value
                    await Self.keep(data, file, write)
                }
            }
        }
    }
}

/// Gives `content` the item's picture: from the first frame what there is (`ItemStills.ready`); for a
/// first load nothing until `patience` is over, then the gift box; the still when it arrives,
/// whoever fetched it. Loads again when the site's list changes; a still that failed is tried
/// again while on screen.
struct StillView<Item: Pictured, Content: View>: View {
    let item: Item
    var size: StillList.Size = .large
    var stills: ItemStills = .shared
    /// With the frame it takes to draw, 0.15 s. Zero: never nothing.
    var patience: Duration = .milliseconds(120)
    /// Somebody is waiting for this one: it goes ahead of the tiles.
    var urgent = false
    @ViewBuilder let content: (ItemPicture?) -> Content

    private struct Subject: Hashable {
        let id: String?
        let size: StillList.Size
    }

    var body: some View {
        // Another item, or another size of it, starts from nothing: never the last one's picture.
        LoadedStill(item: item, size: size, stills: stills, patience: patience, urgent: urgent, content: content)
            .id(Subject(id: item.modelId, size: size))
            .transition(.identity)
    }
}

private struct LoadedStill<Item: Pictured, Content: View>: View {
    let item: Item
    let size: StillList.Size
    let stills: ItemStills
    let patience: Duration
    let urgent: Bool
    let content: (ItemPicture?) -> Content
    @State private var shown: ItemPicture?

    init(item: Item, size: StillList.Size, stills: ItemStills, patience: Duration, urgent: Bool, content: @escaping (ItemPicture?) -> Content) {
        self.item = item
        self.size = size
        self.stills = stills
        self.patience = patience
        self.urgent = urgent
        self.content = content
        _shown = State(initialValue: stills.ready(item, size) ?? (patience == .zero ? .gift : nil))
    }

    var body: some View {
        content(shown)
            .task(id: stills.url(item, size)) {
                await stills.follow(item, size, urgent: urgent) { found in
                    // A still already on screen isn't swapped for a gift box because the connection went.
                    if !found.isGift || shown?.isGift != false { shown = found }
                }
            }
            .task {
                // In steps, so only time the screen can draw counts: a launch busy with its first
                // screen doesn't use it up before anything is seen.
                for _ in 0..<8 where !Task.isCancelled && shown == nil { try? await Task.sleep(for: patience / 8) }
                if !Task.isCancelled, shown == nil {
                    shown = stills.ready(item, size) ?? .gift
                    if shown?.isGift == true { stills.standIn(for: item) }
                }
            }
    }
}
