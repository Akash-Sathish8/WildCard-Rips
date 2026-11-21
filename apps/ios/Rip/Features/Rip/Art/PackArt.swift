import SwiftUI

/// Visual identity for a pack tier. Packs are physical objects (gift boxes), so they look
/// the same in light and dark mode.
struct PackTheme {
    /// The box: its lit face, its colour, and its shadow side.
    let light: Color
    let base: Color
    let deep: Color
    /// Stamped metal: the seal, rules and small type.
    let foil: Color
    let foilLight: Color
    /// The pack's name.
    let ink: Color
    /// Small type stamped on the lid.
    let mark: Color
    /// The dark panel a pack is shown on, tinted toward its colour.
    let panelTop: Color
    let panelBottom: Color
    /// The card's mark, stamped in the seal: 2, J, K, A.
    let numeral: String
    /// The satin band round the box. Foil-coloured unless the box itself is foil.
    var ribbon: Color?
    var ribbonLight: Color?

    var band: Color { ribbon ?? foil }
    var bandLight: Color { ribbonLight ?? foilLight }

    /// The printed plate behind the bottle on the front.
    var plate: Color { deep.mix(with: .black, by: 0.62) }

    /// One saturated colour per pack, so no two on a shelf read alike. The standard palette runs
    /// copper, cobalt, emerald, gold; rose (For Her) runs lilac, peony, ruby, plum. The palette
    /// comes from the pack's shelf; names this build doesn't know draw as standard.
    static func forTier(_ tier: String, palette: String? = nil) -> PackTheme {
        if palette == "rose" {
            return switch tier.lowercased() {
            case "minis":
                PackTheme(light: Color(hex: 0xC3A4F6), base: Color(hex: 0x8F68D8), deep: Color(hex: 0x40247C), foil: Color(hex: 0xEDE3FB), foilLight: .white,
                          ink: Color(hex: 0xFBF8FF), mark: Color(hex: 0xEDE3FB), panelTop: Color(hex: 0x130E1E), panelBottom: Color(hex: 0x08060D), numeral: "2")
            case "elite":
                PackTheme(light: Color(hex: 0x9A4FB0), base: Color(hex: 0x561F68), deep: Color(hex: 0x230A2C), foil: Color(hex: 0xE3BD72), foilLight: Color(hex: 0xFBE8BD),
                          ink: Color(hex: 0xF6E5C8), mark: Color(hex: 0xE3BD72), panelTop: Color(hex: 0x120916), panelBottom: Color(hex: 0x070309), numeral: "A")
            case "core":
                PackTheme(light: Color(hex: 0xE04A5F), base: Color(hex: 0xA5122E), deep: Color(hex: 0x4C0613), foil: Color(hex: 0xE8C582), foilLight: Color(hex: 0xFBEBC4),
                          ink: Color(hex: 0xFBEFE0), mark: Color(hex: 0xE8C582), panelTop: Color(hex: 0x18070A), panelBottom: Color(hex: 0x0A0304), numeral: "K")
            default:
                PackTheme(light: Color(hex: 0xF58FB4), base: Color(hex: 0xDB4C83), deep: Color(hex: 0x7B1B43), foil: Color(hex: 0xFBE1EA), foilLight: .white,
                          ink: Color(hex: 0xFFF6F9), mark: Color(hex: 0xFBE1EA), panelTop: Color(hex: 0x1C0C13), panelBottom: Color(hex: 0x0C0508), numeral: "J")
            }
        }
        return switch tier.lowercased() {
        case "minis":
            PackTheme(light: Color(hex: 0xE58A4B), base: Color(hex: 0xB4541E), deep: Color(hex: 0x5B2409), foil: Color(hex: 0xF2D2B0), foilLight: Color(hex: 0xFFF1E2),
                      ink: Color(hex: 0xFFF4EA), mark: Color(hex: 0xF2D2B0), panelTop: Color(hex: 0x1A100A), panelBottom: Color(hex: 0x0A0604), numeral: "2")
        case "elite":
            // The one box with dark type and a dark band: it is gold all over.
            PackTheme(light: Color(hex: 0xF7DE8E), base: Color(hex: 0xCB9B31), deep: Color(hex: 0x94691A), foil: Color(hex: 0xFFE9A6), foilLight: Color(hex: 0xFFFBEA),
                      ink: Color(hex: 0x1C1405), mark: Color(hex: 0x2B1E05), panelTop: Color(hex: 0x15110A), panelBottom: Color(hex: 0x070604), numeral: "A",
                      ribbon: Color(hex: 0x1D1608), ribbonLight: Color(hex: 0x6A5526))
        case "core":
            PackTheme(light: Color(hex: 0x35A877), base: Color(hex: 0x0C6B48), deep: Color(hex: 0x04301F), foil: Color(hex: 0xDCC88A), foilLight: Color(hex: 0xFBF0C8),
                      ink: Color(hex: 0xF3EEDC), mark: Color(hex: 0xDCC88A), panelTop: Color(hex: 0x08160F), panelBottom: Color(hex: 0x030906), numeral: "K")
        default:
            PackTheme(light: Color(hex: 0x5B86F2), base: Color(hex: 0x1F49C2), deep: Color(hex: 0x0A1E5E), foil: Color(hex: 0xCBD6EE), foilLight: Color(hex: 0xF4F7FF),
                      ink: Color(hex: 0xF2F5FF), mark: Color(hex: 0xCBD6EE), panelTop: Color(hex: 0x0B1020), panelBottom: Color(hex: 0x05070F), numeral: "J")
        }
    }
}

/// The dark panel a pack is displayed on: its own colour in shadow, with a pool of light
/// behind the pack so the box stands off it.
struct PackPanel: View {
    let theme: PackTheme
    /// Where the pack sits on the panel.
    var spot: UnitPoint = .center
    var spotRadius: CGFloat = 220

    var body: some View {
        ZStack {
            LinearGradient(colors: [theme.panelTop, theme.panelBottom], startPoint: .top, endPoint: .bottom)
            RadialGradient(colors: [theme.light.opacity(0.30), theme.base.opacity(0.10), .clear], center: spot, startRadius: 0, endRadius: spotRadius)
            GuillocheWaves(lines: 22, waves: 2)
                .stroke(theme.foil.opacity(0.05), lineWidth: 0.5)
        }
        .accessibilityHidden(true)
    }
}

/// A stamped foil medallion: scalloped edge, raised rim, serif tier numeral pressed into it.
struct FoilSeal: View {
    let numeral: String
    let foil: Color
    let foilLight: Color
    /// The numeral, pressed dark into the metal.
    let stamp: Color

    var body: some View {
        GeometryReader { geo in
            let d = min(geo.size.width, geo.size.height)
            let lift = max(d / 90, 0.5)
            let metal = AngularGradient(colors: [foil, foilLight, foil, foilLight.opacity(0.9), foil, foilLight, foil], center: .center, angle: .degrees(-35))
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
                    .font(.system(size: d * 0.3, weight: .semibold, design: .serif))
                    .tracking(d * 0.01)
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

/// A pack: a cologne gift box in its tier's colour, banded with satin and closed with a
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
                .stroke(t.foilLight.opacity(0.16), lineWidth: max(f.width / 240, 0.5))
                .frame(width: f.width * 1.15, height: f.width * 1.15)
                .position(x: f.midX, y: f.minY + f.height * 0.5)
                .blendMode(.overlay)
                .mask { Rectangle().frame(width: f.width, height: f.height - box.lid).position(x: f.midX, y: (box.seam + f.maxY) / 2) }

            Text("WILDCARD")
                .font(.system(size: f.width * 0.05, weight: .semibold))
                .tracking(f.width * 0.02)
                .foregroundStyle(t.mark.opacity(0.92))
                .position(x: f.midX, y: f.minY + box.lid * 0.5)

            if let hero {
                HeroPlate(theme: t, image: drawsHero ? hero : nil, front: f, lid: box.lid)
                    .transition(.opacity)
            }

            Text(name)
                .font(.system(size: f.width * (hero == nil ? 0.112 : 0.102), weight: .regular, design: .serif))
                .foregroundStyle(t.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(width: f.width * 0.88)
                .position(x: f.midX, y: f.minY + f.height * (hero == nil ? 0.80 : 0.716))

            FoilSeal(numeral: t.numeral, foil: t.foil, foilLight: t.foilLight, stamp: t.deep.mix(with: .black, by: 0.2))
                .frame(width: f.width * (hero == nil ? 0.46 : 0.22), height: f.width * (hero == nil ? 0.46 : 0.22))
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

            // Edges: the lid's front edge is brightest, the near corner a touch lit.
            ctx.fill(Path(CGRect(x: f.minX, y: f.minY - line * 0.5, width: f.width, height: line)), with: .color(.white.opacity(0.55)))
            ctx.fill(Path(CGRect(x: f.maxX - line * 0.5, y: f.minY, width: line, height: f.height)), with: .linearGradient(Gradient(colors: [.white.opacity(0.32), .white.opacity(0.06)]), startPoint: CGPoint(x: 0, y: f.minY), endPoint: CGPoint(x: 0, y: f.maxY)))
            ctx.stroke(box.silhouette, with: .color(.black.opacity(0.35)), lineWidth: line * 0.8)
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
            arch.fill(Color.black.opacity(0.45)).offset(x: -line * 0.7, y: -line * 0.7)
            arch.fill(LinearGradient(colors: [t.plate, t.plate.mix(with: .black, by: 0.35)], startPoint: .top, endPoint: .bottom))
            RadialGradient(colors: [t.foilLight.opacity(0.34), t.light.opacity(0.10), .clear], center: UnitPoint(x: 0.5, y: 0.62), startRadius: 0, endRadius: plateW * 0.62)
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
