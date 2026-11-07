import SwiftUI

/// What to do with the pull: sell back, keep in the vault, or ship.
struct DecisionPanel: View {
    let pull: PullView
    let decision: RipModel.Decision
    var onSell: () -> Void
    var onVault: () -> Void
    var onVerify: () -> Void
    var onAgain: () -> Void
    var onDone: () -> Void
    var onDismissError: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            header
            switch decision {
            case let .sold(amount):
                outcome(icon: "checkmark.circle.fill", tint: Theme.positive, title: "Sold for \(amount.formatted)", detail: "Added to your balance.")
            case .vaulted:
                outcome(icon: "archivebox.fill", tint: Theme.stageText, title: "In your vault", detail: "Sell it back or ship it any time.")
            default:
                choices
            }
        }
        .padding(.horizontal, 20)
        .padding(.top, 20)
        .padding(.bottom, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28, style: .continuous)
                .fill(Color(hex: 0x111113))
                .overlay {
                    UnevenRoundedRectangle(topLeadingRadius: 28, topTrailingRadius: 28, style: .continuous)
                        .strokeBorder(Theme.stageHairline)
                }
                .ignoresSafeArea(edges: .bottom)
        }
        .animation(Motion.standard, value: decision)
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                RarityChip(rarity: pull.rarity, onStage: true)
                Spacer()
                Button(action: onVerify) {
                    Label("Provably fair", systemImage: "checkmark.shield")
                        .font(.ripCaption)
                        .foregroundStyle(Theme.stageSecondary)
                }
                .buttonStyle(.pressable)
            }
            Text(pull.item.title)
                .font(.ripHeadline)
                .foregroundStyle(Theme.stageText)
                .lineLimit(2)
            HStack(alignment: .firstTextBaseline, spacing: 18) {
                valueColumn("Market value", pull.fmvAtRevealCents.formatted, Theme.stageText)
                valueColumn("Pack price", pull.priceCents.formatted, Theme.stageSecondary)
                let delta = pull.fmvAtRevealCents - pull.priceCents
                valueColumn("Result", (delta.value >= 0 ? "+" : "") + delta.formatted, delta.value >= 0 ? Theme.positive : Theme.stageSecondary)
            }
        }
    }

    private func valueColumn(_ label: String, _ value: String, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.ripCaption).foregroundStyle(Theme.stageSecondary.opacity(0.8))
            Text(value).font(.ripValueSmall).foregroundStyle(color).lineLimit(1).minimumScaleFactor(0.8)
        }
    }

    private var choices: some View {
        VStack(spacing: 10) {
            if case let .failed(error) = decision {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Theme.caution)
                    Text(error.localizedDescription).font(.ripFootnote).foregroundStyle(Theme.stageText)
                    Spacer(minLength: 0)
                    Button("OK", action: onDismissError).font(.ripFootnote.weight(.semibold)).foregroundStyle(Theme.stageSecondary)
                }
                .padding(12)
                .background(Theme.caution.opacity(0.10), in: .rect(cornerRadius: 12, style: .continuous))
            }

            Button(action: onSell) {
                Text("Sell for \(pull.buyback.offerCents.formatted)").monospacedDigit()
            }
            .buttonStyle(.primary(loading: decision == .working(.sell)))
            .disabled(!pull.buyback.available || isWorking)

            BuybackWindow(offer: pull.buyback)

            HStack(spacing: 10) {
                Button("Keep in vault", action: onVault)
                    .buttonStyle(SecondaryButtonStyle())
                    .disabled(isWorking)
                    .overlay { if decision == .working(.vault) { ProgressView().tint(Theme.stageText) } }
                Button {} label: {
                    HStack(spacing: 6) {
                        Text("Ship")
                        Text("Soon").font(.ripCaption).foregroundStyle(Theme.stageSecondary)
                    }
                }
                .buttonStyle(SecondaryButtonStyle())
                .disabled(true)
            }
        }
    }

    private func outcome(icon: String, tint: Color, title: String, detail: String) -> some View {
        VStack(spacing: 14) {
            HStack(spacing: 12) {
                Image(systemName: icon).font(.title2).foregroundStyle(tint)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.ripHeadline).foregroundStyle(Theme.stageText).monospacedDigit()
                    Text(detail).font(.ripFootnote).foregroundStyle(Theme.stageSecondary)
                }
                Spacer()
            }
            .padding(14)
            .surfaceCard(radius: 16, fill: Color.white.opacity(0.04))
            HStack(spacing: 10) {
                Button("Done", action: onDone).buttonStyle(.secondary)
                Button(action: onAgain) {
                    Text("Open another · \(pull.priceCents.formattedCompact)").monospacedDigit()
                }
                .buttonStyle(.primary)
            }
        }
        .transition(.opacity)
    }

    private var isWorking: Bool {
        if case .working = decision { return true }
        return false
    }
}

/// "100% of value for 1:52" with a depleting bar, live to the second.
struct BuybackWindow: View {
    let offer: BuybackOffer

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let remaining = offer.nextChangeAt.map { max(0, $0.timeIntervalSince(context.date)) }
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(label(remaining: remaining))
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.stageSecondary)
                        .monospacedDigit()
                        .contentTransition(.numericText(countsDown: true))
                    Spacer()
                }
                if let remaining, offer.bps == 10_000 {
                    GeometryReader { geo in
                        Capsule().fill(Color.white.opacity(0.08))
                            .overlay(alignment: .leading) {
                                Capsule().fill(Theme.positive).frame(width: geo.size.width * min(1, remaining / 120))
                            }
                    }
                    .frame(height: 3)
                    .animation(.linear(duration: 1), value: remaining)
                }
            }
        }
    }

    private func label(remaining: TimeInterval?) -> String {
        let pct = Ratio.percent(bps: offer.bps, decimals: 0)
        guard let remaining, let next = offer.nextBps else { return "\(pct) of market value" }
        if remaining <= 0 { return "Offer updating…" }
        let s = Int(remaining.rounded(.up))
        let time = s >= 3600 ? "\(s / 3600)h \((s % 3600) / 60)m" : String(format: "%d:%02d", s / 60, s % 60)
        return "\(pct) of market value for \(time), then \(Ratio.percent(bps: next, decimals: 0))"
    }
}
