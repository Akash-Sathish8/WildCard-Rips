import SwiftUI

struct SignInView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var email = Demo.signInStep == "code" ? "you@example.com" : ""
    @State private var code = ""
    @State private var step: Step = Demo.signInStep == "code" ? .code : .email
    @State private var working = false
    @State private var error: String?
    @State private var appeared = false
    @FocusState private var focus: Field?

    enum Step { case email, code }
    enum Field { case email, code }

    var body: some View {
        // Scrolls when the keyboard or a large text size leaves too little room, so
        // text is never compressed into an ellipsis; fills the screen when it fits.
        GeometryReader { geo in
            ScrollView {
                form
                    .frame(minHeight: geo.size.height, alignment: .topLeading)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
        }
        .background(Theme.background)
        .onAppear { appeared = true; focus = .email }
        .animation(Motion.standard, value: step)
    }

    private var form: some View {
        VStack(alignment: .leading, spacing: 0) {
            Monogram(size: 52, color: Theme.textPrimary)
                .padding(.top, 40)
                .entrance(appeared, index: 0, reduceMotion: reduceMotion)
            Text(step == .email ? "Real fragrances,\nopened on your phone." : "Check your email")
                .font(.ripDisplay)
                .displayTracking()
                .foregroundStyle(Theme.textPrimary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 28)
                .entrance(appeared, index: 1, reduceMotion: reduceMotion)
                .contentTransition(.opacity)
            Text(step == .email
                 ? "Every pack is backed by authenticated fragrances held in our vault. Keep a bottle, sell it back, or have it shipped."
                 : "We sent a 6-digit code to \(email).")
                .font(.ripBody)
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 12)
                .entrance(appeared, index: 2, reduceMotion: reduceMotion)

            VStack(spacing: 12) {
                if step == .email {
                    field("Email", text: $email, field: .email, content: .emailAddress, keyboard: .emailAddress)
                } else {
                    field("6-digit code", text: $code, field: .code, content: .oneTimeCode, keyboard: .numberPad)
                }
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative).frame(maxWidth: .infinity, alignment: .leading)
                }
                Button(step == .email ? "Continue" : "Sign in") { Task { await submit() } }
                    .buttonStyle(.primary(loading: working))
                    .disabled(working || (step == .email ? !email.contains("@") : code.count < 6))
                if step == .code {
                    Button("Use a different email") {
                        withAnimation(Motion.standard) { step = .email; code = ""; error = nil }
                    }
                    .font(.ripSubheadline)
                    .foregroundStyle(Theme.textSecondary)
                    .padding(.top, 4)
                }
            }
            .padding(.top, 32)
            .entrance(appeared, index: 3, reduceMotion: reduceMotion)

            Spacer(minLength: 32)
            Text("You must be 18 or older. Availability varies by state.")
                .font(.ripFootnote)
                .foregroundStyle(Theme.textTertiary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.bottom, 8)
        }
        .padding(.horizontal, 24)
        .frame(maxWidth: .infinity, alignment: .topLeading)
    }

    private func field(_ title: String, text: Binding<String>, field: Field, content: UITextContentType, keyboard: UIKeyboardType) -> some View {
        TextField(title, text: text)
            .textContentType(content)
            .keyboardType(keyboard)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .font(.ripBody)
            .padding(.horizontal, 16)
            .frame(height: 54)
            .surfaceCard(fill: Theme.surface)
            .focused($focus, equals: field)
            .submitLabel(.continue)
            .onSubmit { Task { await submit() } }
    }

    private func submit() async {
        error = nil
        working = true
        defer { working = false }
        do {
            switch step {
            case .email:
                let res = try await app.api.startEmailAuth(email: email.trimmingCharacters(in: .whitespaces).lowercased())
                #if DEBUG
                if let dev = res.devCode { code = dev }
                #endif
                withAnimation(Motion.standard) { step = .code }
                focus = .code
            case .code:
                let res = try await app.api.verifyEmailAuth(email: email.trimmingCharacters(in: .whitespaces).lowercased(), code: code)
                Haptics.shared.success()
                await app.didSignIn(res.user)
            }
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
    }
}
