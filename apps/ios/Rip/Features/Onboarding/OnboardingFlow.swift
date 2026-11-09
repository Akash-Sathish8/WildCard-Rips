import SwiftUI

/// First run: account, then about you, address and how it works, then Packs.
///
/// Signed out it's the account screen; signed in it's a system NavigationStack, so
/// pushing, the back button, swipe-back and the title bar are all the platform's own.
/// Resuming starts the stack at the first missing step with earlier steps behind it.
struct OnboardingFlow: View {
    @Environment(AppModel.self) private var app
    @State private var path: [OnboardingStep] = []
    @State private var confirmingDelete = false

    var body: some View {
        ZStack {
            if app.phase == .signedOut {
                AccountStep()
                    .transition(.opacity)
            } else {
                NavigationStack(path: $path) {
                    AboutYouStep { user in
                        app.update(user: user)
                        path = [.address]
                    }
                    .onboardingChrome(.about, onSignOut: signOut, onDelete: deleteAccount)
                    .navigationDestination(for: OnboardingStep.self) { step in
                        switch step {
                        case .address:
                            AddressStep { user in
                                app.update(user: user)
                                path = [.address, .howItWorks]
                            }
                            .onboardingChrome(.address, onSignOut: signOut, onDelete: deleteAccount)
                        case .howItWorks:
                            HowItWorksView(presentation: .onboarding) { await finish() }
                                .onboardingChrome(.howItWorks, onSignOut: signOut, onDelete: deleteAccount)
                        case .account, .about:
                            EmptyView()
                        }
                    }
                }
                .transition(.opacity)
            }
        }
        .animation(Motion.fade, value: app.phase == .signedOut)
        .deleteAccountConfirmation(isPresented: $confirmingDelete)
        .onAppear(perform: resume)
        .onChange(of: app.phase) { _, phase in
            if phase == .onboarding { resume() } else if phase == .signedOut { path = [] }
        }
    }

    /// Steps already done stay behind the current one, so Back can still reach them.
    private func resume() {
        path = switch OnboardingStep.first(for: app.user) {
        case .address: [.address]
        case .howItWorks: [.address, .howItWorks]
        case .account, .about: []
        }
    }

    private func signOut() {
        Task { await app.signOut() }
    }

    private func deleteAccount() {
        confirmingDelete = true
    }

    private func finish() async {
        do {
            let user = try await app.api.completeOnboarding()
            Haptics.shared.success()
            app.finishOnboarding(user)
        } catch {
            Haptics.shared.error()
            // Profile or address is missing on the server: send them back to fill it in.
            await app.refresh()
            resume()
        }
    }
}

private extension View {
    /// System toolbar for a step: a progress bar in the middle, Sign out in the menu.
    func onboardingChrome(_ step: OnboardingStep, onSignOut: @escaping () -> Void, onDelete: @escaping () -> Void) -> some View {
        toolbar {
            ToolbarItem(placement: .principal) {
                ProgressView(value: Double((step.progressIndex ?? 0) + 1), total: Double(OnboardingStep.progressCount))
                    .tint(Theme.textPrimary)
                    .frame(width: 120)
                    .accessibilityLabel("Step \((step.progressIndex ?? 0) + 1) of \(OnboardingStep.progressCount)")
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right", action: onSignOut)
                    Button("Delete account", systemImage: "trash", role: .destructive, action: onDelete)
                } label: {
                    Label("More", systemImage: "ellipsis")
                }
            }
        }
    }
}

/// The app's surfaces on a system Form, the same way Profile styles its List,
/// so light and dark match the rest of the app.
extension View {
    func themedForm() -> some View {
        scrollContentBackground(.hidden)
            .background(Theme.background)
            .scrollDismissesKeyboard(.interactively)
    }

    /// The step's main button, pinned above the keyboard on the app background.
    func onboardingFooter<Footer: View>(@ViewBuilder _ footer: () -> Footer) -> some View {
        safeAreaInset(edge: .bottom, spacing: 0) {
            footer()
                .padding(.horizontal, 20)
                .padding(.top, 10)
                .padding(.bottom, 8)
                .background(Theme.background)
        }
    }
}
