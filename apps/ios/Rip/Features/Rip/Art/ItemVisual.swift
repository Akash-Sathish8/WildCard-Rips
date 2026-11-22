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
    /// Draw the photo as glass (GlassShaders.metal): lens, lit rim, key light, a liquid that
    /// stays level, the glint bending round the curve. nil = the flat photo.
    var glass: GlassStyle? = nil

    @State private var photo: UIImage?
    @State private var maps: SurfaceMaps?
    /// The photo was asked for and didn't come.
    @State private var photoMissing = false

    /// Glass and liquid are for bottles; any other product is its flat photo.
    private var glassStyle: GlassStyle? { item.isBottle ? glass : nil }

    var body: some View {
        ZStack(alignment: .bottom) {
            if let photo {
                PhotoBottle(image: photo, tilt: tilt, reflection: reflection, glint: glint, glass: glassStyle.flatMap { style in maps.map { (style, $0) } })
                    .transition(.blurReplace)
            } else if drawnWhileLoading || item.imageUrl == nil || photoMissing {
                Group {
                    if item.isBottle {
                        BottleArt(spec: item.bottle, tilt: tilt, slosh: slosh)
                    } else if let kind = item.productKind {
                        ProductArt(item: item, kind: kind)
                    } else {
                        ObjectArt(item: item)
                    }
                }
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
        .task(id: GlassKey(url: item.imageUrl, on: glassStyle != nil)) {
            maps = nil
            guard glassStyle != nil, let url = item.imageUrl else { return }
            maps = await ImagePipeline.shared.surfaceMaps(for: url)
        }
    }
}

/// The stand-in for an item without a photo (or while it loads) in categories whose art is
/// 'object': a neutral display block with the brand's initial, standing on the bottom edge.
/// Works for any product, so a new category draws something sensible with no art of its own.
/// Port: ObjectArt.tsx.
struct ObjectArt: View {
    let item: ItemCard

    private var initial: String {
        let d = item.display
        return (d.brand ?? d.name).trimmingCharacters(in: .whitespaces).first.map { String($0).uppercased() } ?? "•"
    }

    var body: some View {
        GeometryReader { geo in
            let side = min(geo.size.width, geo.size.height)
            let w = side * 0.6
            let h = side * 0.74
            RoundedRectangle(cornerRadius: side * 0.11, style: .continuous)
                .fill(LinearGradient(colors: [Color(hex: 0x9A9AA3).opacity(0.55), Color(hex: 0x3C3C44).opacity(0.55)],
                                     startPoint: .top, endPoint: UnitPoint(x: 0.4, y: 1)))
                .overlay {
                    RoundedRectangle(cornerRadius: side * 0.11, style: .continuous)
                        .strokeBorder(.white.opacity(0.22), lineWidth: max(side * 0.008, 0.5))
                }
                .overlay {
                    Text(initial)
                        .font(.system(size: side * 0.3, weight: .semibold))
                        .foregroundStyle(.white.opacity(0.7))
                }
                .frame(width: w, height: h)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
        }
        .accessibilityHidden(true)
    }
}

/// A product cutout standing on the stage: bottom-aligned, leaning slightly with the
/// phone, with a band of light that slides across the glass as it tilts.
private struct PhotoBottle: View {
    let image: UIImage
    var tilt: CGSize
    var reflection: Double = 0
    var glint: Double? = nil
    /// Glass on, with its maps (loaded).
    var glass: (GlassStyle, SurfaceMaps)? = nil

    /// When the liquid was last kicked, and how hard.
    @State private var kickAt: Date?
    @State private var kick: Double = 0
    /// True from a kick until it has settled; the timeline (and the shader) only runs while it is.
    @State private var sloshing = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let shape = Image(uiImage: image).resizable().interpolation(.high).scaledToFit()
        Group {
            if let (style, maps) = glass, let normals = maps.normalsImage, let regions = maps.regionsImage {
                glassy(shape, style: style, maps: maps, normals: normals, regions: regions)
            } else {
                flat(shape)
            }
        }
        // The reveal's glint arriving: the bottle has just come forward, the juice swings.
        .onChange(of: (glint ?? 0) > 0.01) { _, started in
            if started, glass != nil { kickNow(2.2) }
        }
        .onAppear {
            // In a sheet (no glint): one push as the card lands.
            if glass != nil, glint == nil { kickNow(1.6, after: 0.38) }
        }
    }

    private func kickNow(_ strength: Double, after delay: Double = 0) {
        guard !reduceMotion else { return }
        Task { @MainActor in
            if delay > 0 { try? await Task.sleep(for: .seconds(delay)) }
            let at = Date()
            kick = strength
            kickAt = at
            sloshing = true
            // The swing has died away by then: pause the timeline (unless a newer kick took over).
            try? await Task.sleep(for: .seconds(Self.sloshSeconds))
            if kickAt == at { sloshing = false }
        }
    }

    /// How long a kick keeps the juice moving.
    private static let sloshSeconds = 4.0

    /// The photo as glass: the shader over the fitted photo, re-drawn only while the juice moves.
    private func glassy(_ shape: some View, style: GlassStyle, maps: SurfaceMaps, normals: CGImage, regions: CGImage) -> some View {
        let lean = reduceMotion ? 0 : Double(tilt.width) * 0.32
        return TimelineView(.animation(paused: reduceMotion || !sloshing)) { timeline in
            let t = kickAt.map { timeline.date.timeIntervalSince($0) } ?? 99
            let swing = Slosh.afterKick(t, kick: kick)
            let speed = abs(Slosh.afterKick(t + 0.01, kick: kick) - swing) / 0.01
            shape
                .layerEffect(ShaderLibrary.bottleGlass(
                    .boundingRect,
                    .image(Image(decorative: normals, scale: 1)),
                    .image(Image(decorative: regions, scale: 1)),
                    .float2(Float(reduceMotion ? 0 : tilt.width), Float(reduceMotion ? 0 : tilt.height)),
                    .float(Float(glint ?? -10)),
                    .float(Float(-lean + swing)),
                    .float(Float(min(1, speed / 1.5))),
                    .color(style.env),
                    .float(Float(style.envStrength)),
                    .float(Float(style.dispersion)),
                    .float(Float(timeline.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1000))),
                    .float2(Float(maps.bodyTop), Float(maps.bodyBottom)),
                    .color(Color(red: maps.tint.0, green: maps.tint.1, blue: maps.tint.2)),
                    .float(Float(maps.liquid))
                ), maxSampleOffset: CGSize(width: 12, height: 12))
        }
        .overlay(alignment: .bottom) { mirror(shape) }
        .rotation3DEffect(.degrees(Double(tilt.width) * 7), axis: (0, 1, 0), anchor: .bottom, perspective: 0.5)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
        .accessibilityHidden(true)
    }

    @ViewBuilder
    private func mirror(_ shape: some View) -> some View {
        if reflection > 0 {
            shape
                .mask(LinearGradient(colors: [.clear, .white], startPoint: UnitPoint(x: 0.5, y: 0.5), endPoint: .bottom))
                .scaleEffect(x: 1, y: -1, anchor: .bottom)
                .opacity(reflection)
                .allowsHitTesting(false)
        }
    }

    private func flat(_ shape: some View) -> some View {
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

/// How the glass is lit: the environment's colour (the vault's tier light; a soft studio white
/// in sheets), how strongly it catches the rim, and the colour split for the top tiers.
struct GlassStyle: Equatable {
    var env: Color
    var envStrength: Double
    var dispersion: Double

    static let studio = GlassStyle(env: Color(red: 0.92, green: 0.94, blue: 0.96), envStrength: 0.55, dispersion: 0)
}

private struct GlassKey: Equatable {
    let url: URL?
    let on: Bool
}
