import SwiftUI

struct VaultView: View {
    @Environment(AppModel.self) private var app
    @State private var vault: VaultResponse?
    @State private var error: String?
    @State private var selected: PullView?

    private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

    var body: some View {
        NavigationStack {
            ScrollView {
                if let vault {
                    VStack(alignment: .leading, spacing: 20) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Vault value").eyebrow()
                            Text(vault.totalValueCents.formatted)
                                .font(.ripValue)
                                .foregroundStyle(Theme.textPrimary)
                                .contentTransition(.numericText(value: Double(vault.totalValueCents.value)))
                            Text("\(vault.items.count) \(vault.items.count == 1 ? "item" : "items") held for you, insured")
                                .font(.ripFootnote)
                                .foregroundStyle(Theme.textTertiary)
                        }
                        if vault.items.isEmpty {
                            EmptyVault()
                        } else {
                            LazyVGrid(columns: columns, spacing: 12) {
                                ForEach(vault.items) { pull in
                                    Button { selected = pull } label: { VaultTile(pull: pull) }
                                        .buttonStyle(.pressable)
                                }
                            }
                        }
                    }
                    .padding(16)
                } else if let error {
                    ErrorState(message: error) { Task { await load() } }
                } else {
                    ProgressView().tint(Theme.textTertiary).padding(.top, 120)
                }
            }
            .background(Theme.background)
            .demoScrollAnchor()
            .navigationTitle("Vault")
            .toolbar { ToolbarItem(placement: .topBarTrailing) { BalancePill(balance: app.balance, framed: false) } }
            .refreshable { await load() }
            .task(id: app.holdingsVersion) { await load() }
            .sheet(item: $selected, onDismiss: { Task { await load() } }) { pull in
                VaultItemSheet(pull: pull)
            }
        }
    }

    private func load() async {
        do {
            let v = try await app.api.vault()
            withAnimation(Motion.standard) { vault = v }
            if Demo.sheet == "item", selected == nil, let first = v.items.first { selected = first }
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct VaultTile: View {
    let pull: PullView

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ZStack {
                Color(hex: 0x15161A)
                RadialGradient(colors: [pull.item.bottle.juice.opacity(0.24), .clear], center: UnitPoint(x: 0.5, y: 0.62), startRadius: 0, endRadius: 90)
                ItemVisual(item: pull.item)
                    .padding(.vertical, 16)
            }
            .aspectRatio(1, contentMode: .fit)
            .clipShape(.rect(cornerRadius: 10, style: .continuous))
            .overlay(alignment: .topLeading) {
                Circle().fill(pull.rarity.color).frame(width: 8, height: 8).padding(10)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(pull.item.title).font(.ripFootnote.weight(.semibold)).foregroundStyle(Theme.textPrimary).lineLimit(2, reservesSpace: true)
                Text(pull.item.fmvCents.formatted).font(.ripSubheadline.weight(.semibold).monospacedDigit()).foregroundStyle(Theme.textPrimary)
                Text("Sell for \(pull.buyback.offerCents.formatted)").font(.ripCaption).foregroundStyle(Theme.textTertiary).monospacedDigit()
            }
        }
        .padding(10)
        .surfaceCard()
    }
}

private struct EmptyVault: View {
    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: "archivebox").font(.title).foregroundStyle(Theme.textTertiary)
            Text("Nothing here yet").font(.ripHeadline).foregroundStyle(Theme.textPrimary)
            Text("Items you keep from packs are stored, insured and ready to sell back or ship.")
                .font(.ripFootnote)
                .foregroundStyle(Theme.textSecondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 56)
        .padding(.horizontal, 24)
        .surfaceCard()
    }
}

struct VaultItemSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State var pull: PullView
    @State private var selling = false
    @State private var error: String?
    @State private var showProof = false
    @State private var sellKey = IdempotencyKey.make("sell")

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
                        Button {} label: { Text("Ship to me · Soon") }
                            .buttonStyle(.secondary)
                            .disabled(true)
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
