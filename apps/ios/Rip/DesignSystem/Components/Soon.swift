import SwiftUI

/// "Not available yet" / "Coming soon" in the buy bar: the size of the Rip button, outlined, the clock in the accent.
struct SoonLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 8) {
            configuration.icon
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(Theme.positive)
            configuration.title
                .brandDisplay(15, relativeTo: .callout, tracking: Brand.Tracking.button)
                .textCase(.uppercase)
                .foregroundStyle(Theme.textSecondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, minHeight: 54)
        .padding(.horizontal, 12)
        .background(Theme.surfaceRaised, in: .rect(cornerRadius: Theme.radius, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).strokeBorder(Theme.hairline) }
    }
}

/// "Coming soon" on a shelf (a category that isn't launched): a small outlined capsule, the clock in the accent.
struct SoonTag: View {
    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "clock")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(Theme.positive)
            Text("Coming soon")
                .brandDisplay(12, relativeTo: .caption1, tracking: Brand.Tracking.button)
                .textCase(.uppercase)
                .foregroundStyle(Theme.textSecondary)
                .lineLimit(1)
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 32)
        .background(Theme.surfaceRaised, in: .capsule)
        .overlay { Capsule().strokeBorder(Theme.hairline) }
        .accessibilityElement(children: .combine)
    }
}

extension View {
    /// A Coming soon pack's box: drained of colour and dimmed, still on the shelf.
    func comingSoonDimmed(_ soon: Bool) -> some View {
        saturation(soon ? 0.1 : 1).brightness(soon ? -0.3 : 0)
    }
}
