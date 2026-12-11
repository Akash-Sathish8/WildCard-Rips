import SwiftUI

/// Step 2, the only form in sign-up: the state you live in (availability varies by state)
/// and one switch for 18+ and the Terms. Name, birthday and street address wait until
/// they're needed (ID check at the first withdrawal, address at the first shipment).
struct EligibilityStep: View {
    @Environment(AppModel.self) private var app
    var onSaved: (User) -> Void

    @State private var region = ""
    @State private var accepted = false
    @State private var regionError: String?
    @State private var error: String?
    @State private var working = false

    var body: some View {
        Form {
            Section {
                Picker("State", selection: $region) {
                    Text("Choose").tag("")
                    ForEach(USState.all) { Text($0.name).tag($0.code) }
                }
                .onChange(of: region) { regionError = nil }
            } header: {
                Text("Where do you live?").eyebrow()
            } footer: {
                if let regionError {
                    Label(regionError, systemImage: "exclamationmark.circle.fill").foregroundStyle(Theme.negative)
                } else {
                    Text("Availability varies by state.")
                }
            }
            .listRowBackground(Theme.surface)

            Section {
                Toggle("I'm 18 or older and agree to the Terms and Privacy Policy", isOn: $accepted)
                    .toggleStyle(.checkbox)
            } footer: {
                // Markdown links: the system opens them in the browser.
                Text("Read the [Terms](\(Links.terms.absoluteString)) and [Privacy Policy](\(Links.privacy.absoluteString)).")
                    .tint(Theme.textPrimary)
            }
            .listRowBackground(Theme.surface)

            if let error {
                Section {
                    Label(error, systemImage: "exclamationmark.circle.fill").foregroundStyle(Theme.negative)
                }
                .listRowBackground(Theme.surface)
            }
        }
        .themedForm()
        .brandNavigationTitle("Before you rip")
        .animation(Motion.snappy, value: regionError)
        .onboardingFooter {
            Button("Continue") { Task { await save() } }
                .buttonStyle(.primary(loading: working))
                .disabled(region.isEmpty || !accepted || working)
        }
        .onAppear(perform: prefill)
    }

    /// Resume with what's saved: the declared state, else the address's.
    private func prefill() {
        guard region.isEmpty, let user = app.user else { return }
        region = user.homeRegion ?? user.address?.region ?? ""
        accepted = user.termsAcceptedAt != nil
    }

    private func save() async {
        error = nil
        regionError = nil
        working = true
        defer { working = false }
        do {
            let user = try await app.api.saveEligibility(EligibilityUpdate(region: region, acceptTerms: accepted))
            Haptics.shared.success()
            onSaved(user)
        } catch let e as APIError where e.code == "REGION_BLOCKED" {
            Haptics.shared.error()
            regionError = "Not available in \(USState.named(region)) yet."
        } catch {
            Haptics.shared.error()
            withAnimation(Motion.snappy) { self.error = error.localizedDescription }
        }
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
