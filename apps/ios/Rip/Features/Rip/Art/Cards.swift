import SwiftUI

/// Card proportions shared by the back and the front so the flip lines up.
enum CardMetrics {
    static let aspect: CGFloat = 0.68
    static let corner: CGFloat = 18
}

/// The face-down card that rises out of the pack.
struct CardBack: View {
    var tint: Color = Color(hex: 0xBFC4CB)

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            ZStack {
                RoundedRectangle(cornerRadius: CardMetrics.corner, style: .continuous)
                    .fill(LinearGradient(colors: [Color(hex: 0x17181B), Color(hex: 0x0B0B0D)], startPoint: .top, endPoint: .bottom))
                GuillocheRosette(loops: 13, layers: 11, inner: 0.22, amplitude: 0.2)
                    .stroke(tint.opacity(0.20), lineWidth: 0.6)
                    .frame(width: w * 0.92, height: w * 0.92)
                GuillocheWaves(lines: 14, waves: 3)
                    .stroke(tint.opacity(0.08), lineWidth: 0.5)
                    .padding(w * 0.06)
                RoundedRectangle(cornerRadius: CardMetrics.corner - 6, style: .continuous)
                    .strokeBorder(tint.opacity(0.25), lineWidth: 0.75)
                    .padding(w * 0.045)
                Monogram(size: w * 0.2, color: tint)
            }
            .clipShape(.rect(cornerRadius: CardMetrics.corner, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: CardMetrics.corner, style: .continuous).strokeBorder(Color.white.opacity(0.12), lineWidth: 0.75)
            }
        }
        .aspectRatio(CardMetrics.aspect, contentMode: .fit)
    }
}

/// Placeholder brand mark until the product is named: a struck-metal disc with an "R".
struct Monogram: View {
    let size: CGFloat
    var color: Color = .white

    var body: some View {
        ZStack {
            Circle().strokeBorder(color.opacity(0.6), lineWidth: max(size * 0.03, 0.75))
            Circle().strokeBorder(color.opacity(0.25), lineWidth: max(size * 0.015, 0.5)).padding(size * 0.1)
            Text("R")
                .font(.system(size: size * 0.46, weight: .semibold, design: .serif))
                .foregroundStyle(color.opacity(0.85))
        }
        .frame(width: size, height: size)
    }
}

/// The face-up card: the item sitting in a graded holder, with its label.
struct ItemFrontCard: View {
    let item: ItemCard
    let rarity: Rarity
    var tilt: CGSize = .zero

    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            VStack(spacing: 0) {
                // Holder label
                VStack(alignment: .leading, spacing: h * 0.006) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(item.grader ?? "Raw")
                            .font(.system(size: w * 0.05, weight: .bold))
                            .tracking(w * 0.004)
                        Spacer()
                        Text(item.grade ?? "")
                            .font(.system(size: w * 0.075, weight: .bold).monospacedDigit())
                    }
                    Text(item.title)
                        .font(.system(size: w * 0.048, weight: .semibold))
                        .lineLimit(2)
                        .minimumScaleFactor(0.8)
                    Text(item.facts.first { $0.label == "Mint" }?.value ?? item.subtitle)
                        .font(.system(size: w * 0.038, weight: .medium))
                        .opacity(0.6)
                }
                .foregroundStyle(Color(hex: 0x111214))
                .padding(.horizontal, w * 0.06)
                .padding(.vertical, h * 0.03)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(hex: 0xF4F2EC))
                .overlay(alignment: .bottom) { Rectangle().fill(rarity.color).frame(height: max(h * 0.006, 2)) }

                // Coin well
                ZStack {
                    LinearGradient(colors: [Color(hex: 0x1E2024), Color(hex: 0x111215)], startPoint: .top, endPoint: .bottom)
                    Circle()
                        .fill(Color.black.opacity(0.35))
                        .frame(width: w * 0.74, height: w * 0.74)
                    Circle()
                        .strokeBorder(Color.white.opacity(0.08), lineWidth: 1)
                        .frame(width: w * 0.74, height: w * 0.74)
                    CoinArt(metal: item.metal, year: item.year, caption: item.coinCaption, tilt: tilt)
                        .frame(width: w * 0.66)
                }
                .frame(maxHeight: .infinity)
            }
            .clipShape(.rect(cornerRadius: CardMetrics.corner, style: .continuous))
            .overlay {
                // Clear holder edge and a glint that follows tilt
                RoundedRectangle(cornerRadius: CardMetrics.corner, style: .continuous)
                    .fill(LinearGradient(stops: [
                        .init(color: .white.opacity(0), location: max(0, 0.3 + tilt.width * 0.3)),
                        .init(color: .white.opacity(0.14), location: min(1, 0.45 + tilt.width * 0.3)),
                        .init(color: .white.opacity(0), location: min(1, 0.6 + tilt.width * 0.3)),
                    ], startPoint: .topLeading, endPoint: .bottomTrailing))
                    .blendMode(.plusLighter)
                    .allowsHitTesting(false)
            }
            .overlay {
                RoundedRectangle(cornerRadius: CardMetrics.corner, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.22), lineWidth: 1)
            }
        }
        .aspectRatio(CardMetrics.aspect, contentMode: .fit)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(item.title), \(item.subtitle), \(rarity.label)")
    }
}
