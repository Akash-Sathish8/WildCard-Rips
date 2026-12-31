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

    enum Size: Sendable {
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

    /// The gift box ships in the app, so it is there with no connection. It is the still of the
    /// `wildcard-gift` model (apps/web/three-items-gift).
    static let gift = ItemPicture(image: UIImage(named: "GiftBox")!, url: nil)
}

@Observable @MainActor
final class ItemStills {
    static let shared = ItemStills()

    /// Nil until the site has been reached once; kept on the phone after that.
    private(set) var list: StillList?

    @ObservationIgnored private let site: URL
    @ObservationIgnored private let file: URL?
    @ObservationIgnored private let fetch: @Sendable (URL) async -> Data?
    @ObservationIgnored private let load: @Sendable (URL) async -> UIImage?
    @ObservationIgnored private var checkedAt = Date.distantPast
    @ObservationIgnored private var asking: Task<Void, Never>?

    /// How old the list gets before the site is asked again, and before an item that isn't in it
    /// (or whose still is gone) asks early: a deploy replaces both.
    private static let fresh: TimeInterval = 3600
    private static let early: TimeInterval = 300

    private convenience init() {
        // DEMO_STILLS_SITE: another list and stills, or none (Debug only).
        if let demo = Demo.value("DEMO_STILLS_SITE").flatMap(URL.init(string:)) {
            self.init(site: demo, file: nil)
        } else {
            self.init(site: Links.site, file: URL.cachesDirectory.appending(path: "stills.json"))
        }
    }

    init(site: URL, file: URL?,
         fetch: @escaping @Sendable (URL) async -> Data? = ImagePipeline.fetch,
         load: @escaping @Sendable (URL) async -> UIImage? = { await ImagePipeline.shared.image(for: $0) }) {
        self.site = site
        self.file = file
        self.fetch = fetch
        self.load = load
        if let file, let data = try? Data(contentsOf: file) { list = StillList(data) }
    }

    /// Whether the item has a model of its own.
    func has(_ item: some Pictured) -> Bool { item.modelId.flatMap { list?.stills[$0] } != nil }

    /// What can be shown at once: a still already in memory, or the gift box for an item known to have none.
    func ready(_ item: some Pictured, _ size: StillList.Size = .large) -> ItemPicture? {
        guard let id = item.modelId else { return .gift }
        guard let url = list?.url(id, size, site: site), let image = ImagePipeline.shared.cached(url) else { return nil }
        return ItemPicture(image: image, url: url)
    }

    /// The item's still, or the gift box when it has no model or its still can't be fetched.
    func picture(of item: some Pictured, _ size: StillList.Size = .large) async -> ItemPicture {
        guard let id = item.modelId else { return .gift }
        if list == nil { await ask() } else { askAgain(after: Self.fresh) }
        if let url = list?.url(id, size, site: site), let image = await load(url) { return ItemPicture(image: image, url: url) }
        askAgain(after: Self.early)
        return .gift
    }

    /// The item on a pack's box: its best one with a model. Nil (the box shows its seal) when none
    /// has one or the still can't be fetched: a gift box is never what a pack promises.
    func front(of best: [ModelNamed]) async -> ItemPicture? {
        if list == nil { await ask() }
        guard let first = best.first(where: { has($0) }) else { return nil }
        let picture = await picture(of: first)
        return picture.isGift ? nil : picture
    }

    /// In the background; a changed list redraws what is on screen (`PictureOf`).
    private func askAgain(after age: TimeInterval) {
        guard list != nil, asking == nil, Date.now.timeIntervalSince(checkedAt) > age else { return }
        Task { await ask() }
    }

    private func ask() async {
        if let asking { return await asking.value }
        let task = Task {
            guard let data = await fetch(site.appending(path: "three-items/_stills.json")), let new = StillList(data) else { return }
            checkedAt = .now
            if new != list { list = new }
            if let file { try? data.write(to: file, options: .atomic) }
        }
        asking = task
        await task.value
        asking = nil
    }
}

/// Keeps `picture` the item's: loaded when it appears, again when the site's list changes, and
/// again when the connection is back. Until the first one is in there is nothing (never a stand-in).
private struct PictureOf<Item: Pictured>: ViewModifier {
    let item: Item
    let size: StillList.Size
    @Binding var picture: ItemPicture?

    private struct Key: Equatable {
        let id: String?
        let list: StillList.Still?
        let offline: Bool
    }

    func body(content: Content) -> some View {
        let id = item.modelId
        content.task(id: Key(id: id, list: id.flatMap { ItemStills.shared.list?.stills[$0] }, offline: Connectivity.shared.offline)) {
            if let ready = ItemStills.shared.ready(item, size) { picture = ready; return }
            let found = await ItemStills.shared.picture(of: item, size)
            if !Task.isCancelled { picture = found }
        }
    }
}

extension View {
    func picture(of item: some Pictured, _ size: StillList.Size = .large, into picture: Binding<ItemPicture?>) -> some View {
        modifier(PictureOf(item: item, size: size, picture: picture))
    }
}
