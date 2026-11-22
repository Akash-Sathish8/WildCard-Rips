import SwiftUI

/// The pack, large, on its panel. It owns the tilt sensor so the phone's motion redraws
/// only this, not the whole page.
private struct PackHero: View {
    let detail: PackDetail
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var tilt = TiltMotion()

    var body: some View {
        let theme = PackTheme.forTier(detail.tier, palette: detail.palette)
        // The layout size is fixed by the frame alone; decorative layers live in
        // background/overlay so they can never widen the scroll content.
        Color.clear
            .frame(maxWidth: .infinity)
            .frame(height: 336)
            .background { PackPanel(theme: theme, spotRadius: 260) }
            .overlay {
                PackArt(name: detail.name, tier: detail.tier, palette: detail.palette, heroURL: detail.topItems.first?.imageUrl,
                        tilt: tilt.tilt, sheen: .idle(delay: 0))
                    .frame(width: 216)
                    .rotation3DEffect(.degrees(Double(tilt.tilt.width) * 8), axis: (0, 1, 0), perspective: 0.6)
            }
            .clipShape(.rect(cornerRadius: Theme.radiusLarge, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: Theme.radiusLarge, style: .continuous).strokeBorder(Theme.hairline) }
            .onAppear { if !reduceMotion { tilt.start() } }
            .onDisappear { tilt.stop() }
    }
}

struct PackDetailView: View {
    let packId: String
    @Environment(AppModel.self) private var app
    @State private var detail: PackDetail?
    @State private var error: String?
    @State private var ripping = false
    @State private var depositing = false
    /// Pay for this box now (the shortfall), then open it.
    @State private var paying = false
    @State private var openAfterPay = false
    @State private var showAllOdds = false
    @State private var showOdds = false
    /// Steady / Classic / Wild, remembered for every pack.
    @AppStorage("packs.volatility") private var chosen: Volatility = .classic

    /// The level a rip uses here: the choice when this pack offers it, else Classic.
    private func level(_ d: PackDetail) -> Volatility { d.effectiveLevel(chosen) }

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
        .hardTopScrollEdge()
        .brandNavigationTitle(detail?.name ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { BalancePill(balance: app.balance, framed: false) { depositing = true } } }
        .safeAreaInset(edge: .bottom) { if let detail { buyBar(detail) } }
        .task { await load() }
        .task {
            #if DEBUG
            if let v = Demo.value("DEMO_VOLATILITY").flatMap(Volatility.init(rawValue:)), Demo.once("volatility") { chosen = v }
            if Demo.sheet == "odds" || Demo.sheet == "fairness", Demo.once("odds-sheet") {
                try? await Task.sleep(for: .milliseconds(600))
                showOdds = true
            }
            if Demo.sheet == "pay", Demo.once("pay-sheet") {
                while detail == nil, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(100)) }
                try? await Task.sleep(for: .milliseconds(400))
                paying = true
            }
            if Demo.screen == "rip", Demo.once("open-rip") {
                try? await Task.sleep(for: .milliseconds(400))
                // A big pool can still be loading: the cover has nothing to show until it's in.
                while detail == nil, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(100)) }
                ripping = true
            }
            #endif
        }
        .fullScreenCover(isPresented: $ripping, onDismiss: { Task { await load(); await app.refresh() } }) {
            if let detail {
                RipView(pack: detail.summary, volatility: level(detail), onClose: { ripping = false }, onAddFunds: {
                    ripping = false
                    // The buy was refused because this copy of the balance was stale: size the payment from the server's.
                    Task {
                        let closed = ContinuousClock.now
                        await app.refresh()
                        try? await Task.sleep(until: closed + .milliseconds(450))
                        paying = true
                    }
                })
                // No zoom transition here: a zoom-presented cover dismissed the rip on its own
                // mid-reveal (5 of 5 recorded runs). Plain slide-up cover until that's solved.
            }
        }
        .sheet(isPresented: $depositing) { DepositSheet() }
        .sheet(isPresented: $paying, onDismiss: {
            if openAfterPay {
                openAfterPay = false
                ripping = true
            }
        }) {
            if let detail {
                DepositSheet(fixedAmount: payAmount(detail), title: detail.name, note: payNote(detail)) { openAfterPay = true }
            }
        }
        .sheet(isPresented: $showOdds) {
            if let detail { PackOddsSheet(detail: detail, level: level(detail), fairness: detail.fairness ?? app.fairness) }
        }
    }

    @ViewBuilder
    private func content(_ d: PackDetail) -> some View {
        VStack(alignment: .leading, spacing: 24) {
            PackHero(detail: d)

            VStack(alignment: .leading, spacing: 6) {
                Text(d.name)
                    .brandDisplay(34, relativeTo: .largeTitle, tracking: Brand.Tracking.packName)
                    .foregroundStyle(PackTheme.forTier(d.tier, palette: d.palette).tierStyle)
                if let desc = d.description {
                    Text(desc).font(.ripBody).foregroundStyle(Theme.textSecondary)
                }
            }

            volatilityPicker(d)

            // Every bottle in the pack
            VStack(alignment: .leading, spacing: 12) {
                SectionHeader(title: "Every item", trailing: "\(d.poolSize) in pool")
                // Lazy: big pools run to hundreds of bottles, each with a photo.
                let groups = OddsGroup.of(d.odds)
                LazyVStack(spacing: 0) {
                    let rows = showAllOdds ? groups : Array(groups.prefix(6))
                    ForEach(Array(rows.enumerated()), id: \.element.row.item.id) { i, group in
                        OddsRowView(row: group.row, count: group.count)
                        if i < rows.count - 1 { Hairline().padding(.leading, 60) }
                    }
                }
                .surfaceCard()
                if groups.count > 6 {
                    Button(showAllOdds ? "Show less" : "Show all") {
                        withAnimation(Motion.standard) { showAllOdds.toggle() }
                    }
                    .buttonStyle(.secondaryCompact)
                }
            }

            // The odds, one tap away.
            Button { showOdds = true } label: {
                HStack(spacing: 4) {
                    Text("Odds by tier")
                    Image(systemName: "info.circle")
                }
                .font(.ripFootnote.weight(.medium))
                .foregroundStyle(Theme.textSecondary)
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(.rect)
            }
            .buttonStyle(.pressable)
            .accessibilityHint("Chance of each tier, and how pulls are verified")
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 24)
    }

    /// Steady / Classic / Wild. Same pack and price; the odds follow the choice and the rip draws
    /// with it. A level the pack doesn't offer yet can't be picked.
    @ViewBuilder
    private func volatilityPicker(_ d: PackDetail) -> some View {
        let options = d.volatilityOptions
        if options.count > 1 {
            let current = options.first { $0.id == level(d) } ?? options[0]
            VStack(spacing: 8) {
                Picker("Odds", selection: Binding(get: { level(d) }, set: { chosen = $0 })) {
                    ForEach(options) { o in
                        Text(o.label).tag(o.id).selectionDisabled(!o.available)
                    }
                }
                .pickerStyle(.segmented)
                .hapticFeedback(.selection, trigger: chosen)
                VStack(spacing: 2) {
                    Text(level(d).caption)
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    Text("\(current.evRatioBps / 100)% average return · \(Int((Double(current.chanceAtLeastPricePpm) / 10_000).rounded()))% beat the price")
                        .font(.ripCaption.monospacedDigit())
                        .foregroundStyle(Theme.textTertiary)
                }
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .animation(Motion.standard, value: chosen)
            }
        }
    }

    private func buyBar(_ d: PackDetail) -> some View {
        let affordable = app.balance >= d.priceCents
        return VStack(spacing: 0) {
            Hairline()
            AdaptiveStack(horizontalAlignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(d.priceCents.formatted)
                        .brandDisplay(18, relativeTo: .headline, tracking: Brand.Tracking.price)
                        .foregroundStyle(Theme.textPrimary)
                        .numberFit()
                    Text(affordable ? "Balance \(app.balance.formatted)" : "Balance too low").font(.ripFootnote).foregroundStyle(affordable ? Theme.textTertiary : Theme.caution).monospacedDigit().numberFit()
                }
                .fixedSize(horizontal: true, vertical: false)
                if d.status == .paused {
                    Button("Restocking") {}.buttonStyle(.primary).disabled(true)
                } else if affordable {
                    Button("Rip pack") {
                        ripping = true
                    }
                    .buttonStyle(.primary)
                } else {
                    Button("Pay \(payAmount(d).formatted) and rip") { paying = true }.buttonStyle(.primary)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .background(Theme.background)
    }

    /// What's missing for this box, at least the $10 minimum payment.
    private func payAmount(_ d: PackDetail) -> Cents {
        let short = d.priceCents - app.balance
        return short > Cents.minDeposit ? short : Cents.minDeposit
    }

    private func payNote(_ d: PackDetail) -> String {
        let pay = payAmount(d)
        // What the balance puts in (the rest of the price), and what's left over afterwards.
        let fromBalance = d.priceCents > pay ? d.priceCents - pay : .zero
        let left = app.balance + pay - d.priceCents
        let base = fromBalance > .zero ? "Covers the \(d.priceCents.formatted) pack with \(fromBalance.formatted) from your balance." : "Covers the \(d.priceCents.formatted) pack."
        return left > .zero ? "\(base) \(left.formatted) stays in your balance." : base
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

/// A pool holds several of the same bottle (same item, condition and value): one row each, with
/// the count, instead of the same row four times. Order is kept (most valuable first).
struct OddsGroup {
    let row: OddsRow
    var count: Int

    static func of(_ odds: [OddsRow]) -> [OddsGroup] {
        var out: [OddsGroup] = []
        var at: [String: Int] = [:]
        for row in odds {
            let key = [row.item.title, row.item.subtitle, String(row.item.fmvCents.value), row.item.badges.joined(separator: ",")].joined(separator: "|")
            if let i = at[key] {
                out[i].count += 1
            } else {
                at[key] = out.count
                out.append(OddsGroup(row: row, count: 1))
            }
        }
        return out
    }
}

struct OddsRowView: View {
    let row: OddsRow
    var count = 1
    @Environment(\.dynamicTypeSize) private var typeSize

    /// "House Name"; the size and concentration go on the line under it.
    private var title: String {
        let d = row.item.display
        return d.brand.map { "\($0) \(d.name)" } ?? d.name
    }

    private var subtitle: String {
        let d = row.item.display
        return [d.detail ?? row.item.subtitle, d.highlight, count > 1 ? "\(count) in pool" : nil]
            .compactMap(\.self).joined(separator: " · ")
    }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            BottleThumb(item: row.item).frame(width: 40)
            AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .top, spacing: 6) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.ripSubheadline.weight(.medium))
                        .foregroundStyle(Theme.textPrimary)
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Circle().fill(row.rarity.color).frame(width: 6, height: 6)
                        Text(subtitle).font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                AdaptiveSpacer()
                Text(row.item.fmvCents.formatted).font(.ripSubheadline.weight(.semibold).monospacedDigit()).foregroundStyle(Theme.textPrimary).numberFit()
                    .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: false)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .accessibilityElement(children: .combine)
    }
}

/// The pack's odds by tier, opened from the (i) at the foot of the pack page.
private struct PackOddsSheet: View {
    let detail: PackDetail
    var level: Volatility = .classic
    let fairness: FairnessState?
    @Environment(\.dismiss) private var dismiss
    @State private var showFairness = Demo.sheet == "fairness"

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    RarityBar(rows: detail.rarityOdds(at: level))
                    VStack(spacing: 8) {
                        ForEach(detail.rarityOdds(at: level).reversed(), id: \.rarity) { row in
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
                    Text("Tier = value vs pack price. Legendary 5x+, Epic 2x to 5x, Rare 1x to 2x.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textTertiary)
                    Button { showFairness = true } label: {
                        HStack(spacing: 4) {
                            Text("Provable Odds")
                            Image(systemName: "info.circle")
                        }
                        .font(.ripFootnote.weight(.medium))
                        .foregroundStyle(Theme.textSecondary)
                        .frame(minHeight: 44)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.pressable)
                    .accessibilityHint("How pulls are verified")
                }
                .padding(16)
            }
            .background(Theme.background)
            .brandNavigationTitle("Odds by tier")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } } }
            .sheet(isPresented: $showFairness) { FairnessInfoSheet(fairness: fairness) }
        }
        .presentationDetents([.medium, .large])
    }
}
