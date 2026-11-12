import SwiftUI

/// The Collection tab: your bottles, standing on shelves.
struct CollectionView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.colorScheme) private var colorScheme
    @State private var holdings: VaultResponse?
    @State private var error: String?
    @State private var selected: PullView?
    /// The page's width, measured: the shelves size everything from it.
    @State private var width: CGFloat = 0
    @State private var findingCollector = Demo.sheet == "collector"
    @State private var choosingUsername = false
    @State private var addingFunds = false

    var body: some View {
        let palette = ShelfPalette.of(colorScheme)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    header
                        .padding(.horizontal, 16)
                        .padding(.top, 4)
                    if let error, holdings == nil {
                        ErrorState(message: error) { Task { await load() } }
                    } else if width > 0 {
                        CollectionShelves(pulls: holdings?.items ?? [], loaded: holdings != nil, metrics: ShelfMetrics(width: width),
                                          palette: palette, dark: colorScheme == .dark) { selected = $0 }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
                .padding(.bottom, 24)
            }
            .demoScrollAnchor()
            .background { ShelfWall(palette: palette, dark: colorScheme == .dark).ignoresSafeArea() }
            .navigationTitle("Collection")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Find a collector", systemImage: "person.2") { findingCollector = true }
                }
                ToolbarItem(placement: .topBarTrailing) { BalancePill(balance: app.balance, framed: false) { addingFunds = true } }
            }
            .sheet(isPresented: $findingCollector) { CollectorSearch() }
            .sheet(isPresented: $addingFunds) { DepositSheet() }
            .sheet(isPresented: $choosingUsername) {
                NavigationStack {
                    UsernameEditor { choosingUsername = false }
                        .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { choosingUsername = false } } }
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
            Text(count == 1 ? "1 bottle" : "\(count) bottles")
                .font(.ripFootnote)
                .foregroundStyle(Theme.textTertiary)
            // The optional nudge: a username lets others find these shelves.
            if app.user?.username == nil, count > 0 {
                Button("Choose a username to share your shelves") { choosingUsername = true }
                    .font(.ripFootnote.weight(.semibold))
                    .foregroundStyle(Theme.textSecondary)
                    .padding(.top, 6)
            }
        }
        .opacity(holdings == nil ? 0 : 1)
    }

    private func load() async {
        do {
            let fresh = try await app.api.vault()
            withAnimation(Motion.standard) { holdings = fresh }
            if Demo.sheet == "item" || Demo.sheet == "ship", selected == nil, let first = fresh.items.first { selected = first }
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

/// One bottle from the collection: what it is, what it's worth, and what you can do with it.
struct CollectionItemSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State var pull: PullView
    @State private var selling = false
    @State private var error: String?
    @State private var showProof = false
    @State private var sellKey = IdempotencyKey.make("sell")
    @State private var shipping = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    ItemFrontCard(item: pull.item, rarity: pull.rarity).frame(width: 200)
                        .padding(.top, 8)
                    VStack(spacing: 4) {
                        Text(pull.item.title).font(.ripProductHeadline).foregroundStyle(Theme.textPrimary).multilineTextAlignment(.center)
                        Text(pull.item.subtitle).font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                    }
                    HStack {
                        StatView(label: "Market value", value: pull.item.fmvCents.formatted)
                        StatView(label: "Value at pull", value: pull.fmvAtRevealCents.formatted)
                    }
                    .padding(16)
                    .surfaceCard()

                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(pull.item.facts, id: \.label) { fact in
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

                    if let credit = pull.item.imageCredit {
                        // Required by the image's license (attribution).
                        Text(credit).font(.ripCaption).foregroundStyle(Theme.textTertiary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }

                    if let error { Text(error).font(.ripFootnote).foregroundStyle(Theme.negative) }

                    VStack(spacing: 10) {
                        Button("Sell for \(pull.buyback.offerCents.formatted)") { Task { await sell() } }
                            .buttonStyle(.primary(loading: selling))
                            .disabled(!pull.buyback.available || selling)
                        Text("\(Ratio.percent(bps: pull.buyback.bps, decimals: 0)) of the value when you pulled it.")
                            .font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                        Button("Ship to me") { shipping = true }
                            .buttonStyle(.secondary)
                            .disabled(pull.status != .vaulted && pull.status != .revealed)
                        Text("Free on bottles worth \(Shipping.freeFrom.formattedCompact)+, otherwise \(Cents(999).formatted).")
                            .font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                        Button("View fairness proof") { showProof = true }
                            .font(.ripSubheadline)
                            .foregroundStyle(Theme.textSecondary)
                            .padding(.top, 4)
                    }
                }
                .padding(16)
            }
            .background(Theme.background)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } } }
            .sheet(isPresented: $showProof) { PullFairnessSheet(pull: pull) }
            .task { if Demo.sheet == "ship", Demo.once("ship-sheet") { try? await Task.sleep(for: .milliseconds(500)); shipping = true } }
            .sheet(isPresented: $shipping, onDismiss: { if pull.status == .shipRequested { dismiss() } }) {
                ShipSheet(pull: pull) { res in
                    pull = res.pull
                    app.holdingsChanged()
                }
            }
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
