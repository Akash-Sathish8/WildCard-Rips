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
    /// A sheet a link asked for (`/packs/<slug>?sheet=odds|fairness|pay`), opened once the page loads.
    var initialSheet: AppRoute.PackSheet? = nil
    @Environment(AppModel.self) private var app
    @Environment(\.requireAccount) private var requireAccount
    @State private var detail: PackDetail?
    @State private var error: String?
    /// The server says there's no such pack (404): not a retry, a way back.
    @State private var missing = false
    @Environment(\.dismiss) private var dismiss
    @State private var ripping = false
    @State private var depositing = false
    /// Pay for this box now (the shortfall), then open it.
    @State private var paying = false
    @State private var openAfterPay = false
    @State private var showAllOdds = false
    @State private var showVolatility = false
    @State private var showFairness = false
    /// The big pack name is on screen: the bar's title stays empty until it scrolls away.
    @State private var headingVisible = true
    /// Steady / Classic / Wild, remembered for every pack.
    @AppStorage("packs.volatility") private var chosen: Volatility = .classic
    /// DEMO_VOLATILITY: shown for this launch only, never written to the remembered choice.
    @State private var demoLevel: Volatility?

    /// The level a rip uses here: the choice when this pack offers it, else Classic.
    private func level(_ d: PackDetail) -> Volatility { d.effectiveLevel(demoLevel ?? chosen) }

    var body: some View {
        ScrollView {
            if let detail {
                content(detail)
            } else if missing {
                // Taken off the shelf (or hidden here) since the link or the list was made.
                ErrorState(message: "This pack isn’t on the shelf any more.", symbol: "shippingbox", actionTitle: "See all packs") { dismiss() }
            } else if let error {
                ErrorState(message: error) { Task { await load() } }
            } else {
                ProgressView().tint(Theme.textTertiary).padding(.top, 120)
            }
        }
        .background(Theme.background)
        // The page behind the zoom from the shelf: the look's own ground, never the system's white.
        .containerBackground(Theme.background, for: .navigation)
        .demoScrollAnchor()
        .hardTopScrollEdge()
        .brandNavigationTitle(headingVisible ? "" : detail?.name ?? "")
        .navigationBarTitleDisplayMode(.inline)
        // A pushed page with its own bottom bar: the tab bar would stack under the buy bar.
        .toolbar(.hidden, for: .tabBar)
        .toolbar { BalanceToolbarItem(balance: app.balance, action: { depositing = true }, scheme: app.packsLook) }
        .safeAreaInset(edge: .bottom) { if let detail { buyBar(detail) } }
        .task { await load() }
        // A balance that went stale (a rip or deposit elsewhere) must not send a short balance into the rip.
        // Signed out there's no balance to read.
        .task { if app.api.isAuthenticated { await app.refresh() } }
        .task {
            guard let initialSheet else { return }
            while detail == nil, !missing, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(100)) }
            guard detail != nil, !Task.isCancelled else { return }
            try? await Task.sleep(for: .milliseconds(450))
            switch initialSheet {
            case .odds: showVolatility = true
            case .fairness: showFairness = true
            case .pay:
                // Only the pay sheet: a rip never starts from a link.
                if app.phase == .signedIn { paying = true } else { requireAccount(.funds) { paying = true } }
            }
        }
        .task {
            #if DEBUG
            if let v = Demo.value("DEMO_VOLATILITY").flatMap(Volatility.init(rawValue:)) { demoLevel = v }
            if Demo.sheet == "odds" || Demo.sheet == "fairness", Demo.once("odds-sheet") {
                while detail == nil, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(100)) }
                try? await Task.sleep(for: .milliseconds(600))
                if Demo.sheet == "fairness" { showFairness = true } else { showVolatility = true }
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
                if let detail, app.rippable(detail.categoryId) { ripping = true }
            }
        }) {
            if let detail {
                DepositSheet(fixedAmount: payAmount(detail), title: detail.name, breakdown: payLines(detail), note: payNote(detail)) { openAfterPay = true }
            }
        }
        .sheet(isPresented: $showVolatility) {
            if let detail {
                VolatilitySheet(detail: detail, current: level(detail)) { chosen = $0; demoLevel = nil }
            }
        }
        .sheet(isPresented: $showFairness) { FairnessInfoSheet(fairness: detail?.fairness ?? app.fairness) }
    }

    @ViewBuilder
    private func content(_ d: PackDetail) -> some View {
        VStack(alignment: .leading, spacing: 24) {
            PackHero(detail: d)

            VStack(alignment: .leading, spacing: 6) {
                Text(d.name)
                    .brandDisplay(34, relativeTo: .largeTitle, tracking: Brand.Tracking.packName)
                    .foregroundStyle(PackTheme.forTier(d.tier, palette: d.palette).tierStyle)
                    .accessibilityAddTraits(.isHeader)
                    // With a dead band, so a title that changes the bar can never flip it back and forth.
                    .onGeometryChange(for: CGFloat.self) { $0.frame(in: .scrollView).maxY } action: { maxY in
                        let visible = headingVisible ? maxY > -8 : maxY > 24
                        if visible != headingVisible { withAnimation(Motion.fade) { headingVisible = visible } }
                    }
                if let desc = d.description {
                    Text(desc).font(.ripBody).foregroundStyle(Theme.textSecondary)
                }
            }

            VolatilityPanel(detail: d, level: level(d)) { showVolatility = true }

            // Every bottle in the pack
            VStack(alignment: .leading, spacing: 12) {
                SectionHeader(title: "Every item", trailing: "\(d.poolSize) in pool")
                // Lazy: big pools run to hundreds of bottles, each with a photo.
                let groups = OddsGroup.of(d.odds)
                // The first six, plain: a lazy stack here re-placed its rows forever at the largest
                // text size once the page lost its tab bar (main thread pinned). "Show all" adds the
                // rest below them (lazy: hundreds of photos), so the six stay put while the card grows.
                VStack(spacing: 0) {
                    oddsRows(Array(groups.prefix(6)))
                    if showAllOdds && groups.count > 6 {
                        Hairline().padding(.leading, 60)
                        LazyVStack(spacing: 0) { oddsRows(Array(groups.dropFirst(6))) }
                            .transition(.opacity)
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

            // How the odds on the board are locked and checked: a link, so it looks like one.
            Button { showFairness = true } label: {
                HStack(spacing: 10) {
                    Image(systemName: "checkmark.shield")
                    Text("Provable Odds").font(.ripSubheadline.weight(.semibold))
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.forward").font(.footnote.weight(.semibold))
                }
                .foregroundStyle(Theme.positive)
                .padding(.horizontal, 16)
                .frame(maxWidth: .infinity, minHeight: 52)
                .surfaceCard()
                .contentShape(.rect)
            }
            .buttonStyle(.pressable)
            .accessibilityHint("How pulls are verified")
        }
        .padding(.horizontal, Theme.margin)
        .padding(.bottom, 24)
    }

    @ViewBuilder
    private func oddsRows(_ rows: [OddsGroup]) -> some View {
        ForEach(Array(rows.enumerated()), id: \.element.row.item.id) { i, group in
            OddsRowView(row: group.row, count: group.count)
            if i < rows.count - 1 { Hairline().padding(.leading, 60) }
        }
    }

    private func buyBar(_ d: PackDetail) -> some View {
        // Signed out there's no balance yet: just the price and Rip pack, which asks for an account.
        let signedOut = app.phase == .signedOut
        let affordable = signedOut || app.balance >= d.priceCents
        let rippable = app.rippable(d.categoryId)
        return VStack(spacing: 0) {
            Hairline()
            AdaptiveStack(horizontalAlignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(d.priceCents.formatted)
                        .brandDisplay(18, relativeTo: .headline, tracking: Brand.Tracking.price)
                        .foregroundStyle(Theme.textPrimary)
                        .numberFit()
                    // The balance itself is in the pill up top; say something here only when it falls short.
                    if rippable, !affordable {
                        Text("Balance too low").font(.ripFootnote).foregroundStyle(Theme.caution).numberFit()
                    }
                }
                .fixedSize(horizontal: true, vertical: false)
                if !rippable {
                    // Not a dimmed Rip button: a calm status, so the page reads "coming", not "broken".
                    Label("Not available yet", systemImage: "clock")
                        .labelStyle(SoonLabelStyle())
                        .accessibilityAddTraits(.isStaticText)
                } else if d.status == .paused {
                    Button("Restocking") {}.buttonStyle(.primary).disabled(true)
                } else if affordable {
                    Button("Rip pack") { rip(d) }
                        .buttonStyle(.primary)
                } else {
                    Button("Pay \(payAmount(d).formatted) and rip") { rip(d) }.buttonStyle(.primary)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .background(Theme.background)
    }

    /// Rip, or pay the shortfall and rip. Without an account the sign-in sheet comes first; after
    /// it, on the balance the new session reads, a short balance goes on to the pay sheet, and a
    /// covering one comes back to this page for a second tap on Rip pack: a rip spends money, so
    /// it never starts on its own behind a sign-in.
    private func rip(_ d: PackDetail) {
        guard app.rippable(d.categoryId) else { return }
        if app.phase == .signedIn {
            if app.balance >= d.priceCents { ripping = true } else { paying = true }
            return
        }
        requireAccount(.rip) {
            if app.balance < d.priceCents { paying = true }
        }
    }

    /// What's missing for this box, at least the $10 minimum payment.
    private func payAmount(_ d: PackDetail) -> Cents {
        let short = d.priceCents - app.balance
        return short > Cents.minDeposit ? short : Cents.minDeposit
    }

    /// The pack's price and where the money comes from: "Jack pack $25.00 / From balance −$15.00 / Card $10.00".
    private func payLines(_ d: PackDetail) -> [PayLine] {
        let pay = payAmount(d)
        let fromBalance = d.priceCents > pay ? d.priceCents - pay : .zero
        var lines = [PayLine(label: "\(d.name) pack", value: d.priceCents.formatted)]
        if fromBalance > .zero { lines.append(PayLine(label: "From balance", value: "−\(fromBalance.formatted)")) }
        lines.append(PayLine(label: "Card", value: pay.formatted, emphasized: true))
        return lines
    }

    /// Only when the card minimum pays more than the pack needs: why, and where the rest goes.
    private func payNote(_ d: PackDetail) -> String? {
        let pay = payAmount(d)
        let left = app.balance + pay - d.priceCents
        guard left > .zero else { return nil }
        return "Card minimum is \(Cents.minDeposit.formatted). \(left.formatted) stays in your balance."
    }

    private func load() async {
        do {
            detail = try await app.api.pack(id: packId)
            error = nil
            missing = false
        } catch {
            if (error as? APIError)?.code == "NOT_FOUND" { missing = true }
            self.error = error.localizedDescription
        }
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

/// "Not available yet" in the buy bar: the size of the Rip button, outlined, the clock in the accent.
private struct SoonLabelStyle: LabelStyle {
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
