import SwiftUI

/// What "provably fair" means, in three steps, with this pull's commitment underneath.
/// Opened from the (i) on a pack page; the full seed history lives in FairnessView.
struct FairnessInfoSheet: View {
    /// The caller's copy (the pack page's); the session's own wins, and is refreshed on open.
    private let given: FairnessState?
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss

    init(fairness: FairnessState?) { given = fairness }

    private var fairness: FairnessState? { app.fairness ?? given }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    // The title is the sheet's own (the one sheet header); this is the one-line why.
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: "checkmark.shield")
                            .font(.title3.weight(.medium))
                            .foregroundStyle(Theme.positive)
                            .accessibilityHidden(true)
                        Text("Odds and seed are locked before you pay. Check it yourself.")
                            .font(.ripBody)
                            .foregroundStyle(Theme.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }

                    VStack(alignment: .leading, spacing: 16) {
                        step(1, "Locked before you pay", "The odds and a secret seed are fixed before you pay. You see the seed's hash first.")
                        step(2, "Your seed counts too", "Your seed is mixed in. Each pull keeps the odds it used.")
                        step(3, "Check it any time", "Reveal the old seed and re-check past pulls.")
                    }

                    if let f = fairness {
                        VStack(alignment: .leading, spacing: 12) {
                            ProofRow(label: "Your next pull is committed to", value: f.serverSeedHash)
                            Hairline()
                            AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .top, spacing: 12) {
                                ProofRow(label: "Client seed", value: f.clientSeed)
                                AdaptiveSpacer()
                                ProofRow(label: "Next pull number", value: "\(f.nextNonce)")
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
                .padding(.horizontal, Theme.margin)
                .padding(.vertical, 12)
            }
            .background(Theme.background)
            .sheetChrome("Provable Odds", role: .info) { dismiss() }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        // The next pull number moves with every rip, and a rotate elsewhere changes the commitment.
        .task { if app.user != nil { await app.refresh() } }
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
