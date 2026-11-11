import SwiftUI

/// Look someone up by their exact username and open their collection, if they shared it.
struct CollectorSearch: View {
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var opened: CollectorRoute?
    @FocusState private var focused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 2) {
                        Text("@").foregroundStyle(Theme.textTertiary)
                        TextField("username", text: $query)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.search)
                            .focused($focused)
                            .onSubmit(open)
                    }
                } footer: {
                    Text("Only collections their owners made public show up.")
                }
                .listRowBackground(Theme.surface)
            }
            .themedForm()
            .navigationTitle("Find a collector")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Open", action: open).disabled(Username.formatProblem(query) != nil)
                }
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

    var body: some View {
        ScrollView {
            if let collection {
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Value").eyebrow()
                        Text(collection.totalValueCents.formatted)
                            .font(.ripValue)
                            .foregroundStyle(Theme.textPrimary)
                        Text(collection.items.count == 1 ? "1 bottle" : "\(collection.items.count) bottles")
                            .font(.ripFootnote)
                            .foregroundStyle(Theme.textTertiary)
                    }
                    .accessibilityElement(children: .combine)

                    if reported {
                        Label("Thanks. We'll take a look.", systemImage: "checkmark.circle.fill")
                            .font(.ripFootnote)
                            .foregroundStyle(Theme.textSecondary)
                    } else if let reportError {
                        Label(reportError, systemImage: "exclamationmark.circle.fill")
                            .font(.ripFootnote)
                            .foregroundStyle(Theme.negative)
                    }

                    if collection.items.isEmpty {
                        Text("No bottles yet.")
                            .font(.ripSubheadline)
                            .foregroundStyle(Theme.textSecondary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 40)
                    } else {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 12)], spacing: 16) {
                            ForEach(collection.items) { entry in
                                VStack(alignment: .leading, spacing: 6) {
                                    ItemFrontCard(item: entry.item, rarity: entry.rarity)
                                    Text(entry.item.title)
                                        .font(.ripFootnote.weight(.semibold))
                                        .foregroundStyle(Theme.textPrimary)
                                        .lineLimit(2)
                                    Text(entry.packName)
                                        .font(.ripCaption)
                                        .foregroundStyle(Theme.textTertiary)
                                }
                                .accessibilityElement(children: .combine)
                            }
                        }
                    }
                }
                .padding(16)
            } else if let error {
                ContentUnavailableView(error, systemImage: "person.crop.circle.badge.questionmark")
                    .padding(.top, 60)
            } else {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
            }
        }
        .background(Theme.background)
        .navigationTitle("@\(username)")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if collection != nil, username != app.user?.username {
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

    private func load() async {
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
