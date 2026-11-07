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
                        VerifyRow(ok: report.commitmentMatches, text: "Server seed matches the hash published before you bought")
                        VerifyRow(ok: report.hmacMatches && report.rollMatches, text: "Roll recomputed on this phone: \(pull.fairness.roll) of \(pull.fairness.totalWeight)")
                        VerifyRow(ok: report.winnerMatches, text: "The roll selects this exact item from the \(pull.fairness.poolSize)-item pool")
                    } else {
                        Label {
                            Text("Rotate your seed in Profile > Provably fair to reveal it. This pull can then be checked on your phone.")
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
                }

                Section {
                    Text("Before you buy, we publish a hash of a secret server seed. Your pull is HMAC-SHA256(server seed, \"client seed:nonce\"), read as a number and reduced modulo the pool's total weight. That number picks the item by walking the pool's cumulative weights. When you rotate your seed we reveal the secret, so you can confirm we couldn't have changed the outcome.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                } header: {
                    Text("How it works")
                }
            }
            .navigationTitle("Provably fair")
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

struct ProofRow: View {
    let label: String
    let value: String
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.ripCaption).foregroundStyle(Theme.textTertiary)
            Text(value)
                .font(.ripMono)
                .foregroundStyle(Theme.textPrimary)
                .textSelection(.enabled)
                .lineLimit(3)
        }
        .padding(.vertical, 2)
    }
}
