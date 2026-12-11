import SwiftUI

/// The Packs tab: one shelf (For Him, For Her, or a whole category; from the category
/// manifests) shown a pack at a time. The pack in the
/// middle is large; its neighbours peek in at the edges. Swipe, or tap a neighbour, to bring
/// it to the middle; tap the middle pack to open it.
struct PacksView: View {
    @Environment(AppModel.self) private var app
    @State private var packs: [PackSummary] = []
    @State private var error: String?
    /// The last load came back (possibly empty: a region with no packs).
    @State private var loaded = false
    @State private var path = NavigationPath()
    /// The shelf on show (`categoryId:shelfId`). Remembered between launches; "" = the first.
    @AppStorage("packs.shelf") private var shelfKey: String = ShelfTab.key(fromLegacy: UserDefaults.standard.string(forKey: "packs.audience")) ?? ""
    /// The pack in the middle of the shelf.
    @State private var focused: String?
    /// Shelf -> pack page zoom: the pack you tapped is the page that opens.
    @Namespace private var zoom
    /// How it works, from the bar while browsing signed out (sign-up no longer walks through it).
    @State private var showHowItWorks = false
    @State private var addingFunds = false

    /// The Vault tab is on for this viewer (GET /packs -> features).
    @State private var vaultFeature = false
    @State private var loading: Task<Void, Never>?
    /// `packs.shelf` value for the Vault tab, and the unisex shelf id it folds in.
    static let vault = "vault"

    private var tabs: [ShelfTab] { ShelfTab.tabs(categories: app.categories, packs: packs) }
    /// Every pack lives in the Vault tab; the unisex Vault shelf has no top tab of its own.
    private var vaultOn: Bool { vaultFeature || tabs.contains { $0.shelf == Self.vault } }
    private var inVault: Bool { vaultOn && shelfKey == Self.vault }
    /// The tab on show: the remembered one if it's still there, else the first.
    private var tab: ShelfTab? {
        if inVault { return nil }
        return tabs.first { $0.key == shelfKey && $0.shelf != Self.vault } ?? groups.first?.tabs.first
    }
    private var shelf: [PackSummary] { packs.filter { $0.shelfKey == tab?.key } }
    /// The top switch: one tab per shelf (For Him, For Her) plus Vault; a shared shelf adds a category row.
    private var groups: [ShelfGroup] { ShelfGroup.groups(tabs).filter { $0.id != Self.vault } }
    private var group: ShelfGroup? { groups.first { g in g.tabs.contains { $0.key == tab?.key } } }
    /// The category last picked on each shared shelf.
    static func categoryKey(_ group: String) -> String { "packs.category.\(group)" }

    /// Shows shelf `key`, fading the look across when it changes (For Him <-> For Her).
    private func pick(_ key: String) {
        if PackLook.scheme(palette(of: key)) != PackLook.scheme(tab.flatMap { palette(of: $0.key) }) {
            LookCrossfade.run()
        }
        shelfKey = key
        if let g = groups.first(where: { g in g.tabs.contains { $0.key == key } }), g.tabs.count > 1 {
            UserDefaults.standard.set(key, forKey: Self.categoryKey(g.id))
        }
    }
    private var current: PackSummary? { shelf.first { $0.id == focused } ?? shelf.first }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(spacing: 0) {
                    if groups.count + (vaultOn ? 1 : 0) > 1, group != nil || inVault {
                        Picker("Shelf", selection: Binding(get: { inVault ? Self.vault : (group?.id ?? "") }, set: { id in
                            if id == Self.vault {
                                if PackLook.scheme(tab.flatMap { palette(of: $0.key) }) != PackLook.scheme(nil) { LookCrossfade.run() }
                                shelfKey = Self.vault
                                return
                            }
                            guard let next = groups.first(where: { $0.id == id }) else { return }
                            // Back to the category last picked on that shelf.
                            let remembered = UserDefaults.standard.string(forKey: Self.categoryKey(next.id))
                            pick((next.tabs.first { $0.key == remembered } ?? next.tabs[0]).key)
                        })) {
                            ForEach(groups) { g in
                                Text(g.label).tag(g.id)
                            }
                            if vaultOn { Text("Vault").tag(Self.vault) }
                        }
                        .pickerStyle(.segmented)
                        .padding(.horizontal, Theme.margin)
                        .padding(.top, 4)
                    }
                    // A shelf several categories share (For Her: Fragrances, Makeup, Bags).
                    if !inVault, let group, group.tabs.count > 1 {
                        CategoryTabs(tabs: group.tabs.map { ($0.key, $0.category) }, selection: tab?.key ?? "", pick: pick)
                            .padding(.horizontal, Theme.margin)
                            .padding(.top, 6)
                            .accessibilityIdentifier("packs.categories")
                    }

                    if inVault {
                        VaultView(packs: packs, categories: app.categories, open: open)
                    } else if let error, packs.isEmpty {
                        ErrorState(message: error) { Task { await load() } }
                    } else if let current {
                        PackCarousel(packs: shelf, focused: $focused, zoom: zoom, open: open)
                            .padding(.top, 8)
                            .id(tab?.key)
                            .transition(.opacity)
                        PackShelfInfo(pack: current, index: shelf.firstIndex { $0.id == current.id } ?? 0, count: shelf.count) {
                            open(current)
                        }
                        .padding(.horizontal, 16)
                    } else if loaded, packs.isEmpty {
                        ContentUnavailableView("No packs in your area yet", systemImage: "shippingbox", description: Text("Check back soon."))
                            .padding(.top, 100)
                    } else {
                        ProgressView().tint(Theme.textTertiary).padding(.top, 160)
                    }
                }
                .padding(.bottom, 24)
                .animation(Motion.standard, value: tab?.key)
                // One tick per shelf or category change (both pickers write shelfKey).
                .hapticFeedback(.selection, trigger: shelfKey)
            }
            .demoScrollAnchor()
            .background { background }
            .brandScreen()
            .brandNavigationTitle("Packs")
            .toolbar {
                BrandLockupItem(scheme: app.packsLook)
                if app.phase == .signedOut {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("How it works", systemImage: "questionmark.circle") { showHowItWorks = true }
                    }
                }
                BalanceToolbarItem(balance: app.balance, action: { addingFunds = true }, scheme: app.packsLook)
            }
            .sheet(isPresented: $addingFunds) { DepositSheet() }
            .sheet(isPresented: $showHowItWorks) {
                NavigationStack {
                    HowItWorksView(presentation: .sheet) { showHowItWorks = false }
                }
                .preferredColorScheme(.dark)
            }
            .navigationDestination(for: String.self) { id in
                PackDetailView(packId: id)
                    .navigationTransition(.zoom(sourceID: id, in: zoom))
            }
            .navigationDestination(for: PackLink.self) { link in
                PackDetailView(packId: link.id, initialSheet: link.sheet)
            }
            .onChange(of: app.route, initial: true) { Task { await consumeRoute() } }
            .refreshable { await load() }
            .task { await load() }
            .task {
                if let key = Demo.value("DEMO_SHELF") ?? ShelfTab.key(fromLegacy: Demo.value("DEMO_AUDIENCE")), Demo.once("audience") {
                    shelfKey = key
                }
                if packs.isEmpty { await load() }
                if Demo.screen == "packs", let slug = Demo.pack, let p = packs.first(where: { $0.slug == slug }), Demo.once("shelf-pack") {
                    shelfKey = p.shelfKey
                    focused = p.id
                }
                if ["pack", "rip"].contains(Demo.screen ?? ""), Demo.once("open-pack") {
                    let slug = Demo.pack ?? "daily-wear"
                    if let p = packs.first(where: { $0.slug == slug }) {
                        shelfKey = p.shelfKey
                        focused = p.id
                        path.append(p.id)
                    }
                }
            }
            .onChange(of: shelfKey) {
                // A new shelf starts at its first pack (unless a pack on it was just picked).
                if !shelf.contains(where: { $0.id == focused }) { focused = shelf.first?.id }
            }
            // The shelf sets the tab's look: For Her is the vanity look, For Him the brand's dark.
            .onChange(of: inVault ? nil : shelf.first?.palette, initial: true) { _, palette in
                app.packsLook = PackLook.scheme(palette)
            }
        }
    }

    /// A link to the shelf or a pack (`/packs?shelf=`, `/packs/<slug>?sheet=`). Packs are looked
    /// up by slug in the loaded shelf; one that isn't there opens to the pack page's "isn't on the
    /// shelf" state.
    private func consumeRoute() async {
        guard let route = app.route else { return }
        switch route {
        case let .packs(shelf):
            app.route = nil
            if packs.isEmpty { await load() }
            path = NavigationPath()
            if let shelf, let p = packs.first(where: { $0.shelf == shelf || $0.shelfKey == shelf }) { pick(p.shelfKey) }
        case let .pack(slug, sheet):
            app.route = nil
            if packs.isEmpty { await load() }
            path = NavigationPath()
            if let p = packs.first(where: { $0.slug == slug || $0.id == slug }) {
                pick(p.shelfKey)
                focused = p.id
                path.append(PackLink(id: p.id, sheet: sheet))
            } else {
                path.append(PackLink(id: slug, sheet: nil))
            }
        default:
            break
        }
    }

    /// The page, lit in the colour of the pack in the middle.
    private var background: some View {
        let theme = current.map { PackTheme.forTier($0.tier, palette: $0.palette) }
        return ZStack {
            Theme.background
            if let theme {
                GeometryReader { geo in
                    RadialGradient(
                        colors: [theme.glowLight.opacity(0.2), theme.glowBase.opacity(0.07), .clear],
                        center: UnitPoint(x: 0.5, y: 0.34), startRadius: 0, endRadius: geo.size.width * 0.9
                    )
                }
                .id(current?.id)
                .transition(.opacity)
            }
        }
        .animation(Motion.standard, value: current?.id)
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }

    /// The palette of a shelf's packs (For Her: "rose").
    private func palette(of key: String) -> String? {
        packs.first { $0.shelfKey == key }?.palette
    }

    private func open(_ pack: PackSummary) {
        path.append(pack.id)
    }

    /// Loads the shelves; a second caller while a load is running (the two `.task`s at launch,
    /// a pull to refresh) waits for that one instead of asking the API again.
    private func load() async {
        if let inFlight = loading {
            await inFlight.value
            return
        }
        let task = Task { await fetch() }
        loading = task
        await task.value
        loading = nil
    }

    private func fetch() async {
        do {
            async let categories: Void = app.loadCategories(force: !packs.isEmpty)
            let response = try await app.api.packsWithFeatures()
            packs = response.packs
            vaultFeature = response.features?.vault ?? false
            await categories
            error = nil
            loaded = true
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// The packs on one shelf, side by side. Snaps to a pack at a time; the ones either side
/// sit smaller and dimmer, leaning away.
private struct PackCarousel: View {
    let packs: [PackSummary]
    @Binding var focused: String?
    let zoom: Namespace.ID
    var open: (PackSummary) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        GeometryReader { geo in
            let width = geo.size.width
            // Each pack gets half the screen, so its neighbours show at the edges.
            let slot = width * 0.5
            let box = min(width * 0.54, 250)
            ScrollView(.horizontal) {
                LazyHStack(spacing: 0) {
                    ForEach(Array(packs.enumerated()), id: \.element.id) { index, pack in
                        let middle = pack.id == (focused ?? packs.first?.id)
                        Button {
                            if middle {
                                open(pack)
                            } else {
                                withAnimation(Motion.standard) { focused = pack.id }
                            }
                        } label: {
                            PackArt(name: pack.name, tier: pack.tier, palette: pack.palette,
                                    heroURL: pack.topItems.first?.imageUrl, heroURLs: pack.topItems.compactMap(\.imageUrl),
                                    sheen: .idle(delay: Double(index % 3) * 0.9), rotatesHero: middle)
                                .frame(width: box)
                                .background(alignment: .bottom) {
                                    // Where the box meets the ground.
                                    Ellipse()
                                        .fill(RadialGradient(colors: [.black.opacity(0.5), .clear], center: .center, startRadius: 0, endRadius: box * 0.45))
                                        .frame(width: box * 0.9, height: box * 0.09)
                                        .offset(y: box * 0.04)
                                }
                                .opacity(pack.status == .paused ? 0.6 : 1)
                        }
                        .buttonStyle(.pressable)
                        .matchedTransitionSource(id: pack.id, in: zoom)
                        .frame(width: slot, height: geo.size.height)
                        .scrollTransition(.interactive, axis: .horizontal) { content, phase in
                            let away = min(abs(phase.value), 1)
                            return content
                                .scaleEffect(1 - 0.38 * away)
                                .opacity(1 - 0.58 * away)
                                .rotationEffect(.degrees(reduceMotion ? 0 : phase.value * 4))
                        }
                        .zIndex(middle ? 1 : 0)
                        .accessibilityLabel("\(pack.name), \(pack.priceCents.formatted)\(pack.status == .paused ? ", restocking" : "")")
                        .accessibilityHint(middle ? "Opens the pack" : "Shows this pack")
                    }
                }
                .scrollTargetLayout()
            }
            .contentMargins(.horizontal, (width - slot) / 2, for: .scrollContent)
            .scrollTargetBehavior(.viewAligned)
            .scrollPosition(id: $focused, anchor: .center)
            .scrollIndicators(.hidden)
            .scrollClipDisabled()
            // A tick as the middle pack changes under a swipe, not when a new shelf sets it.
            .hapticFeedback(.selection, trigger: focused) { old, new in
                old != nil && new != nil && packs.contains { $0.id == old }
            }
        }
        // Tall enough for the box (0.54 of the width, 0.8 aspect) and its shadow.
        .aspectRatio(1.3, contentMode: .fit)
    }
}

/// Under the shelf: the middle pack's name and price, where it sits on the shelf, and its
/// best bottles.
private struct PackShelfInfo: View {
    let pack: PackSummary
    let index: Int
    let count: Int
    var open: () -> Void
    var body: some View {
        let theme = PackTheme.forTier(pack.tier, palette: pack.palette)
        VStack(spacing: 0) {
            Button(action: open) {
                VStack(spacing: 4) {
                    if pack.status == .paused {
                        Text("Restocking")
                            .font(.ripCaption)
                            .foregroundStyle(Theme.textSecondary)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .overlay { Capsule().strokeBorder(Theme.hairlineStrong) }
                    }
                    // The pack's name in its tier's colour (Ace: the holo foil), as on the kit's type sheet.
                    Text(pack.name)
                        .brandDisplay(40, relativeTo: .largeTitle, tracking: Brand.Tracking.packName)
                        .foregroundStyle(theme.tierStyle)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Text(pack.priceCents.formatted)
                        .brandPrice(24, relativeTo: .title2)
                        .foregroundStyle(Theme.textPrimary)
                }
                .frame(maxWidth: .infinity)
                .contentShape(.rect)
                .id(pack.id)
                .transition(.opacity)
            }
            .buttonStyle(.pressable)
            .accessibilityLabel("\(pack.name), \(pack.priceCents.formatted)")
            .accessibilityHint("Opens the pack")

            // The visible way in (tapping the box or the name works too).
            Button("View pack", action: open)
                .buttonStyle(.secondaryCompact)
                .fixedSize()
                .padding(.top, 12)
                .accessibilityHidden(true)

            PageDots(count: count, index: index)
                .padding(.top, 16)

            TopPulls(pack: pack)
                .padding(.top, 24)
                .id(pack.id)
                .transition(.opacity)
        }
        .animation(Motion.standard, value: pack.id)
    }
}

/// Which pack of the shelf is in the middle. VoiceOver reads the packs themselves instead.
private struct PageDots: View {
    let count: Int
    let index: Int

    var body: some View {
        HStack(spacing: 7) {
            ForEach(0..<count, id: \.self) { i in
                Capsule()
                    .fill(i == index ? Theme.textPrimary : Theme.hairlineStrong)
                    .frame(width: i == index ? 18 : 6, height: 6)
            }
        }
        .animation(Motion.snappy, value: index)
        .accessibilityHidden(true)
    }
}

/// The pack's three most valuable bottles.
struct TopPulls: View {
    let pack: PackSummary

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Top pulls").eyebrow()
            HStack(alignment: .top, spacing: 10) {
                ForEach(pack.topItems.prefix(3)) { item in
                    HStack(spacing: 9) {
                        BottleThumb(item: item, corner: 8).frame(width: 40)
                        // The item first, then what it's worth.
                        VStack(alignment: .leading, spacing: 3) {
                            Text(item.display.name)
                                .font(.ripCaption)
                                .foregroundStyle(Theme.textPrimary)
                                .lineLimit(2)
                                .fixedSize(horizontal: false, vertical: true)
                            Text(item.fmvCents.formatted)
                                .brandPrice(13, relativeTo: .footnote)
                                .foregroundStyle(Theme.textSecondary)
                                .numberFit()
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(item.title), \(item.fmvCents.formatted)")
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct ErrorState: View {
    let message: String
    var symbol = "wifi.exclamationmark"
    var actionTitle = "Try again"
    var retry: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: symbol).font(.title2).foregroundStyle(Theme.textTertiary).accessibilityHidden(true)
            Text(message).font(.ripSubheadline).foregroundStyle(Theme.textSecondary).multilineTextAlignment(.center)
            Button(actionTitle, action: retry).buttonStyle(.secondaryCompact)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 48)
    }
}

/// A pack opened from a link, with the sheet it asked for.
struct PackLink: Hashable {
    let id: String
    let sheet: AppRoute.PackSheet?
}


/// The category row on a shared shelf (For Him: Fragrances, Wallets): text tabs under the shelf
/// switch, not a second segmented control, so the two rows read as shelf, then category.
private struct CategoryTabs: View {
    let tabs: [(key: String, label: String)]
    let selection: String
    let pick: (String) -> Void
    @Namespace private var underline

    var body: some View {
        HStack(spacing: 28) {
            ForEach(tabs, id: \.key) { t in
                let on = t.key == selection
                Button { pick(t.key) } label: {
                    Text(t.label)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(on ? Theme.textPrimary : Theme.textTertiary)
                        .padding(.horizontal, 2)
                        .frame(height: 34)
                        .overlay(alignment: .bottom) {
                            if on {
                                Capsule()
                                    .fill(Brand.accent)
                                    .frame(height: 2)
                                    .padding(.bottom, 3)
                                    .matchedGeometryEffect(id: "underline", in: underline)
                            }
                        }
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .frame(maxWidth: .infinity)
        .animation(Motion.snappy, value: selection)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Category")
    }
}
