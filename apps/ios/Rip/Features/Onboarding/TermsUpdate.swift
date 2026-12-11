import SwiftUI

/// The Terms changed since the user accepted them (`user.termsCurrent` false): asked again before
/// anything else. The server refuses buying packs and adding funds (TERMS_REQUIRED) until they do.
/// Web port: apps/web/src/features/onboarding/TermsUpdate.tsx.
struct TermsUpdateView: View {
    @Environment(AppModel.self) private var app
    @State private var working = false
    @State private var error: String?

    var body: some View {
        // Scrolls when the text is large; the actions stay pinned at the bottom.
        ScrollView {
            VStack(spacing: 16) {
                // The kit's logo as-is: no added glow or shadow.
                Image("BrandCard")
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
                    .frame(height: 96)
                    .accessibilityHidden(true)
                Text("We updated our Terms")
                    .brandDisplay(26, relativeTo: .title2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text("Read the new [Terms of Service](\(Links.terms.absoluteString)) and accept them to keep ripping.")
                    .font(.ripBody)
                    .foregroundStyle(Theme.textSecondary)
                    .tint(Theme.textPrimary)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                if let error {
                    Text(error)
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.negative)
                        .multilineTextAlignment(.center)
                }
            }
            .frame(maxWidth: 440)
            .padding(.horizontal, Theme.margin)
            .padding(.vertical, 32)
            .frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.center)
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom) {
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
            .frame(maxWidth: 440)
            .padding(.horizontal, Theme.margin)
            .padding(.top, 12)
            .padding(.bottom, 16)
            .frame(maxWidth: .infinity)
            .background(Theme.background)
        }
        .background(Theme.background.ignoresSafeArea())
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
