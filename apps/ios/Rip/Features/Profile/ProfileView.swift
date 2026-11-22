import SwiftUI

struct ProfileView: View {
    @Environment(AppModel.self) private var app
    @State private var path = NavigationPath()
    @State private var showHowItWorks = Demo.screen == "how-it-works"
    @State private var editingAddress = false
    @State private var confirmingDelete = false
    @State private var savingVisibility = false
    @State private var visibilityError: String?
    @AppStorage(Sounds.offKey) private var soundOff = false
    @AppStorage(Haptics.offKey) private var hapticsOff = false

    var body: some View {
        NavigationStack(path: $path) {
            List {
                Section {
                    HStack(spacing: 14) {
                        // The initial of the name shown beside it (not of the email under it).
                        Text(displayName.drop(while: { $0 == "@" }).first.map { String($0).uppercased() } ?? "?")
                            .font(.ripHeadline)
                            .foregroundStyle(Theme.textPrimary)
                            .frame(width: 44, height: 44)
                            .background(Theme.surfaceRaised, in: .circle)
                            .overlay { Circle().strokeBorder(Theme.hairline) }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(displayName).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.textPrimary)
                            if displayName != app.user?.email {
                                Text(app.user?.email ?? "").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                            }
                            Text(kycLabel).font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                        }
                    }
                    .listRowBackground(Theme.surface)
                }

                Section {
                    NavigationLink(value: ProfileRoute.username) {
                        LabeledContent {
                            Text(app.user?.username.map { "@\($0)" } ?? "Choose").lineLimit(1)
                        } label: {
                            Label("Username", systemImage: "at")
                        }
                    }
                    Toggle(isOn: Binding(get: { app.user?.isCollectionPublic ?? false }, set: { new in Task { await setPublic(new) } })) {
                        Label("Public collection", systemImage: "person.2")
                    }
                    .disabled(app.user?.username == nil || savingVisibility)
                } footer: {
                    if let visibilityError {
                        Text(visibilityError).foregroundStyle(Theme.negative)
                    } else if app.user?.username == nil {
                        Text("Choose a username to share your collection.")
                    } else {
                        Text(app.user?.isCollectionPublic == true ? "Anyone on Wildcard can see your \(app.noun.many) at @\(app.user?.username ?? "")." : "Only you can see your \(app.noun.many).")
                    }
                }
                .listRowBackground(Theme.surface)

                Section {
                    Toggle(isOn: Binding(get: { !soundOff }, set: { Sounds.shared.isOn = $0; soundOff = !$0 })) {
                        Label("Sound", systemImage: "speaker.wave.2")
                    }
                    Toggle(isOn: Binding(get: { !hapticsOff }, set: { on in
                        hapticsOff = !on
                        if on { Haptics.shared.select() }
                    })) {
                        Label("Haptics", systemImage: "iphone.radiowaves.left.and.right")
                    }
                }
                .tint(Theme.positive)
                .listRowBackground(Theme.surface)

                Section {
                    Button { showHowItWorks = true } label: {
                        DisclosureLabel("How Wildcard works", systemImage: "sparkles.rectangle.stack")
                    }
                    .foregroundStyle(Theme.textPrimary)
                    NavigationLink(value: ProfileRoute.fairness) {
                        Label("Provable Odds", systemImage: "checkmark.shield")
                    }
                    Button { editingAddress = true } label: {
                        Label {
                            HStack {
                                Text("Shipping address")
                                Spacer()
                                Text(addressSummary).foregroundStyle(Theme.textTertiary).lineLimit(1)
                                Image(systemName: "chevron.forward")
                                    .font(.body.weight(.semibold))
                                    .imageScale(.small)
                                    .foregroundStyle(Color(uiColor: .tertiaryLabel))
                                    .padding(.trailing, 2)
                                    .accessibilityHidden(true)
                            }
                        } icon: { Image(systemName: "mappin.and.ellipse") }
                    }
                    .foregroundStyle(Theme.textPrimary)
                    NavigationLink(value: ProfileRoute.shipments) {
                        Label("Shipments", systemImage: "shippingbox")
                    }
                }
                .listRowBackground(Theme.surface)

                Section {
                    Link(destination: Links.support) { DisclosureLabel("Help", systemImage: "questionmark.circle") }
                    Link(destination: Links.privacy) { DisclosureLabel("Privacy Policy", systemImage: "hand.raised") }
                    Link(destination: Links.terms) { DisclosureLabel("Terms", systemImage: "doc.text") }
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
            .hapticFeedback(.warning, trigger: confirmingDelete) { _, now in now }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .brandNavigationTitle("Profile")
            .navigationDestination(for: ProfileRoute.self) { route in
                switch route {
                case .fairness: FairnessView()
                case .username: UsernameEditor()
                case .shipments: ShipmentsView()
                }
            }
            .onAppear {
                if Demo.screen == "fairness", path.isEmpty { path.append(ProfileRoute.fairness) }
                if Demo.screen == "username", path.isEmpty { path.append(ProfileRoute.username) }
                if Demo.screen == "shipments", path.isEmpty { path.append(ProfileRoute.shipments) }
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

    private enum ProfileRoute: Hashable { case fairness, username, shipments }

    private var displayName: String {
        if let u = app.user?.username { return "@\(u)" }
        if let n = app.user?.legalName { return "\(n.first) \(n.last)" }
        return app.user?.displayName ?? app.user?.email ?? ""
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

    private func setPublic(_ isPublic: Bool) async {
        savingVisibility = true
        visibilityError = nil
        defer { savingVisibility = false }
        do {
            app.update(user: try await app.api.setCollectionPublic(isPublic))
            Haptics.shared.success()
        } catch {
            Haptics.shared.error()
            visibilityError = error.localizedDescription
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
                        .submitLabel(.done)
                        .onSubmit { if clientSeed != app.fairness?.clientSeed, !clientSeed.isEmpty { Task { await saveSeed() } } }
                        .frame(minHeight: 44)
                        // The row's separator starts under the field, not under Save.
                        .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
                    Button("Save") { Task { await saveSeed() } }
                        .buttonStyle(.textAction)
                        .frame(minWidth: 44)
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
                                // Two lines: the size is at the end of the name and matters.
                                Text(pull.item.title).font(.ripSubheadline).foregroundStyle(Theme.textPrimary).lineLimit(2)
                                Text("Nonce \(pull.fairness.nonce)").font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                            }
                            // The separator starts under the name (not under the status at the end).
                            .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
                            Spacer()
                            if let seed = pull.fairness.serverSeed {
                                let report = FairnessVerifier.verify(pull.fairness, serverSeed: seed)
                                if report.isValid || report.isFailed {
                                    let ok = report.isValid
                                    Label(ok ? "Verified" : "Mismatch", systemImage: ok ? "checkmark.circle.fill" : "xmark.octagon.fill")
                                        .font(.ripCaption)
                                        .foregroundStyle(ok ? Theme.positive : Theme.negative)
                                } else {
                                    Text("Not checked").font(.ripCaption).foregroundStyle(Theme.textTertiary)
                                }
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
        .brandNavigationTitle("Provable Odds")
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

/// A row label with the list's disclosure arrow. Buttons and links in a List don't get one
/// (only NavigationLink does), so rows that open something draw the same arrow themselves.
struct DisclosureLabel: View {
    let title: String
    let systemImage: String

    init(_ title: String, systemImage: String) {
        self.title = title
        self.systemImage = systemImage
    }

    var body: some View {
        Label {
            HStack {
                Text(title)
                Spacer(minLength: 8)
                Image(systemName: "chevron.forward")
                    .font(.body.weight(.semibold))
                    .imageScale(.small)
                    .foregroundStyle(Color(uiColor: .tertiaryLabel))
                    .padding(.trailing, 2)
                    .accessibilityHidden(true)
            }
        } icon: {
            Image(systemName: systemImage)
        }
    }
}
