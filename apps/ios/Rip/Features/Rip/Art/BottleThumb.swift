import SwiftUI

/// Small product tile for lists and odds: the item on a graphite plate under a soft light.
struct BottleThumb: View {
    let item: ItemCard
    var corner: CGFloat = 8

    var body: some View {
        ZStack {
            // A lighter tile with a neutral pool of light under the item, beside its own colour:
            // a black bottle or wallet still stands out (web: BottleThumb, .pk-thumb).
            Theme.surfacePressed
            RadialGradient(colors: [.white.opacity(0.14), .white.opacity(0)], center: UnitPoint(x: 0.5, y: 0.62), startRadius: 0, endRadius: 30)
            RadialGradient(colors: [item.stageTint.opacity(0.22), .clear], center: UnitPoint(x: 0.5, y: 0.6), startRadius: 0, endRadius: 40)
            ItemVisual(item: item, size: .small).padding(.vertical, 5)
        }
        .aspectRatio(1, contentMode: .fit)
        .clipShape(.rect(cornerRadius: corner, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: corner, style: .continuous).strokeBorder(Color.white.opacity(0.08)) }
        .accessibilityHidden(true)
    }
}
