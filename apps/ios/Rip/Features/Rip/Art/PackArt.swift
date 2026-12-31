import SwiftUI

/// Visual identity for a pack tier. Minimal (12/11): every For Him pack is the same graphite box
/// in a plain metal: Deuce steel, Jack silver, King gold, Ace platinum with the holo seal (its one
/// colour). For Her's boxes are pearl, rose only on the seal and the W. The W mark and the kit
/// wordmark sit on the lid. Web: apps/web/src/art/packTheme.ts (same values).
struct PackTheme {
    /// The box: its lit face, its colour, and its shadow side.
    let light: Color
    let base: Color
    let deep: Color
    /// Stamped metal: the seal, rules and small type.
    let foil: Color
    let foilLight: Color
    /// The name on the box (and the W, unless `mark` is set).
    let tier: Color
    /// The W on the lid, where it differs from the name (web: PackTheme.mark).
    var mark: Color? = nil
    /// Ace: name, W, seal and ring in the holo foil instead of a flat colour.
    var holo = false
    /// The dark panel a pack is shown on.
    let panelTop: Color
    let panelBottom: Color
    /// The card's mark, stamped in the seal: 2, J, K, A.
    let numeral: String
    /// The satin band round the box, in the tier's colour.
    var ribbon: Color?
    var ribbonLight: Color?
    /// How strongly the box's edges and the light round it glow, 0...1: brighter up the tiers.
    var glowStrength: Double = 0.7
    /// The light round the pack and on its edges (the shelf glow), in the tier's colour.
    var glowLight: Color = Brand.accent
    var glowBase: Color = Brand.accent
    /// What the box is shaded with: black on the brand's dark box, berry on the vanity box
    /// (black shadows on blush read as grime).
    var shade: Color = .black
    /// The numeral pressed into the seal; defaults to the box's shadow colour.
    var stamp: Color? = nil
    /// The vanity box (For Her): the wordmark is drawn in rose gold, since the bone-and-holo one
    /// vanishes on blush.
    var vanity = false
    /// Rose-gold foil (the For Her Ace) instead of the holo or a flat colour.
    var goldFoil = false
    /// The arched window behind the bottle; defaults to the box's shadow colour.
    var plateColor: Color? = nil

    var band: Color { ribbon ?? foil }
    var bandLight: Color { ribbonLight ?? foilLight }

    /// The tier's colour as a fill: the holo foil on Ace.
    var tierStyle: AnyShapeStyle {
        if goldFoil { return AnyShapeStyle(PackLook.goldFoil) }
        return holo ? AnyShapeStyle(Brand.holo) : AnyShapeStyle(tier)
    }

    /// The W on the lid: the mark's colour, or the holo / rose gold on the Aces.
    var markStyle: AnyShapeStyle {
        if goldFoil { return AnyShapeStyle(PackLook.goldFoil) }
        return holo ? AnyShapeStyle(Brand.holo) : AnyShapeStyle(mark ?? tier)
    }

    /// The ring round the seal: the tier's metal turning round it (holo / rose gold on the Aces).
    var ringStyle: AnyShapeStyle {
        if goldFoil { return AnyShapeStyle(PackLook.goldRing) }
        if holo { return AnyShapeStyle(Brand.holoRing) }
        return AnyShapeStyle(AngularGradient(colors: [foilLight, foil, foilLight, foil, foilLight], center: .center))
    }

    /// The name on the box: the tier's colour, hot-foil stamped (a sheen of the foil across it)
    /// on the vanity box.
    var nameStyle: AnyShapeStyle {
        guard vanity, !goldFoil else { return tierStyle }
        return AnyShapeStyle(LinearGradient(stops: [
            .init(color: tier, location: 0),
            .init(color: tier.mix(with: foil, by: 0.55), location: 0.42),
            .init(color: foil.mix(with: foilLight, by: 0.3), location: 0.5),
            .init(color: tier.mix(with: foil, by: 0.55), location: 0.58),
            .init(color: tier, location: 1),
        ], startPoint: .leading, endPoint: .trailing))
    }

    /// The printed plate behind the bottle on the front.
    var plate: Color { plateColor ?? deep.mix(with: .black, by: 0.3) }

    /// The tier's metals; `palette` "rose" (For Her) is the pearl box. Unknown tiers are Jack.
    static func forTier(_ tier: String, palette: String? = nil) -> PackTheme {
        if PackLook.isVanity(palette) { return vanity(tier) }
        // foil, foilLight, band, bandLight, glowLight (the light round the box), glow strength, numeral.
        let m: (foil: UInt32, foilLight: UInt32, band: UInt32, bandLight: UInt32, glowLight: UInt32, strength: Double, numeral: String) =
            switch tier.lowercased() {
            case "minis": (0x8E8E93, 0xE5E5EA, 0x48484A, 0xAEAEB2, 0xAEAEB2, 0.18, "2") // Deuce: steel
            case "core": (0xC9A96E, 0xF1E3C4, 0x7D6438, 0xE0C48E, 0xE0C48E, 0.26, "K") // King: gold
            case "elite": (0xE5E5EA, 0xFFFFFF, 0x2C2C2E, 0xE5E5EA, 0xFFFFFF, 0.3, "A") // Ace: platinum, the holo seal
            default: (0xC7C7CC, 0xFFFFFF, 0x636366, 0xD1D1D6, 0xD1D1D6, 0.22, "J") // Jack: silver
            }
        return PackTheme(light: Color(hex: 0x3A3A3C), base: Color(hex: 0x1C1C1E), deep: Color(hex: 0x0E0E0F),
                         foil: Color(hex: m.foil), foilLight: Color(hex: m.foilLight),
                         tier: Color(hex: m.foilLight), mark: Color(hex: m.foil), holo: tier.lowercased() == "elite",
                         panelTop: Color(hex: 0x1C1C1E), panelBottom: Color(hex: 0x000000), numeral: m.numeral,
                         ribbon: Color(hex: m.band), ribbonLight: Color(hex: m.bandLight),
                         glowStrength: m.strength, glowLight: Color(hex: m.glowLight), glowBase: Color(hex: 0x2C2C2E))
    }
}

extension PackTheme {
    /// For Her: a pearl box shaded in graphite on the same black page; the tier's rose is the W,
    /// the seal and the rules only (Deuce mauve, Jack rose, King champagne, Ace rose gold with an
    /// opal seal). Web: apps/web/src/art/packTheme.ts vanityTheme (same values).
    static func vanity(_ tier: String) -> PackTheme {
        // ink (the W), foil, foilLight, glow, glow strength, numeral, rose gold.
        let m: (ink: UInt32, foil: UInt32, foilLight: UInt32, glow: UInt32, strength: Double, numeral: String, roseGold: Bool) =
            switch tier.lowercased() {
            case "minis": (0x7D6870, 0xA8929B, 0xEBDDE1, 0xD9C3C9, 0.5, "2", false) // Deuce: mauve
            case "core": (0xA87A3E, 0xC39752, 0xF3E2C0, 0xE8C48C, 0.75, "K", false) // King: champagne
            case "elite": (0x8E4B55, 0xC27F7E, 0xF8DCD2, 0xF0B8B0, 1, "A", true) // Ace: rose gold, an opal seal
            default: (0x9E4F5B, 0xD27F8D, 0xF8D3D8, 0xF0A9B3, 0.6, "J", false) // Jack: rose
            }
        return PackTheme(light: Color(hex: 0xFFFFFF), base: Color(hex: 0xF2F2F7), deep: Color(hex: 0xC7C7CC),
                         foil: Color(hex: m.foil), foilLight: Color(hex: m.foilLight),
                         tier: Color(hex: 0x1C1C1E), mark: Color(hex: m.ink), holo: false,
                         panelTop: Color(hex: 0x1C1C1E), panelBottom: Color(hex: 0x000000), numeral: m.numeral,
                         ribbon: Color(hex: 0xD1D1D6), ribbonLight: Color(hex: 0xFFFFFF),
                         glowStrength: m.strength * 0.3, glowLight: Color(hex: m.glow), glowBase: Color(hex: 0x2C2C2E),
                         shade: Color(hex: 0x3A3A3C), stamp: Color(hex: m.ink).mix(with: Color(hex: 0x1C1C1E), by: 0.45), vanity: true,
                         goldFoil: m.roseGold, plateColor: Color(hex: 0x1C1C1E))
    }
}

/// Which box a shelf's palette asks for: "rose" (For Her) is the pearl box. One look: the app is
/// dark on both shelves.
enum PackLook {
    static func isVanity(_ palette: String?) -> Bool { palette == "rose" }

    /// The app's appearance for a shelf: dark for both since the minimal pass.
    static func scheme(_ palette: String?) -> ColorScheme { .dark }

    /// Rose gold, run across like the holo, deep enough to read on pearl (web: GOLD_STOPS).
    static let goldStops: [Gradient.Stop] = [
        .init(color: Color(hex: 0x8E4B55), location: 0),
        .init(color: Color(hex: 0xB06A6E), location: 0.28),
        .init(color: Color(hex: 0xE2A99F), location: 0.5),
        .init(color: Color(hex: 0xB06A6E), location: 0.72),
        .init(color: Color(hex: 0x8E4B55), location: 1),
    ]
    static var goldFoil: LinearGradient {
        LinearGradient(stops: goldStops, startPoint: UnitPoint(x: -0.0915, y: 0.1585), endPoint: UnitPoint(x: 1.0915, y: 0.8415))
    }
    /// Opal: blush, peach, lilac and mint turning round the vanity Ace's seal, For Her's answer to
    /// the holo. Web: drawPack.ts OPAL_RING.
    static var opalRing: AngularGradient {
        AngularGradient(colors: [0xF6C4D2, 0xFBE1C8, 0xDCCBF2, 0xCDEEE0, 0xF9D6E6, 0xE9C6F0, 0xF6C4D2].map { Color(hex: $0) }, center: .center, angle: .degrees(-35))
    }
    static var goldRing: AngularGradient {
        AngularGradient(colors: [Color(hex: 0x8E4B55), Color(hex: 0xF3D6CF), Color(hex: 0xC98E8E), Color(hex: 0xF3D6CF), Color(hex: 0x8E4B55)], center: .center)
    }
}

/// The graphite panel a pack is displayed on, with a pool of the tier's light behind the pack so
/// the box stands off it (web: .pk-hero --spot-*).
struct PackPanel: View {
    let theme: PackTheme
    /// Where the pack sits on the panel.
    var spot: UnitPoint = .center
    var spotRadius: CGFloat = 220

    var body: some View {
        ZStack {
            LinearGradient(colors: [theme.panelTop, theme.panelBottom], startPoint: .top, endPoint: .bottom)
            RadialGradient(colors: [theme.glowLight.opacity(0.3), theme.glowBase.opacity(0.1), theme.glowBase.opacity(0)], center: spot, startRadius: 0, endRadius: spotRadius)
            GuillocheWaves(lines: 22, waves: 2)
                .stroke(theme.foil.opacity(0.05), lineWidth: 0.5)
        }
        .accessibilityHidden(true)
    }
}

/// A stamped foil medallion: scalloped edge, raised rim, the tier numeral pressed into it in the
/// stamp face (Brand.stampFont).
struct FoilSeal: View {
    let numeral: String
    let foil: Color
    let foilLight: Color
    /// The numeral, pressed dark into the metal.
    let stamp: Color
    /// Ace: the metal is the holo foil.
    var holo = false
    /// The emboss shadow's colour (berry on the vanity box).
    var shade: Color = .black
    /// A metal of its own (the vanity Ace's opal) in place of the foil or the holo.
    var ring: AngularGradient? = nil

    var body: some View {
        GeometryReader { geo in
            let d = min(geo.size.width, geo.size.height)
            let lift = max(d / 90, 0.5)
            let metal = ring ?? (holo
                ? Brand.holoRing
                : AngularGradient(colors: [foil, foilLight, foil, foilLight.opacity(0.9), foil, foilLight, foil], center: .center, angle: .degrees(-35)))
            let disc = GuillocheRosette(loops: 22, layers: 1, inner: 0.9, amplitude: 0.1)
            ZStack {
                // Embossing: the same shape pressed a hair down-right in shadow, up-left in light.
                disc.fill(shade.opacity(0.45)).offset(x: lift, y: lift * 1.4)
                disc.fill(Color.white.opacity(0.5)).offset(x: -lift * 0.6, y: -lift * 0.6)
                disc.fill(metal)
                Circle().strokeBorder(stamp.opacity(0.55), lineWidth: max(d / 110, 0.5)).padding(d * 0.13)
                Circle().strokeBorder(Color.white.opacity(0.5), lineWidth: max(d / 220, 0.35)).padding(d * 0.13 + max(d / 110, 0.5))
                Circle().strokeBorder(stamp.opacity(0.35), lineWidth: max(d / 260, 0.35)).padding(d * 0.19)
                // Pressed in: a sliver of light shows under the numeral's lower edge.
                let mark = Text(numeral)
                    .font(Font(Brand.stampFont(d * 0.32)))
                mark.foregroundStyle(Color.white.opacity(0.45)).offset(y: lift * 0.9)
                mark.foregroundStyle(stamp.opacity(0.88))
            }
            .frame(width: d, height: d)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

/// The box's proportions: a rigid lidded box seen from the front and a little above and
/// to the left, so its top and right side show. All of it follows from the frame it's given.
nonisolated struct BoxGeometry: Sendable {
    let size: CGSize

    /// How far the top and side recede, right and up.
    var dx: CGFloat { size.width * 0.105 }
    var dy: CGFloat { size.height * 0.068 }
    /// The face you read.
    var front: CGRect { CGRect(x: 0, y: dy, width: size.width - dx, height: size.height - dy) }
    /// The lid covers the top of the box down to here.
    var lid: CGFloat { front.height * 0.19 }
    var seam: CGFloat { front.minY + lid }

    var top: Path {
        Path { p in
            p.move(to: CGPoint(x: 0, y: dy))
            p.addLine(to: CGPoint(x: front.maxX, y: dy))
            p.addLine(to: CGPoint(x: size.width, y: 0))
            p.addLine(to: CGPoint(x: dx, y: 0))
            p.closeSubpath()
        }
    }

    var side: Path {
        Path { p in
            p.move(to: CGPoint(x: front.maxX, y: dy))
            p.addLine(to: CGPoint(x: size.width, y: 0))
            p.addLine(to: CGPoint(x: size.width, y: size.height - dy))
            p.addLine(to: CGPoint(x: front.maxX, y: size.height))
            p.closeSubpath()
        }
    }

    var silhouette: Path {
        Path { p in
            p.move(to: CGPoint(x: 0, y: dy))
            p.addLine(to: CGPoint(x: dx, y: 0))
            p.addLine(to: CGPoint(x: size.width, y: 0))
            p.addLine(to: CGPoint(x: size.width, y: size.height - dy))
            p.addLine(to: CGPoint(x: front.maxX, y: size.height))
            p.addLine(to: CGPoint(x: 0, y: size.height))
            p.closeSubpath()
        }
    }

    /// A horizontal band on the front between two heights, and the same band carried
    /// round onto the side.
    func band(from y0: CGFloat, to y1: CGFloat) -> (front: Path, side: Path) {
        let front = Path(CGRect(x: 0, y: y0, width: self.front.width, height: y1 - y0))
        let side = Path { p in
            p.move(to: CGPoint(x: self.front.maxX, y: y0))
            p.addLine(to: CGPoint(x: size.width, y: y0 - dy))
            p.addLine(to: CGPoint(x: size.width, y: y1 - dy))
            p.addLine(to: CGPoint(x: self.front.maxX, y: y1))
            p.closeSubpath()
        }
        return (front, side)
    }
}

/// The outline of the whole box.
nonisolated struct BoxSilhouette: Shape {
    func path(in rect: CGRect) -> Path {
        BoxGeometry(size: rect.size).silhouette.offsetBy(dx: rect.minX, dy: rect.minY)
    }
}

/// A pack: the brand's black cologne gift box, banded in its tier's colour and closed with a
/// foil seal. The box is still; light moves over it.
struct PackArt: View {
    /// How the light on the box behaves.
    enum Sheen: Equatable {
        /// A fixed highlight.
        case still
        /// Every few seconds a band of light sweeps across. `delay` staggers packs that
        /// share a screen, so they don't flash in unison.
        case idle(delay: Double)
    }

    let name: String
    let tier: String
    var palette: String? = nil
    /// The pack's best items, best first. The first with a 3D model of its own is on the front;
    /// with none the seal is the centrepiece (web: frontOf).
    private let best: [ModelNamed]
    /// Device tilt, -1...1: slides the highlight across the box.
    var tilt: CGSize = .zero
    var sheen: Sheen = .still
    /// The window shows the pack's best bottles in turn (the pack in the middle of the shelf).
    var rotatesHero = false

    /// Width over height of the whole box, depth included.
    static let aspect: CGFloat = 0.80

    /// The still on the front, and whose it is.
    @State private var front: Front?
    private struct Front {
        let item: ModelNamed
        let image: UIImage
    }

    init(name: String, tier: String, palette: String? = nil, best: [any Pictured] = [], tilt: CGSize = .zero, sheen: Sheen = .still, rotatesHero: Bool = false) {
        self.name = name
        self.tier = tier
        self.palette = palette
        self.best = best.compactMap(\.modelId).map(ModelNamed.init)
        self.tilt = tilt
        self.sheen = sheen
        self.rotatesHero = rotatesHero
        // A still already in memory is on the box from the first frame.
        _front = State(initialValue: Self.drawn(self.best).first.flatMap { item in
            ItemStills.shared.ready(item).flatMap { $0.isGift ? nil : Front(item: item, image: $0.image) }
        })
    }

    /// Showing several bottles in turn: asked for, more than one to show, and the first one in.
    private var cycling: Bool { rotatesHero && shown.count > 1 && hero != nil }

    /// Those with a model of their own: a gift box is never what a pack promises.
    private static func drawn(_ best: [ModelNamed]) -> [ModelNamed] { best.filter { ItemStills.shared.has($0) } }
    private var shown: [ModelNamed] { Self.drawn(best) }
    /// Only ever this pack's: a reused box doesn't keep the last one's item.
    private var hero: UIImage? { front?.item == shown.first ? front?.image : nil }

    var body: some View {
        let theme = PackTheme.forTier(tier, palette: palette)
        GeometryReader { geo in
            let size = geo.size
            ZStack {
                PackFace(theme: theme, name: name, hero: hero, drawsHero: !cycling, size: size)
                    // One flat layer, so leaning and scrolling the box never redraws it.
                    .drawingGroup()
                if cycling, let hero {
                    // On its own layer, so changing bottles never redraws the box.
                    let box = BoxGeometry(size: size)
                    RotatingHero(items: shown, first: hero, front: box.front, lid: box.lid)
                        .id(shown)
                        .transition(.opacity)
                }
                PackSheen(theme: theme, tilt: tilt, sheen: sheen, size: size)
            }
        }
        .aspectRatio(Self.aspect, contentMode: .fit)
        .animation(Motion.fade, value: hero != nil)
        .animation(Motion.fade, value: cycling)
        .task(id: FrontKey(best: best, still: shown.first.flatMap { ItemStills.shared.url($0) })) {
            guard let item = await ItemStills.shared.front(of: best) else { return }
            await ItemStills.shared.follow(item) { if !$0.isGift { front = Front(item: item, image: $0.image) } }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name) pack")
    }
}

private struct FrontKey: Equatable {
    let best: [ModelNamed]
    /// The front's address: changes when the site's list is in, or has a new still of it.
    let still: URL?
}

/// Everything about the box that stays still: its three faces, the lid, the band, the
/// print and the seal.
private struct PackFace: View {
    let theme: PackTheme
    let name: String
    let hero: UIImage?
    /// False while the bottle is drawn turning on a layer above.
    var drawsHero = true
    let size: CGSize

    var body: some View {
        let t = theme
        let box = BoxGeometry(size: size)
        let f = box.front
        // The band sits low under the bottle when there is one, and across the middle
        // behind the big seal when there isn't.
        let bandY = f.minY + f.height * (hero == nil ? 0.47 : 0.872)
        ZStack {
            BoxBody(theme: t, box: box, bandY: bandY)

            // Security print pressed into the front, below the lid.
            GuillocheRosette(loops: 11, layers: 6, inner: 0.30, amplitude: 0.16)
                .stroke((t.vanity ? t.shade : t.glowLight).opacity(0.07), lineWidth: max(f.width / 240, 0.5))
                .frame(width: f.width * 1.15, height: f.width * 1.15)
                .position(x: f.midX, y: f.minY + f.height * 0.5)
                .mask { Rectangle().frame(width: f.width, height: f.height - box.lid).position(x: f.midX, y: (box.seam + f.maxY) / 2) }

            // The lid: the W in the tier's colour, then the kit wordmark (WILD in bone, CARD in holo).
            HStack(spacing: f.width * 0.035) {
                WildMark()
                    .stroke(t.markStyle, style: StrokeStyle(lineWidth: f.width * 0.075 * WildMark.stroke, lineCap: .round, lineJoin: .round))
                    .frame(width: f.width * 0.075, height: f.width * 0.075 * WildMark.aspect)
                if t.vanity {
                    // The bone-and-holo wordmark would vanish on blush: its shape in rose gold.
                    Image("Wordmark")
                        .renderingMode(.template)
                        .resizable()
                        .interpolation(.high)
                        .scaledToFit()
                        .foregroundStyle(PackLook.goldFoil)
                        .frame(width: f.width * 0.42, height: f.width * 0.0876)
                } else {
                    Image("Wordmark")
                        .resizable()
                        .interpolation(.high)
                        .scaledToFit()
                        .frame(width: f.width * 0.42, height: f.width * 0.0876)
                }
            }
            .fixedSize()
            .position(x: f.midX, y: f.minY + box.lid * 0.5)

            if let hero {
                HeroPlate(theme: t, image: drawsHero ? hero : nil, front: f, lid: box.lid)
                    .transition(.opacity)
            }

            let nameSize = f.width * (hero == nil ? 0.1 : 0.088)
            Text(name)
                .font(Font(Brand.displayFont(nameSize)))
                .tracking(nameSize * Brand.Tracking.packName)
                .foregroundStyle(t.nameStyle)
                // Debossed into the blush: a berry shadow under the foil keeps even its palest stop whole.
                .shadow(color: t.vanity ? t.shade.opacity(0.4) : .clear, radius: nameSize * 0.025, y: nameSize * 0.035)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(width: f.width * 0.88)
                .position(x: f.midX, y: f.minY + f.height * (hero == nil ? 0.80 : 0.716))

            // A ring round the seal in the tier's colour (holo on Ace), glowing with it.
            let sealD = f.width * (hero == nil ? 0.46 : 0.22)
            Circle()
                .stroke(t.ringStyle, lineWidth: max(sealD * 0.022, 0.75))
                .frame(width: sealD * 1.08, height: sealD * 1.08)
                .shadow(color: t.glowLight.opacity(0.6 * t.glowStrength), radius: sealD * 0.06)
                .opacity(0.55 + 0.4 * t.glowStrength)
                .position(x: f.midX, y: bandY)
            FoilSeal(numeral: t.numeral, foil: t.foil, foilLight: t.foilLight, stamp: t.stamp ?? t.deep.mix(with: .black, by: 0.2), holo: t.holo, shade: t.shade, ring: t.goldFoil ? PackLook.opalRing : nil)
                .frame(width: sealD, height: sealD)
                .position(x: f.midX, y: bandY)
        }
        .frame(width: size.width, height: size.height)
    }
}

/// The box itself: front, top and side, the lid's seam and the satin band.
private struct BoxBody: View {
    let theme: PackTheme
    let box: BoxGeometry
    let bandY: CGFloat

    var body: some View {
        let t = theme
        let box = box
        let bandY = bandY
        Canvas { ctx, size in
            let f = box.front
            let line = max(size.width / 200, 0.6)
            let sh = t.shade

            // Front: colour falling into shade toward the foot, with a soft roll of light
            // across it (coated paper, not metal).
            ctx.fill(Path(f), with: .linearGradient(Gradient(colors: [t.base, t.deep]), startPoint: CGPoint(x: 0, y: f.minY), endPoint: CGPoint(x: 0, y: f.maxY)))
            ctx.fill(Path(f), with: .linearGradient(Gradient(stops: [
                .init(color: sh.opacity(0.22), location: 0),
                .init(color: t.light.opacity(0), location: 0.14),
                .init(color: t.light.opacity(0.34), location: 0.40),
                .init(color: t.light.opacity(0.03), location: 0.62),
                .init(color: sh.opacity(0.20), location: 1),
            ]), startPoint: CGPoint(x: f.minX, y: 0), endPoint: CGPoint(x: f.maxX, y: 0)))

            // Vanity: mother-of-pearl, blush turning champagne and lilac across the front.
            if t.vanity {
                ctx.fill(Path(f), with: .linearGradient(Gradient(stops: [
                    .init(color: Color(hex: 0xFFD9E4).opacity(0.32), location: 0),
                    .init(color: Color(hex: 0xF7E6CF).opacity(0.26), location: 0.38),
                    .init(color: Color(hex: 0xE6DCF4).opacity(0.28), location: 0.7),
                    .init(color: Color(hex: 0xFFD9E4).opacity(0.22), location: 1),
                ]), startPoint: CGPoint(x: f.minX, y: f.minY), endPoint: CGPoint(x: f.maxX, y: f.maxY)))
            }

            // Top: the lid, facing the light.
            ctx.fill(box.top, with: .linearGradient(Gradient(colors: [t.light, t.base.mix(with: t.light, by: 0.45)]), startPoint: CGPoint(x: box.dx, y: 0), endPoint: CGPoint(x: f.maxX, y: box.dy)))
            ctx.fill(box.top, with: .color(.white.opacity(0.10)))
            // Side: turned away from it.
            ctx.fill(box.side, with: .linearGradient(Gradient(colors: [t.deep, t.deep.mix(with: sh, by: 0.45)]), startPoint: CGPoint(x: 0, y: f.minY), endPoint: CGPoint(x: 0, y: f.maxY)))

            // The lid: a shade lighter, its lower edge catching light, its shadow on the base.
            let lid = box.band(from: f.minY, to: box.seam)
            ctx.fill(lid.front, with: .color(.white.opacity(0.07)))
            ctx.fill(lid.side, with: .color(.white.opacity(0.05)))
            let shadow = box.band(from: box.seam, to: box.seam + f.height * 0.045)
            let shade = GraphicsContext.Shading.linearGradient(Gradient(colors: [sh.opacity(0.36), sh.opacity(0)]), startPoint: CGPoint(x: 0, y: box.seam), endPoint: CGPoint(x: 0, y: box.seam + f.height * 0.045))
            ctx.fill(shadow.front, with: shade)
            ctx.fill(shadow.side, with: shade)
            let lip = box.band(from: box.seam - line, to: box.seam)
            ctx.fill(lip.front, with: .color(.white.opacity(0.30)))
            ctx.fill(lip.side, with: .color(.white.opacity(0.12)))
            let cut = box.band(from: box.seam, to: box.seam + line)
            ctx.fill(cut.front, with: .color(sh.opacity(0.5)))
            ctx.fill(cut.side, with: .color(sh.opacity(0.5)))

            // Satin band round the box: bright along its crown, darker at the edges.
            let half = f.height * 0.036
            let band = box.band(from: bandY - half, to: bandY + half)
            let satin = GraphicsContext.Shading.linearGradient(Gradient(stops: [
                .init(color: t.band.mix(with: sh, by: 0.30), location: 0),
                .init(color: t.band, location: 0.22),
                .init(color: t.bandLight, location: 0.46),
                .init(color: t.band, location: 0.72),
                .init(color: t.band.mix(with: sh, by: 0.38), location: 1),
            ]), startPoint: CGPoint(x: 0, y: bandY - half), endPoint: CGPoint(x: 0, y: bandY + half))
            ctx.fill(band.front, with: satin)
            ctx.fill(band.side, with: satin)
            ctx.fill(band.side, with: .color(sh.opacity(0.38)))
            // Its shadow on the box, just under it.
            let under = box.band(from: bandY + half, to: bandY + half + line * 2)
            ctx.fill(under.front, with: .color(sh.opacity(0.28)))
            ctx.fill(under.side, with: .color(sh.opacity(0.28)))

            // Edges glow the tier's colour: the lid's front edge brightest, the near corner fading
            // down, and a fine rim round the whole box.
            let g = t.glowStrength
            let glow = t.glowLight
            ctx.fill(Path(CGRect(x: f.minX, y: f.minY - line * 0.5, width: f.width, height: line)), with: .color(glow.mix(with: .white, by: 0.35).opacity(0.5 + 0.35 * g)))
            ctx.fill(Path(CGRect(x: f.maxX - line * 0.5, y: f.minY, width: line, height: f.height)), with: .linearGradient(Gradient(colors: [glow.opacity(0.25 + 0.4 * g), glow.opacity(0.04)]), startPoint: CGPoint(x: 0, y: f.minY), endPoint: CGPoint(x: 0, y: f.maxY)))
            ctx.stroke(box.silhouette, with: .color(glow.opacity(0.12 + 0.2 * g)), lineWidth: line * 0.8)
        }
        .frame(width: box.size.width, height: box.size.height)
    }
}

/// The pack's best bottle, printed on the front in an arched plate.
private struct HeroPlate: View {
    let theme: PackTheme
    /// nil while the bottle is drawn turning on its own layer: the plate stays.
    let image: UIImage?
    let front: CGRect
    let lid: CGFloat

    /// The plate's frame on the box, and its arch. Shared with the turning bottle.
    static func plate(front: CGRect, lid: CGFloat) -> (rect: CGRect, arch: UnevenRoundedRectangle, line: CGFloat) {
        let plateW = front.width * 0.62
        let top = front.minY + lid + front.height * 0.04
        let plateH = front.minY + front.height * 0.648 - top
        let arch = UnevenRoundedRectangle(cornerRadii: RectangleCornerRadii(topLeading: plateW * 0.47, bottomLeading: plateW * 0.05, bottomTrailing: plateW * 0.05, topTrailing: plateW * 0.47), style: .continuous)
        return (CGRect(x: front.midX - plateW / 2, y: top, width: plateW, height: plateH), arch, max(front.width / 170, 0.6))
    }

    var body: some View {
        let t = theme
        let plate = Self.plate(front: front, lid: lid)
        let plateW = plate.rect.width
        let plateH = plate.rect.height
        let top = plate.rect.minY
        let arch = plate.arch
        let line = plate.line
        ZStack {
            // Pressed in: shadow on the upper-left lip, light on the lower-right.
            arch.fill(Color.white.opacity(0.28)).offset(x: line, y: line)
            arch.fill(t.shade.opacity(0.45)).offset(x: -line * 0.7, y: -line * 0.7)
            arch.fill(LinearGradient(colors: [t.plate, t.plate.mix(with: t.shade, by: 0.35)], startPoint: .top, endPoint: .bottom))
            RadialGradient(colors: [t.glowLight.opacity(0.1 + 0.12 * t.glowStrength), t.glowLight.opacity(0.04), .clear], center: UnitPoint(x: 0.5, y: 0.62), startRadius: 0, endRadius: plateW * 0.62)
                .clipShape(arch)
            if !t.vanity {
                // A display light behind the bottle: dark glass (Club de Nuit, Absolu Aventus) reads against it.
                RadialGradient(colors: [Color.white.opacity(0.2), Color.white.opacity(0.07), .clear], center: UnitPoint(x: 0.5, y: 0.58), startRadius: 0, endRadius: plateW * 0.58)
                    .clipShape(arch)
            }
            if t.vanity {
                // Velvet under a vitrine light: a soft pool from above, darker toward the floor.
                RadialGradient(colors: [Color(hex: 0xFFC9D6).opacity(0.26), Color(hex: 0xFFC9D6).opacity(0.08), .clear], center: UnitPoint(x: 0.5, y: 0.18), startRadius: 0, endRadius: plateW * 0.75)
                    .clipShape(arch)
                LinearGradient(stops: [.init(color: t.shade.opacity(0), location: 0.7), .init(color: t.shade.opacity(0.35), location: 1)], startPoint: .top, endPoint: .bottom)
                    .clipShape(arch)
            }
            arch.strokeBorder(LinearGradient(colors: [t.foil.opacity(0.9), t.foilLight, t.foil.opacity(0.7)], startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: line)
            arch.inset(by: line * 3).strokeBorder(t.foil.opacity(0.35), lineWidth: line * 0.6)
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
                    .frame(maxWidth: plateW * 0.72, maxHeight: plateH * 0.80, alignment: .bottom)
                    .frame(width: plateW, height: plateH * 0.92, alignment: .bottom)
            }
        }
        .frame(width: plateW, height: plateH)
        .position(x: front.midX, y: top + plateH / 2)
    }
}

/// The window showing the pack's best bottles in turn: each holds for a moment, then the
/// next rises into place. Starts on the best one, the same bottle the still box shows, so
/// switching between the two never jumps.
private struct RotatingHero: View {
    let items: [ModelNamed]
    /// Shown until the others are in.
    let first: UIImage
    let front: CGRect
    let lid: CGFloat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var images: [ModelNamed: UIImage] = [:]
    @State private var current: ModelNamed?

    var body: some View {
        let plate = HeroPlate.plate(front: front, lid: lid)
        let w = plate.rect.width
        let h = plate.rect.height
        ZStack {
            let image = current.flatMap { images[$0] } ?? first
            Group {
                Image(uiImage: image)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
                    .frame(maxWidth: w * 0.72, maxHeight: h * 0.80, alignment: .bottom)
                    .frame(width: w, height: h * 0.92, alignment: .bottom)
                    .id(current ?? items.first)
                    .transition(reduceMotion
                        ? .opacity
                        : .asymmetric(
                            insertion: .opacity.combined(with: .offset(y: h * 0.08)).combined(with: .scale(scale: 0.94, anchor: .bottom)),
                            removal: .opacity.combined(with: .scale(scale: 1.04, anchor: .bottom))
                        ))
            }
        }
        .frame(width: w, height: h)
        .clipShape(plate.arch.inset(by: plate.line))
        .position(x: plate.rect.midX, y: plate.rect.midY)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .task(id: items.map { ItemStills.shared.url($0) }) {
            await ItemStills.shared.follow(items) { images[$0] = $1 }
        }
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(2.4))
                guard !Task.isCancelled, let next = Self.next(after: current ?? items.first, of: items, in: images) else { continue }
                withAnimation(Animation.timingCurve(0.23, 1, 0.32, 1, duration: 0.6).paced) { current = next }
            }
        }
    }

    /// The next one round whose still is in.
    private static func next(after current: ModelNamed?, of items: [ModelNamed], in images: [ModelNamed: UIImage]) -> ModelNamed? {
        let at = current.flatMap(items.firstIndex(of:)) ?? 0
        return (items[(at + 1)...] + items[...at]).first { images[$0] != nil }
    }
}

/// Light on the box: a soft highlight that follows the phone's tilt and the scroll, and
/// (when asked) a band that sweeps across every few seconds.
private struct PackSheen: View {
    let theme: PackTheme
    let tilt: CGSize
    let sheen: PackArt.Sheen
    let size: CGSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let w = size.width
        let h = size.height
        let band = LinearGradient(stops: [
            .init(color: theme.foilLight.opacity(0), location: 0),
            .init(color: theme.foilLight.opacity(0.14), location: 0.3),
            .init(color: .white.opacity(0.30), location: 0.5),
            .init(color: theme.foilLight.opacity(0.14), location: 0.7),
            .init(color: theme.foilLight.opacity(0), location: 1),
        ], startPoint: .leading, endPoint: .trailing)
            .frame(width: w * 0.5, height: h * 1.6)
            .rotationEffect(.degrees(20))
        ZStack {
            // The standing highlight.
            band
                .opacity(0.45)
                .offset(x: w * (-0.18 + tilt.width * 0.42), y: h * tilt.height * 0.08)
                .scrollTransition(.interactive, axis: .vertical) { content, phase in
                    content.offset(x: phase.value * w * 0.45)
                }
            if case let .idle(delay) = sheen, !reduceMotion {
                band
                    .phaseAnimator([false, true]) { content, swept in
                        content.offset(x: swept ? w * 1.15 : -w * 1.15)
                    } animation: { swept in
                        // Sweep across, rest out of sight, then slip back unseen.
                        swept ? Animation.easeInOut(duration: 1.3).delay(1.4 + delay).paced : Animation.linear(duration: 0.01).delay(3.4).paced
                    }
            }
        }
        .frame(width: w, height: h)
        .mask { BoxSilhouette() }
        .blendMode(.plusLighter)
        .allowsHitTesting(false)
    }
}

#Preview {
    HStack {
        PackArt(name: "Jack", tier: "starter").frame(width: 120)
        PackArt(name: "King", tier: "core", sheen: .idle(delay: 0)).frame(width: 120)
        PackArt(name: "Ace", tier: "elite").frame(width: 120)
    }
    .padding()
    .background(.black)
}
