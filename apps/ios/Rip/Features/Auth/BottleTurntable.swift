import SwiftUI

/// First-run hero: bottles turning slowly on a lit turntable, standing right on the page
/// under a warm spotlight (no box, so it sits the same in light and dark).
/// Flick it and it spins with your momentum, then eases back to its idle drift.
/// Seen once per install, so it gets the delight budget; Reduce Motion holds it still.
struct BottleTurntable: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var colorScheme
    /// Extra rotation from the user's flicks, in radians. Animated, so momentum decays smoothly.
    @State private var flick: Double = 0
    @State private var dragStart: Double?
    /// Real product cutouts from the catalog once loaded; the drawn bottles until then
    /// (and in builds without photos).
    @State private var photos: [UIImage] = []

    /// Recognizable bottles, men's and women's, from the catalog's photo set.
    static let photoKeys = [
        "creed-aventus-edp-100", "dior-sauvage-edp-100", "maison-francis-kurkdjian-baccarat-rouge-540-edp-70",
        "chanel-bleu-de-chanel-edp-100", "parfums-de-marly-layton-edp-125", "jean-paul-gaultier-le-male-edt-75",
    ]

    /// The spotlight's color: the warm gold of the app icon's glow, softened.
    private static let warm = Color(hex: 0xE9C98F)

    private static let bottles: [BottleSpec] = [
        BottleSpec(silhouette: .block, cap: .wood, juice: BottleSpec.juice(forFamily: "woody"), smoked: false, fill: 1),
        BottleSpec(silhouette: .tower, cap: .resin, juice: BottleSpec.juice(forFamily: "amber"), smoked: false, fill: 1),
        BottleSpec(silhouette: .orb, cap: .gold, juice: BottleSpec.juice(forFamily: "citrus"), smoked: false, fill: 1),
        BottleSpec(silhouette: .faceted, cap: .metal, juice: BottleSpec.juice(forFamily: "leather"), smoked: true, fill: 1),
        BottleSpec(silhouette: .flask, cap: .stone, juice: BottleSpec.juice(forFamily: "aquatic"), smoked: false, fill: 1),
        BottleSpec(silhouette: .tower, cap: .gold, juice: BottleSpec.juice(forFamily: "floral"), smoked: false, fill: 1),
    ]

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            let dark = colorScheme == .dark
            ZStack {
                // The spotlight: a warm pool falling from above, fading into the page.
                // It starts above the stage, under the status bar, so there's no edge where it begins.
                RadialGradient(
                    colors: [Self.warm.opacity(dark ? 0.24 : 0.16), Self.warm.opacity(dark ? 0.07 : 0.045), .clear],
                    center: .top, startRadius: 0, endRadius: max(w, h) * 0.85
                )
                .frame(width: w, height: h + 160)
                .offset(y: -80)
                .allowsHitTesting(false)
                // Plinth light the bottles stand in, and its rim.
                Ellipse()
                    .fill(RadialGradient(colors: [Self.warm.opacity(dark ? 0.34 : 0.26), Self.warm.opacity(dark ? 0.07 : 0.05), .clear], center: .center, startRadius: 0, endRadius: w * 0.45))
                    .frame(width: w * 1.0, height: h * 0.30)
                    .position(x: w / 2, y: h * 0.82)
                Ellipse()
                    .strokeBorder(LinearGradient(colors: [.clear, (dark ? Color.white : Color.black).opacity(dark ? 0.18 : 0.10), .clear], startPoint: .leading, endPoint: .trailing), lineWidth: 0.75)
                    .frame(width: w * 0.80, height: h * 0.18)
                    .position(x: w / 2, y: h * 0.82)

                TurntableRing(items: photos.isEmpty ? Self.bottles.map(TurntableItem.drawn) : photos.map(TurntableItem.photo),
                              flick: flick, paused: reduceMotion, dark: dark, size: geo.size)
                    .transition(.opacity)
                    .id(photos.isEmpty)
            }
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 2)
                    .onChanged { value in
                        if dragStart == nil { dragStart = flick }
                        // 1:1: a finger-width of drag turns the ring about a finger-width.
                        flick = (dragStart ?? 0) + Double(value.translation.width) / Double(geo.size.width * 0.38)
                    }
                    .onEnded { value in
                        dragStart = nil
                        let momentum = Double(Motion.project(velocity: value.velocity.width, decelerationRate: 0.994)) / Double(geo.size.width * 0.38)
                        withAnimation(.spring(response: 1.1, dampingFraction: 1)) { flick += momentum }
                    }
            )
        }
        .task {
            var loaded: [UIImage] = []
            for key in Self.photoKeys {
                if let url = MockCatalog.photo(for: key)?.url, let image = await ImagePipeline.shared.image(for: url) { loaded.append(image) }
            }
            if loaded.count == Self.photoKeys.count { withAnimation(.easeOut(duration: 0.35)) { photos = loaded } }
        }
        .accessibilityElement()
        .accessibilityLabel("A turntable of fragrance bottles")
        .accessibilityAddTraits(.isImage)
    }
}

enum TurntableItem {
    case photo(UIImage)
    case drawn(BottleSpec)
}

/// The bottles on an elliptical track, depth-sorted so the far side passes behind,
/// each with a faint reflection on the plinth.
private struct TurntableRing: View, Animatable {
    let items: [TurntableItem]
    var flick: Double
    let paused: Bool
    /// Far bottles sink into shadow on dark, and fade toward the page on light.
    let dark: Bool
    let size: CGSize

    var animatableData: Double {
        get { flick }
        set { flick = newValue }
    }

    var body: some View {
        TimelineView(.animation(paused: paused)) { timeline in
            let t = paused ? 0 : timeline.date.timeIntervalSinceReferenceDate
            let base = t * 0.22 + flick // about one revolution every 28 seconds when idle
            let rx = size.width * 0.35
            let ry = size.height * 0.10
            let cy = size.height * 0.80
            let unitH = min(size.height * 0.50, size.width * 0.32)
            ZStack {
                ForEach(Array(items.enumerated()), id: \.offset) { i, item in
                    let theta = base + Double(i) / Double(items.count) * .pi * 2
                    let depth = (sin(theta) + 1) / 2 // 0 far ... 1 near
                    let h = unitH * (0.6 + 0.4 * depth)
                    bottle(item, height: h, theta: theta)
                        .brightness(dark ? -0.32 * (1 - depth) : 0)
                        .opacity(dark ? 0.6 + 0.4 * depth : 0.45 + 0.55 * depth)
                        // Stand on the track: the bottle's base sits on the ellipse.
                        .position(x: size.width / 2 + cos(theta) * rx, y: cy + sin(theta) * ry - h / 2)
                        .zIndex(depth)
                }
            }
        }
    }

    @ViewBuilder
    private func bottle(_ item: TurntableItem, height h: CGFloat, theta: Double) -> some View {
        switch item {
        case let .photo(image):
            let photo = Image(uiImage: image).resizable().scaledToFit().frame(height: h)
            photo
                .overlay(alignment: .bottom) {
                    // Reflection: the bottle flipped under itself, fading out fast.
                    photo
                        .scaleEffect(x: 1, y: -1, anchor: .bottom)
                        .offset(y: h)
                        .opacity(0.18)
                        .mask(LinearGradient(colors: [.white, .clear], startPoint: .top, endPoint: .center).offset(y: h))
                        .allowsHitTesting(false)
                }
        case let .drawn(spec):
            BottleArt(spec: spec, tilt: CGSize(width: -cos(theta) * 0.8, height: 0))
                .frame(width: h * BottleArt.aspect, height: h)
        }
    }
}

/// One catalog bottle photo (falls back to a drawn bottle where photos aren't bundled).
struct CatalogBottle: View {
    let key: String
    let fallback: BottleSpec
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image).resizable().scaledToFit()
            } else {
                BottleArt(spec: fallback).aspectRatio(BottleArt.aspect, contentMode: .fit)
            }
        }
        .task(id: key) {
            guard let url = MockCatalog.photo(for: key)?.url else { return }
            image = await ImagePipeline.shared.image(for: url)
        }
    }
}
