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
                        CollectionShelves(pulls: holdings?.items ?? [], loaded: holdings != nil, metrics: ShelfMetrics(width: width),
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
                        StatView(label: "Market value", value: pull.item.fmvCents.formatted)
                        StatView(label: "Value at pull", value: pull.fmvAtRevealCents.formatted)
                    }
                    .padding(16)
                    .surfaceCard()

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

                    // No caption under the bottle (Akash, 2026-11-20): imageCredit stays in the data, unshown.

                    if let error { Text(error).font(.ripFootnote).foregroundStyle(Theme.negative) }

                    VStack(spacing: 10) {
                        Text("Sell back pays \(Ratio.percent(bps: pull.buyback.bps, decimals: 0)) of the value when you pulled it. Shipping is free on \(app.noun(for: pull.item.categoryId).many) worth \(Shipping.freeFrom.formattedCompact)+, otherwise \(Cents(999).formatted).")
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
                    Button("Sell back \(pull.buyback.offerCents.formatted)") { Task { await sell() } }
                        .buttonStyle(.primary(loading: selling))
                        .disabled(!pull.buyback.available || selling)
                    Button("Ship it") { shipping = true }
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
            if let fresh = try? await app.api.pull(id: pull.id) { pull = fresh; sellKey = IdempotencyKey.make("sell") }
        }
    }
}
