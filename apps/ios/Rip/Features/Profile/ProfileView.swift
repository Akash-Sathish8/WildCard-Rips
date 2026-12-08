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
                            // Identity only matters for withdrawals: shown while they're on.
                            if withdrawalsOn, app.user?.kycStatus == .verified {
                                Text("Identity verified").font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                            }
                        }
                    }
                    .listRowBackground(Theme.surface)
                    if withdrawalsOn, let status = app.user?.kycStatus, status != .verified {
                        Button { app.route = .wallet(sheet: .verify) } label: {
                            Label {
                                HStack {
                                    Text("Verify your ID")
                                    Spacer()
                                    if status != .none {
                                        Text(status == .pending ? "In review" : "Needs attention").foregroundStyle(Theme.textTertiary)
                                    }
                                    Image(systemName: "chevron.forward")
                                        .font(.body.weight(.semibold))
                                        .imageScale(.small)
                                        .foregroundStyle(Color(uiColor: .tertiaryLabel))
                                        .padding(.trailing, 2)
                                        .accessibilityHidden(true)
                                }
                            } icon: { Image(systemName: "checkmark.shield") }
                        }
                        .foregroundStyle(Theme.textPrimary)
                        .listRowBackground(Theme.surface)
                    }
                }

                Section {
                    NavigationLink(value: ProfileRoute.username) {
                        LabeledContent {
                            Text(app.user?.username.map { "@\($0)" } ?? "Choose").lineLimit(1)
                        } label: {
                            Label("Username", systemImage: "at").labelStyle(.fixedIcon)
                        }
                    }
                    Toggle(isOn: Binding(get: { app.user?.isCollectionPublic ?? false }, set: { new in Task { await setPublic(new) } })) {
                        Label("Public collection", systemImage: "person.2").labelStyle(.fixedIcon)
                    }
                    .tint(Theme.positive)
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
                        Label("Sound", systemImage: "speaker.wave.2").labelStyle(.fixedIcon)
                    }
                    Toggle(isOn: Binding(get: { !hapticsOff }, set: { on in
                        hapticsOff = !on
                        if on { Haptics.shared.select() }
                    })) {
                        Label("Haptics", systemImage: "iphone.radiowaves.left.and.right").labelStyle(.fixedIcon)
                    }
                }
                .tint(Theme.positive)
                .listRowBackground(Theme.surface)

                Section {
                    Button { showHowItWorks = true } label: {
                        DisclosureLabel("How it works", systemImage: "sparkles.rectangle.stack")
                    }
                    .foregroundStyle(Theme.textPrimary)
                    NavigationLink(value: ProfileRoute.fairness) {
                        Label("Provable Odds", systemImage: "checkmark.shield").labelStyle(.fixedIcon)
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
                        Label("Shipments", systemImage: "shippingbox").labelStyle(.fixedIcon)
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
            // Every row's icon in one column, so the titles line up (Haptics is wider than Sound).
            .labelStyle(.fixedIcon)
            .deleteAccountConfirmation(isPresented: $confirmingDelete)
            .hapticFeedback(.warning, trigger: confirmingDelete) { _, now in now }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .brandScreen()
            .brandNavigationTitle("Profile")
            .navigationDestination(for: ProfileRoute.self) { route in
                switch route {
                case .fairness: FairnessView()
                case .username: UsernameEditor()
                case .shipments: ShipmentsView()
                }
            }
            .task {
                // Whether withdrawals are on decides the ID rows; the wallet says.
                if app.withdrawalsEnabled == nil, let w = try? await app.api.wallet() { app.noteWallet(w) }
            }
            .onChange(of: app.route, initial: true) { consumeRoute() }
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
                    .toolbar { SheetDismissItem(role: .task) { editingAddress = false } }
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

    private var withdrawalsOn: Bool { app.withdrawalsEnabled == true }

    /// A link to a profile page (deep link, How it works from elsewhere).
    private func consumeRoute() {
        guard case let .profile(page)? = app.route else { return }
        app.route = nil
        switch page {
        case .fairness?: path = NavigationPath([ProfileRoute.fairness])
        case .shipments?: path = NavigationPath([ProfileRoute.shipments])
        case .username?: path = NavigationPath([ProfileRoute.username])
        case .address?: editingAddress = true
        case .howItWorks?: showHowItWorks = true
        case nil: path = NavigationPath()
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
    @FocusState private var seedFocused: Bool

    var body: some View {
        List {
            Section {
                if let f = app.fairness {
                    ProofRow(label: "Locked seed (hash)", value: f.serverSeedHash)
                    ProofRow(label: "Next pull number", value: "\(f.nextNonce)")
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Client seed").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                    HStack(spacing: 10) {
                        TextField("Client seed", text: $clientSeed)
                            .font(.ripMono)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.done)
                            .focused($seedFocused)
                            .onSubmit { if clientSeed != app.fairness?.clientSeed, !clientSeed.isEmpty { Task { await saveSeed() } } }
                            .ripInput(focused: seedFocused)
                        Button("Save") { Task { await saveSeed() } }
                            .buttonStyle(.secondaryCompact)
                            .disabled(clientSeed.isEmpty || clientSeed == app.fairness?.clientSeed || working)
                    }
                }
                .padding(.vertical, 6)
                Button { Task { await rotate() } } label: {
                    Label("Reveal seed and start a new one", systemImage: "arrow.triangle.2.circlepath")
                        .foregroundStyle(Theme.positive)
                        .frame(minHeight: 44, alignment: .leading)
                }
                .disabled(working)
                if let error { Text(error).font(.ripFootnote).foregroundStyle(Theme.negative) }
            } header: {
                Text("Your seeds").eyebrow()
            } footer: {
                Text("Reveals the seed behind your past pulls so you can check them, then starts a new one.")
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
                if pulls.isEmpty { Text("No pulls yet").foregroundStyle(Theme.textTertiary) }
                ForEach(pulls) { pull in
                    Button { proof = pull } label: {
                        HStack {
                            Circle().fill(pull.rarity.color).frame(width: 8, height: 8)
                            VStack(alignment: .leading, spacing: 2) {
                                // Two lines: the size is at the end of the name and matters.
                                Text(pull.item.title).font(.ripSubheadline).foregroundStyle(Theme.textPrimary).lineLimit(2)
                                Text("Pull number \(pull.fairness.nonce)").font(.ripFootnote).foregroundStyle(Theme.textTertiary)
                            }
                            // The separator starts under the name (not under the status at the end).
                            .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
                            Spacer()
                            if let seed = pull.fairness.serverSeed {
                                let report = FairnessVerifier.verify(pull.fairness, serverSeed: seed)
                                if report.isValid || report.isFailed {
                                    // One signal: the word in green. A mismatch keeps its icon, as a warning should.
                                    if report.isValid {
                                        Text("Verified").font(.ripCaption).foregroundStyle(Theme.positive)
                                    } else {
                                        Label("Mismatch", systemImage: "xmark.octagon.fill")
                                            .font(.ripCaption)
                                            .foregroundStyle(Theme.negative)
                                    }
                                } else {
                                    Text("Not checked").font(.ripCaption).foregroundStyle(Theme.textTertiary)
                                }
                            } else {
                                Text("Seed active").font(.ripCaption).foregroundStyle(Theme.textTertiary)
                            }
                        }
                    }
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
