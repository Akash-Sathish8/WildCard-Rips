import SwiftUI

/// Sign-up's screens (AccountStep, EligibilityStep) are shown by AccountGate, over whatever
/// the player was browsing. These are the form helpers they share.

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
                .padding(.horizontal, Theme.margin)
                .padding(.top, 10)
                .padding(.bottom, 8)
                .background(Theme.background)
        }
    }
}
