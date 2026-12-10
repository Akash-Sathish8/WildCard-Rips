import SwiftUI

/// Look someone up by their exact username and open their collection, if they shared it.
struct CollectorSearch: View {
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var opened: CollectorRoute?
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 2) {
                        Text("@").foregroundStyle(Theme.textTertiary)
                        TextField("username", text: $query)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.search)
                            .focused($focused)
                            .onSubmit(open)
                    }
                    .ripInput(focused: focused)
                    .animation(Motion.fade, value: query.isEmpty)
                    Text("Only public collections show up.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textTertiary)
                    // Not a blank sheet under the field: what it's for, until they start typing.
                    if query.trimmingCharacters(in: .whitespaces).isEmpty {
                        ContentUnavailableView {
                            Label("Find a collector", systemImage: "magnifyingglass")
                        } description: {
                            Text("Type a username to see their shelves.")
                        }
                        .padding(.top, 24)
                        .transition(.opacity)
                    }
                }
                .padding(.horizontal, Theme.margin)
                .padding(.top, 8)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.background)
            .sheetChrome("Find a collector", role: .task, dismissLabel: "Close") { dismiss() }
            .toolbar {
                BarButtonItem(placement: .topBarTrailing, title: "View", prominent: true, disabled: Username.formatProblem(query) != nil, action: open)
            }
            .navigationDestination(item: $opened) { PublicCollectionView(username: $0.username) }
            .onAppear {
                focused = true
                #if DEBUG
                if let name = Demo.value("DEMO_COLLECTOR"), opened == nil { query = name; open() }
                #endif
            }
        }
    }

    private func open() {
        guard Username.formatProblem(query) == nil else { return }
        opened = CollectorRoute(username: Username.normalize(query))
    }
}

struct CollectorRoute: Hashable, Identifiable {
    let username: String
    var id: String { username }
}

/// Someone's public collection: read-only, with a way to report the account.
struct PublicCollectionView: View {
    @Environment(AppModel.self) private var app
    let username: String

    @State private var collection: PublicCollection?
    @State private var error: String?
    @State private var reporting = false
    @State private var reported = false
    @State private var reportError: String?

    @State private var width: CGFloat = 0
    @State private var packs: [PackSummary] = []

    var body: some View {
        let palette = ShelfPalette.dark
        ScrollView {
            if let collection {
                VStack(alignment: .leading, spacing: 0) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Value").eyebrow()
                        Text(collection.totalValueCents.formatted)
                            .font(.ripValue)
                            .foregroundStyle(Theme.textPrimary)
                        Text(app.noun.count(collection.items.count))
                            .font(.ripFootnote)
                            .foregroundStyle(Theme.textTertiary)
                        if reported {
                            Label("Thanks. We'll take a look.", systemImage: "checkmark.circle.fill")
                                .font(.ripFootnote)
                                .foregroundStyle(Theme.textSecondary)
                                .padding(.top, 8)
                        } else if let reportError {
                            Label(reportError, systemImage: "exclamationmark.circle.fill")
                                .font(.ripFootnote)
                                .foregroundStyle(Theme.negative)
                                .padding(.top, 8)
                        }
                    }
                    .accessibilityElement(children: .combine)
                    .padding(.horizontal, Theme.margin)
                    .padding(.top, 4)

                    // The packs these came from, as the web shows them.
                    let packNames = collection.items.reduce(into: [String]()) { if !$0.contains($1.packName) { $0.append($1.packName) } }
                    if !packNames.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Pulled from").eyebrow()
                            ScrollView(.horizontal) {
                                HStack(spacing: 6) {
                                    ForEach(packNames, id: \.self) { name in
                                        Text(name)
                                            .font(.ripFootnote.weight(.semibold))
                                            .foregroundStyle(tierColor(name))
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 5)
                                            .overlay { Capsule().strokeBorder(tierColor(name).opacity(0.5)) }
                                    }
                                }
                            }
                            .scrollIndicators(.hidden)
                        }
                        .accessibilityElement(children: .combine)
                        .padding(.horizontal, Theme.margin)
                        .padding(.top, 14)
                    }

                    // The same shelves as your own collection, read-only.
                    if width > 0 {
                        CollectionShelves(pulls: collection.items, loaded: true, metrics: ShelfMetrics(width: width),
                                          palette: palette, isOwn: false) { _ in }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
                .padding(.bottom, 24)
            } else if let error {
                ContentUnavailableView(error, systemImage: "person.crop.circle.badge.questionmark")
                    .padding(.top, 60)
            } else {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
            }
        }
        .hardTopScrollEdge()
        .background { ShelfWall(palette: palette).ignoresSafeArea() }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            // A handle in the system face: the display face is caps-only, and @names are lower case.
            ToolbarItem(placement: .principal) {
                Text("@\(username)").font(.ripHeadline).foregroundStyle(Theme.textPrimary).lineLimit(1)
            }
            // Reporting needs an account; a visitor from a shared link just looks.
            if collection != nil, app.phase == .signedIn, username != app.user?.username {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button("Report", systemImage: "flag") { reporting = true }
                    } label: {
                        Label("More", systemImage: "ellipsis")
                    }
                }
            }
        }
        .confirmationDialog("Report @\(username)?", isPresented: $reporting, titleVisibility: .visible) {
            ForEach(ReportReason.allCases) { reason in
                Button(reason.label) { Task { await report(reason) } }
            }
        }
        .task { await load() }
    }

    /// A pack's tier colour, from the shelf (loaded by the Packs tab); the secondary text colour if it isn't known.
    private func tierColor(_ packName: String) -> Color {
        guard let tier = packs.first(where: { $0.name == packName })?.tier else { return Theme.textSecondary }
        return PackTheme.forTier(tier, palette: nil).glowLight
    }

    private func load() async {
        if packs.isEmpty { packs = (try? await app.api.packs()) ?? [] }
        do {
            collection = try await app.api.publicCollection(username: username)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func report(_ reason: ReportReason) async {
        do {
            try await app.api.report(username: username, reason: reason)
            Haptics.shared.success()
            withAnimation(Motion.standard) { reported = true }
        } catch {
            Haptics.shared.error()
            reportError = error.localizedDescription
        }
    }
}
