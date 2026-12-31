import SwiftUI
import UIKit

/// Loads and caches the items' stills (transparent WebPs), asked for by ItemStills only.
/// Decoding happens off the main actor, and concurrent requests for the same URL share one load.
actor ImagePipeline {
    static let shared = ImagePipeline()

    nonisolated private static let memory = StillCache(bytes: 96 << 20)

    private var inFlight: [URL: Task<UIImage?, Never>] = [:]

    /// Its own session: a still that isn't coming is a gift box after 15 seconds, not a minute, and
    /// those seen before are there offline (a still's address never changes what it shows).
    private static let session: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 15
        config.urlCache = URLCache(memoryCapacity: 0, diskCapacity: 128 << 20, directory: URL.cachesDirectory.appending(path: "stills"))
        return URLSession(configuration: config)
    }()

    /// Nil unless the site has it (an error page is not a picture). `revalidate`: the site is asked
    /// whether it changed even when the copy here is young enough by its own headers (the list).
    nonisolated static func fetch(_ url: URL, revalidate: Bool = false) async -> Data? {
        let request = URLRequest(url: url, cachePolicy: revalidate ? .reloadRevalidatingCacheData : .useProtocolCachePolicy, timeoutInterval: 15)
        guard let (data, response) = try? await session.data(for: request), (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return data
    }

    nonisolated func cached(_ url: URL) -> UIImage? {
        Self.memory[url]
    }

    func image(for url: URL) async -> UIImage? {
        if let hit = cached(url) { return hit }
        if let running = inFlight[url] { return await running.value }
        let task = Task<UIImage?, Never>.detached(priority: .userInitiated) {
            guard let data = await Self.fetch(url), let image = UIImage(data: data) else { return nil }
            return image.preparingForDisplay() ?? image
        }
        inFlight[url] = task
        let image = await task.value
        inFlight[url] = nil
        if let image { Self.memory[url] = image }
        return image
    }
}

/// Decoded stills, bounded by the memory they take: a large one is about 1.6 MB, a small one 0.1.
nonisolated final class StillCache: @unchecked Sendable {
    /// NSCache is documented as thread-safe (it just isn't annotated Sendable), so a hit can be
    /// read synchronously during render.
    private let images = NSCache<NSURL, UIImage>()

    init(bytes: Int) { images.totalCostLimit = bytes }

    static func cost(_ image: UIImage) -> Int { image.cgImage.map { $0.bytesPerRow * $0.height } ?? 0 }

    subscript(url: URL) -> UIImage? {
        get { images.object(forKey: url as NSURL) }
        set {
            if let newValue { images.setObject(newValue, forKey: url as NSURL, cost: Self.cost(newValue)) } else { images.removeObject(forKey: url as NSURL) }
        }
    }
}

/// An item, as its own 3D model shows it: the model's still, or the gift box when it has no model
/// or the still is slow or can't be fetched (StillView). A still that arrives, or takes the gift
/// box's place, does so with a short blur. Bottom-aligned in its frame.
struct ItemVisual: View {
    let item: ItemCard
    var tilt: CGSize = .zero
    /// 0...1: how strongly the surface under the bottle mirrors it. The mirror image is
    /// drawn below the frame, so the bottle still stands on the frame's bottom edge.
    var reflection: Double = 0
    /// In lists the small still; out of a rip a LEGO set in its box.
    var size: StillList.Size = .large
    /// 0...1: a band of light crossing the glass, left to right, once. nil = none. Animate it
    /// for the moment a light finds the bottle.
    var glint: Double? = nil
    /// Something from the first frame, a gift box if need be: for a view that is hidden at first.
    var always = false
    /// An opened item or the reveal: its still goes ahead of the tiles'.
    var urgent = false

    var body: some View {
        StillView(item: item, size: size, patience: always ? .zero : .milliseconds(120), urgent: urgent) { picture in
            ZStack(alignment: .bottom) {
                if let picture {
                    StandingStill(image: picture.image, tilt: tilt, reflection: reflection, glint: glint)
                        .id(picture.look)
                        .transition(.blurReplace)
                }
            }
            // The gift box is simply there; what takes its place blurs in.
            .animation(picture?.isGift == true ? nil : Animation.timingCurve(0.23, 1, 0.32, 1, duration: 0.28).paced, value: picture?.look)
        }
    }
}

/// A still standing on the stage: bottom-aligned, leaning slightly with the
/// phone, with a band of light that slides across the glass as it tilts.
private struct StandingStill: View {
    let image: UIImage
    var tilt: CGSize
    var reflection: Double = 0
    var glint: Double? = nil

    var body: some View {
        let shape = Image(uiImage: image).resizable().interpolation(.high).scaledToFit()
        shape
            .overlay(alignment: .bottom) {
                if reflection > 0 {
                    // The mirror image: the foot of the bottle, flipped under itself and
                    // fading out fast, the way polished wood gives back what stands on it.
                    shape
                        .mask(LinearGradient(colors: [.clear, .white], startPoint: UnitPoint(x: 0.5, y: 0.5), endPoint: .bottom))
                        .scaleEffect(x: 1, y: -1, anchor: .bottom)
                        .opacity(reflection)
                        .allowsHitTesting(false)
                }
            }
            .overlay {
                LinearGradient(stops: [
                    .init(color: .white.opacity(0), location: max(0, 0.25 + tilt.width * 0.3)),
                    .init(color: .white.opacity(0.22), location: min(1, 0.42 + tilt.width * 0.3)),
                    .init(color: .white.opacity(0), location: min(1, 0.58 + tilt.width * 0.3)),
                ], startPoint: .topLeading, endPoint: .bottomTrailing)
                .blendMode(.plusLighter)
                .mask { shape }
                .allowsHitTesting(false)
            }
            .overlay {
                if let glint {
                    // A hard, narrow highlight travelling across the glass: off the left edge
                    // at 0, off the right at 1.
                    GeometryReader { geo in
                        LinearGradient(stops: [
                            .init(color: .white.opacity(0), location: 0),
                            .init(color: .white.opacity(0.85), location: 0.5),
                            .init(color: .white.opacity(0), location: 1),
                        ], startPoint: .leading, endPoint: .trailing)
                        .frame(width: geo.size.width * 0.34, height: geo.size.height * 1.6)
                        .rotationEffect(.degrees(18))
                        .position(x: geo.size.width * (-0.4 + 1.8 * glint), y: geo.size.height / 2)
                    }
                    .blendMode(.plusLighter)
                    .mask { shape }
                    .allowsHitTesting(false)
                }
            }
            .rotation3DEffect(.degrees(Double(tilt.width) * 7), axis: (0, 1, 0), anchor: .bottom, perspective: 0.5)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
            .accessibilityHidden(true)
    }
}
