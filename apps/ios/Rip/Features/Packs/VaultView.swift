import SwiftUI

/// The Vault tab: every pack of every category in one place, filtered For Him / For Her (unisex
/// categories show under both). All: a row of packs per category; one category: its packs in a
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

    /// Categories with packs for this audience, in manifest order, cheapest pack first.
    static func sections(categories: [Category], packs: [PackSummary], audience: Audience) -> [(category: Category, packs: [PackSummary])] {
        categories.compactMap { c in
            let row = packs
                .filter { $0.categoryId == c.id && inAudience($0, audience) }
                .sorted { $0.priceCents < $1.priceCents }
            return row.isEmpty ? nil : (c, row)
        }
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
        let shown = category == "all" ? sections : sections.filter { $0.category.id == category }
        VStack(alignment: .leading, spacing: 20) {
            HStack(spacing: 8) {
                ScrollView(.horizontal) {
                    HStack(spacing: 6) {
                        chip("All", id: "all")
                        ForEach(sections, id: \.category.id) { s in chip(s.category.displayName, id: s.category.id) }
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

            if shown.isEmpty {
                Text("Nothing here for this filter yet.")
                    .font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                    .frame(maxWidth: .infinity).padding(.top, 40)
            }
            ForEach(shown, id: \.category.id) { s in
                VStack(alignment: .leading, spacing: 10) {
                    if category == "all" {
                        HStack(spacing: 10) {
                            Text(s.category.displayName.uppercased())
                                .font(.ripFootnote.weight(.semibold)).tracking(1.5)
                                .foregroundStyle(Theme.textSecondary)
                                .accessibilityAddTraits(.isHeader)
                            if s.category.comingSoon == true { SoonTag().scaleEffect(0.85, anchor: .leading) }
                        }
                        .padding(.horizontal, Theme.margin)
                        ScrollView(.horizontal) {
                            HStack(alignment: .top, spacing: 12) {
                                ForEach(s.packs) { p in card(p, category: s.category).frame(width: 132) }
                            }
                            .padding(.horizontal, Theme.margin)
                        }
                        .scrollIndicators(.hidden)
                    } else {
                        if s.category.comingSoon == true { SoonTag().padding(.horizontal, Theme.margin) }
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 14)], spacing: 18) {
                            ForEach(s.packs) { p in card(p, category: s.category) }
                        }
                        .padding(.horizontal, Theme.margin)
                    }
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

    private func chip(_ label: String, id: String) -> some View {
        FilterChip(label: label, selected: category == id) { category = id }
    }

    private func card(_ p: PackSummary, category c: Category) -> some View {
        let soon = c.comingSoon == true
        return Button { open(p) } label: {
            VStack(spacing: 4) {
                PackArt(name: p.name, tier: p.tier, palette: p.palette, heroURL: p.topItems.first?.imageUrl)
                    .aspectRatio(PackArt.aspect, contentMode: .fit)
                    .comingSoonDimmed(soon)
                Text(p.name).brandDisplay(15, relativeTo: .subheadline).foregroundStyle(Theme.textPrimary)
                Text(gendered(p) ? "\(p.priceCents.formatted) · \(p.shelfLabel ?? "")" : p.priceCents.formatted)
                    .font(.ripSubheadline.monospacedDigit()).foregroundStyle(Theme.textSecondary)
                    .lineLimit(1).minimumScaleFactor(0.8)
            }
        }
        .buttonStyle(.plain)
        // Coming soon: on the shelf, but it doesn't open.
        .disabled(soon)
        .accessibilityLabel("\(c.displayName) \(p.name)\(gendered(p) ? " \(p.shelfLabel ?? "")" : ""), \(p.priceCents.formatted)\(soon ? ", coming soon" : "")")
    }

    /// For Him / For Her packs say so next to the price (two Deuces otherwise look the same).
    private func gendered(_ p: PackSummary) -> Bool { p.shelf == "him" || p.shelf == "her" }
}
