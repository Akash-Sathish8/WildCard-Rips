import SwiftUI

/// The Collection tab: your bottles, standing on shelves.
struct CollectionView: View {
    @Environment(AppModel.self) private var app
    @State private var holdings: VaultResponse?
    @State private var error: String?
    @State private var selected: PullView?
    /// The page's width, measured: the shelves size everything from it.
    @State private var width: CGFloat = 0
    @State private var findingCollector = Demo.sheet == "collector"
    @State private var choosingUsername = false
    @State private var addingFunds = false
    /// The collection on oak shelves, life-size in AR Quick Look.
    @State private var shelfAR: ARFile?
    @State private var buildingShelf = false
    /// Someone's shelves, opened from a link (`/collection?collector=<name>`).
    @State private var collector: CollectorRoute?
    /// Remembered on the device, like the web's.
    @AppStorage("collection.sort") private var sort: CollectionSort = .recent
    @AppStorage("collection.category") private var category = "all"

    /// The shelves' bottles: this category, in this order.
    private var shown: [PullView] {
        sort.apply(CollectionSort.filter(holdings?.items ?? [], category: category))
    }

    private var categoryOptions: [(id: String, label: String)] {
        let ids = CollectionSort.categories(in: holdings?.items ?? [])
        guard ids.count > 1 else { return [] }
        return [("all", "All")] + ids.map { id in (id, app.categories.first { $0.id == id }?.displayName ?? id.capitalized) }
    }

    var body: some View {
        let palette = ShelfPalette.dark
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    header
                        .padding(.horizontal, Theme.margin)
                        .padding(.top, 4)
                    if let error, holdings == nil {
                        ErrorState(message: error) { Task { await load() } }
                    } else if width > 0 {
                        CollectionShelves(pulls: shown, loaded: holdings != nil, metrics: ShelfMetrics(width: width),
                                          palette: palette) { selected = $0 }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
                .padding(.bottom, 24)
            }
            .demoScrollAnchor()
            .hardTopScrollEdge()
            .background { ShelfWall(palette: palette).ignoresSafeArea() }
            .brandNavigationTitle("Collection")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Find a collector", systemImage: "magnifyingglass") { findingCollector = true }
                }
                if VaultFlags.ar, let items = holdings?.items, items.contains(where: { $0.item.imageUrl != nil }) {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("Your shelves in AR", systemImage: "arkit") {
                            buildingShelf = true
                            Task {
                                let sources = items.compactMap { p in p.item.imageUrl.map { ARSource(imageUrl: $0, heightCm: p.item.display.heightCm) } }
                                if let url = await ARBottle.file(for: sources, shelf: true) { shelfAR = ARFile(url: url) }
                                buildingShelf = false
                            }
                        }
                        .disabled(buildingShelf)
                    }
                }
                if (holdings?.items.count ?? 0) > 1 {
                    ToolbarItem(placement: .topBarLeading) {
                        Menu {
                            Picker("Sort by", selection: $sort) {
                                ForEach(CollectionSort.allCases) { Text($0.label).tag($0) }
                            }
                        } label: {
                            Label("Sort", systemImage: "arrow.up.arrow.down")
                        }
                        .accessibilityLabel("Sort, \(sort.label)")
                    }
                }
                BalanceToolbarItem(balance: app.balance) { addingFunds = true }
            }
            .sheet(isPresented: $findingCollector) { CollectorSearch() }
            .fullScreenCover(item: $shelfAR) { file in ARQuickLookView(url: file.url).ignoresSafeArea() }
            .sheet(isPresented: $addingFunds) { DepositSheet() }
            .sheet(isPresented: $choosingUsername) {
                NavigationStack {
                    UsernameEditor { choosingUsername = false }
                        .toolbar { SheetDismissItem(role: .task) { choosingUsername = false } }
                }
            }
            .refreshable { await load() }
            .task(id: app.holdingsVersion) { await load() }
            .navigationDestination(item: $collector) { PublicCollectionView(username: $0.username) }
            .onChange(of: app.route, initial: true) { Task { await consumeRoute() } }
            .sheet(item: $selected, onDismiss: { Task { await load() } }) { pull in
                CollectionItemSheet(pull: pull)
            }
        }
    }

    private var header: some View {
        let count = holdings?.items.count ?? 0
        let total = holdings?.totalValueCents ?? .zero
        return VStack(alignment: .leading, spacing: 4) {
            Text("Value").eyebrow()
            Text(total.formatted)
                .font(.ripValue)
                .foregroundStyle(Theme.textPrimary)
                .contentTransition(.numericText(value: Double(total.value)))
            Text(app.noun.count(count))
                .font(.ripFootnote)
                .foregroundStyle(Theme.textTertiary)
            if !categoryOptions.isEmpty {
                FilterChipRow(options: categoryOptions, selection: $category, inset: 0)
                    .accessibilityLabel("Show category")
                    .padding(.top, 10)
            }
            // The optional nudge: a username lets others find these shelves.
            if app.user?.username == nil, count > 0 {
                Button { choosingUsername = true } label: {
                    Label("Share your shelves", systemImage: "square.and.arrow.up")
                }
                .buttonStyle(.secondaryCompact)
                .fixedSize()
                .padding(.top, 10)
            }
        }
        .opacity(holdings == nil ? 0 : 1)
    }

    /// `/collection?sheet=item` opens the newest bottle; `?collector=` someone's shelves.
    private func consumeRoute() async {
        guard case let .collection(openNewest, name) = app.route else { return }
        app.route = nil
        if let name, Username.formatProblem(name) == nil {
            collector = CollectorRoute(username: Username.normalize(name))
            return
        }
        guard openNewest else { return }
        if holdings == nil { await load() }
        selected = holdings?.items.max { $0.createdAt < $1.createdAt }
    }

    private func load() async {
        do {
            let fresh = try await app.api.vault()
            withAnimation(Motion.standard) { holdings = fresh }
            if Demo.sheet == "item" || Demo.sheet == "ship", selected == nil, let first = fresh.items.first, Demo.once("collection-sheet") { selected = first }
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// One bottle from the collection: what it is, what it's worth, and what you can do with it.
struct CollectionItemSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.dismiss) private var dismiss
    @State var pull: PullView
    @State private var selling = false
    @State private var error: String?
    @State private var showProof = false
    @State private var sellKey = IdempotencyKey.make("sell")
    @State private var shipping = false
    @State private var bottleAR: ARFile?
    @State private var buildingAR = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    // The card's label already reads brand, name and details: no title repeating it.
                    ItemFrontCard(item: pull.item, rarity: pull.rarity, glass: true).frame(width: 200)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(pull.item.title)
                        .accessibilityAddTraits(.isHeader)
                        .padding(.top, 8)
                    statusRow
                    HStack {
                        StatView(label: "Retail value", value: pull.item.fmvCents.formatted)
                        StatView(label: "Value at pull", value: pull.fmvAtRevealCents.formatted)
                    }
                    .padding(16)
                    .surfaceCard()

                    if !extraFacts.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(extraFacts, id: \.label) { fact in
                            HStack {
                                Text(fact.label).font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                                Spacer()
                                Text(fact.value).font(.ripSubheadline.weight(.medium)).foregroundStyle(Theme.textPrimary)
                            }
                            .padding(.vertical, 4)
                        }
                    }
                    .padding(16)
                    .surfaceCard()
                    }

                    // No caption under the bottle (Akash, 2026-11-20): imageCredit stays in the data, unshown.

                    if let error { Text(error).font(.ripFootnote).foregroundStyle(Theme.negative) }

                    VStack(spacing: 10) {
                        Text("Sell back: \(Rules.sellBackSchedule) Shipping is free on \(app.noun(for: pull.item.categoryId).many) worth over \(Shipping.freeOver.formattedCompact), otherwise \(Rules.shippingFee.formatted).")
                            .font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                        if VaultFlags.ar, let url = pull.item.imageUrl {
                            // Life-size in AR Quick Look; the model is made on the phone from the photo.
                            Button("View in AR") {
                                buildingAR = true
                                Task {
                                    if let file = await ARBottle.file(for: [ARSource(imageUrl: url, heightCm: pull.item.display.heightCm)], shelf: false) {
                                        bottleAR = ARFile(url: file)
                                    } else {
                                        error = "Couldn’t open AR for this \(app.noun(for: pull.item.categoryId).one)."
                                    }
                                    buildingAR = false
                                }
                            }
                            .buttonStyle(.secondary)
                            .disabled(buildingAR)
                        }
                        if pull.status != .sold {
                            SharePullButton(pull: pull)
                        }
                        Button("View fairness proof") { showProof = true }
                            .font(.ripSubheadline)
                            .foregroundStyle(Theme.textSecondary)
                            .padding(.top, 4)
                    }
                }
                .padding(Theme.margin)
            }
            .background(Theme.background)
            // The two things to do with it, pinned where every sheet's action sits.
            .safeAreaInset(edge: .bottom, spacing: 0) {
                (typeSize >= .xxLarge ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))) {
                    // The money button gets the room; Ship it takes what its label needs.
                    Button { Task { await sell() } } label: {
                        VStack(spacing: 1) {
                            Text("Sell back \(pull.buyback.offerCents.formatted)")
                            if pull.buyback.available {
                                // The rate it pays right now, kept current (a clock in the full-value minutes).
                                TimelineView(.periodic(from: .now, by: pull.buyback.bps == 10_000 ? 1 : 30)) { context in
                                    Text(Rules.sellOfferCaption(bps: pull.buyback.bps, nextBps: pull.buyback.nextBps,
                                                                remaining: pull.buyback.nextChangeAt.map { max(0, $0.timeIntervalSince(context.date)) }))
                                        .font(.ripCaption).textCase(nil).tracking(0).monospacedDigit().opacity(0.7)
                                }
                            }
                        }
                    }
                        .buttonStyle(.primary(loading: selling))
                        .accessibilityLabel("Sell back for \(pull.buyback.offerCents.formatted)")
                        .disabled(!pull.buyback.available || selling)
                    Button { shipping = true } label: { Text("Ship it").padding(.horizontal, typeSize < .xxLarge ? 18 : 0) }
                        .buttonStyle(.secondary)
                        .disabled(pull.status != .vaulted && pull.status != .revealed)
                        .fixedSize(horizontal: typeSize < .xxLarge, vertical: false)
                }
                .padding(.horizontal, Theme.margin)
                .padding(.top, 8)
                .padding(.bottom, 12)
                .background(Theme.background)
            }
            .sheetChrome("Your \(app.noun(for: pull.item.categoryId).one)", role: .info) { dismiss() }
            .sheet(isPresented: $showProof) { PullFairnessSheet(pull: pull) }
            .fullScreenCover(item: $bottleAR) { file in ARQuickLookView(url: file.url).ignoresSafeArea() }
            .task(id: pull.buyback.nextChangeAt) {
                guard let at = pull.buyback.nextChangeAt, Demo.freezeAt == nil else { return }
                for delay in [max(0, at.timeIntervalSinceNow) + 1, 3, 3] {
                    try? await Task.sleep(for: .seconds(delay))
                    guard !Task.isCancelled, !selling else { return }
                    if let fresh = try? await app.api.pull(id: pull.id), !Task.isCancelled, !selling, fresh.id == pull.id {
                        pull = fresh
                        if fresh.buyback.nextChangeAt != at { return }
                    }
                }
            }
            .task { if Demo.sheet == "ship", Demo.once("ship-sheet") { try? await Task.sleep(for: .milliseconds(500)); shipping = true } }
            .sheet(isPresented: $shipping, onDismiss: { if pull.status == .shipRequested { dismiss() } }) {
                ShipSheet(pull: pull) { res in
                    pull = res.pull
                    app.holdingsChanged()
                }
            }
        }
    }

    /// Facts the card's label doesn't already show (brand, name, concentration, size are on it).
    private var extraFacts: [ItemFact] {
        let d = pull.item.display
        let onLabel = [d.brand, d.name, d.detail].compactMap { $0?.lowercased() }
        return pull.item.facts.filter { fact in
            let v = fact.value.lowercased()
            return !onLabel.contains { $0 == v || $0.contains(v) }
        }
    }

    /// Where the bottle is, with the kit's status badge beside it.
    private var statusRow: some View {
        let (badge, text): (StatusBadge, String) = switch pull.status {
        case .revealed, .vaulted: (.vaulted, "In your vault")
        case .shipRequested: (.shipped, "Shipping soon")
        case .shipped: (.shipped, "Shipped")
        case .sold: (.soldBack, "Sold back")
        }
        return HStack(spacing: 10) {
            badge.frame(width: 56, height: 56)
            Text(text).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
        }
    }

    private func sell() async {
        selling = true
        defer { selling = false }
        do {
            let res = try await app.api.sell(pullId: pull.id, expectedOffer: pull.buyback.offerCents, idempotencyKey: sellKey)
            app.apply(balance: res.balanceCents)
            Haptics.shared.success()
            dismiss()
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
            // A refusal (offer changed, already sold) gets a new key; a timeout keeps it, so a retry can't sell twice.
            if (error as? APIError)?.isDefiniteRefusal == true {
                sellKey = IdempotencyKey.make("sell")
                if let fresh = try? await app.api.pull(id: pull.id) { pull = fresh }
            }
        }
    }
}
