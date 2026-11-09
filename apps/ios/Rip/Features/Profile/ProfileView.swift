import SwiftUI

struct ProfileView: View {
    @Environment(AppModel.self) private var app
    @State private var path = NavigationPath()
    @State private var showHowItWorks = Demo.screen == "how-it-works"
    @State private var editingAddress = false
    @State private var confirmingDelete = false

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    HStack(spacing: 14) {
                        Text(String(app.user?.email.prefix(1).uppercased() ?? "?"))
                            .font(.ripHeadline)
                            .foregroundStyle(Theme.textPrimary)
                            .frame(width: 44, height: 44)
                            .background(Theme.surfaceRaised, in: .circle)
                            .overlay { Circle().strokeBorder(Theme.hairline) }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(displayName).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                            if app.user?.legalName != nil {
                                Text(app.user?.email ?? "").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                            }
                            Text(kycLabel).font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                        }
                    }
                    .listRowBackground(Theme.surface)
                }

                Section {
                    Button { showHowItWorks = true } label: {
                        Label("How WildCard works", systemImage: "sparkles.rectangle.stack")
                    }
                    .foregroundStyle(Theme.textPrimary)
                    NavigationLink(value: "fairness") {
                        Label("Provably fair", systemImage: "checkmark.shield")
                    }
                    Button { editingAddress = true } label: {
                        Label {
                            HStack {
                                Text("Home address")
                                Spacer()
                                Text(addressSummary).foregroundStyle(Theme.textTertiary).lineLimit(1)
                            }
                        } icon: { Image(systemName: "house") }
                    }
                    .foregroundStyle(Theme.textPrimary)
                    Label {
                        HStack { Text("Spending limits"); Spacer(); Text("Soon").foregroundStyle(Theme.textTertiary) }
                    } icon: { Image(systemName: "gauge.with.dots.needle.33percent") }
                }
                .listRowBackground(Theme.surface)

                Section {
                    Link(destination: Links.support) { Label("Help", systemImage: "questionmark.circle") }
                    Link(destination: Links.privacy) { Label("Privacy Policy", systemImage: "hand.raised") }
                    Link(destination: Links.terms) { Label("Terms", systemImage: "doc.text") }
                }
                .foregroundStyle(Theme.textPrimary)
                .listRowBackground(Theme.surface)

                Section {
                    Button("Sign out") { Task { await app.signOut() } }
                        .foregroundStyle(Theme.textPrimary)
                    Button("Delete account", role: .destructive) { confirmingDelete = true }
                }
                .listRowBackground(Theme.surface)
            }
            .deleteAccountConfirmation(isPresented: $confirmingDelete)
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Profile")
            .navigationDestination(for: String.self) { _ in FairnessView() }
            .onAppear {
                if Demo.screen == "fairness", path.isEmpty { path.append("fairness") }
            }
            .sheet(isPresented: $showHowItWorks) {
                NavigationStack {
                    HowItWorksView(presentation: .sheet) { showHowItWorks = false }
                }
            }
            .sheet(isPresented: $editingAddress) {
                NavigationStack {
                    AddressStep(saveTitle: "Save") { user in
                        app.update(user: user)
                        editingAddress = false
                    }
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { editingAddress = false } } }
                }
            }
        }
    }

    private var displayName: String {
        if let n = app.user?.legalName { return "\(n.first) \(n.last)" }
        return app.user?.email ?? ""
    }

    private var addressSummary: String {
        guard let a = app.user?.address else { return "Add" }
        return "\(a.city), \(a.region)"
    }

    private var kycLabel: String {
        switch app.user?.kycStatus {
        case .verified: "Identity verified"
        case .pending: "Verification in review"
        case .rejected: "Verification needs attention"
        default: "Identity not verified yet"
        }
    }
}

struct FairnessView: View {
    @Environment(AppModel.self) private var app
    @State private var clientSeed = ""
    @State private var revealed: RevealedSeed?
    @State private var pulls: [PullView] = []
    @State private var working = false
    @State private var error: String?
    @State private var proof: PullView?

    var body: some View {
        List {
            Section {
                if let f = app.fairness {
                    ProofRow(label: "Active server seed hash", value: f.serverSeedHash)
                    ProofRow(label: "Next nonce", value: "\(f.nextNonce)")
                }
                HStack {
                    TextField("Client seed", text: $clientSeed)
                        .font(.ripMono)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button("Save") { Task { await saveSeed() } }
                        .disabled(clientSeed.isEmpty || clientSeed == app.fairness?.clientSeed || working)
                }
                Button("Rotate and reveal server seed") { Task { await rotate() } }
                    .disabled(working)
                if let error { Text(error).font(.ripFootnote).foregroundStyle(Theme.negative) }
            } header: {
                Text("Your seeds")
            } footer: {
                Text("Rotating reveals your current seed so you can check past pulls, then starts a new one.")
            }
            .listRowBackground(Theme.surface)

            if let revealed {
                Section("Just revealed") {
                    ProofRow(label: "Server seed", value: revealed.serverSeed)
                    VerifyRow(ok: FairnessVerifier.sha256Hex(revealed.serverSeed) == revealed.serverSeedHash,
                              text: "sha256 matches the hash you were shown (\(revealed.noncesUsed) pulls)")
                }
                .listRowBackground(Theme.surface)
            }

            Section("Recent pulls") {
                if pulls.isEmpty { Text("No pulls yet").foregroundStyle(Theme.textTertiary) }
                ForEach(pulls) { pull in
                    Button { proof = pull } label: {
                        HStack {
                            Circle().fill(pull.rarity.color).frame(width: 8, height: 8)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(pull.item.title).font(.ripSubheadline).foregroundStyle(Theme.textPrimary).lineLimit(1)
                                Text("Nonce \(pull.fairness.nonce)").font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                            }
                            Spacer()
                            if let seed = pull.fairness.serverSeed {
                                let ok = FairnessVerifier.verify(pull.fairness, serverSeed: seed).isValid
                                Label(ok ? "Verified" : "Mismatch", systemImage: ok ? "checkmark.circle.fill" : "xmark.octagon.fill")
                                    .font(.ripCaption)
                                    .foregroundStyle(ok ? Theme.positive : Theme.negative)
                            } else {
                                Text("Seed active").font(.ripCaption).foregroundStyle(Theme.textTertiary)
                            }
                        }
                    }
                }
            }
            .listRowBackground(Theme.surface)
        }
        .scrollContentBackground(.hidden)
        .background(Theme.background)
        .navigationTitle("Provably fair")
        .navigationBarTitleDisplayMode(.inline)
        .task {
            clientSeed = app.fairness?.clientSeed ?? ""
            await loadPulls()
            if Demo.sheet == "proof", proof == nil { proof = pulls.first }
        }
        .sheet(item: $proof) { PullFairnessSheet(pull: $0) }
    }

    private func loadPulls() async {
        pulls = (try? await app.api.pulls(limit: 30)) ?? []
    }

    private func saveSeed() async {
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
            await loadPulls()
            Haptics.shared.success()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
