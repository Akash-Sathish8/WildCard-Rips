import SwiftUI

/// First-run hero: the Wildcard card on black, glowing in the brand green, as on
/// ripwildcard.com's hero. Two ghost cards (K, A) stand behind it; the card floats a few points
/// and turns slightly as it does. Reduce Motion holds it still. Web: features/auth/BrandHero.tsx.
struct BrandHero: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geo in
            let h = geo.size.height
            let cardH = h * 0.64
            let ghostH = h * 0.48
            ZStack {
                // A pool of green light behind the card.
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
                    // The site's float: 6 s ease-in-out, 10 px up and back; a slight turn with it.
                    let t = reduceMotion ? 0 : context.date.timeIntervalSinceReferenceDate
                    let phase = (1 - cos(t / 6 * 2 * .pi)) / 2
                    Image("BrandCard")
                        .resizable()
                        .scaledToFit()
                        .frame(height: cardH)
                        .rotationEffect(.degrees(-3))
                        .rotation3DEffect(.degrees(sin(t / 6 * 2 * .pi) * 6), axis: (x: 0, y: 1, z: 0), perspective: 0.6)
                        .shadow(color: .black.opacity(0.7), radius: 20, y: 13)
                        .shadow(color: Brand.accent.opacity(0.32), radius: 18)
                        .offset(y: -10 * phase)
                }
            }
            .frame(width: geo.size.width, height: h)
        }
        .accessibilityHidden(true)
    }

    private func ghost(_ letter: String, height: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: 18, style: .continuous)
            .fill(LinearGradient(colors: [Color(hex: 0x0F1A14), Color(hex: 0x08100C)], startPoint: .topLeading, endPoint: .bottomTrailing))
            .overlay {
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .strokeBorder(Brand.accent.opacity(0.2), lineWidth: 2)
            }
            .overlay {
                Text(letter)
                    .font(Font(Brand.archivo(height * 0.3)))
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
