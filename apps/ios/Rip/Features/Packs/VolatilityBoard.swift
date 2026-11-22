import SwiftUI

// The volatility board: each tier's value range and its chance at the chosen level, as bars.
// The ranges come from the pool and never move between levels; only the odds do. No average
// return anywhere: players see tiers, ranges and chances, which is what the draw really uses.

/// A tier's value span in this pack's pool.
struct TierRange: Hashable {
    let rarity: Rarity
    let low: Cents
    let high: Cents

    /// "$20 – $29", whole dollars (low rounded down, high up), or one figure when they meet.
    var label: String {
        let lo = Cents(low.value / 100 * 100)
        let hi = Cents((high.value + 99) / 100 * 100)
        return lo == hi ? lo.formattedCompact : "\(lo.formattedCompact) – \(hi.formattedCompact)"
    }
}

extension PackDetail {
    /// Tiers this pool actually holds, top tier first.
    var tierRanges: [TierRange] {
        var spans: [Rarity: (Cents, Cents)] = [:]
        for row in odds {
            let v = row.item.fmvCents
            if let s = spans[row.rarity] {
                spans[row.rarity] = (min(s.0, v), max(s.1, v))
            } else {
                spans[row.rarity] = (v, v)
            }
        }
        return spans.map { TierRange(rarity: $0.key, low: $0.value.0, high: $0.value.1) }.sorted { $0.rarity > $1.rarity }
    }

    /// A tier's chance at a level, in ppm.
    func chance(_ rarity: Rarity, at level: Volatility) -> Int {
        rarityOdds(at: level).first { $0.rarity == rarity }?.probabilityPpm ?? 0
    }

    /// The biggest chance any tier has at any offered level: the bars share one scale, so
    /// switching levels shows the odds really moving.
    var boardScalePpm: Int {
        let levels = volatilityOptions.filter(\.available).map(\.id)
        let peak = levels.flatMap { rarityOdds(at: $0).map(\.probabilityPpm) }.max() ?? 1_000_000
        return max(peak, 1)
    }
}

extension Volatility {
    /// Lit bars on the meter.
    var heat: Int {
        switch self {
        case .steady: 1
        case .classic: 2
        case .wild: 3
        }
    }
}

/// "12.1%", "<0.1%", "0%": one decimal, like a board.
private func boardPercent(_ ppm: Int) -> String {
    if ppm == 0 { return "0%" }
    if ppm < 1_000 { return "<0.1%" }
    return String(format: "%.1f%%", Double(ppm) / 10_000)
}

/// Three rising bars, lit in Signal Green up to the level: Steady 1, Classic 2, Wild 3.
struct VolatilityMeter: View {
    let level: Volatility
    var height: CGFloat = 14

    var body: some View {
        HStack(alignment: .bottom, spacing: 2.5) {
            ForEach(1...3, id: \.self) { i in
                RoundedRectangle(cornerRadius: 1.5, style: .continuous)
                    .fill(i <= level.heat ? Brand.accent : Theme.hairlineStrong)
                    .frame(width: 4, height: height * (0.45 + 0.275 * CGFloat(i - 1)))
            }
        }
        .frame(height: height, alignment: .bottom)
        .animation(Motion.snappy, value: level)
        .accessibilityHidden(true)
    }
}

/// The tier's stamp: solid tier colour, Vault Black label in the kit's stamp face.
struct TierStamp: View {
    let rarity: Rarity

    var body: some View {
        Text(rarity.label)
            .lineLimit(1)
            .fixedSize()
            .brandStamp(12, relativeTo: .caption1, tracking: 0.08)
            // Pressed dark into the tier colour on both looks.
            .foregroundStyle(Color(hex: 0x07120C))
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(rarity.color, in: .rect(cornerRadius: 5, style: .continuous))
    }
}

/// The board: one row per tier, top tier first.
struct VolatilityBoard: View {
    let detail: PackDetail
    let level: Volatility

    var body: some View {
        let ranges = detail.tierRanges
        let scale = detail.boardScalePpm
        VStack(spacing: 0) {
            ForEach(Array(ranges.enumerated()), id: \.element.rarity) { i, range in
                TierRow(range: range, ppm: detail.chance(range.rarity, at: level), scalePpm: scale, isTop: i == 0)
                if i < ranges.count - 1 { Hairline() }
            }
        }
        .padding(.horizontal, 16)
        .surfaceCard(radius: Theme.radiusLarge)
        .animation(Motion.standard, value: level)
    }
}

private struct TierRow: View {
    let range: TierRange
    let ppm: Int
    let scalePpm: Int
    /// The top tier's chance reads in its colour: the number people look for.
    let isTop: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .center, spacing: 8) {
                VStack(alignment: .leading, spacing: 6) {
                    TierStamp(rarity: range.rarity)
                    Text(range.label)
                        .font(.ripSubheadline.monospacedDigit())
                        .foregroundStyle(Theme.textSecondary)
                        .numberFit()
                }
                AdaptiveSpacer()
                Text(boardPercent(ppm))
                    .font(.system(.title2, design: .monospaced).weight(.semibold))
                    .foregroundStyle(ppm == 0 ? Theme.textTertiary : isTop ? range.rarity.color : Theme.textPrimary)
                    .contentTransition(.numericText(value: Double(ppm)))
                    .numberFit()
                    .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
            }
            GeometryReader { geo in
                let fraction = min(1, CGFloat(ppm) / CGFloat(scalePpm))
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.hairline)
                    Capsule()
                        .fill(range.rarity.color)
                        // A sliver stays visible for any tier that can land.
                        .frame(width: ppm == 0 ? 0 : max(6, geo.size.width * fraction))
                }
            }
            .frame(height: 5)
        }
        .padding(.vertical, 14)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(range.rarity.label), \(range.label.replacingOccurrences(of: "–", with: "to")), \(boardPercent(ppm)) chance")
    }
}

/// On the pack page: which level this pack will rip at, and its board. Tap to change.
struct VolatilityPanel: View {
    let detail: PackDetail
    let level: Volatility
    let onChange: () -> Void

    var body: some View {
        let choosable = detail.volatilityOptions.filter(\.available).count > 1
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .center, spacing: 10) {
                Text("Volatility")
                    .brandDisplay(15, relativeTo: .headline, tracking: Brand.Tracking.label * 0.5)
                    .foregroundStyle(Theme.textPrimary)
                Spacer(minLength: 8)
                if choosable {
                    Button(action: onChange) {
                        HStack(spacing: 8) {
                            VolatilityMeter(level: level, height: 12)
                            Text(level.label).font(.ripSubheadline.weight(.semibold))
                            Image(systemName: "chevron.down").font(.caption.weight(.bold))
                        }
                        .foregroundStyle(Theme.textPrimary)
                        .padding(.horizontal, 12)
                        .frame(minHeight: 36)
                        .background(Theme.surfaceRaised, in: .capsule)
                        .overlay { Capsule().strokeBorder(Theme.hairlineStrong) }
                        .contentShape(.capsule)
                    }
                    .buttonStyle(.pressable)
                    .accessibilityLabel("Volatility, \(level.label)")
                    .accessibilityHint("Choose Steady, Classic or Wild")
                }
            }
            VolatilityBoard(detail: detail, level: level)
                .contentShape(.rect)
                .onTapGesture { if choosable { onChange() } }
            Text(level.caption)
                .font(.ripFootnote)
                .foregroundStyle(Theme.textTertiary)
                .animation(Motion.fade, value: level)
        }
    }
}

/// "Choose your volatility": preview each level's board, then apply one.
struct VolatilitySheet: View {
    let detail: PackDetail
    let current: Volatility
    let onApply: (Volatility) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var preview: Volatility
    @Namespace private var track

    init(detail: PackDetail, current: Volatility, onApply: @escaping (Volatility) -> Void) {
        self.detail = detail
        self.current = current
        self.onApply = onApply
        _preview = State(initialValue: current)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack(alignment: .center) {
                    Text("Choose your volatility")
                        .brandDisplay(22, relativeTo: .title2)
                        .foregroundStyle(Theme.textPrimary)
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 12)
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(Theme.textPrimary)
                            .frame(width: 36, height: 36)
                            .background(Theme.surfaceRaised, in: .circle)
                            .overlay { Circle().strokeBorder(Theme.hairlineStrong) }
                            .frame(width: 44, height: 44)
                            .contentShape(.circle)
                    }
                    .buttonStyle(.pressable)
                    .accessibilityLabel("Close")
                }

                segments

                HStack(spacing: 10) {
                    VolatilityMeter(level: preview)
                    Text(preview.caption)
                        .font(.ripBody)
                        .foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .animation(Motion.fade, value: preview)

                VolatilityBoard(detail: detail, level: preview)

                Text("Each tier's value range stays the same. Only the odds change. Odds update with inventory.")
                    .font(.ripFootnote)
                    .foregroundStyle(Theme.textTertiary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 20)
            .padding(.top, 20)
            .padding(.bottom, 12)
        }
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom) {
            Button(preview == current ? "Keep \(preview.label)" : "Apply \(preview.label)") {
                onApply(preview)
                dismiss()
            }
            .buttonStyle(.primary)
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 8)
            .background(Theme.background)
        }
        .background(Theme.background)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(Theme.background)
    }

    /// Steady / Classic / Wild on a track; the Signal Green thumb slides to the pick.
    private var segments: some View {
        HStack(spacing: 0) {
            ForEach(detail.volatilityOptions) { o in
                let on = o.id == preview
                Button {
                    withAnimation(Motion.snappy) { preview = o.id }
                } label: {
                    Text(o.label)
                        .brandDisplay(14, relativeTo: .subheadline, tracking: Brand.Tracking.button * 0.6)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .foregroundStyle(on ? Theme.onInk : Theme.textSecondary)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background {
                            if on {
                                Capsule()
                                    .fill(Brand.accent)
                                    .shadow(color: Brand.glow.color, radius: Brand.glow.radius)
                                    .matchedGeometryEffect(id: "thumb", in: track)
                            }
                        }
                        .contentShape(.capsule)
                }
                .buttonStyle(.plain)
                .disabled(!o.available)
                .opacity(o.available ? 1 : 0.35)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(4)
        .background(Theme.surface, in: .capsule)
        .overlay { Capsule().strokeBorder(Theme.hairlineStrong) }
        .hapticFeedback(.selection, trigger: preview)
    }
}
