import SwiftUI

/// Anything that stands on a shelf: your pulls, or the items of someone's public collection.
nonisolated protocol ShelfEntry: Identifiable where ID == String {
    var item: ItemCard { get }
    var rarity: Rarity { get }
}

extension PullView: ShelfEntry {}
extension PublicCollectionItem: ShelfEntry {}

/// The shelves: every bottle you own, four to a shelf. The wall gains a shelf as the
/// collection grows, and scrolls with the page. Someone else's public collection stands on the
/// same shelves (read-only: `isOwn` false), so the two look like the same thing.
struct CollectionShelves<Entry: ShelfEntry>: View {
    @Environment(AppModel.self) private var app
    let pulls: [Entry]
    /// False until the first load lands; the shelves stand empty meanwhile.
    let loaded: Bool
    let metrics: ShelfMetrics
    let palette: ShelfPalette
    /// Your own shelves (empty: the way to fill them); false for someone else's.
    var isOwn = true
    var onSelect: (Entry) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.selectTab) private var selectTab
    /// Bottles on the first shelves rise into place once, the first time they show.
    @State private var appeared = false

    var body: some View {
        let shelves = ShelfLayout.shelves(pulls) { ShelfLayout.span(aspect: $0.item.display.aspect) }
        LazyVStack(spacing: 0) {
            ForEach(0..<ShelfLayout.shelfCount(bottles: pulls.count, rows: shelves.count), id: \.self) { index in
                ShelfRow(pulls: index < shelves.count ? shelves[index] : [], index: index, metrics: metrics, palette: palette,
                         visible: index > 1 || appeared, reduceMotion: reduceMotion, onSelect: onSelect)
                    .overlay(alignment: .top) {
                        if index == 0 { status.frame(height: metrics.bay) }
                    }
            }
        }
        .task(id: pulls.isEmpty) {
            if !pulls.isEmpty { appeared = true }
        }
    }

    /// On the wall over the first shelf while there's nothing to stand on it.
    @ViewBuilder
    private var status: some View {
        if !loaded {
            ProgressView().tint(palette.wallText)
        } else if pulls.isEmpty {
            VStack(spacing: 12) {
                Text(isOwn ? "Your \(app.noun.many) live here." : "No \(app.noun.many) yet.")
                    .font(.ripSubheadline)
                    .foregroundStyle(palette.wallText)
                    .multilineTextAlignment(.center)
                // The next step, not a dead end.
                if isOwn {
                    Button("Rip a pack") { selectTab(.packs) }
                        .buttonStyle(.secondaryCompact)
                        .fixedSize()
                }
            }
            .padding(.horizontal, 32)
        }
    }
}

/// One shelf, the wall above it, and the bottles standing on it.
private struct ShelfRow<Entry: ShelfEntry>: View {
    let pulls: [Entry]
    let index: Int
    let metrics: ShelfMetrics
    let palette: ShelfPalette
    let visible: Bool
    let reduceMotion: Bool
    var onSelect: (Entry) -> Void

    var body: some View {
        ZStack(alignment: .topLeading) {
            let places = ShelfLayout.places(pulls) { ShelfLayout.span(aspect: $0.item.display.aspect) }
            ForEach(Array(pulls.enumerated()), id: \.element.id) { i, pull in
                let place = places[i]
                let span = ShelfLayout.span(aspect: pull.item.display.aspect)
                let scale = ShelfLayout.scale(pull.item.display.scale)
                ShelfBottle(pull: pull, palette: palette) { onSelect(pull) }
                    .frame(width: metrics.bottleWidth(scale: scale, aspect: pull.item.display.aspect, span: span), height: metrics.height(scale: scale))
                    .entrance(visible, index: index * ShelfLayout.perShelf + place, reduceMotion: reduceMotion)
                    .position(metrics.center(place: place, scale: scale, span: span))
            }
        }
        .frame(width: metrics.width, height: metrics.rowHeight, alignment: .topLeading)
        // Reflections stop at the board's front edge.
        .mask(alignment: .top) { Rectangle().frame(height: metrics.bay + metrics.topDepth) }
        .background(alignment: .top) {
            ShelfBoard(metrics: metrics, palette: palette, seed: UInt64(index) &* 7)
                .offset(y: metrics.bay)
        }
        .background(alignment: .bottom) {
            // Display light: the wall behind the bottles glows, brightest at the board.
            RadialGradient(colors: [palette.wallLight.opacity(0.13), palette.wallLight.opacity(0.04), .clear],
                           center: .bottom, startRadius: 0, endRadius: metrics.shelfWidth * 0.62)
                .frame(width: metrics.shelfWidth, height: metrics.bay)
                .padding(.bottom, metrics.topDepth + metrics.edge)
                .blendMode(.plusLighter)
                .allowsHitTesting(false)
        }
        .accessibilityElement(children: .contain)
    }
}

/// A bottle standing on a shelf. Tap it for its page.
private struct ShelfBottle<Entry: ShelfEntry>: View {
    let pull: Entry
    let palette: ShelfPalette
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            ItemVisual(item: pull.item, reflection: palette.reflection, drawnWhileLoading: false)
                .background {
                    // A soft light behind each item, so dark glass and black leather don't sink
                    // into the wall (web: .shelf-bottle::before).
                    GeometryReader { geo in
                        let w = geo.size.width * 1.24
                        let h = geo.size.height * 0.96
                        EllipticalGradient(stops: [
                            .init(color: .white.opacity(0.12), location: 0),
                            .init(color: .white.opacity(0.04), location: 0.55),
                            .init(color: .white.opacity(0), location: 1),
                        ], center: .center, startRadiusFraction: 0, endRadiusFraction: 0.5)
                            .frame(width: w, height: h)
                            .position(x: geo.size.width / 2, y: geo.size.height * 0.08 + h / 2)
                    }
                    .allowsHitTesting(false)
                }
                .background(alignment: .bottom) {
                    // Where the glass meets the board.
                    GeometryReader { geo in
                        let d = geo.size.width * 0.72
                        Circle()
                            .fill(RadialGradient(colors: [palette.contact, palette.contact.opacity(0)], center: .center, startRadius: 0, endRadius: d / 2))
                            .frame(width: d, height: d)
                            .scaleEffect(x: 1, y: 0.16)
                            .position(x: geo.size.width / 2, y: geo.size.height)
                    }
                }
                .contentShape(.rect)
        }
        .buttonStyle(PressableStyle(scale: 0.97))
        .accessibilityLabel("\(pull.item.title), \(pull.item.fmvCents.formatted), \(pull.rarity.label)")
    }
}
