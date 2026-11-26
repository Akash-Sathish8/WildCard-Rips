import SwiftUI

extension View {
    /// A flat card: surface fill plus a hairline. No shadow.
    func surfaceCard(radius: CGFloat = Theme.radius, fill: Color = Theme.surface) -> some View {
        background(fill, in: .rect(cornerRadius: radius, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Theme.hairline)
            }
    }
}

/// Label/value pair used in stat grids.
struct StatView: View {
    let label: String
    let value: String
    var valueColor: Color = Theme.textPrimary

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).eyebrow()
            Text(value)
                .font(.ripValueSmall)
                .foregroundStyle(valueColor)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct Badge: View {
    let text: String
    var tint: Color? = nil

    var body: some View {
        Text(text)
            .font(.ripCaption)
            .foregroundStyle(tint ?? Theme.textSecondary)
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background((tint ?? Theme.textSecondary).opacity(0.10), in: .rect(cornerRadius: 6, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 6, style: .continuous).strokeBorder((tint ?? Theme.textSecondary).opacity(0.18))
            }
    }
}

struct RarityChip: View {
    let rarity: Rarity
    var onStage = false

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(rarity.color).frame(width: 6, height: 6)
            // A hit on the reveal is a moment: the kit's stamp face. Everywhere else, plain.
            if onStage && rarity.isHit {
                Text(rarity.label).lineLimit(1).fixedSize().brandStamp(12, relativeTo: .caption1)
            } else {
                Text(rarity.label).lineLimit(1).fixedSize().font(.ripCaption)
            }
        }
        .foregroundStyle(onStage ? rarity.highlight : rarity.color)
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .background(rarity.color.opacity(onStage ? 0.16 : 0.10), in: .capsule)
        .overlay { Capsule().strokeBorder(rarity.color.opacity(0.28)) }
    }
}

/// The balance pill: one look everywhere (nav bars, the rip stage). Counts smoothly when the
/// balance changes. With an action (Add funds), it's a button. In a navigation bar, place it with
/// `BalanceToolbarItem` so iOS doesn't wrap it in a second, grey glass capsule.
struct BalancePill: View {
    let balance: Cents
    /// Kept for call sites; the pill always draws its own capsule now.
    var framed = true
    var action: (() -> Void)? = nil
    @Environment(\.colorScheme) private var scheme
    /// On a For Her rip the pill takes the stage's plum, not the kit's green surface.
    @Environment(\.vanityStage) private var vanity

    var body: some View {
        if let action {
            Button(action: action) { pill }
                .buttonStyle(.pressable)
                .accessibilityHint("Add funds")
        } else {
            pill
        }
    }

    private var pill: some View {
        HStack(spacing: 6) {
            Image(systemName: "wallet.bifold")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Theme.textSecondary.fixed(scheme))
            Text(balance.formatted)
                .font(.ripSubheadline.weight(.semibold).monospacedDigit())
                .foregroundStyle(Theme.textPrimary.fixed(scheme))
                .contentTransition(.numericText(value: Double(balance.value)))
                .lineLimit(1)
                .fixedSize()
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 44)
        // Resolved here from the look, not left to the bar's host: a bar item can keep the old
        // look after the window switches (For Him <-> For Her) until something redraws the bar.
        .background(vanity ? VanityStageLight.panel : Theme.surfaceRaised.fixed(scheme), in: .capsule)
        .overlay { Capsule().strokeBorder(vanity ? VanityStageLight.rose.opacity(0.14) : Theme.line.fixed(scheme)) }
        .animation(Motion.standard, value: balance)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Balance \(balance.formatted)")
    }
}

struct SectionHeader: View {
    let title: String
    var trailing: String? = nil

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            // The kit's one section label: sage small caps.
            Text(title).eyebrow().accessibilityAddTraits(.isHeader)
            Spacer()
            if let trailing { Text(trailing).font(.ripFootnote).foregroundStyle(Theme.textTertiary) }
        }
    }
}

struct Hairline: View {
    var body: some View { Rectangle().fill(Theme.hairline).frame(height: 1 / UIScreen.main.scale) }
}
