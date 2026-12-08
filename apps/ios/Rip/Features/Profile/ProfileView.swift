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
