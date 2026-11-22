import SwiftUI

/// What "provably fair" means, in three steps, with this pull's commitment underneath.
/// Opened from the (i) on a pack page; the full seed history lives in FairnessView.
struct FairnessInfoSheet: View {
    let fairness: FairnessState?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    VStack(alignment: .leading, spacing: 8) {
                        Image(systemName: "checkmark.shield")
                            .font(.system(size: 28, weight: .medium))
                            .foregroundStyle(Theme.textPrimary)
                            .accessibilityHidden(true)
                        Text("Provable Odds")
                            .brandDisplay(30, relativeTo: .largeTitle)
                            .accessibilityAddTraits(.isHeader)
                            .foregroundStyle(Theme.textPrimary)
                        Text("Odds and seed are locked before you pay. Check it yourself.")
                            .font(.ripBody)
                            .foregroundStyle(Theme.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    VStack(alignment: .leading, spacing: 16) {
                        step(1, "Locked before you pay", "The odds you see and a secret seed are fixed before you pay. You get the seed's hash first.")
                        step(2, "Your seed counts too", "Your seed is mixed in. Each pull keeps the odds it used, so you can check them.")
                        step(3, "Check it any time", "Rotate to reveal the old seed and re-check every past pull.")
                    }

                    if let f = fairness {
                        VStack(alignment: .leading, spacing: 12) {
                            ProofRow(label: "Your next pull is committed to", value: f.serverSeedHash)
                            Hairline()
                            AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .top, spacing: 12) {
                                ProofRow(label: "Client seed", value: f.clientSeed)
                                AdaptiveSpacer()
                                ProofRow(label: "Next nonce", value: "\(f.nextNonce)")
                            }
                        }
                        .padding(16)
                        .surfaceCard()
                    }

                    NavigationLink {
                        FairnessView()
                    } label: {
                        Text("Verify past pulls")
                    }
                    .buttonStyle(.secondary)
                }
                .padding(20)
            }
            .background(Theme.background)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func step(_ n: Int, _ title: String, _ body: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text("\(n)")
                .font(.ripCaption.weight(.semibold).monospacedDigit())
                .foregroundStyle(Theme.textSecondary)
                .frame(width: 22, height: 22)
                .overlay { Circle().strokeBorder(Theme.hairlineStrong) }
                .alignmentGuide(.firstTextBaseline) { $0[.firstTextBaseline] }
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                Text(body).font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}
