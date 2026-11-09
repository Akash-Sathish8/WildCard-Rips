import SwiftUI

struct PacksView: View {
    @Environment(AppModel.self) private var app
    @State private var packs: [PackSummary] = []
    @State private var error: String?
    @State private var path = NavigationPath()
    /// The shelf on show. Remembered between launches.
    @AppStorage("packs.audience") private var audience: PackAudience = .him
    /// Shelf card -> pack detail zoom: the pack you tapped is the page that opens.
    @Namespace private var zoom

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                LazyVStack(spacing: 14) {
                    Picker("Shelf", selection: $audience) {
                        ForEach(PackAudience.allCases, id: \.self) { a in
                            Text(a.label).tag(a)
                        }
                    }
                    .pickerStyle(.segmented)
                    .sensoryFeedback(.selection, trigger: audience)
                    .padding(.bottom, 2)

                    if let error, packs.isEmpty {
                        ErrorState(message: error) { Task { await load() } }
                    }
                    ForEach(packs.filter { $0.audience == audience }) { pack in
                        NavigationLink(value: pack.id) {
                            PackCard(pack: pack)
                                .matchedTransitionSource(id: pack.id, in: zoom)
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
                .animation(Motion.standard, value: audience)
            }
            .background(Theme.background)
            .demoScrollAnchor()
            .navigationTitle("Packs")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { BalancePill(balance: app.balance, framed: false) }
            }
            .navigationDestination(for: String.self) { id in
                PackDetailView(packId: id)
                    .navigationTransition(.zoom(sourceID: id, in: zoom))
            }
            .refreshable { await load() }
            .task { await load() }
            .task {
                if let a = Demo.value("DEMO_AUDIENCE").flatMap(PackAudience.init(rawValue:)), Demo.once("audience") {
                    audience = a
                }
                if ["pack", "rip"].contains(Demo.screen ?? ""), Demo.once("open-pack") {
                    if packs.isEmpty { await load() }
                    let slug = Demo.pack ?? "daily-wear"
                    if let p = packs.first(where: { $0.slug == slug }) {
                        audience = p.audience
                        path.append(p.id)
                    }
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

/// A pack on the shelf: art and top pulls on its own tinted panel, then the name and price.
/// The odds and return live on the pack page, one tap in.
struct PackCard: View {
    let pack: PackSummary

    var body: some View {
        let theme = PackTheme.forTier(pack.tier, audience: pack.audience)
        VStack(spacing: 0) {
            // Art panel: content sets the height (min 168), decoration sits behind it.
            AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .center, spacing: 18) {
                PackArt(name: pack.name, tier: pack.tier, audience: pack.audience, price: pack.priceCents)
                    .frame(width: 96)
                    .scrollTransition(axis: .vertical) { content, phase in
                        content
                            .rotation3DEffect(.degrees(phase.value * 14), axis: (1, 0, 0), perspective: 0.5)
                            .rotationEffect(.degrees(phase.value * -3))
                    }
                VStack(alignment: .leading, spacing: 8) {
                    Text("Top pulls").font(.ripCaption).textCase(.uppercase).tracking(0.6).foregroundStyle(theme.foil.opacity(0.8))
                    ForEach(pack.topItems.prefix(3)) { item in
                        HStack(spacing: 8) {
                            BottleThumb(item: item, corner: 6).frame(width: 26)
                            Text(item.fmvCents.formattedCompact)
                                .font(.ripSubheadline.weight(.semibold).monospacedDigit())
                                .foregroundStyle(theme.ink)
                                .numberFit()
                            Spacer(minLength: 0)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            .frame(maxWidth: .infinity, minHeight: 168, alignment: .leading)
            .background {
                ZStack {
                    LinearGradient(colors: [theme.base.opacity(0.95), theme.baseDeep], startPoint: .top, endPoint: .bottom)
                    GuillocheWaves(lines: 22, waves: 2)
                        .stroke(theme.foil.opacity(0.08), lineWidth: 0.5)
                }
            }
            .overlay(alignment: .topTrailing) {
                if pack.status == .paused {
                    Text("Restocking").font(.ripCaption).foregroundStyle(.white)
                        .padding(.horizontal, 8).padding(.vertical, 4)
                        .background(.black.opacity(0.5), in: .capsule)
                        .padding(12)
                }
            }
            .clipped()

            AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .firstTextBaseline, spacing: 4) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(pack.tier.uppercased()).eyebrow()
                    Text(pack.name).font(.ripProductTitle).foregroundStyle(Theme.textPrimary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                AdaptiveSpacer()
                Text(pack.priceCents.formattedCompact)
                    .font(.ripTitle.monospacedDigit())
                    .foregroundStyle(Theme.textPrimary)
                    .numberFit()
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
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
