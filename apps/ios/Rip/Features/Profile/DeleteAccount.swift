import SwiftUI

/// What deleting the account gives up, in words. The user reads this before confirming.
enum DeleteAccountCopy {
    static func message(balance: Cents, bottles: Int, noun: Noun = Noun(one: "bottle", many: "bottles")) -> String {
        var losses: [String] = []
        if balance > .zero { losses.append("your \(balance.formatted) balance") }
        if bottles > 0 { losses.append("\(noun.count(bottles)) in your collection") }
        let tail = "This can't be undone."
        guard !losses.isEmpty else { return "Your account and everything in it will be gone for good. \(tail)" }
        return "You'll give up \(losses.joined(separator: " and ")). Your account will be gone for good. \(tail)"
    }
}

private struct DeleteAccountConfirmation: ViewModifier {
    @Environment(AppModel.self) private var app
    @Binding var isPresented: Bool
    /// Bottles still in the collection, counted when the dialog opens.
    @State private var bottles = 0
    @State private var deleting = false
    @State private var error: String?
    /// The server wants a fresh sign-in before deleting (the session is older than 10 minutes).
    @State private var needsSignIn = false

    func body(content: Content) -> some View {
        content
            .confirmationDialog("Delete your account?", isPresented: $isPresented, titleVisibility: .visible) {
                Button("Delete account", role: .destructive) { Task { await delete() } }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text(DeleteAccountCopy.message(balance: app.balance, bottles: bottles, noun: app.noun))
            }
            .alert("Couldn't delete your account", isPresented: .constant(error != nil)) {
                if needsSignIn {
                    Button("Sign in again") {
                        error = nil
                        needsSignIn = false
                        Task { await app.signOut() }
                    }
                    Button("Cancel", role: .cancel) { error = nil; needsSignIn = false }
                } else {
                    Button("OK") { error = nil }
                }
            } message: {
                Text(error ?? "")
            }
            .task(id: isPresented) {
                guard isPresented else { return }
                bottles = (try? await app.api.vault())?.items.count ?? 0
            }
            .disabled(deleting)
    }

    private func delete() async {
        deleting = true
        defer { deleting = false }
        do {
            try await app.deleteAccount()
            Haptics.shared.success()
        } catch {
            Haptics.shared.error()
            needsSignIn = (error as? APIError)?.code == "REAUTH_REQUIRED"
            self.error = error.localizedDescription
        }
    }
}

extension View {
    /// The system confirmation for deleting the account, saying exactly what is given up.
    func deleteAccountConfirmation(isPresented: Binding<Bool>) -> some View {
        modifier(DeleteAccountConfirmation(isPresented: isPresented))
    }
}
