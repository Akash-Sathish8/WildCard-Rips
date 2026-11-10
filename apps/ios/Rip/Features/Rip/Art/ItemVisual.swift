import SwiftUI
import UIKit

/// Loads and caches product cutouts (transparent PNGs). Remote and bundled
/// (file://) URLs both work; decoding happens off the main actor, and concurrent
/// requests for the same URL share one load.
actor ImagePipeline {
    static let shared = ImagePipeline()

    /// NSCache is documented as thread-safe (it just isn't annotated Sendable), so a cache
    /// hit can be read synchronously during render without hopping onto the actor.
    nonisolated(unsafe) private static let memory: NSCache<NSURL, UIImage> = {
        let cache = NSCache<NSURL, UIImage>()
        cache.countLimit = 120
        return cache
    }()

    private var inFlight: [URL: Task<UIImage?, Never>] = [:]

    nonisolated func cached(_ url: URL) -> UIImage? {
        Self.memory.object(forKey: url as NSURL)
    }

    func image(for url: URL) async -> UIImage? {
        if let hit = cached(url) { return hit }
        if let running = inFlight[url] { return await running.value }
        let task = Task<UIImage?, Never>.detached(priority: .userInitiated) {
            let data: Data? = url.isFileURL
                ? try? Data(contentsOf: url)
                : try? await URLSession.shared.data(from: url).0
            guard let data, let image = UIImage(data: data) else { return nil }
            return image.preparingForDisplay() ?? image
        }
        inFlight[url] = task
        let image = await task.value
        inFlight[url] = nil
        if let image { Self.memory.setObject(image, forKey: url as NSURL) }
        return image
    }
}

/// The bottle for an item: its real photo (a cutout) when the item has one, the drawn
/// bottle while it loads or when it doesn't. The photo arrives with a short blur
/// crossfade, so the swap reads as one object coming into focus, not two swapping.
struct ItemVisual: View {
    let item: ItemCard
    var tilt: CGSize = .zero
    var slosh: CGFloat = 0
    /// 0...1: how strongly the surface under the bottle mirrors it. The mirror image is
    /// drawn below the frame, so the bottle still stands on the frame's bottom edge.
    var reflection: Double = 0
    /// Show the drawn bottle while the photo loads. Off where many bottles scroll past
    /// (the collection's shelves), so a fast scroll never flashes drawings before the photos land.
    var drawnWhileLoading = true
    /// 0...1: a band of light crossing the glass, left to right, once. nil = none. Animate it
    /// for the moment a light finds the bottle.
    var glint: Double? = nil

    @State private var photo: UIImage?
    /// The photo was asked for and didn't come.
    @State private var photoMissing = false

    var body: some View {
        ZStack(alignment: .bottom) {
            if let photo {
                PhotoBottle(image: photo, tilt: tilt, reflection: reflection, glint: glint)
                    .transition(.blurReplace)
            } else if drawnWhileLoading || item.imageUrl == nil || photoMissing {
                BottleArt(spec: item.bottle, tilt: tilt, slosh: slosh)
                    .transition(.blurReplace)
            }
        }
        .animation(Animation.timingCurve(0.23, 1, 0.32, 1, duration: 0.28).paced, value: photo != nil)
        .task(id: item.imageUrl) {
            photoMissing = false
            guard let url = item.imageUrl else { photo = nil; return }
            if let hit = ImagePipeline.shared.cached(url) { photo = hit; return }
            photo = await ImagePipeline.shared.image(for: url)
            photoMissing = photo == nil
        }
    }
}

/// A product cutout standing on the stage: bottom-aligned, leaning slightly with the
/// phone, with a band of light that slides across the glass as it tilts.
private struct PhotoBottle: View {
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
