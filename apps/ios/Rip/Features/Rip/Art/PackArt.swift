import SwiftUI

/// Visual identity for a pack tier (Wildcard Brand Kit v1): every pack is the same black box;
/// its edge, seal and glow take the tier's colour, and the higher the tier the more glow and
/// foil. Deuce sage-grey, Jack ice, King volt, Ace the holo foil (the only holo pack). The W mark
/// and the kit wordmark sit on the lid. The vault a pack opens in (VaultFinish) uses the same
/// colours. Both shelves share it. Web: apps/web/src/art/packTheme.ts (same values).
struct PackTheme {
    /// The box: its lit face, its colour, and its shadow side.
    let light: Color
    let base: Color
    let deep: Color
    /// Stamped metal: the seal, rules and small type.
    let foil: Color
    let foilLight: Color
    /// The tier's colour: the pack's name, the W on the lid, the seal ring.
    let tier: Color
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
    /// A cartoon finish: an ink outline round every edge, flat cel shading and a
    /// hard offset shadow, like a sticker. Nil keeps the brand's smooth black box.
    var ink: Color? = nil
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

    /// The printed plate behind the bottle on the front.
    var plate: Color { plateColor ?? deep.mix(with: .black, by: 0.3) }

    /// The tier's colours (brand/wildcard-kit-v1/IMPLEMENTATION.md, Tiers); `palette` (the
    /// shelf) no longer changes the box. Unknown tiers are Jack.
    static func forTier(_ tier: String, palette: String? = nil) -> PackTheme {
        if PackLook.isVanity(palette) { return vanity(tier) }
        // tier colour, foil, foilLight, band, bandLight, glowLight, glowBase, glow strength, numeral, holo.
        let m: (tier: UInt32, foil: UInt32, foilLight: UInt32, band: UInt32, bandLight: UInt32, glowLight: UInt32, glowBase: UInt32, strength: Double, numeral: String, holo: Bool) =
            switch tier.lowercased() {
            case "minis": (0x8FA89A, 0x8FA89A, 0xDCE8E1, 0x5E6F66, 0xB9CBC1, 0x8FA89A, 0x2B3631, 0.55, "2", false) // Deuce
            case "core": (0xE9FF8A, 0xE9FF8A, 0xF7FFD0, 0x9DB44A, 0xF2FFB8, 0xE9FF8A, 0x3E4716, 0.85, "K", false) // King
            case "elite": (0x39FF7A, 0x7CFFC4, 0xE9FF8A, 0x0B2216, 0x39FF7A, 0x39FF7A, 0x0B2216, 1, "A", true) // Ace: holo
            default: (0x5CE1E6, 0x5CE1E6, 0xC9F7F8, 0x2E8E93, 0x9BEEF1, 0x5CE1E6, 0x0F3E40, 0.7, "J", false) // Jack
            }
        return PackTheme(light: Color(hex: 0x2A3A31), base: Color(hex: 0x121C17), deep: Color(hex: 0x0A110D),
                         foil: Color(hex: m.foil), foilLight: Color(hex: m.foilLight),
                         tier: Color(hex: m.tier), holo: m.holo,
                         panelTop: Color(hex: 0x0B2216), panelBottom: Color(hex: 0x050806), numeral: m.numeral,
                         ribbon: Color(hex: m.band), ribbonLight: Color(hex: m.bandLight),
                         glowStrength: m.strength, glowLight: Color(hex: m.glowLight), glowBase: Color(hex: m.glowBase))
    }
}

extension PackTheme {
    /// For Her: the vanity look (blush, berry ink, rose gold). The shelf and the pack page show the
    /// pack's best bottle on a mirrored shelf or in a vanity mirror (VanityShelf.swift) instead of the
    /// box; these colours name the tier and light the page. Tier colours are dual so a name reads on
    /// blush and on the rip's dark stage alike. Web: apps/web/src/art/packTheme.ts (same values).
    static func vanity(_ tier: String) -> PackTheme {
        // tier colour (dark stage | blush), numeral, rose-gold foil.
        let m: (dark: UInt32, light: UInt32, numeral: String, roseGold: Bool) =
            switch tier.lowercased() {
            case "minis": (0xD9C3C9, 0x7D6870, "2", false) // Deuce: mauve
            case "core": (0xE8C48C, 0xA87A3E, "K", false) // King: champagne gold
            case "elite": (0xF3D6CF, 0x8E4B55, "A", true) // Ace: rose-gold foil
            default: (0xF0A9B3, 0x9E4F5B, "J", false) // Jack: rose
            }
        let tier = Theme.dual(m.dark, m.light)
        return PackTheme(light: Color(hex: 0xFFF7F5), base: Color(hex: 0xF7E9E6), deep: Color(hex: 0xE7C9C4),
                         foil: Color(hex: 0xC98E8E), foilLight: Color(hex: 0xF3D6CF),
                         tier: tier, holo: false,
                         panelTop: Color(hex: 0xFFF7F5), panelBottom: Color(hex: 0xF2DFDB), numeral: m.numeral,
                         ribbon: Color(hex: 0xB5737C), ribbonLight: Color(hex: 0xF3D6CF),
                         glowStrength: m.roseGold ? 0.9 : 0.6, glowLight: Color(hex: 0xFFFFFF), glowBase: Color(hex: 0xF3D6CF),
                         goldFoil: m.roseGold, plateColor: Color(hex: 0xF2DFDB))
    }
}

/// Which look a shelf's palette asks for: "rose" (For Her) is the vanity look, everything else the
/// brand's dark.
enum PackLook {
    static func isVanity(_ palette: String?) -> Bool { palette == "rose" }

    static func scheme(_ palette: String?) -> ColorScheme { isVanity(palette) ? .light : .dark }

    /// Rose gold, run across like the holo. Deeper on blush, where the pale highlight would vanish.
    static let goldStops: [Gradient.Stop] = [
        .init(color: Color(hex: 0x8E4B55), location: 0),
        .init(color: Theme.dual(0xC98E8E, 0xA8646E), location: 0.3),
        .init(color: Theme.dual(0xF3D6CF, 0xC98E8E), location: 0.5),
        .init(color: Theme.dual(0xC98E8E, 0xA8646E), location: 0.7),
        .init(color: Color(hex: 0x8E4B55), location: 1),
    ]
    static var goldFoil: LinearGradient {
        LinearGradient(stops: goldStops, startPoint: UnitPoint(x: -0.0915, y: 0.1585), endPoint: UnitPoint(x: 1.0915, y: 0.8415))
    }
    static var goldRing: AngularGradient {
        AngularGradient(colors: [Color(hex: 0x8E4B55), Color(hex: 0xF3D6CF), Color(hex: 0xC98E8E), Color(hex: 0xF3D6CF), Color(hex: 0x8E4B55)], center: .center)
    }
}

/// The brand's dark panel a pack is displayed on, with a pool of the tier's light behind the
/// pack so the box stands off it.
struct PackPanel: View {
    let theme: PackTheme
    /// Where the pack sits on the panel.
    var spot: UnitPoint = .center
    var spotRadius: CGFloat = 220

    var body: some View {
        ZStack {
            LinearGradient(colors: [theme.panelTop, theme.panelBottom], startPoint: .top, endPoint: .bottom)
            RadialGradient(colors: [theme.glowLight.opacity(0.1 + 0.1 * theme.glowStrength), theme.glowLight.opacity(0.04), .clear], center: spot, startRadius: 0, endRadius: spotRadius)
            GuillocheWaves(lines: 22, waves: 2)
                .stroke(theme.foil.opacity(0.05), lineWidth: 0.5)
        }
        .accessibilityHidden(true)
    }
}

/// A stamped foil medallion: scalloped edge, raised rim, the tier numeral pressed into it in the
/// kit's stamp face (Black Ops One).
struct FoilSeal: View {
    let numeral: String
    let foil: Color
    let foilLight: Color
    /// The numeral, pressed dark into the metal.
    let stamp: Color
    /// Ace: the metal is the holo foil.
    var holo = false

    var body: some View {
        GeometryReader { geo in
            let d = min(geo.size.width, geo.size.height)
            let lift = max(d / 90, 0.5)
            let metal = holo
                ? Brand.holoRing
                : AngularGradient(colors: [foil, foilLight, foil, foilLight.opacity(0.9), foil, foilLight, foil], center: .center, angle: .degrees(-35))
            let disc = GuillocheRosette(loops: 22, layers: 1, inner: 0.9, amplitude: 0.1)
            ZStack {
                // Embossing: the same shape pressed a hair down-right in shadow, up-left in light.
                disc.fill(Color.black.opacity(0.45)).offset(x: lift, y: lift * 1.4)
                disc.fill(Color.white.opacity(0.5)).offset(x: -lift * 0.6, y: -lift * 0.6)
                disc.fill(metal)
                Circle().strokeBorder(stamp.opacity(0.55), lineWidth: max(d / 110, 0.5)).padding(d * 0.13)
                Circle().strokeBorder(Color.white.opacity(0.5), lineWidth: max(d / 220, 0.35)).padding(d * 0.13 + max(d / 110, 0.5))
                Circle().strokeBorder(stamp.opacity(0.35), lineWidth: max(d / 260, 0.35)).padding(d * 0.19)
                // Pressed in: a sliver of light shows under the numeral's lower edge.
                let mark = Text(numeral)
                    .font(Font(Brand.blackOpsOne(d * 0.32)))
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
struct BoxSilhouette: Shape {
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
    /// A photo of the pack's best bottle, printed on the front. Without one the seal is the
    /// centrepiece (never a drawn bottle).
    var heroURL: URL?
    /// Device tilt, -1...1: slides the highlight across the box.
    var tilt: CGSize = .zero
    var sheen: Sheen = .still
    /// Every bottle to show in the window, best first. With `rotatesHero` the window cycles
    /// through them; otherwise it shows `heroURL`.
    var heroURLs: [URL] = []
    /// The window shows the pack's best bottles in turn (the pack in the middle of the shelf).
    var rotatesHero = false

    /// Width over height of the whole box, depth included.
    static let aspect: CGFloat = 0.80

    @State private var hero: UIImage?

    init(name: String, tier: String, palette: String? = nil, heroURL: URL? = nil, heroURLs: [URL] = [], tilt: CGSize = .zero, sheen: Sheen = .still, rotatesHero: Bool = false) {
        self.name = name
        self.tier = tier
        self.palette = palette
        self.heroURL = heroURL
        self.tilt = tilt
        self.sheen = sheen
        self.heroURLs = heroURLs
        self.rotatesHero = rotatesHero
        // A photo already in memory is on the box from the first frame.
        _hero = State(initialValue: heroURL.flatMap { ImagePipeline.shared.cached($0) })
    }

    /// Showing several bottles in turn: asked for, more than one to show, and the first one in.
    private var cycling: Bool { rotatesHero && heroURLs.count > 1 && hero != nil }

    var body: some View {
        let theme = PackTheme.forTier(tier, palette: palette)
        GeometryReader { geo in
            let size = geo.size
            ZStack {
                if let ink = theme.ink {
                    // The cartoon's hard offset shadow, like a sticker lifted off the page.
                    BoxSilhouette()
                        .fill(ink.opacity(0.88))
                        .offset(x: size.width * 0.028, y: size.width * 0.034)
                }
                PackFace(theme: theme, name: name, hero: hero, drawsHero: !cycling, size: size)
                    // One flat layer, so leaning and scrolling the box never redraws it.
                    .drawingGroup()
                if cycling {
                    // On its own layer, so changing bottles never redraws the box.
                    let box = BoxGeometry(size: size)
                    RotatingHero(urls: heroURLs, front: box.front, lid: box.lid)
                        .transition(.opacity)
                }
                PackSheen(theme: theme, tilt: tilt, sheen: sheen, size: size)
            }
        }
        .aspectRatio(Self.aspect, contentMode: .fit)
        .animation(Motion.fade, value: hero != nil)
        .animation(Motion.fade, value: cycling)
        .task(id: heroURL) {
            guard let heroURL else { hero = nil; return }
            if let hit = ImagePipeline.shared.cached(heroURL) { hero = hit; return }
            hero = await ImagePipeline.shared.image(for: heroURL)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(name) pack")
    }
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
                .stroke(t.glowLight.opacity(0.07), lineWidth: max(f.width / 240, 0.5))
                .frame(width: f.width * 1.15, height: f.width * 1.15)
                .position(x: f.midX, y: f.minY + f.height * 0.5)
                .mask { Rectangle().frame(width: f.width, height: f.height - box.lid).position(x: f.midX, y: (box.seam + f.maxY) / 2) }

            // The lid: the W in the tier's colour, then the kit wordmark (WILD in bone, CARD in holo).
            HStack(spacing: f.width * 0.035) {
                WildMark()
                    .stroke(t.tierStyle, style: StrokeStyle(lineWidth: f.width * 0.075 * WildMark.stroke, lineCap: .round, lineJoin: .round))
                    .frame(width: f.width * 0.075, height: f.width * 0.075 * WildMark.aspect)
                if let ink = t.ink {
                    // The bone-and-holo wordmark would vanish on ivory: WILD in ink, CARD in gold.
                    let size = f.width * 0.074
                    HStack(spacing: 0) {
                        Text("WILD").foregroundStyle(ink)
                        Text("CARD").foregroundStyle(PackLook.goldFoil)
                    }
                    .font(Font(Brand.russoOne(size)))
                    .tracking(size * 0.03)
                    .lineLimit(1)
                    .fixedSize()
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
            Text(name.uppercased())
                .font(Font(Brand.russoOne(nameSize)))
                .tracking(nameSize * Brand.Tracking.packName)
                .foregroundStyle(t.tierStyle)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(width: f.width * 0.88)
                .position(x: f.midX, y: f.minY + f.height * (hero == nil ? 0.80 : 0.716))

            // A ring round the seal in the tier's colour (holo on Ace), glowing with it.
            let sealD = f.width * (hero == nil ? 0.46 : 0.22)
            Circle()
                .stroke(t.goldFoil ? AnyShapeStyle(PackLook.goldRing) : t.holo ? AnyShapeStyle(Brand.holoRing) : AnyShapeStyle(t.tier), lineWidth: max(sealD * (t.ink == nil ? 0.022 : 0.05), 0.75))
                .frame(width: sealD * 1.08, height: sealD * 1.08)
                .shadow(color: t.glowLight.opacity(0.6 * t.glowStrength), radius: sealD * 0.06)
                .opacity(0.55 + 0.4 * t.glowStrength)
                .position(x: f.midX, y: bandY)
            FoilSeal(numeral: t.numeral, foil: t.foil, foilLight: t.foilLight, stamp: t.ink ?? t.deep.mix(with: .black, by: 0.2), holo: t.holo)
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
            if let ink = t.ink {
                Self.drawCartoon(ctx: ctx, size: size, t: t, box: box, bandY: bandY, ink: ink)
                return
            }

            // Front: colour falling into shade toward the foot, with a soft roll of light
            // across it (coated paper, not metal).
            ctx.fill(Path(f), with: .linearGradient(Gradient(colors: [t.base, t.deep]), startPoint: CGPoint(x: 0, y: f.minY), endPoint: CGPoint(x: 0, y: f.maxY)))
            ctx.fill(Path(f), with: .linearGradient(Gradient(stops: [
                .init(color: .black.opacity(0.22), location: 0),
                .init(color: t.light.opacity(0), location: 0.14),
                .init(color: t.light.opacity(0.34), location: 0.40),
                .init(color: t.light.opacity(0.03), location: 0.62),
                .init(color: .black.opacity(0.20), location: 1),
            ]), startPoint: CGPoint(x: f.minX, y: 0), endPoint: CGPoint(x: f.maxX, y: 0)))

            // Top: the lid, facing the light.
            ctx.fill(box.top, with: .linearGradient(Gradient(colors: [t.light, t.base.mix(with: t.light, by: 0.45)]), startPoint: CGPoint(x: box.dx, y: 0), endPoint: CGPoint(x: f.maxX, y: box.dy)))
            ctx.fill(box.top, with: .color(.white.opacity(0.10)))
            // Side: turned away from it.
            ctx.fill(box.side, with: .linearGradient(Gradient(colors: [t.deep, t.deep.mix(with: .black, by: 0.45)]), startPoint: CGPoint(x: 0, y: f.minY), endPoint: CGPoint(x: 0, y: f.maxY)))

            // The lid: a shade lighter, its lower edge catching light, its shadow on the base.
            let lid = box.band(from: f.minY, to: box.seam)
            ctx.fill(lid.front, with: .color(.white.opacity(0.07)))
            ctx.fill(lid.side, with: .color(.white.opacity(0.05)))
            let shadow = box.band(from: box.seam, to: box.seam + f.height * 0.045)
            let shade = GraphicsContext.Shading.linearGradient(Gradient(colors: [.black.opacity(0.36), .black.opacity(0)]), startPoint: CGPoint(x: 0, y: box.seam), endPoint: CGPoint(x: 0, y: box.seam + f.height * 0.045))
            ctx.fill(shadow.front, with: shade)
            ctx.fill(shadow.side, with: shade)
            let lip = box.band(from: box.seam - line, to: box.seam)
            ctx.fill(lip.front, with: .color(.white.opacity(0.30)))
            ctx.fill(lip.side, with: .color(.white.opacity(0.12)))
            let cut = box.band(from: box.seam, to: box.seam + line)
            ctx.fill(cut.front, with: .color(.black.opacity(0.5)))
            ctx.fill(cut.side, with: .color(.black.opacity(0.5)))

            // Satin band round the box: bright along its crown, darker at the edges.
            let half = f.height * 0.036
            let band = box.band(from: bandY - half, to: bandY + half)
            let satin = GraphicsContext.Shading.linearGradient(Gradient(stops: [
                .init(color: t.band.mix(with: .black, by: 0.30), location: 0),
                .init(color: t.band, location: 0.22),
                .init(color: t.bandLight, location: 0.46),
                .init(color: t.band, location: 0.72),
                .init(color: t.band.mix(with: .black, by: 0.38), location: 1),
            ]), startPoint: CGPoint(x: 0, y: bandY - half), endPoint: CGPoint(x: 0, y: bandY + half))
            ctx.fill(band.front, with: satin)
            ctx.fill(band.side, with: satin)
            ctx.fill(band.side, with: .color(.black.opacity(0.38)))
            // Its shadow on the box, just under it.
            let under = box.band(from: bandY + half, to: bandY + half + line * 2)
            ctx.fill(under.front, with: .color(.black.opacity(0.28)))
            ctx.fill(under.side, with: .color(.black.opacity(0.28)))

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

extension BoxBody {
    /// The ivory look: flat cel-shaded faces (lit top, mid front, shaded side), one hard stripe of
    /// light, a chunky satin band and an ink line round every edge.
    static func drawCartoon(ctx: GraphicsContext, size: CGSize, t: PackTheme, box: BoxGeometry, bandY: CGFloat, ink: Color) {
        let f = box.front
        let heavy = max(size.width / 62, 1.2)
        let thin = heavy * 0.55

        ctx.fill(Path(f), with: .color(t.base))
        // One hard stripe of light across the front, the way a cartoon draws gloss.
        let stripe = Path { p in
            p.move(to: CGPoint(x: f.minX + f.width * 0.16, y: f.minY))
            p.addLine(to: CGPoint(x: f.minX + f.width * 0.30, y: f.minY))
            p.addLine(to: CGPoint(x: f.minX + f.width * 0.12, y: f.maxY))
            p.addLine(to: CGPoint(x: f.minX - f.width * 0.02, y: f.maxY))
            p.closeSubpath()
        }
        var clipped = ctx
        clipped.clip(to: Path(f))
        clipped.fill(stripe, with: .color(t.light.opacity(0.9)))
        ctx.fill(box.top, with: .color(t.light))
        ctx.fill(box.side, with: .color(t.deep))

        // The lid: a step lighter, a crisp shadow line under it.
        let lid = box.band(from: f.minY, to: box.seam)
        ctx.fill(lid.front, with: .color(t.light.opacity(0.55)))
        let drop = box.band(from: box.seam, to: box.seam + f.height * 0.03)
        ctx.fill(drop.front, with: .color(t.deep.opacity(0.7)))
        ctx.fill(drop.side, with: .color(ink.opacity(0.12)))

        // Satin band: flat colour, one highlight line along its crown, darker on the side.
        let half = f.height * 0.045
        let band = box.band(from: bandY - half, to: bandY + half)
        ctx.fill(band.front, with: .color(t.band))
        ctx.fill(band.side, with: .color(t.band.mix(with: .black, by: 0.3)))
        let crown = box.band(from: bandY - half * 0.45, to: bandY - half * 0.15)
        ctx.fill(crown.front, with: .color(t.bandLight.opacity(0.85)))

        // Ink: inner edges thin, the outline heavy.
        let edges = Path { p in
            p.move(to: CGPoint(x: f.minX, y: f.minY)); p.addLine(to: CGPoint(x: f.maxX, y: f.minY))
            p.move(to: CGPoint(x: f.maxX, y: f.minY)); p.addLine(to: CGPoint(x: f.maxX, y: f.maxY))
        }
        ctx.stroke(edges, with: .color(ink), style: StrokeStyle(lineWidth: thin, lineCap: .round, lineJoin: .round))
        ctx.stroke(lid.front, with: .color(ink), lineWidth: thin)
        ctx.stroke(lid.side, with: .color(ink), lineWidth: thin)
        ctx.stroke(band.front, with: .color(ink), lineWidth: thin)
        ctx.stroke(band.side, with: .color(ink), lineWidth: thin)
        ctx.stroke(box.silhouette, with: .color(ink), style: StrokeStyle(lineWidth: heavy, lineCap: .round, lineJoin: .round))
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
            arch.fill(Color.black.opacity(0.45)).offset(x: -line * 0.7, y: -line * 0.7)
            arch.fill(LinearGradient(colors: [t.plate, t.plate.mix(with: .black, by: 0.35)], startPoint: .top, endPoint: .bottom))
            RadialGradient(colors: [t.glowLight.opacity(0.1 + 0.12 * t.glowStrength), t.glowLight.opacity(0.04), .clear], center: UnitPoint(x: 0.5, y: 0.62), startRadius: 0, endRadius: plateW * 0.62)
                .clipShape(arch)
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
    let urls: [URL]
    let front: CGRect
    let lid: CGFloat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var images: [UIImage] = []
    @State private var index = 0

    var body: some View {
        let plate = HeroPlate.plate(front: front, lid: lid)
        let w = plate.rect.width
        let h = plate.rect.height
        ZStack {
            if images.indices.contains(index) {
                Image(uiImage: images[index])
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
                    .frame(maxWidth: w * 0.72, maxHeight: h * 0.80, alignment: .bottom)
                    .frame(width: w, height: h * 0.92, alignment: .bottom)
                    .id(index)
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
        .task(id: urls) {
            var loaded: [UIImage] = []
            for url in urls {
                if let image = await ImagePipeline.shared.image(for: url) { loaded.append(image) }
            }
            images = loaded
            index = 0
            guard loaded.count > 1 else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(2.4))
                guard !Task.isCancelled else { return }
                withAnimation(.timingCurve(0.23, 1, 0.32, 1, duration: 0.6)) { index = (index + 1) % loaded.count }
            }
        }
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
                        swept ? .easeInOut(duration: 1.3).delay(1.4 + delay) : .linear(duration: 0.01).delay(3.4)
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
