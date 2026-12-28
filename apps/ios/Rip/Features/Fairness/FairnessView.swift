import SwiftUI

/// Profile > Provable Odds: the active commitment, the client seed, rotate-and-reveal, and recent
/// pulls checked on the device. Same states and words as the web's FairnessView.
struct FairnessView: View {
    @Environment(AppModel.self) private var app
    @State private var clientSeed = ""
    @State private var revealed: RevealedSeed?
    /// nil while loading; `pullsFailed` when the last load failed (never shown as "No pulls yet").
    @State private var pulls: [PullView]?
    @State private var pullsFailed = false
    @State private var working = false
    @State private var error: String?
    @State private var proof: PullView?
    @FocusState private var seedFocused: Bool

    private var seedValid: Bool { FairnessVerifier.isValidClientSeed(clientSeed) }
    private var seedChanged: Bool { clientSeed != app.fairness?.clientSeed }

    var body: some View {
        List {
            Section {
                if let f = app.fairness {
                    ProofRow(label: "Active server seed hash", value: f.serverSeedHash)
                    ProofRow(label: "Next pull number", value: "\(f.nextNonce)")
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Client seed").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                    HStack(spacing: 10) {
                        TextField("Your seed", text: $clientSeed)
                            .font(.ripMono)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.done)
                            .focused($seedFocused)
                            .onSubmit { if seedChanged, !clientSeed.isEmpty { Task { await saveSeed() } } }
                            .onChange(of: clientSeed) { _, new in
                                if new.count > 64 { clientSeed = String(new.prefix(64)) }
                                error = nil
                            }
                            .ripInput(focused: seedFocused, invalid: !clientSeed.isEmpty && !seedValid)
                            .accessibilityLabel("Client seed")
                        Button("Save") { Task { await saveSeed() } }
                            .buttonStyle(.secondaryCompact)
                            .disabled(clientSeed.isEmpty || !seedChanged || working)
                    }
                    if !clientSeed.isEmpty && !seedValid {
                        Text("Use 1 to 64 letters, numbers, - or _.").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                    }
                }
                .padding(.vertical, 6)
                Button { Task { await rotate() } } label: {
                    Label("Reveal seed and start a new one", systemImage: "arrow.triangle.2.circlepath")
                        .foregroundStyle(Theme.positive)
                        .frame(minHeight: 44, alignment: .leading)
                }
                .disabled(working)
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative)
                        .onAppear { AccessibilityNotification.Announcement(error).post() }
                }
            } header: {
                Text("Your seeds").eyebrow()
            } footer: {
                Text("Your client seed starts as one our server picked. Save your own to replace it. Starting a new seed reveals the old one so you can re-run your past draws.")
            }
            .listRowBackground(Theme.surface)

            if let revealed {
                Section {
                    ProofRow(label: "Server seed", value: revealed.serverSeed)
                    VerifyRow(ok: FairnessVerifier.sha256Hex(revealed.serverSeed) == revealed.serverSeedHash,
                              text: "sha256 matches the hash you were shown (\(revealed.noncesUsed) pulls)")
                } header: {
                    Text("Just revealed").eyebrow()
                }
                .listRowBackground(Theme.surface)
            }

            Section {
                if let pulls {
                    if pulls.isEmpty { Text("No pulls yet").foregroundStyle(Theme.textTertiary) }
                    ForEach(pulls) { pull in
                        Button { proof = pull } label: { PullProofRow(pull: pull) }
                            .foregroundStyle(Theme.textPrimary)
                    }
                } else if pullsFailed {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Couldn't load your pulls.").foregroundStyle(Theme.textSecondary)
                        Button("Try again") { Task { await loadPulls() } }.buttonStyle(.secondaryCompact).fixedSize()
                    }
                    .padding(.vertical, 4)
                } else {
                    HStack { Spacer(); ProgressView().accessibilityLabel("Loading"); Spacer() }
                }
            } header: {
                Text("Recent pulls").eyebrow()
            }
            .listRowBackground(Theme.surface)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .brandScreen()
        // A pushed page: no tab bar under it.
        .toolbar(.hidden, for: .tabBar)
        .brandNavigationTitle("Provable Odds")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await app.refresh(); await loadPulls() }
        .task {
            if clientSeed.isEmpty { clientSeed = app.fairness?.clientSeed ?? "" }
            // The seed and next pull number as they are now: rips since launch, or a rotate on
            // another device, have moved them on.
            async let me: Void = app.refresh()
            await loadPulls()
            await me
            if clientSeed.isEmpty { clientSeed = app.fairness?.clientSeed ?? "" }
            if Demo.sheet == "proof", proof == nil { proof = pulls?.first }
        }
        .sheet(item: $proof) { PullFairnessSheet(pull: $0) }
    }

    private func loadPulls() async {
        pullsFailed = false
        do {
            pulls = try await app.api.pulls(limit: 30)
        } catch {
            if pulls == nil { pullsFailed = true }
        }
    }

    private func saveSeed() async {
        guard seedValid else {
            error = "Use 1 to 64 letters, numbers, - or _."
            return
        }
        working = true
        defer { working = false }
        do {
            app.apply(fairness: try await app.api.setClientSeed(clientSeed))
            error = nil
            Haptics.shared.success()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func rotate() async {
        working = true
        defer { working = false }
        do {
            let res = try await app.api.rotateSeed()
            withAnimation(Motion.standard) { revealed = res.revealed }
            app.apply(fairness: res.next)
            // The Collection's pulls now have a revealed seed: let it reload them.
            app.holdingsChanged()
            clientSeed = res.next.clientSeed
            error = nil
            await loadPulls()
            Haptics.shared.success()
        } catch {
            self.error = error.localizedDescription
            // Rotated or changed elsewhere at the same moment (409): show the seed as it is now.
            if case let .server(status, _, _)? = error as? APIError, status == 409 {
                await app.refresh()
                await loadPulls()
            }
        }
    }
}

/// One pull in the Provable Odds list: rarity dot, name, pull number, and whether it checks out.
private struct PullProofRow: View {
    let pull: PullView

    var body: some View {
        HStack {
            Circle().fill(pull.rarity.color).frame(width: 8, height: 8)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                // Two lines: the size is at the end of the name and matters.
                Text(pull.item.title).font(.ripSubheadline).foregroundStyle(Theme.textPrimary).lineLimit(2)
                Text("Pull number \(pull.fairness.nonce)").font(.ripFootnote).foregroundStyle(Theme.textTertiary)
            }
            // The separator starts under the name (not under the status at the end).
            .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
            Spacer()
            status
            Image(systemName: "chevron.forward")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(Color(uiColor: .tertiaryLabel))
                .accessibilityHidden(true)
        }
        .frame(minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var status: some View {
        if let seed = pull.fairness.serverSeed {
            let report = FairnessVerifier.verify(pull.fairness, serverSeed: seed)
            if report.isValid {
                // One signal: the word in green. A mismatch keeps its icon, as a warning should.
                Text("Verified").font(.ripCaption).foregroundStyle(Theme.positive)
            } else if report.isFailed {
                Label("Mismatch", systemImage: "xmark.octagon.fill").font(.ripCaption).foregroundStyle(Theme.negative)
            } else {
                Text("Not checked").font(.ripCaption).foregroundStyle(Theme.textTertiary)
            }
        } else {
            Text("Seed active").font(.ripCaption).foregroundStyle(Theme.textTertiary)
        }
    }
}
