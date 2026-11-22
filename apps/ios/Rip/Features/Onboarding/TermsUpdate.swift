import SwiftUI

/// The Terms changed since the user accepted them (`user.termsCurrent` false): asked again before
/// anything else. The server refuses buying packs and adding funds (TERMS_REQUIRED) until they do.
/// Web port: apps/web/src/features/onboarding/TermsUpdate.tsx.
struct TermsUpdateView: View {
    @Environment(AppModel.self) private var app
    @State private var working = false
    @State private var error: String?

    var body: some View {
        VStack(spacing: 16) {
            Spacer()
            Image("BrandCard")
                .resizable()
                .scaledToFit()
                .frame(height: 72)
                .shadow(color: Brand.accent.opacity(0.32), radius: 14)
                .accessibilityHidden(true)
            Text("We updated our Terms")
                .font(.title2.bold())
                .multilineTextAlignment(.center)
            Text("Read the new [Terms of Service](https://ripwildcard.com/terms) and accept them to keep playing.")
                .font(.body)
                .foregroundStyle(Theme.textSecondary)
                .tint(Theme.textPrimary)
                .multilineTextAlignment(.center)
            if let error {
                Text(error)
                    .font(.footnote)
                    .foregroundStyle(Theme.negative)
                    .multilineTextAlignment(.center)
            }
            Spacer()
            VStack(spacing: 12) {
                Button {
                    Task { await accept() }
                } label: {
                    Text("I'm 18 or older and accept")
                }
                .buttonStyle(.primary(loading: working))
                .disabled(working)
                Button("Sign out") { Task { await app.signOut() } }
                    .buttonStyle(.secondary)
            }
        }
        .padding(.horizontal, 24)
        .padding(.bottom, 16)
        .frame(maxWidth: 440)
    }

    private func accept() async {
        error = nil
        working = true
        defer { working = false }
        do {
            let user = try await app.api.acceptTerms()
            Haptics.shared.success()
            app.update(user: user)
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
    }
}
