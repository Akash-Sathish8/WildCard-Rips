import SwiftUI

/// The Vault tab: every pack of every category in one place, filtered For Him / For Her (unisex
/// categories show under both). All: open categories as rows (For Him, then For Her), then Coming soon tiles; one category: its packs in a
/// grid. Dark brand look. Behind the `vault` feature flag. Port of apps/web VaultView.tsx.
struct VaultView: View {
    let packs: [PackSummary]
    let categories: [Category]
    let open: (PackSummary) -> Void

    @AppStorage("packs.vault.category") private var category = "all"
    @AppStorage("packs.vault.audience") private var audience = Audience.all.rawValue

    enum Audience: String, CaseIterable, Identifiable {
        case all, him, her
        var id: String { rawValue }
        var label: String {
            switch self {
            case .all: "Everyone"
            case .him: "For Him"
            case .her: "For Her"
            }
        }
    }

    struct Section {
        let category: Category
        let packs: [PackSummary]
        /// Not open yet (rippable: false): listed under Coming soon.
        var soon: Bool { category.rippable == false }
    }

    /// Categories with packs for this audience: open ones first, then the ones coming soon, each
    /// in manifest order. Packs go For Him, then For Her, then everyone's, cheapest first in each.
    static func sections(categories: [Category], packs: [PackSummary], audience: Audience) -> [Section] {
        let all = categories.compactMap { c -> Section? in
            let row = packs
                .filter { $0.categoryId == c.id && inAudience($0, audience) }
                .sorted { (shelfRank($0), $0.priceCents) < (shelfRank($1), $1.priceCents) }
            return row.isEmpty ? nil : Section(category: c, packs: row)
        }
        return all.filter { !$0.soon } + all.filter(\.soon)
    }

    private static func shelfRank(_ p: PackSummary) -> Int { p.shelf == "him" ? 0 : p.shelf == "her" ? 1 : 2 }

    /// A section's packs as rows: one per shelf when it has both For Him and For Her, else one.
    static func shelfRows(_ packs: [PackSummary]) -> [(label: String?, packs: [PackSummary])] {
        let him = packs.filter { $0.shelf == "him" }
        let her = packs.filter { $0.shelf == "her" }
        guard !him.isEmpty, !her.isEmpty else { return [(nil, packs)] }
        let rest = packs.filter { $0.shelf != "him" && $0.shelf != "her" }
        return [(him[0].shelfLabel ?? "For Him", him), (her[0].shelfLabel ?? "For Her", her)] + (rest.isEmpty ? [] : [("Everyone", rest)])
    }

    /// For Him or For Her by shelf; any other shelf (the Vault shelf) is for everyone.
    static func inAudience(_ pack: PackSummary, _ audience: Audience) -> Bool {
        switch audience {
        case .all: true
        case .him, .her: pack.shelf == audience.rawValue || (pack.shelf != "him" && pack.shelf != "her")
        }
    }

    var body: some View {
        let sections = Self.sections(categories: categories, packs: packs, audience: Audience(rawValue: audience) ?? .all)
        let open = sections.filter { !$0.soon }
        let soon = sections.filter(\.soon)
        let picked = sections.first { $0.category.id == category }
        VStack(alignment: .leading, spacing: 28) {
            HStack(spacing: 8) {
                ScrollView(.horizontal) {
                    HStack(spacing: 6) {
                        chip("All", id: "all")
                        ForEach(open, id: \.category.id) { s in chip(s.category.displayName, id: s.category.id) }
                        if !soon.isEmpty {
                            Divider().frame(height: 18).padding(.leading, 6)
                            Text("SOON").font(.caption2.weight(.semibold)).tracking(1.2)
                                .foregroundStyle(Theme.textTertiary).padding(.trailing, 2)
                                .accessibilityHidden(true)
                        }
                        ForEach(soon, id: \.category.id) { s in chip(s.category.displayName, id: s.category.id, soon: true) }
                    }
                    .padding(.horizontal, Theme.margin)
                }
                .scrollIndicators(.hidden)
                .hapticFeedback(.selection, trigger: category)
                .accessibilityIdentifier("vault.categories")
                Picker("Show packs for", selection: $audience) {
                    ForEach(Audience.allCases) { a in Text(a.label).tag(a.rawValue) }
                }
                .pickerStyle(.menu)
                .tint(Theme.textPrimary)
                .padding(.trailing, Theme.margin - 8)
            }

            if sections.isEmpty {
                Text("Nothing here for this filter yet.")
                    .font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                    .frame(maxWidth: .infinity).padding(.top, 40)
            } else if let picked {
                VStack(alignment: .leading, spacing: 16) {
                    if picked.soon {
                        HStack(spacing: 10) {
                            SoonBadge()
                            Text("\(picked.category.displayName) packs can’t be opened yet.")
                                .font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                        }
                        .accessibilityElement(children: .combine)
                    }
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 14)], spacing: 18) {
                        ForEach(picked.packs) { p in card(p, category: picked.category, soon: picked.soon, showShelf: true) }
                    }
                }
                .padding(.horizontal, Theme.margin)
            } else {
                ForEach(open, id: \.category.id) { s in
                    VStack(alignment: .leading, spacing: 10) {
                        heading(s.category.displayName)
                        ForEach(Self.shelfRows(s.packs), id: \.label) { row in
                            VStack(alignment: .leading, spacing: 8) {
                                if let label = row.label {
                                    Text(label).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                                        .padding(.horizontal, Theme.margin)
                                        .accessibilityAddTraits(.isHeader)
                                }
                                ScrollView(.horizontal) {
                                    HStack(alignment: .top, spacing: 12) {
                                        ForEach(row.packs) { p in card(p, category: s.category, soon: false, showShelf: row.label == nil).frame(width: 132) }
                                    }
                                    .padding(.horizontal, Theme.margin)
                                }
                                .scrollIndicators(.hidden)
                            }
                            .padding(.bottom, 8)
                        }
                    }
                }
                if !soon.isEmpty {
                    VStack(alignment: .leading, spacing: 12) {
                        Divider().overlay(Theme.line)
                            .padding(.bottom, 12)
                        heading("Coming soon")
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 10)], spacing: 10) {
                            ForEach(soon, id: \.category.id) { s in soonTile(s) }
                        }
                        .padding(.horizontal, Theme.margin)
                    }
                    .padding(.top, 12)
                }
            }
        }
        .padding(.top, 12)
        .animation(Motion.standard, value: category)
        .animation(Motion.standard, value: audience)
        // A remembered category that's gone (or has no packs for this audience) falls back to All.
        .onChange(of: sections.map(\.category.id), initial: true) { _, ids in
            if category != "all" && !ids.contains(category) { category = "all" }
        }
    }

    private func heading(_ text: String) -> some View {
        Text(text.uppercased())
            .font(.ripFootnote.weight(.semibold)).tracking(1.5)
            .foregroundStyle(Theme.textSecondary)
            .padding(.horizontal, Theme.margin)
            .accessibilityAddTraits(.isHeader)
    }

    private func chip(_ label: String, id: String, soon: Bool = false) -> some View {
        FilterChip(label: label, selected: category == id) { category = id }
            .opacity(soon && category != id ? 0.7 : 1)
            .accessibilityLabel(soon ? "\(label), coming soon" : label)
    }

    /// A category that isn't open yet: a few of its items, its name, "Coming soon". Opens its packs.
    private func soonTile(_ s: Section) -> some View {
        let urls = Array(s.packs.compactMap { $0.topItems.first?.imageUrl }.uniqued().prefix(4))
        return Button { category = s.category.id } label: {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    ForEach(urls, id: \.self) { url in
                        AsyncImage(url: url) { img in img.resizable().scaledToFit() } placeholder: { Color.clear }
                            .padding(4)
                            .frame(maxWidth: .infinity)
                            .aspectRatio(1, contentMode: .fit)
                            .background(RoundedRectangle(cornerRadius: 8).fill(Color.white.opacity(0.04)))
                            .grayscale(0.35).opacity(0.85)
                    }
                }
                .padding(.bottom, 10)
                Text(s.category.displayName).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(1)
                Text("Coming soon").font(.ripFootnote).foregroundStyle(Theme.textTertiary)
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 14).fill(Theme.surfaceRaised))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(Theme.line))
        }
        .buttonStyle(.pressable)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(s.category.displayName), coming soon")
        .accessibilityAddTraits(.isButton)
    }

    private func card(_ p: PackSummary, category c: Category, soon: Bool, showShelf: Bool) -> some View {
        let shelf = showShelf && gendered(p) ? p.shelfLabel : nil
        return Button { open(p) } label: {
            VStack(spacing: 4) {
                // One look in the Vault: every box in the brand's dark, For Her too.
                PackArt(name: p.name, tier: p.tier, palette: nil, heroURL: p.topItems.first?.imageUrl)
                    .aspectRatio(PackArt.aspect, contentMode: .fit)
                    .opacity(soon ? 0.55 : 1).grayscale(soon ? 0.4 : 0)
                Text(p.name).brandDisplay(15, relativeTo: .subheadline).foregroundStyle(Theme.textPrimary)
                Text(shelf.map { "\(p.priceCents.formatted) · \($0)" } ?? p.priceCents.formatted)
                    .font(.ripSubheadline.monospacedDigit()).foregroundStyle(Theme.textSecondary)
                    .lineLimit(1).minimumScaleFactor(0.8)
                if soon { SoonBadge().padding(.top, 4) }
            }
        }
        .buttonStyle(.pressable)
        .accessibilityLabel("\(c.displayName) \(p.name)\(shelf.map { " \($0)" } ?? ""), \(p.priceCents.formatted)\(soon ? ", coming soon" : "")")
    }

    /// For Him / For Her packs say so next to the price (two Deuces otherwise look the same).
    private func gendered(_ p: PackSummary) -> Bool { p.shelf == "him" || p.shelf == "her" }
}

/// "Coming soon": one marker for a category that isn't open yet.
private struct SoonBadge: View {
    var body: some View {
        Text("COMING SOON")
            .font(.caption2.weight(.semibold)).tracking(0.7)
            .foregroundStyle(Theme.textSecondary)
            .padding(.horizontal, 8).frame(height: 22)
            .background(RoundedRectangle(cornerRadius: 6).fill(Theme.surfacePressed))
            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Theme.line))
    }
}

private extension Sequence where Element: Hashable {
    func uniqued() -> [Element] {
        var seen = Set<Element>()
        return filter { seen.insert($0).inserted }
    }
}
