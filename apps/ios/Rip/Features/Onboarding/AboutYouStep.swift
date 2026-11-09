import SwiftUI

/// Step 2: legal name and birthday, on a system Form. Self-reported here; verified
/// against an ID before the first withdrawal or shipment, which the footer says up front.
struct AboutYouStep: View {
    @Environment(AppModel.self) private var app
    var onSaved: (User) -> Void

    @State private var first = ""
    @State private var last = ""
    /// Nil until the user adds it (or a saved one is prefilled), so nobody keeps a default by accident.
    @State private var birthday: Date?
    @State private var working = false
    @State private var error: String?
    @FocusState private var focus: Field?

    enum Field: Hashable { case first, last }

    var body: some View {
        Form {
            Section {
                LabeledContent("First name") {
                    TextField("Required", text: $first)
                    .multilineTextAlignment(.trailing)
                    .textContentType(.givenName)
                    .textInputAutocapitalization(.words)
                    .autocorrectionDisabled()
                    .submitLabel(.next)
                    .focused($focus, equals: .first)
                    .onSubmit { focus = .last }
                }
                LabeledContent("Last name") {
                    TextField("Required", text: $last)
                    .multilineTextAlignment(.trailing)
                    .textContentType(.familyName)
                    .textInputAutocapitalization(.words)
                    .autocorrectionDisabled()
                    .submitLabel(.done)
                    .focused($focus, equals: .last)
                }
            } header: {
                Text("Legal name")
            } footer: {
                Text("Must match ID, verified before withdrawal.")
            }
            .listRowBackground(Theme.surface)

            Section {
                if let date = Binding($birthday) {
                    // The system wheel; its range stops at 18 years ago, so a minor can't be picked.
                    DatePicker("Birthday", selection: date, in: Birthday.range(), displayedComponents: .date)
                        .datePickerStyle(.wheel)
                        .labelsHidden()
                        .frame(maxWidth: .infinity)
                } else {
                    Button("Add birthday", systemImage: "calendar") {
                        focus = nil
                        withAnimation(Motion.standard) { birthday = Birthday.suggested() }
                    }
                }
            } header: {
                Text("Birthday")
            } footer: {
                Text("You must be 18 or older.")
            }
            .listRowBackground(Theme.surface)

            if let error {
                Section {
                    Label(error, systemImage: "exclamationmark.circle.fill")
                        .foregroundStyle(Theme.negative)
                }
                .listRowBackground(Theme.surface)
            }
        }
        .themedForm()
        .navigationTitle("About you")
        .onboardingFooter {
            Button("Continue") { Task { await save() } }
                .buttonStyle(.primary(loading: working))
                .disabled(!canContinue || working)
        }
        .onAppear(perform: prefill)
        .task {
            // Focus once the screen is in; set during the push, it's dropped.
            try? await Task.sleep(for: .milliseconds(250))
            focus = first.isEmpty ? .first : last.isEmpty ? .last : nil
        }
    }

    private var canContinue: Bool {
        birthday != nil && !first.trimmed.isEmpty && !last.trimmed.isEmpty
    }

    /// Resume with what's saved, else the name Apple or Google shared at sign-up.
    private func prefill() {
        guard first.isEmpty, last.isEmpty, birthday == nil, let user = app.user else { return }
        if let name = user.legalName {
            first = name.first
            last = name.last
        } else if let parts = user.displayName?.split(separator: " "), parts.count >= 2 {
            first = parts.dropLast().joined(separator: " ")
            last = String(parts.last!)
        }
        birthday = user.dateOfBirth.flatMap { Birthday.date(fromISO: $0) }
    }

    private func save() async {
        guard let birthday else { return }
        error = nil
        working = true
        defer { working = false }
        do {
            let user = try await app.api.updateProfile(ProfileUpdate(legalFirstName: first.trimmed, legalLastName: last.trimmed, dateOfBirth: Birthday.iso(birthday)))
            Haptics.shared.success()
            onSaved(user)
        } catch {
            Haptics.shared.error()
            withAnimation(Motion.snappy) { self.error = error.localizedDescription }
        }
    }
}

extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
