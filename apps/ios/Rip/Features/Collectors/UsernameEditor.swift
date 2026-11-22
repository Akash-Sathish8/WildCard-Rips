import SwiftUI

/// Pick or change your @username. The format is checked as you type; the server
/// says whether it's taken or not allowed.
struct UsernameEditor: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    var onSaved: (() -> Void)? = nil

    @State private var name = ""
    @State private var error: String?
    @State private var working = false
    @FocusState private var focused: Bool

    var body: some View {
        Form {
            Section {
                HStack(spacing: 2) {
                    Text("@").foregroundStyle(Theme.textTertiary)
                    TextField("username", text: $name)
                        .textContentType(.username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .submitLabel(.done)
                        .focused($focused)
                        .onSubmit { Task { await save() } }
                        .onChange(of: name) { _, new in
                            error = nil
                            let clean = Username.normalize(new)
                            if clean != new && !new.hasPrefix("@") { name = clean }
                        }
                }
            } footer: {
                if let error {
                    Label(error, systemImage: "exclamationmark.circle.fill").foregroundStyle(Theme.negative)
                } else if !name.isEmpty, let problem = Username.formatProblem(name) {
                    Text(problem)
                } else {
                    Text("Letters, numbers, _ and . Others see it if you share your collection.")
                }
            }
            .listRowBackground(Theme.surface)
        }
        .themedForm()
        .brandNavigationTitle("Username")
        .navigationBarTitleDisplayMode(.inline)
        .animation(Motion.snappy, value: error)
        .onboardingFooter {
            Button("Save") { Task { await save() } }
                .buttonStyle(.primary(loading: working))
                .disabled(!canSave || working)
        }
        .onAppear {
            if name.isEmpty { name = app.user?.username ?? "" }
            focused = true
        }
    }

    private var canSave: Bool {
        Username.formatProblem(name) == nil && Username.normalize(name) != app.user?.username
    }

    private func save() async {
        guard canSave, !working else { return }
        working = true
        defer { working = false }
        do {
            let user = try await app.api.setUsername(Username.normalize(name))
            app.update(user: user)
            Haptics.shared.success()
            if let onSaved { onSaved() } else { dismiss() }
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
    }
}
