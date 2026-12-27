import SwiftUI

/// The proof for one pull, with an on-device check once the seed is revealed.
///
/// Pull lists (the Collection, from GET /vault) come without the pool, and a seed revealed after the
/// list loaded isn't on them either, so the sheet fetches the single pull (GET /pulls/:id) when either
/// is missing, as the web sheet does. A pool that still isn't there is "not checked", never failed.
struct PullFairnessSheet: View {
    private let given: PullView
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var fresh: PullView?
    @State private var loading: Bool
    @State private var loadFailed = false

    init(pull: PullView) {
        given = pull
        _loading = State(initialValue: Self.needsFetch(pull))
    }

    private static func needsFetch(_ pull: PullView) -> Bool {
        pull.fairness.poolSnapshot == nil || pull.fairness.serverSeed == nil
    }

    private var pull: PullView {
        if let fresh, fresh.id == given.id { return fresh }
        return given
    }

    var body: some View {
        NavigationStack {
            List {
                // Which pull this proves.
                Section {
                    Text(pull.item.title)
                        .font(.ripHeadline)
                        .foregroundStyle(Theme.textPrimary)
                }
                .listRowBackground(Theme.surface)

                Section {
                    verification
                } header: {
                    Text("Verification").eyebrow()
                }
                .listRowBackground(Theme.surface)

                Section {
                    ProofRow(label: "Locked seed (hash)", value: pull.fairness.serverSeedHash)
                    if let seed = pull.fairness.serverSeed { ProofRow(label: "Server seed", value: seed) }
                    ProofRow(label: "Client seed", value: pull.fairness.clientSeed)
                    ProofRow(label: "Pull number (nonce)", value: String(pull.fairness.nonce))
                    ProofRow(label: "HMAC-SHA256", value: pull.fairness.hmacHex)
                    ProofRow(label: "Draw", value: "\(pull.fairness.roll) mod \(pull.fairness.totalWeight)")
                    ProofRow(label: "Odds", value: (pull.volatility ?? .classic).label)
                    if let provenance = pull.fairness.provenance {
                        ProofRow(label: "Odds version", value: provenance.display.oddsVersion)
                        ProofRow(label: "Drawn item", value: provenance.source.itemId)
                        ProofRow(label: "Your item", value: provenance.award.itemId)
                        ProofRow(label: "Product hash", value: provenance.award.product.hash)
                    }
                } header: {
                    Text("Proof").eyebrow()
                }
                .listRowBackground(Theme.surface)

                Section {
                    Text("We publish the server seed's hash before you buy. Your draw is HMAC-SHA256(server seed, \"client seed:nonce\") mod the pool's total weight, which picks the item. The weights are the odds you picked (Steady, Classic or Wild). Starting a new seed reveals this one so you can confirm the result. New pulls also record the item you got and the odds version you were shown, and the check compares both. Older pulls prove the draw only.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                } header: {
                    Text("How it works").eyebrow()
                }
                .listRowBackground(Theme.surface)
            }
            // Themed like every other list (Provable Odds in Profile): no system grey.
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .sheetChrome("Pull proof", role: .info) { dismiss() }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .task { await load() }
    }

    @ViewBuilder private var verification: some View {
        if loading {
            Label {
                Text("Checking…").font(.ripFootnote)
            } icon: {
                ProgressView().tint(Theme.textTertiary)
            }
        } else if let seed = pull.fairness.serverSeed {
            let report = FairnessVerifier.verify(pull.fairness, serverSeed: seed)
            let rolled: Bool? = report.hmacMatches.flatMap { h in report.rollMatches.map { h && $0 } }
            VerifyRow(ok: report.commitmentMatches, text: "Seed matches the hash shown before purchase")
            VerifyRow(ok: rolled, text: "Draw recomputed: \(pull.fairness.roll) of \(pull.fairness.totalWeight)")
            VerifyRow(ok: report.winnerMatches, text: "This draw picks this item from \(pull.fairness.poolSize) in the pool")
            if let provenance = pull.fairness.provenance {
                VerifyRow(ok: report.awardMatches, text: "The item you got is the product drawn")
                VerifyRow(ok: report.oddsShownMatch, text: "Drawn from the odds shown for this pull (revision \(provenance.display.revision))")
            } else {
                Text("Older pull: this proof covers the draw only. It did not record the item handed over or the odds shown.")
                    .font(.ripFootnote)
                    .foregroundStyle(Theme.textSecondary)
            }
            if report.isIncomplete {
                retryRow(loadFailed ? "Couldn’t load this pull to re-run the draw." : "This pull’s pool isn’t loaded, so the draw wasn’t re-run.")
            }
        } else if loadFailed {
            // The pull in hand may predate a rotate: don't claim the seed is still active.
            retryRow("Couldn’t load this pull to check it.")
        } else {
            Label {
                Text("Start a new seed in Profile > Provable Odds to check this pull.")
                    .font(.ripFootnote)
            } icon: {
                Image(systemName: "lock").foregroundStyle(Theme.textTertiary)
            }
        }
    }

    private func retryRow(_ text: String) -> some View {
        HStack {
            Text(text).font(.ripFootnote).foregroundStyle(Theme.textSecondary)
            Spacer(minLength: 8)
            Button("Try again") { Task { await load(force: true) } }
                .font(.ripFootnote.weight(.semibold))
                .frame(minWidth: 44, minHeight: 44)
        }
    }

    /// Fetches the full pull once per open (only when the one in hand lacks the pool or the seed).
    private func load(force: Bool = false) async {
        guard force || (Self.needsFetch(given) && fresh == nil) else { return }
        loading = true
        loadFailed = false
        defer { loading = false }
        do {
            fresh = try await app.api.pull(id: given.id)
        } catch {
            if !Task.isCancelled { loadFailed = true }
        }
    }
}

/// One check: passed, failed, or not checked (nil).
struct VerifyRow: View {
    let ok: Bool?
    let text: String
    var body: some View {
        Label {
            Text(text).font(.ripFootnote)
        } icon: {
            Image(systemName: ok == nil ? "minus.circle.fill" : ok == true ? "checkmark.circle.fill" : "xmark.octagon.fill")
                .foregroundStyle(ok == nil ? Theme.textTertiary : ok == true ? Theme.positive : Theme.negative)
        }
        .accessibilityLabel("\(ok == nil ? "Not checked" : ok == true ? "Passed" : "Failed"): \(text)")
    }
}

/// A label and a cryptographic value. Long values break into fixed 32-character lines,
/// never hyphenated mid-hex (a hyphen would read as part of the value), and the copy
/// button copies the exact string.
struct ProofRow: View {
    let label: String
    let value: String
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(label).font(.ripCaption).foregroundStyle(Theme.textTertiary)
                Spacer(minLength: 8)
                if value.count > 12 {
                    Button {
                        UIPasteboard.general.string = value
                        Haptics.shared.select()
                        copied = true
                        Task { try? await Task.sleep(for: .seconds(1.4)); copied = false }
                    } label: {
                        Image(systemName: copied ? "checkmark" : "doc.on.doc")
                            .font(.ripCaption.weight(.semibold))
                            .foregroundStyle(copied ? Theme.positive : Theme.textTertiary)
                            .contentTransition(.symbolEffect(.replace))
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(.rect)
                    }
                    .buttonStyle(.pressable)
                    .padding(.vertical, -8)
                    .accessibilityLabel(copied ? "Copied" : "Copy \(label)")
                }
            }
            VStack(alignment: .leading, spacing: 1) {
                ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                    Text(line)
                        .font(.ripMono)
                        .foregroundStyle(Theme.textPrimary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.55)
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel(value)
        }
        .padding(.vertical, 2)
    }

    private var lines: [String] {
        guard value.count > 32 else { return [value] }
        var out: [String] = []
        var rest = Substring(value)
        while !rest.isEmpty {
            out.append(String(rest.prefix(32)))
            rest = rest.dropFirst(32)
        }
        return out
    }
}
