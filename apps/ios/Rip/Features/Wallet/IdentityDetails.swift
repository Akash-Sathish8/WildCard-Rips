import SwiftUI

/// Sign-up skips the legal name, birthday and home address, so the first deposit (or, for older
/// accounts, the ID check) asks for whatever is missing (IDENTITY_DETAILS_REQUIRED): About you, then
/// the address. The caller carries on once the sheet is gone.
struct IdentityDetailsSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    /// Everything is saved. Called just before the sheet closes.
    let onDone: () -> Void

    /// Decided once, when the sheet opens: saving a step changes `app.user`.
    @State private var asksAbout: Bool
    @State private var asksAddress: Bool
    @State private var path: [Step] = []

    enum Step: Hashable { case address }

    init(user: User?, onDone: @escaping () -> Void) {
        self.onDone = onDone
        let about = user?.legalName == nil || user?.dateOfBirth == nil
        let address = user?.address == nil
        // The server says something is missing even if this copy of the user looks complete: ask for all of it.
        _asksAbout = State(initialValue: about || !address)
        _asksAddress = State(initialValue: address || !about)
    }

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if asksAbout {
                    AboutYouStep { user in
                        app.update(user: user)
                        if asksAddress { path.append(.address) } else { finish() }
                    }
                } else {
                    address
                }
            }
            .navigationDestination(for: Step.self) { _ in address }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            }
        }
    }

    private var address: some View {
        AddressStep(title: "Home address", asksName: false) { user in
            app.update(user: user)
            finish()
        }
    }

    private func finish() {
        onDone()
        dismiss()
    }
}
