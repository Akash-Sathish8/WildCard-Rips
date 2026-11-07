import SwiftUI

struct PacksView: View {
    @Environment(AppModel.self) private var app
    @State private var packs: [PackSummary] = []
    @State private var error: String?
    @State private var path = NavigationPath()

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                LazyVStack(spacing: 14) {
                    if let error, packs.isEmpty {
                        ErrorState(message: error) { Task { await load() } }
                    }
                    ForEach(packs) { pack in
                        NavigationLink(value: pack.id) {
                            PackCard(pack: pack)
                        }
                        .buttonStyle(.pressable)
                    }
                    if !packs.isEmpty {
                        Text("Odds and expected value are calculated from the live pool before every purchase.")
                            .font(.ripFootnote)
                            .foregroundStyle(Theme.textTertiary)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 24)
                            .padding(.vertical, 8)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 4)
                .padding(.bottom, 24)
            }
            .background(Theme.background)
            .navigationTitle("Packs")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { BalancePill(balance: app.balance, framed: false) }
            }
            .navigationDestination(for: String.self) { id in
                PackDetailView(packId: id)
            }
            .refreshable { await load() }
            .task { await load() }
            .task {
                if ProcessInfo.processInfo.environment["DEMO_SCREEN"].map({ ["pack", "rip"].contains($0) }) == true {
                    if packs.isEmpty { await load() }
                    let slug = ProcessInfo.processInfo.environment["DEMO_PACK"] ?? "silver-standard"
                    if let p = packs.first(where: { $0.slug == slug }) { path.append(p.id) }
                }
            }
        }
    }

    private func load() async {
        do {
            packs = try await app.api.packs()
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// A pack on the shelf: art on its own tinted panel, then the numbers that matter.
struct PackCard: View {
    let pack: PackSummary

    var body: some View {
        let theme = PackTheme.forTier(pack.tier)
        VStack(spacing: 0) {
            ZStack {
                LinearGradient(colors: [theme.base.opacity(0.95), theme.baseDeep], startPoint: .top, endPoint: .bottom)
                GuillocheWaves(lines: 22, waves: 2)
                    .stroke(theme.foil.opacity(0.08), lineWidth: 0.5)
                HStack(alignment: .center, spacing: 18) {
                    PackArt(name: pack.name, tier: pack.tier, price: pack.priceCents)
                        .frame(width: 104)
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Top pulls").font(.ripCaption).textCase(.uppercase).tracking(0.6).foregroundStyle(theme.foil.opacity(0.8))
                        ForEach(pack.topItems.prefix(3)) { item in
                            HStack(spacing: 8) {
                                CoinArt(metal: item.metal).frame(width: 22)
                                Text(item.fmvCents.formattedCompact)
                                    .font(.ripSubheadline.weight(.semibold).monospacedDigit())
                                    .foregroundStyle(theme.ink)
                                Spacer(minLength: 0)
                            }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 18)
                if pack.status == .paused {
                    Text("Restocking").font(.ripCaption).foregroundStyle(.white)
                        .padding(.horizontal, 8).padding(.vertical, 4)
                        .background(.black.opacity(0.5), in: .capsule)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                        .padding(12)
                }
            }
            .frame(height: 190)
            .clipped()

            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(pack.tier.uppercased()).eyebrow()
                        Text(pack.name).font(.ripTitle).foregroundStyle(Theme.textPrimary)
                    }
                    Spacer()
                    Text(pack.priceCents.formattedCompact)
                        .font(.ripTitle.monospacedDigit())
                        .foregroundStyle(Theme.textPrimary)
                }
                Hairline()
                HStack {
                    StatView(label: "Avg. pull", value: pack.evCents.formatted)
                    StatView(label: "Return", value: Ratio.percent(bps: pack.evRatioBps))
                    StatView(label: "Beats price", value: Ratio.percent(ppm: pack.chanceAtLeastPricePpm))
                }
            }
            .padding(16)
        }
        .surfaceCard(radius: Theme.radiusLarge)
        .clipShape(.rect(cornerRadius: Theme.radiusLarge, style: .continuous))
        .opacity(pack.status == .paused ? 0.6 : 1)
    }
}

struct ErrorState: View {
    let message: String
    var retry: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "wifi.exclamationmark").font(.title2).foregroundStyle(Theme.textTertiary)
            Text(message).font(.ripSubheadline).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
            Button("Try again", action: retry).buttonStyle(.secondaryCompact)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 48)
    }
}
