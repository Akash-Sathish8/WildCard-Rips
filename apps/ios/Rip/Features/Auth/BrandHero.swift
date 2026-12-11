import SwiftUI

/// First-run hero: the kit's Holo logo (the tilted Vault Card) on black, in a soft pool of white
/// light, as on ripwildcard.com's hero. Two ghost cards (K, A) stand behind it; the logo floats a
/// few points. Reduce Motion holds it still. The logo is used as the kit asks: its own tilt, no
/// added shadow, glow or turn. Web: features/auth/BrandHero.tsx.
struct BrandHero: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geo in
            let h = geo.size.height
            // The logo file is square with the card filling about 89% of its height.
            let logoH = h * 0.64 / 0.89
            let ghostH = h * 0.48
            ZStack {
                // A pool of white light behind the card.
                RadialGradient(colors: [Brand.accent.opacity(0.16), Brand.accent.opacity(0.05), .clear],
                               center: .center, startRadius: 0, endRadius: max(geo.size.width, h) * 0.62)
                    .padding(-h * 0.35)

                ghost("K", height: ghostH)
                    .rotationEffect(.degrees(-14))
                    .offset(x: -ghostH * 0.79 * 0.78, y: ghostH * 0.04)
                ghost("A", height: ghostH)
                    .rotationEffect(.degrees(12))
                    .offset(x: ghostH * 0.79 * 0.78, y: -ghostH * 0.04)

                TimelineView(.animation(paused: reduceMotion)) { context in
                    // The site's float: 6 s ease-in-out, 10 px up and back.
                    let t = reduceMotion ? 0 : context.date.timeIntervalSinceReferenceDate
                    let phase = (1 - cos(t / 6 * 2 * .pi)) / 2
                    Image("BrandCard")
                        .resizable()
                        .interpolation(.high)
                        .scaledToFit()
                        .frame(height: logoH)
                        .offset(y: -10 * phase)
                }
            }
            .frame(width: geo.size.width, height: h)
        }
        .accessibilityHidden(true)
    }

    private func ghost(_ letter: String, height: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: 18, style: .continuous)
            .fill(LinearGradient(colors: [Theme.surfaceRaised, Color(hex: 0x0E0E0F)], startPoint: .topLeading, endPoint: .bottomTrailing))
            .overlay {
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .strokeBorder(Brand.accent.opacity(0.2), lineWidth: 2)
            }
            .overlay {
                Text(letter)
                    .font(.system(size: height * 0.3, weight: .medium))
                    .foregroundStyle(Brand.accent.opacity(0.26))
            }
            .frame(width: height * 5 / 6.3, height: height)
            .shadow(color: .black.opacity(0.5), radius: 20, y: 10)
    }
}

#Preview {
    BrandHero()
        .frame(height: 340)
        .background(Theme.background)
}
