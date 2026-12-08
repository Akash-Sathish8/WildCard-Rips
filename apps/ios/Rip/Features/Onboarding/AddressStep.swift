import SwiftUI

/// Shipping address, on a system Form. MapKit suggestions fill the fields below, which stay
/// editable. Asked the first time something ships, and editable from Profile.
struct AddressStep: View {
    @Environment(AppModel.self) private var app
    var title = "Shipping address"
    var saveTitle = "Continue"
    /// Ask who the parcel goes to (needed to ship).
    var asksName = true
    var onSaved: (User) -> Void

    @State private var search = AddressSearch()
    @State private var resolving: AddressSearch.Suggestion.ID?
    @State private var name = ""
    @State private var line1 = ""
    @State private var line2 = ""
    @State private var city = ""
    @State private var region = ""
    @State private var postalCode = ""
    @State private var regionError: String?
    @State private var error: String?
    /// Moving a saved address needs a recent sign-in (REAUTH_REQUIRED), as deleting the account does.
    @State private var reauth: String?
    @State private var working = false
    @FocusState private var focus: Field?

    enum Field: Hashable { case search, name, line1, line2, city, postalCode }

    var body: some View {
        Form {
            Section {
                TextField("Search address", text: $search.query)
                    .textContentType(.fullStreetAddress)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
                    .focused($focus, equals: .search)
                    .onSubmit { if let first = search.suggestions.first { Task { await pick(first) } } }
                ForEach(search.suggestions) { s in
                    Button { Task { await pick(s) } } label: {
                        LabeledContent {
                            if resolving == s.id { ProgressView() }
                        } label: {
                            Text(s.title)
                            Text(s.subtitle)
                        }
                    }
                    .foregroundStyle(Theme.textPrimary)
                    .disabled(resolving != nil)
                }
            } footer: {
                if search.failed { Text("Search unavailable. Enter it below.") }
            }
            .listRowBackground(Theme.surface)

            Section {
                if asksName {
                    TextField("Full name", text: $name)
                        .textContentType(.name)
                        .textInputAutocapitalization(.words)
                        .submitLabel(.next)
                        .focused($focus, equals: .name)
                        .onSubmit { focus = .line1 }
                }
                TextField("Street address", text: $line1)
                    .textContentType(.streetAddressLine1)
                    .textInputAutocapitalization(.words)
                    .submitLabel(.next)
                    .focused($focus, equals: .line1)
                    .onSubmit { focus = .line2 }
                TextField("Apt or suite (optional)", text: $line2)
                    .textContentType(.streetAddressLine2)
                    .textInputAutocapitalization(.words)
                    .submitLabel(.next)
                    .focused($focus, equals: .line2)
                    .onSubmit { focus = .city }
                TextField("City", text: $city)
                    .textContentType(.addressCity)
                    .textInputAutocapitalization(.words)
                    .submitLabel(.next)
                    .focused($focus, equals: .city)
                    .onSubmit { focus = .postalCode }
                Picker("State", selection: $region) {
                    Text("Choose").tag("")
                    ForEach(USState.all) { Text($0.name).tag($0.code) }
                }
                .onChange(of: region) { regionError = nil }
                TextField("ZIP code", text: $postalCode)
                    .textContentType(.postalCode)
                    .keyboardType(.numberPad)
                    .focused($focus, equals: .postalCode)
                    .onChange(of: postalCode) { _, new in
                        let digits = String(new.filter(\.isNumber).prefix(5))
                        if digits != new { postalCode = digits }
                    }
            } header: {
                Text("Address").eyebrow()
            } footer: {
                if let regionError {
                    Label(regionError, systemImage: "exclamationmark.circle.fill").foregroundStyle(Theme.negative)
                }
            }
            .listRowBackground(Theme.surface)
            .toolbar {
                // The number pad has no return key.
                ToolbarItemGroup(placement: .keyboard) {
                    if focus == .postalCode {
                        Spacer()
                        Button("Done") { focus = nil }.fontWeight(.semibold)
                    }
                }
            }

            if let error {
                Section {
                    Label(error, systemImage: "exclamationmark.circle.fill").foregroundStyle(Theme.negative)
                }
                .listRowBackground(Theme.surface)
            }
        }
        .themedForm()
        .brandNavigationTitle(title)
        // Always in a sheet: the one sheet header (inline), never a large title.
        .navigationBarTitleDisplayMode(.inline)
        .animation(Motion.snappy, value: search.suggestions)
        .onboardingFooter {
            Button(saveTitle) { Task { await save() } }
                .buttonStyle(.primary(loading: working))
                .disabled(!canSave || working)
        }
        .onAppear(perform: prefill)
        .task {
            try? await Task.sleep(for: .milliseconds(250))
            if line1.isEmpty { focus = .search }
        }
        .alert("Couldn't change your address", isPresented: Binding(get: { reauth != nil }, set: { if !$0 { reauth = nil } })) {
            Button("Sign in again") {
                reauth = nil
                Task { await app.signOut() }
            }
            Button("Cancel", role: .cancel) { reauth = nil }
        } message: {
            Text(reauth ?? "")
        }
    }

    private var canSave: Bool {
        (!asksName || name.trimmed.count >= 2)
            && !line1.trimmed.isEmpty && !city.trimmed.isEmpty && !region.isEmpty && PostalCode.isValid(postalCode)
    }

    private func pick(_ s: AddressSearch.Suggestion) async {
        resolving = s.id
        defer { resolving = nil }
        if let r = await search.resolve(s) {
            line1 = r.line1
            city = r.city
            region = r.region
            postalCode = String(r.postalCode.prefix(5))
            Haptics.shared.select()
            search.query = ""
            // Most people still owe an apartment number; land them there.
            focus = .line2
        } else {
            line1 = s.title
            focus = .city
        }
    }

    private func prefill() {
        if name.isEmpty {
            if let saved = app.user?.address?.recipientName {
                name = saved
            } else if let legal = app.user?.legalName {
                name = "\(legal.first) \(legal.last)"
            } else if let display = app.user?.displayName {
                name = display
            }
        }
        if let a = app.user?.address, line1.isEmpty {
            line1 = a.line1
            line2 = a.line2 ?? ""
            city = a.city
            region = a.region
            postalCode = a.postalCode
        }
        #if DEBUG
        if Demo.address == "manual", line1.isEmpty {
            line1 = "100 E Franklin St"; city = "Chapel Hill"; region = "NC"; postalCode = "27514"
            if name.isEmpty { name = "Jordan Lee" }
        } else if Demo.address == "search" {
            search.query = "100 E Franklin"
        }
        #endif
    }

    private func save() async {
        error = nil
        regionError = nil
        working = true
        defer { working = false }
        do {
            let user = try await app.api.updateAddress(AddressUpdate(
                line1: line1.trimmed,
                line2: line2.trimmed.isEmpty ? nil : line2.trimmed,
                city: city.trimmed,
                region: region,
                postalCode: postalCode,
                recipientName: asksName ? name.trimmed : nil
            ))
            Haptics.shared.success()
            onSaved(user)
        } catch let e as APIError where e.code == "REGION_BLOCKED" {
            Haptics.shared.error()
            withAnimation(Motion.snappy) { regionError = "Not available in \(USState.named(region)) yet." }
            AccessibilityNotification.Announcement("Not available in \(USState.named(region)) yet.").post()
        } catch let e as APIError where e.code == "REAUTH_REQUIRED" {
            Haptics.shared.error()
            reauth = e.localizedDescription
        } catch {
            Haptics.shared.error()
            withAnimation(Motion.snappy) { self.error = error.localizedDescription }
        }
    }
}
