import SwiftUI

struct PackDetailView: View {
    let packId: String
    @Environment(AppModel.self) private var app
    @State private var detail: PackDetail?
    @State private var error: String?
    @State private var ripping = false
    @State private var depositing = false
    @State private var showAllOdds = false
    @State private var tilt = TiltMotion()
    /// Pack hero -> rip stage zoom: you open the pack you were looking at.
    @Namespace private var zoom

    var body: some View {
        ScrollView {
            if let detail {
                content(detail)
            } else if let error {
                ErrorState(message: error) { Task { await load() } }
            } else {
                ProgressView().tint(Theme.textTertiary).padding(.top, 120)
            }
        }
        .background(Theme.background)
        .demoScrollAnchor()
        .navigationTitle(detail?.name ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { BalancePill(balance: app.balance, framed: false) } }
        .safeAreaInset(edge: .bottom) { if let detail { buyBar(detail) } }
        .task { await load() }
        .task {
            #if DEBUG
            if Demo.screen == "rip" {
                try? await Task.sleep(for: .milliseconds(400))
                ripping = true
            }
            #endif
        }
        .onAppear { tilt.start() }
        .onDisappear { tilt.stop() }
        .fullScreenCover(isPresented: $ripping, onDismiss: { Task { await load() } }) {
            if let detail {
                RipView(pack: detail.summary, onClose: { ripping = false }, onAddFunds: {
                    ripping = false
                    Task { try? await Task.sleep(for: .milliseconds(450)); depositing = true }
                })
                .navigationTransition(.zoom(sourceID: "pack-hero", in: zoom))
            }
        }
        .sheet(isPresented: $depositing) { DepositSheet() }
    }

    @ViewBuilder
    private func content(_ d: PackDetail) -> some View {
        let theme = PackTheme.forTier(d.tier)
        VStack(alignment: .leading, spacing: 24) {
            // Hero. The layout size is fixed by the frame alone; decorative layers
            // live in background/overlay so they can never widen the scroll content.
            Color.clear
                .frame(maxWidth: .infinity)
                .frame(height: 320)
                .background {
                    ZStack {
                        LinearGradient(colors: [theme.base, theme.baseDeep], startPoint: .top, endPoint: .bottom)
                        GuillocheRosette(loops: 12, layers: 10, inner: 0.2, amplitude: 0.2)
                            .stroke(theme.foil.opacity(0.07), lineWidth: 0.5)
                            .frame(width: 520, height: 520)
                    }
                }
                .overlay {
                    PackArt(name: d.name, tier: d.tier, price: d.priceCents, tilt: tilt.tilt)
                        .frame(width: 168)
                        .rotation3DEffect(.degrees(Double(tilt.tilt.width) * 8), axis: (0, 1, 0), perspective: 0.6)
                }
            .clipShape(.rect(cornerRadius: Theme.radiusLarge, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: Theme.radiusLarge, style: .continuous).strokeBorder(Theme.hairline) }
            .matchedTransitionSource(id: "pack-hero", in: zoom)

            VStack(alignment: .leading, spacing: 6) {
                Text(d.tier.uppercased()).eyebrow()
                Text(d.name).font(.ripProductDisplay).foregroundStyle(Theme.textPrimary)
                if let desc = d.description {
                    Text(desc).font(.ripBody).foregroundStyle(Theme.textSecondary)
                }
            }

            // Numbers
            VStack(spacing: 14) {
                AdaptiveStack(horizontalAlignment: .leading, spacing: 14) {
                    StatView(label: "Avg. pull value", value: d.evCents.formatted)
                    StatView(label: "Return", value: Ratio.percent(bps: d.evRatioBps))
                }
                Hairline()
                AdaptiveStack(horizontalAlignment: .leading, spacing: 14) {
                    StatView(label: "Beats the price", value: Ratio.percent(ppm: d.chanceAtLeastPricePpm))
                    StatView(label: "Items in pool", value: "\(d.poolSize)")
                }
            }
            .padding(16)
            .surfaceCard()

            // Rarity distribution
            VStack(alignment: .leading, spacing: 12) {
                SectionHeader(title: "Odds by tier")
                RarityBar(rows: d.rarityOdds)
                VStack(spacing: 8) {
                    ForEach(d.rarityOdds.reversed(), id: \.rarity) { row in
                        AdaptiveStack(horizontalAlignment: .leading, spacing: 6) {
                            RarityChip(rarity: row.rarity)
                            AdaptiveSpacer()
                            HStack(spacing: 10) {
                                Text(Ratio.oneIn(ppm: row.probabilityPpm)).font(.ripFootnote).foregroundStyle(Theme.textTertiary).monospacedDigit().numberFit()
                                Text(Ratio.percent(ppm: row.probabilityPpm))
                                    .font(.ripSubheadline.weight(.semibold).monospacedDigit())
                                    .foregroundStyle(Theme.textPrimary)
                                    .numberFit()
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                Text("Tiers compare an item's market value to the pack price: Legendary is 5x or more, Epic 2x to 5x, Rare 1x to 2x.")
                    .font(.ripFootnote)
                    .foregroundStyle(Theme.textTertiary)
            }

            // Every item and its odds
            VStack(alignment: .leading, spacing: 12) {
                SectionHeader(title: "Every item", trailing: "\(d.poolSize) in pool")
                VStack(spacing: 0) {
                    let rows = showAllOdds ? d.odds : Array(d.odds.prefix(6))
                    ForEach(Array(rows.enumerated()), id: \.element.item.id) { i, row in
                        OddsRowView(row: row)
                        if i < rows.count - 1 { Hairline().padding(.leading, 60) }
                    }
                }
                .surfaceCard()
                if d.odds.count > 6 {
                    Button(showAllOdds ? "Show less" : "Show all \(d.odds.count) items") {
                        withAnimation(Motion.standard) { showAllOdds.toggle() }
                    }
                    .buttonStyle(.secondaryCompact)
                }
            }

            // Fairness
            VStack(alignment: .leading, spacing: 12) {
                SectionHeader(title: "Provably fair")
                VStack(alignment: .leading, spacing: 12) {
                    if let f = d.fairness ?? app.fairness {
                        ProofRow(label: "Your next pull is committed to server seed hash", value: f.serverSeedHash)
                        AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .top, spacing: 12) {
                            ProofRow(label: "Client seed", value: f.clientSeed)
                            AdaptiveSpacer()
                            ProofRow(label: "Next nonce", value: "\(f.nextNonce)")
                        }
                    }
                    Text("The draw is fixed by this hash before you pay. Rotate your seed any time to reveal it and check past pulls on your phone.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textTertiary)
                }
                .padding(16)
                .surfaceCard()
            }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 24)
    }

    private func buyBar(_ d: PackDetail) -> some View {
        let affordable = app.balance >= d.priceCents
        return VStack(spacing: 0) {
            Hairline()
            AdaptiveStack(horizontalAlignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(d.priceCents.formatted).font(.ripHeadline.monospacedDigit()).foregroundStyle(Theme.textPrimary).numberFit()
                    Text(affordable ? "Balance \(app.balance.formatted)" : "Balance too low").font(.ripFootnote).foregroundStyle(affordable ? Theme.textTertiary : Theme.caution).monospacedDigit().numberFit()
                }
                .fixedSize(horizontal: true, vertical: false)
                if d.status == .paused {
                    Button("Restocking") {}.buttonStyle(.primary).disabled(true)
                } else if affordable {
                    Button("Open pack") {
                        Haptics.shared.tap()
                        ripping = true
                    }
                    .buttonStyle(.primary)
                } else {
                    Button("Add funds") { depositing = true }.buttonStyle(.primary)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .background(Theme.background)
    }

    private func load() async {
        do {
            detail = try await app.api.pack(id: packId)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct RarityBar: View {
    let rows: [RarityOdds]

    var body: some View {
        GeometryReader { geo in
            HStack(spacing: 2) {
                ForEach(rows.filter { $0.probabilityPpm > 0 }, id: \.rarity) { row in
                    Rectangle()
                        .fill(row.rarity.color)
                        .frame(width: max(3, (geo.size.width - 8) * CGFloat(row.probabilityPpm) / 1_000_000))
                }
            }
        }
        .frame(height: 8)
        .clipShape(.capsule)
        .accessibilityHidden(true)
    }
}

struct OddsRowView: View {
    let row: OddsRow
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            BottleThumb(item: row.item).frame(width: 40)
            AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .top, spacing: 6) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(row.item.title)
                        .font(.ripSubheadline.weight(.medium))
                        .foregroundStyle(Theme.textPrimary)
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Circle().fill(row.rarity.color).frame(width: 6, height: 6)
                        Text(row.item.subtitle).font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                AdaptiveSpacer()
                VStack(alignment: typeSize.isAccessibilitySize ? .leading : .trailing, spacing: 2) {
                    Text(row.item.fmvCents.formatted).font(.ripSubheadline.weight(.semibold).monospacedDigit()).foregroundStyle(Theme.textPrimary).numberFit()
                    Text(Ratio.percent(ppm: row.probabilityPpm)).font(.ripFootnote.monospacedDigit()).foregroundStyle(Theme.textTertiary).numberFit()
                }
                .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .accessibilityElement(children: .combine)
    }
}
