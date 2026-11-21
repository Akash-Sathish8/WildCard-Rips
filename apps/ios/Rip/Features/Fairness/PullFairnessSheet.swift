import SwiftUI

/// The proof for one pull, with an on-device check once the seed is revealed.
struct PullFairnessSheet: View {
    let pull: PullView
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    if let seed = pull.fairness.serverSeed {
                        let report = FairnessVerifier.verify(pull.fairness, serverSeed: seed)
                        VerifyRow(ok: report.commitmentMatches, text: "Seed matches the hash shown before purchase")
                        VerifyRow(ok: report.hmacMatches && report.rollMatches, text: "Roll recomputed: \(pull.fairness.roll) of \(pull.fairness.totalWeight)")
                        VerifyRow(ok: report.winnerMatches, text: "Roll picks this item from \(pull.fairness.poolSize) in the pool")
                    } else {
                        Label {
                            Text("Rotate your seed in Profile > Provable Odds to check this pull.")
                                .font(.ripFootnote)
                        } icon: {
                            Image(systemName: "lock").foregroundStyle(Theme.textTertiary)
                        }
                    }
                } header: {
                    Text("Verification")
                }

                Section("Proof") {
                    ProofRow(label: "Server seed hash", value: pull.fairness.serverSeedHash)
                    if let seed = pull.fairness.serverSeed { ProofRow(label: "Server seed", value: seed) }
                    ProofRow(label: "Client seed", value: pull.fairness.clientSeed)
                    ProofRow(label: "Nonce", value: String(pull.fairness.nonce))
                    ProofRow(label: "HMAC-SHA256", value: pull.fairness.hmacHex)
                    ProofRow(label: "Roll", value: "\(pull.fairness.roll) mod \(pull.fairness.totalWeight)")
                    ProofRow(label: "Odds", value: (pull.volatility ?? .classic).label)
                }

                Section {
                    Text("We publish the server seed's hash before you buy. Your roll is HMAC-SHA256(server seed, \"client seed:nonce\") mod the pool's total weight, which picks the item. Rotating reveals the seed so you can confirm the result.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                } header: {
                    Text("How it works")
                }
            }
            .navigationTitle("Provable Odds")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

struct VerifyRow: View {
    let ok: Bool
    let text: String
    var body: some View {
        Label {
            Text(text).font(.ripFootnote)
        } icon: {
            Image(systemName: ok ? "checkmark.circle.fill" : "xmark.octagon.fill")
                .foregroundStyle(ok ? Theme.positive : Theme.negative)
        }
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
                            .frame(minWidth: 28, minHeight: 28)
                            .contentShape(.rect)
                    }
                    .buttonStyle(.pressable)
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
