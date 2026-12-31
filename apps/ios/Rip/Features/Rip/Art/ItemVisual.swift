import SwiftUI
import UIKit

/// Loads and caches the items' stills (transparent WebPs), asked for by ItemStills only.
/// Decoding happens off the main actor, and concurrent requests for the same URL share one load.
actor ImagePipeline {
    static let shared = ImagePipeline()

    /// NSCache is documented as thread-safe (it just isn't annotated Sendable), so a cache
    /// hit can be read synchronously during render without hopping onto the actor.
    nonisolated(unsafe) private static let memory: NSCache<NSURL, UIImage> = {
        let cache = NSCache<NSURL, UIImage>()
        cache.countLimit = 120
        return cache
    }()

    /// Finished glass maps, bounded like the photos (each is two RGBA8 maps, up to ~512 KB).
    nonisolated private final class MapsBox {
        let maps: SurfaceMaps
        init(_ maps: SurfaceMaps) { self.maps = maps }
    }
    private let finishedMaps: NSCache<NSURL, MapsBox> = {
        let cache = NSCache<NSURL, MapsBox>()
        cache.countLimit = 60
        cache.totalCostLimit = 24 << 20
        return cache
    }()

    private var inFlight: [URL: Task<UIImage?, Never>] = [:]
    /// Only maps being built; finished ones live in `finishedMaps`, and a failure isn't kept, so a
    /// later request (back online) tries again.
    private var mapsInFlight: [URL: Task<SurfaceMaps?, Never>] = [:]

    /// The photo's glass maps (GlassMaps), built once per photo, off the main actor.
    func surfaceMaps(for url: URL) async -> SurfaceMaps? {
        if let hit = finishedMaps.object(forKey: url as NSURL) { return hit.maps }
        if let running = mapsInFlight[url] { return await running.value }
        let task = Task<SurfaceMaps?, Never> {
            guard let image = await self.image(for: url) else { return nil }
            return await Task.detached(priority: .userInitiated) { GlassMaps.maps(for: image) }.value
        }
        mapsInFlight[url] = task
        let maps = await task.value
        mapsInFlight[url] = nil
        if let maps {
            finishedMaps.setObject(MapsBox(maps), forKey: url as NSURL, cost: maps.normals.count + maps.regions.count)
        }
        return maps
    }

    /// Its own session: a still that isn't coming is a gift box after 15 seconds, not a minute, and
    /// those seen before are there offline (a still's address never changes what it shows).
    private static let session: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 15
        config.urlCache = URLCache(memoryCapacity: 0, diskCapacity: 128 << 20, directory: URL.cachesDirectory.appending(path: "stills"))
        return URLSession(configuration: config)
    }()

    /// Nil unless the site has it (an error page is not a picture).
    nonisolated static func fetch(_ url: URL) async -> Data? {
        guard let (data, response) = try? await session.data(from: url), (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return data
    }

    nonisolated func cached(_ url: URL) -> UIImage? {
        Self.memory.object(forKey: url as NSURL)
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
        if let image { Self.memory.setObject(image, forKey: url as NSURL) }
        return image
    }
}

/// An item, as its own 3D model shows it: the model's still, or the gift box when it has no model
/// or the still can't be fetched (ItemStills). Empty until it is in, then it arrives with a short
/// blur. Bottom-aligned in its frame.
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

    @State private var picture: ItemPicture?

    var body: some View {
        ZStack(alignment: .bottom) {
            if let picture {
                StandingStill(image: picture.image, tilt: tilt, reflection: reflection, glint: glint)
                    .transition(.blurReplace)
            }
        }
        .animation(Animation.timingCurve(0.23, 1, 0.32, 1, duration: 0.28).paced, value: picture != nil)
        .picture(of: item, size, into: $picture)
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
