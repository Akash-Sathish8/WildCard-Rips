import SwiftUI

/// The Vault tab: every pack in one place, a row for each of the other tabs (Colognes, Perfumes,
/// Makeup, …), then the ones coming soon as tiles that open their tab. Dark brand look. Behind the
/// `vault` feature flag. Port of apps/web VaultView.tsx.
struct VaultView: View {
    let packs: [PackSummary]
    let tabs: [ShelfTab]
    let open: (PackSummary) -> Void
    /// Opens a tab, by its key.
    let pick: (String) -> Void

    struct Section: Identifiable {
        let tab: ShelfTab
        let packs: [PackSummary]
        var id: String { tab.key }
    }

    /// Every tab with its packs, cheapest first.
    static func sections(tabs: [ShelfTab], packs: [PackSummary]) -> [Section] {
        tabs.map { t in Section(tab: t, packs: packs.filter { $0.shelfKey == t.key }.sorted { $0.priceCents < $1.priceCents }) }
    }

    var body: some View {
        let sections = Self.sections(tabs: tabs, packs: packs)
        let soon = sections.filter(\.tab.soon)
        VStack(alignment: .leading, spacing: 28) {
            if sections.isEmpty {
                Text("Nothing here yet.")
                    .font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                    .frame(maxWidth: .infinity).padding(.top, 40)
            }
            ForEach(sections.filter { !$0.tab.soon }) { s in
                VStack(alignment: .leading, spacing: 10) {
                    heading(s.tab.label)
                    ScrollView(.horizontal) {
                        HStack(alignment: .top, spacing: 12) {
                            ForEach(s.packs) { p in card(p, tab: s.tab).frame(width: 132) }
                        }
                        .padding(.horizontal, Theme.margin)
                    }
                    .scrollIndicators(.hidden)
                }
            }
            if !soon.isEmpty {
                VStack(alignment: .leading, spacing: 12) {
                    Divider().overlay(Theme.line)
                        .padding(.bottom, 12)
                    heading("Coming soon")
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 10)], spacing: 10) {
                        ForEach(soon) { s in soonTile(s) }
                    }
                    .padding(.horizontal, Theme.margin)
                }
                .padding(.top, 12)
            }
        }
        .padding(.top, 12)
    }

    private func heading(_ text: String) -> some View {
        Text(text)
            .font(.ripHeadline.weight(.medium))
            .foregroundStyle(Theme.textPrimary)
            .padding(.horizontal, Theme.margin)
            .accessibilityAddTraits(.isHeader)
    }

    /// A category that isn't open yet: a few of its items, its name, "Coming soon". Opens its tab.
    private func soonTile(_ s: Section) -> some View {
        let items = Array(s.packs.compactMap(\.topItems.first).uniqued().prefix(4))
        return Button { pick(s.tab.key) } label: {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    ForEach(items) { item in
                        ItemVisual(item: item)
                            .padding(4)
                            .frame(maxWidth: .infinity)
                            .aspectRatio(1, contentMode: .fit)
                            .background(RoundedRectangle(cornerRadius: 8).fill(Color.white.opacity(0.04)))
                            .grayscale(0.35).opacity(0.85)
                    }
                }
                .padding(.bottom, 10)
                Text(s.tab.label).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                Text("Coming soon").font(.ripFootnote).foregroundStyle(Theme.textTertiary)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).fill(Theme.surfaceRaised))
        }
        .buttonStyle(.pressable)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(s.tab.label), coming soon")
        .accessibilityAddTraits(.isButton)
    }

    private func card(_ p: PackSummary, tab: ShelfTab) -> some View {
        Button { open(p) } label: {
            VStack(spacing: 4) {
                // One look in the Vault: every box in the brand's dark.
                PackArt(name: p.name, tier: p.tier, palette: nil, best: p.topItems)
                    .aspectRatio(PackArt.aspect, contentMode: .fit)
                Text(p.name).brandDisplay(15, relativeTo: .subheadline).foregroundStyle(Theme.textPrimary)
                Text(p.priceCents.formatted)
                    .font(.ripSubheadline.monospacedDigit()).foregroundStyle(Theme.textSecondary)
                    .lineLimit(1).minimumScaleFactor(0.8)
            }
        }
        .buttonStyle(.pressable)
        .accessibilityLabel("\(tab.label) \(p.name), \(p.priceCents.formatted)")
    }
}

private extension Sequence where Element: Hashable {
    func uniqued() -> [Element] {
        var seen = Set<Element>()
        return filter { seen.insert($0).inserted }
    }
}
