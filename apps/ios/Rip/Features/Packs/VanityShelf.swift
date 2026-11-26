import SwiftUI
import UIKit

// For Her's vanity look (design 2026-11-22, direction "B · Vanity"): blush, berry ink and rose
// gold. Each pack is shown as its best bottle standing on a mirrored glass shelf; the pack page
// holds it in an oval vanity mirror. For Him keeps the box carousel. The colours themselves are the
// light side of the Theme tokens (the For Her shelf turns the Packs tab light). Web:
// apps/web/src/features/packs (same values).

enum Vanity {
    /// Berry ink: the mirror's badge.
    static let berry = Color(hex: 0x3B1F2A)
    /// Powder rose: text on berry, the shelf's lit face.
    static let powder = Color(hex: 0xFFF7F5)
    /// The rose-gold frame of the mirror (CSS `linear-gradient(160deg, …)`).
    static var frame: LinearGradient {
        LinearGradient(stops: [
            .init(color: Color(hex: 0xEFC9C2), location: 0),
            .init(color: Color(hex: 0xC98E8E), location: 0.45),
            .init(color: Color(hex: 0xF3D6CF), location: 0.7),
            .init(color: Color(hex: 0xB97C80), location: 1),
        ], startPoint: UnitPoint(x: 0.33, y: 0), endPoint: UnitPoint(x: 0.67, y: 1))
    }
    /// The glass of the mirror: lit high and to the left.
    static var glass: RadialGradient {
        RadialGradient(colors: [.white, Color(hex: 0xFBEFEC), Color(hex: 0xEED6D1)],
                       center: UnitPoint(x: 0.4, y: 0.32), startRadius: 0, endRadius: 190)
    }
}

extension Vanity {
    /// The bottle each pack on a shelf is shown as: its most valuable one that no cheaper pack on
    /// the shelf is already shown as, so no two packs look alike (else its most valuable). Same
    /// rule on web (features/packs/Vanity.tsx, featuredBottles).
    static func featured(_ shelf: [PackSummary]) -> [String: ItemCard] {
        var used = Set<String>()
        var out: [String: ItemCard] = [:]
        for pack in shelf.sorted(by: { $0.priceCents.value < $1.priceCents.value }) {
            let key = { (item: ItemCard) in "\(item.display.brand ?? "")|\(item.display.name)".lowercased() }
            guard let pick = pack.topItems.first(where: { !used.contains(key($0)) }) ?? pack.topItems.first else { continue }
            used.insert(key(pick))
            out[pack.id] = pick
        }
        return out
    }
}

/// The For Her shelf: the packs' best bottles side by side on one mirrored glass shelf, a pack at a
/// time in the middle. Swipe, or tap a neighbour, to slide the next bottle along the shelf; tap
/// the middle one to open the pack. Same snapping as the box carousel (PackCarousel).
struct VanityStage: View {
    let packs: [PackSummary]
    /// Vanity.featured(packs).
    let featured: [String: ItemCard]
    @Binding var focused: String?
    let zoom: Namespace.ID
    var open: (PackSummary) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geo in
            let width = geo.size.width
            let height = geo.size.height
            // Narrower than the box carousel's half: the neighbours' bottles stand in view.
            let slot = width * 0.44
            // Where the bottles stand: the shelf's top edge.
            let ledge = (height * 0.78).rounded()
            ZStack(alignment: .top) {
                // The vanity light over the middle of the shelf.
                Ellipse()
                    .fill(RadialGradient(colors: [.white.opacity(0.95), .white.opacity(0)], center: .center, startRadius: 0, endRadius: width * 0.42))
                    .frame(width: width * 0.9, height: ledge * 1.05)
                    .offset(y: -ledge * 0.08)
                    .accessibilityHidden(true)
                GlassShelf()
                    .frame(height: height - ledge)
                    .offset(y: ledge)
                    .accessibilityHidden(true)

                ScrollViewReader { proxy in
                ScrollView(.horizontal) {
                    // Not lazy: a shelf holds a handful of packs, and every one must be laid out for
                    // the scroll position to land on any of them (a remembered or tapped far pack).
                    HStack(spacing: 0) {
                        ForEach(packs) { pack in
                            let middle = pack.id == (focused ?? packs.first?.id)
                            Button {
                                if middle {
                                    open(pack)
                                } else {
                                    withAnimation(Motion.standard) { focused = pack.id }
                                }
                            } label: {
                                VanityBottle(pack: pack, item: featured[pack.id])
                                    .frame(width: slot * 0.86, height: ledge * 0.76)
                                    .frame(width: slot, height: ledge, alignment: .bottom)
                                    .opacity(pack.status == .paused ? 0.6 : 1)
                                    .contentShape(.rect)
                            }
                            .buttonStyle(.pressable)
                            .matchedTransitionSource(id: pack.id, in: zoom)
                            .frame(width: slot, height: height, alignment: .top)
                            .scrollTransition(.interactive, axis: .horizontal) { content, phase in
                                let away = min(abs(phase.value), 1)
                                // Neighbours stand further back on the same shelf: smaller, dimmer,
                                // their feet still on the glass.
                                return content
                                    .scaleEffect(1 - 0.38 * away, anchor: UnitPoint(x: 0.5, y: ledge / max(height, 1)))
                                    .opacity(1 - 0.55 * away)
                                    .blur(radius: reduceMotion ? 0 : 1.2 * away)
                            }
                            .zIndex(middle ? 1 : 0)
                            .accessibilityLabel("\(pack.name), \(pack.priceCents.formatted)\(pack.status == .paused ? ", restocking" : "")")
                            .accessibilityHint(middle ? "Opens the pack" : "Shows this pack")
                        }
                    }
                    .scrollTargetLayout()
                }
                .contentMargins(.horizontal, (width - slot) / 2, for: .scrollContent)
                .scrollTargetBehavior(.viewAligned)
                .scrollPosition(id: $focused, anchor: .center)
                .scrollIndicators(.hidden)
                .scrollClipDisabled()
                .hapticFeedback(.selection, trigger: focused)
                // The scroll position starts at the first pack whatever `focused` says: bring the
                // pack already picked (remembered, or opened from elsewhere) to the middle.
                .onAppear {
                    guard let id = focused, id != packs.first?.id else { return }
                    Task { @MainActor in proxy.scrollTo(id, anchor: .center) }
                }
                }
            }
            .frame(width: width, height: height)
            // The reflections fade into the glass before the shelf's edge, never onto the tiles below.
            .mask {
                LinearGradient(stops: [
                    .init(color: .black, location: 0),
                    .init(color: .black, location: ledge / max(height, 1)),
                    .init(color: .clear, location: 1),
                ], startPoint: .top, endPoint: .bottom)
                .padding(.horizontal, -width)
            }
        }
        .aspectRatio(1.5, contentMode: .fit)
    }
}

/// The pack on the shelf: its best bottle, mirrored in the glass it stands on. A pack with no
/// bottles yet shows its box.
private struct VanityBottle: View {
    let pack: PackSummary
    let item: ItemCard?

    var body: some View {
        if let item {
            ItemVisual(item: item, reflection: 0.3, drawnWhileLoading: false)
        } else {
            PackArt(name: pack.name, tier: pack.tier, palette: pack.palette)
                .frame(maxHeight: .infinity, alignment: .bottom)
        }
    }
}

/// A plate of glass across the stage: a hard white top edge catching the light, fading into the
/// blush below so the reflections sit in it.
private struct GlassShelf: View {
    var body: some View {
        ZStack(alignment: .top) {
            LinearGradient(colors: [.white.opacity(0.6), Color(hex: 0xEFD9D5).opacity(0.25), Color(hex: 0xEFD9D5).opacity(0)],
                           startPoint: .top, endPoint: .bottom)
            Rectangle().fill(Color(hex: 0xE2BDB7)).frame(height: 1)
            Rectangle().fill(.white).frame(height: 1.5).offset(y: 1)
        }
    }
}

/// Every pack on the shelf as a tile (its bottle, numeral and price); the pack in the middle is
/// ringed in rose, and the ring slides to the tile you tap.
struct VanityPicker: View {
    let packs: [PackSummary]
    let featured: [String: ItemCard]
    @Binding var focused: String?
    @Namespace private var ring

    var body: some View {
        HStack(spacing: 8) {
            ForEach(packs) { pack in
                let selected = pack.id == (focused ?? packs.first?.id)
                let theme = PackTheme.forTier(pack.tier, palette: pack.palette)
                Button {
                    withAnimation(Motion.standard) { focused = pack.id }
                } label: {
                    VStack(spacing: 5) {
                        Group {
                            if let item = featured[pack.id] {
                                ItemVisual(item: item)
                            } else {
                                Color.clear
                            }
                        }
                        .frame(width: 34, height: 40)
                        Text("\(theme.numeral) · \(pack.priceCents.formattedCompact)")
                            .brandDisplay(11, relativeTo: .caption1, tracking: Brand.Tracking.price, maxSize: 15)
                            .foregroundStyle(selected ? Theme.textPrimary : Theme.textPrimary.opacity(0.8))
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                    }
                    .padding(.horizontal, 4)
                    .padding(.top, 8)
                    .padding(.bottom, 9)
                    .frame(maxWidth: .infinity, minHeight: 84, alignment: .bottom)
                    .background {
                        ZStack {
                            RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Theme.surfaceRaised)
                            if selected {
                                RoundedRectangle(cornerRadius: 16, style: .continuous)
                                    .fill(Theme.surface)
                                    .overlay { RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.positive, lineWidth: 1.5) }
                                    .matchedGeometryEffect(id: "ring", in: ring)
                            }
                        }
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .opacity(pack.status == .paused ? 0.6 : 1)
                .accessibilityLabel("\(pack.name), \(pack.priceCents.formatted)")
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Packs")
    }
}

/// Under the picker: the pack's name in its tier's colour, what's in it, and the way in (its
/// price), then its best bottles.
struct VanityInfo: View {
    let pack: PackSummary
    var open: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let theme = PackTheme.forTier(pack.tier, palette: pack.palette)
        VStack(alignment: .leading, spacing: 24) {
            // Side by side; stacked once large text would squeeze the name.
            let layout = typeSize >= .xxLarge ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12)) : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
            layout {
                title(theme)
                viewButton
            }
            .id(pack.id)
            .transition(.opacity)

            TopPulls(pack: pack)
                .id(pack.id)
                .transition(.opacity)
        }
        .animation(Motion.standard, value: pack.id)
    }

    private func title(_ theme: PackTheme) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Button(action: open) {
                VStack(alignment: .leading, spacing: 4) {
                    if pack.status == .paused {
                        Text("Restocking")
                            .font(.ripCaption)
                            .foregroundStyle(Theme.textSecondary)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .overlay { Capsule().strokeBorder(Theme.hairlineStrong) }
                    }
                    Text(pack.name)
                        .brandDisplay(30, relativeTo: .title1, tracking: Brand.Tracking.packName)
                        .foregroundStyle(theme.tierStyle)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(.rect)
            }
            .buttonStyle(.pressable)
            .accessibilityLabel(pack.status == .paused ? "\(pack.name), restocking" : pack.name)
            .accessibilityHint("Opens the pack")
            // What's in it: plain text under the name, as on the pack's page.
            if let description = pack.description {
                Text(description)
                    .font(.ripFootnote)
                    .foregroundStyle(Theme.textSecondary)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityIdentifier("vanity-description")
            }
        }
    }

    private var viewButton: some View {
        Button(action: open) {
            HStack(spacing: 8) {
                Text(pack.priceCents.formatted)
                    .brandPrice(15, relativeTo: .subheadline)
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.bold))
            }
            .foregroundStyle(Theme.onInk)
            .padding(.horizontal, 18)
            .frame(minHeight: 46)
            .background(Theme.positive, in: .capsule)
            .fixedSize()
        }
        .buttonStyle(.pressable)
        .accessibilityLabel("View pack, \(pack.priceCents.formatted)")
    }
}

/// The For Her pack page's hero: the pack's best bottle in an oval vanity mirror, framed in rose
/// gold, with the pack's name and numeral on a berry badge. The bottle leans with the phone.
struct VanityMirror: View {
    let detail: PackDetail
    /// The bottle the shelf showed this pack as (else the pack's most valuable).
    var featured: ItemCard? = nil
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var tilt = TiltMotion()

    var body: some View {
        let theme = PackTheme.forTier(detail.tier, palette: detail.palette)
        Color.clear
            .frame(maxWidth: .infinity)
            .frame(height: 336)
            .overlay {
                ZStack(alignment: .bottom) {
                    mirror
                        .frame(width: 236, height: 300)
                        .shadow(color: Color(hex: 0x6E323E).opacity(0.16), radius: 18, y: 14)
                    Text("\(detail.name) · \(theme.numeral)")
                        .brandDisplay(11, relativeTo: .caption1, tracking: Brand.Tracking.button, maxSize: 15)
                        .foregroundStyle(Vanity.powder)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 5)
                        .background(Vanity.berry, in: .capsule)
                        .offset(y: 12)
                        .accessibilityHidden(true)
                }
                .offset(y: -10)
            }
            .onAppear { if !reduceMotion { tilt.start() } }
            .onDisappear { tilt.stop() }
    }

    private var mirror: some View {
        Ellipse()
            .fill(Vanity.frame)
            .overlay {
                ZStack(alignment: .bottom) {
                    Vanity.glass
                    // The glass catching the light: one soft streak, drifting a little as the phone tilts.
                    Capsule()
                        .fill(.white.opacity(0.7))
                        .frame(width: 30, height: 120)
                        .rotationEffect(.degrees(18))
                        .offset(x: -62 + tilt.tilt.width * 10, y: -150)
                        .blur(radius: 2)
                    if let item = featured ?? detail.topItems.first {
                        ItemVisual(item: item, tilt: tilt.tilt, reflection: 0.22, drawnWhileLoading: false)
                            .frame(width: 150, height: 196)
                            .padding(.bottom, 50)
                    }
                }
                .clipShape(Ellipse())
                .padding(7)
                .accessibilityHidden(true)
            }
    }
}

/// The look switching (For Him <-> For Her, or leaving the Packs tab) would flip every colour in
/// one frame. Instead the screen as it was fades out over the new look: a snapshot of the window,
/// laid on top and dissolved. Call it just before the change.
@MainActor
enum LookCrossfade {
    /// A fade is under way (its snapshot is still on screen).
    private static var active = false

    /// Fade unless one is already running (the change it covers is this one).
    static func runIfIdle() {
        if !active { run() }
    }

    static func run(duration: Double = 0.35) {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        guard let window = windows.first(where: \.isKeyWindow) ?? windows.first,
              let snapshot = window.snapshotView(afterScreenUpdates: false) else { return }
        snapshot.frame = window.bounds
        snapshot.isUserInteractionEnabled = false
        window.addSubview(snapshot)
        active = true
        UIView.animate(withDuration: Demo.seconds(duration), delay: 0, options: [.curveEaseOut, .allowUserInteraction, .beginFromCurrentState]) {
            snapshot.alpha = 0
        } completion: { _ in
            snapshot.removeFromSuperview()
            active = false
        }
    }
}

/// The rip of a For Her pack: the same always-dark stage, vault and explosion, lit in the vanity's
/// rose and champagne instead of the kit's mint and volt, on a plum-black ground. Set by RipView.
enum VanityStageLight {
    /// The ground under the vault.
    static let stage = Color(hex: 0x0E080B)
    /// The decision panel's face.
    static let panel = Color(hex: 0x1F161C)
    /// The light up to rare (the kit's mint here).
    static let rose = Color(hex: 0xF2B8C0)
    /// The light for epic and legendary (the kit's volt here).
    static let champagne = Color(hex: 0xF6D7B0)
    /// Sell back and wins (the kit's ice and green here): rose gold.
    static let roseGold = Color(hex: 0xE8B4A0)
}

extension EnvironmentValues {
    /// The rip on show is a For Her pack's (VanityStageLight).
    @Entry var vanityStage = false
}
