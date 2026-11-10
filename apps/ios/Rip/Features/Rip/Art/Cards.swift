import SwiftUI

/// Proportions of the item card (the Collection tab's detail view).
enum CardMetrics {
    static let aspect: CGFloat = 0.68
    static let corner: CGFloat = 18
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

/// The face-up card: the bottle on a tinted stage, with a collector label below.
struct ItemFrontCard: View {
    let item: ItemCard
    let rarity: Rarity
    var tilt: CGSize = .zero
    /// Extra liquid lean, -1...1, for the swing after a flip.
    var slosh: CGFloat = 0

    var body: some View {
        let spec = item.bottle
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            VStack(spacing: 0) {
                // Stage
                ZStack {
                    LinearGradient(colors: [Color(hex: 0x1C1C20), Color(hex: 0x0C0C0E)], startPoint: .top, endPoint: .bottom)
                    RadialGradient(
                        colors: [spec.juice.opacity(0.30), spec.juice.opacity(0.06), .clear],
                        center: UnitPoint(x: 0.5 + tilt.width * 0.06, y: 0.62), startRadius: 0, endRadius: w * 0.62
                    )
                    // Plinth line the bottle stands on
                    Rectangle()
                        .fill(LinearGradient(colors: [.clear, Color.white.opacity(0.16), .clear], startPoint: .leading, endPoint: .trailing))
                        .frame(height: max(h / 400, 0.75))
                        .frame(maxHeight: .infinity, alignment: .bottom)
                        .padding(.bottom, h * 0.05)
                    ItemVisual(item: item, tilt: tilt, slosh: slosh)
                        .padding(.top, h * 0.07)
                        .padding(.bottom, h * 0.05)
                        .padding(.horizontal, w * 0.14)
                        .frame(maxHeight: .infinity, alignment: .bottom)
                }
                .overlay(alignment: .topLeading) {
                    if let badge = item.highlightBadge {
                        Text(badge.uppercased())
                            .font(.system(size: w * 0.036, weight: .semibold))
                            .tracking(w * 0.004)
                            .foregroundStyle(rarity.highlight)
                            .padding(.horizontal, w * 0.03)
                            .padding(.vertical, w * 0.014)
                            .background(rarity.color.opacity(0.16), in: .capsule)
                            .overlay { Capsule().strokeBorder(rarity.color.opacity(0.35), lineWidth: 0.75) }
                            .padding(w * 0.05)
                    }
                }

                // Label
                VStack(alignment: .leading, spacing: h * 0.004) {
                    Text((item.brand ?? "").uppercased())
                        .font(.system(size: w * 0.04, weight: .semibold))
                        .tracking(w * 0.008)
                        .opacity(0.55)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Text(item.fragranceName ?? item.title)
                        .font(.system(size: w * 0.088, weight: .regular, design: .serif))
                        .lineLimit(1)
                        .minimumScaleFactor(0.55)
                    Text([item.concentration, item.sizeLabel].compactMap(\.self).joined(separator: " · "))
                        .font(.system(size: w * 0.038, weight: .medium))
                        .opacity(0.55)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                .foregroundStyle(Color(hex: 0x141416))
                .padding(.horizontal, w * 0.07)
                .padding(.top, h * 0.028)
                .padding(.bottom, h * 0.032)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(hex: 0xF4F1EA))
                .overlay(alignment: .top) { Rectangle().fill(rarity.color).frame(height: max(h * 0.006, 2)) }
            }
            .clipShape(.rect(cornerRadius: CardMetrics.corner, style: .continuous))
            .overlay {
                // Glint that follows tilt
                RoundedRectangle(cornerRadius: CardMetrics.corner, style: .continuous)
                    .fill(LinearGradient(stops: [
                        .init(color: .white.opacity(0), location: max(0, 0.3 + tilt.width * 0.3)),
                        .init(color: .white.opacity(0.10), location: min(1, 0.45 + tilt.width * 0.3)),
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
