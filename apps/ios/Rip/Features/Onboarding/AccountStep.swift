import AuthenticationServices
import SwiftUI

/// Step 1: create an account or sign in. Apple and Google are the main paths; email
/// (a password, then a 6-digit code) sits underneath for people who use neither. A wrong
/// password is reported only after the code (the server never says up front whether an email
/// has an account). "Forgot password?" takes an email, then an 8-digit code and a new password.
struct AccountStep: View {
    /// `.screen`: the full page. `.sheet`: the sign-in sheet that opens over a pack (AccountGate),
    /// which says why it's asking.
    enum Presentation { case screen, sheet }
    var presentation: Presentation = .screen
    /// Why the sheet asked (its title says so): a rip, adding funds, or just signing in.
    var reason: GateReason = .rip

    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var mode: Mode = AccountStep.demoMode
    @State private var email = AccountStep.demoMode == .code ? "you@example.com" : ""
    @State private var password = ""
    @State private var code = ""
    @State private var newPassword = ""
    @State private var working: Method?
    @State private var error: String?
    @State private var appeared = false
    /// The raw nonce for the Apple request in flight; Apple sees only its hash.
    @State private var appleNonce = ""
    /// The server's words for the invite gate (INVITE_REQUIRED).
    @State private var inviteMessage: String?
    @FocusState private var focus: Field?

    enum Mode { case providers, email, code, forgot, reset, invite }
    enum Method { case apple, google, email }
    enum Field { case email, password, code, newPassword }

    /// Sign-in codes are 6 digits, reset codes 8.
    private static let signInCodeLength = 6
    private static let resetCodeLength = 8
    private static let passwordMin = 8

    var body: some View {
        // Scrolls when the keyboard or a large text size leaves too little room, so
        // text is never compressed into an ellipsis; fills the screen when it fits.
        GeometryReader { geo in
            ScrollView {
                content
                    .frame(minHeight: geo.size.height, alignment: .topLeading)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
        }
        .background(Theme.background)
        .onAppear {
            appeared = true
            if mode == .email { focus = .email } else if mode == .code { focus = .code }
        }
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 0) {
            // The hero steps aside for the email and code forms, so they sit above the keyboard.
            if mode == .providers {
                // Frameless and full-bleed: the stage runs to the screen edges (it sits outside
                // the padded column below) and takes the top of the screen, sized from the space.
                BrandHero()
                    .containerRelativeFrame(.vertical) { length, _ in min(length * 0.42, 380) }
                    .transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .top)))
                    .entrance(appeared, index: 0, reduceMotion: reduceMotion)
            }

            column
        }
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .animation(Motion.standard, value: mode)
        .animation(Motion.snappy, value: error)
    }

    /// Words and buttons, inside the screen margins.
    private var column: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title)
                .brandDisplay()
                .foregroundStyle(Theme.textPrimary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, mode == .providers ? 8 : 24)
                .contentTransition(.opacity)
                .entrance(appeared, index: 1, reduceMotion: reduceMotion)
            Text(subtitle)
                .font(.ripBody)
                .foregroundStyle(Theme.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 12)
                .contentTransition(.opacity)
                .entrance(appeared, index: 2, reduceMotion: reduceMotion)

            // The sign-in options sit at the bottom, in thumb reach; the space above flexes.
            Spacer(minLength: 32)

            Group {
                switch mode {
                case .providers: providers
                case .email: emailForm
                case .code: codeForm
                case .forgot: forgotForm
                case .reset: resetForm
                case .invite: inviteForm
                }
            }
            .transition(reduceMotion ? .opacity : .opacity.combined(with: .offset(y: 8)))
            .entrance(appeared, index: 3, reduceMotion: reduceMotion)

            if let error, mode != .invite {
                Label(error, systemImage: "exclamationmark.circle.fill")
                    .font(.ripFootnote)
                    .foregroundStyle(Theme.negative)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 12)
                    .transition(.opacity)
                    // Read out at once, as the web's role="alert".
                    .onAppear { AccessibilityNotification.Announcement(error).post() }
                    .onChange(of: error) { _, new in AccessibilityNotification.Announcement(new).post() }
            }

            // Markdown links: the system opens them in the browser.
            // You agree on the next screen (one switch for 18+ and the Terms); the links are here to read first.
            Text("18+. Availability varies by state.\n[Terms](\(Links.terms.absoluteString)) · [Privacy Policy](\(Links.privacy.absoluteString))")
                .font(.ripFootnote)
                .foregroundStyle(Theme.textTertiary)
                .tint(Theme.textPrimary)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity)
                .padding(.top, 16)
                .padding(.bottom, 8)
        }
        .padding(.horizontal, Theme.margin)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var title: String {
        switch mode {
        case .providers: presentation == .sheet ? reason.title : "Pull your next\nsignature scent."
        case .email: "Sign in with email"
        case .code: "Check your email"
        case .forgot: "Reset your password"
        case .reset: "Check your email"
        case .invite: "You're early."
        }
    }

    private var subtitle: String {
        switch mode {
        case .providers: presentation == .sheet ? "New here? This creates your account." : "Keep, sell back, or ship."
        case .email: "Sign in or create an account."
        case .code: "Check \(normalizedEmail) for a 6-digit code."
        case .forgot: "We'll email you a code to set a new password."
        case .reset: "If \(normalizedEmail) has an account, we sent it a code. Enter it and choose a new password."
        case .invite: inviteMessage ?? "Wildcard is invite-only for now. You're on the list, and we'll email you when it's your turn."
        }
    }

    // MARK: Providers

    private var providers: some View {
        VStack(spacing: 12) {
            // Apple's own button and sheet; black in light mode, white in dark, like the ink buttons.
            SignInWithAppleButton(.continue) { request in
                appleNonce = SignInNonce.random()
                request.requestedScopes = [.fullName, .email]
                request.nonce = SignInNonce.sha256(appleNonce)
            } onCompletion: { result in
                Task { await completeApple(result) }
            }
            .signInWithAppleButtonStyle(.white)
            .frame(height: 54)
            .clipShape(.rect(cornerRadius: Theme.radius, style: .continuous))
            .overlay {
                if working == .apple {
                    ZStack { Theme.ink; ProgressView().tint(Theme.onInk) }
                        .clipShape(.rect(cornerRadius: Theme.radius, style: .continuous))
                }
            }
            .overlay {
                // The in-memory API (Debug QA) skips Apple's sheet and signs in with a canned account.
                if app.usesMockAPI {
                    Color.clear.contentShape(.rect).onTapGesture {
                        Task {
                            working = .apple
                            await signIn(with: await MockSocialAuth.credential(.apple))
                        }
                    }
                }
            }

            // Google's SwiftUI button has a fixed light/blue look with a drop shadow, so this is the
            // app's own secondary button carrying Google's official G (from the Google Sign-In SDK).
            Button { Task { await google() } } label: {
                // Apple's button sets its own label (about 21 pt medium at this height, and it doesn't
                // scale): Google's matches it, so the pair reads as one size.
                Label { Text("Continue with Google").font(.system(size: 21, weight: .medium)) } icon: { Image("GoogleG").resizable().frame(width: 20, height: 20) }
            }
            .buttonStyle(SecondaryButtonStyle(isLoading: working == .google, systemType: true))

            Button("Continue with email") { switchTo(.email) }
                .buttonStyle(.textAction)
                .font(.ripSubheadline.weight(.semibold))
                .foregroundStyle(Theme.textSecondary)
                .frame(maxWidth: .infinity, minHeight: 44)
        }
        .disabled(working != nil)
    }

    // MARK: Email

    private var emailForm: some View {
        VStack(spacing: 12) {
            // `.username` + `.password` together let iOS AutoFill offer saved logins from the Keychain.
            TextField("Email", text: $email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.next)
                .focused($focus, equals: .email)
                .onSubmit { focus = .password }
                .ripInput(focused: focus == .email)
            SecureField("Password", text: $password)
                .textContentType(.password)
                .submitLabel(.continue)
                .focused($focus, equals: .password)
                .onSubmit { Task { await sendCode() } }
                .ripInput(focused: focus == .password)
            Text("New here? Pick a password with 8+ characters.")
                .font(.ripFootnote)
                .foregroundStyle(Theme.textTertiary)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button("Continue") { Task { await sendCode() } }
                .buttonStyle(.primary(loading: working == .email))
                .disabled(working != nil || !canSendCode)
            Button("Forgot password?") { switchTo(.forgot) }
                .buttonStyle(.textAction)
                .font(.ripSubheadline)
                .foregroundStyle(Theme.textSecondary)
                .frame(minHeight: 44)
            Button("Other options") { switchTo(.providers) }
                .buttonStyle(.textAction)
                .font(.ripSubheadline)
                .foregroundStyle(Theme.textSecondary)
                .frame(minHeight: 44)
        }
    }

    private var canSendCode: Bool {
        #if DEBUG
        if DevLogin.matches(email: email, password: password) { return true }
        #endif
        // Any name is let through: a demo account signs in with a login name instead of an email.
        return !email.trimmingCharacters(in: .whitespaces).isEmpty && !password.isEmpty
    }

    private var codeForm: some View {
        VStack(spacing: 12) {
            TextField("6-digit code", text: $code)
                .textContentType(.oneTimeCode)
                .keyboardType(.numberPad)
                .focused($focus, equals: .code)
                .onChange(of: code) { _, new in
                    let digits = String(new.filter(\.isNumber).prefix(Self.signInCodeLength))
                    if digits != new { code = digits }
                    if digits.count == Self.signInCodeLength, working == nil { Task { await verifyCode() } }
                }
                .ripInput(focused: focus == .code)
            Button("Sign in") { Task { await verifyCode() } }
                .buttonStyle(.primary(loading: working == .email))
                .disabled(working != nil || code.count < Self.signInCodeLength)
            Button("Change email") { code = ""; password = ""; switchTo(.email) }
                .buttonStyle(.textAction)
                .font(.ripSubheadline)
                .foregroundStyle(Theme.textSecondary)
                .frame(minHeight: 44)
        }
    }

    // MARK: Forgot password

    private var forgotForm: some View {
        VStack(spacing: 12) {
            TextField("Email", text: $email)
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.send)
                .focused($focus, equals: .email)
                .onSubmit { Task { await startReset() } }
                .ripInput(focused: focus == .email)
            Button("Send code") { Task { await startReset() } }
                .buttonStyle(.primary(loading: working == .email))
                .disabled(working != nil || !email.contains("@"))
            Button("Back to sign in") { switchTo(.email) }
                .buttonStyle(.textAction)
                .font(.ripSubheadline)
                .foregroundStyle(Theme.textSecondary)
                .frame(minHeight: 44)
        }
    }

    private var resetForm: some View {
        VStack(spacing: 12) {
            TextField("8-digit code", text: $code)
                .textContentType(.oneTimeCode)
                .keyboardType(.numberPad)
                .focused($focus, equals: .code)
                .onChange(of: code) { _, new in
                    let digits = String(new.filter(\.isNumber).prefix(Self.resetCodeLength))
                    if digits != new { code = digits }
                    if digits.count == Self.resetCodeLength, focus == .code { focus = .newPassword }
                }
                .ripInput(focused: focus == .code)
            // `.newPassword` lets iOS suggest a strong password and save it to the Keychain.
            SecureField("New password", text: $newPassword)
                .textContentType(.newPassword)
                .submitLabel(.go)
                .focused($focus, equals: .newPassword)
                .onSubmit { Task { await finishReset() } }
                .ripInput(focused: focus == .newPassword)
            Text("At least 8 characters.")
                .font(.ripFootnote)
                .foregroundStyle(Theme.textTertiary)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button("Set password") { Task { await finishReset() } }
                .buttonStyle(.primary(loading: working == .email))
                .disabled(working != nil || !canFinishReset)
            Button("Change email") { code = ""; switchTo(.forgot) }
                .buttonStyle(.textAction)
                .font(.ripSubheadline)
                .foregroundStyle(Theme.textSecondary)
                .frame(minHeight: 44)
        }
    }

    private var canFinishReset: Bool { code.count == Self.resetCodeLength && newPassword.count >= Self.passwordMin }

    // MARK: Actions

    private func switchTo(_ next: Mode) {
        error = nil
        withAnimation(reduceMotion ? Motion.fade : Motion.standard) { mode = next }
        switch next {
        case .email, .forgot: focus = .email
        case .code, .reset: focus = .code
        case .providers, .invite: focus = nil
        }
    }

    private func completeApple(_ result: Result<ASAuthorization, Error>) async {
        switch result {
        case let .success(authorization):
            guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                  let data = credential.identityToken, let token = String(data: data, encoding: .utf8)
            else {
                show("Apple sign-in failed. Try again.")
                return
            }
            // Apple shares the name once. Keep it on the device until the server has it.
            AppleAccount.remember(credential)
            let name = AppleAccount.name
            await signIn(with: SocialCredential(
                provider: .apple, token: token, rawNonce: appleNonce,
                givenName: name.given, familyName: name.family,
                authorizationCode: credential.authorizationCode.flatMap { String(data: $0, encoding: .utf8) }
            ))
        case let .failure(error):
            // Closing the sheet isn't an error.
            if (error as? ASAuthorizationError)?.code != .canceled {
                show("Apple sign-in failed. Try again.")
            }
        }
    }

    private func google() async {
        working = .google
        defer { working = nil }
        do {
            let credential: SocialCredential
            if app.usesMockAPI {
                credential = await MockSocialAuth.credential(.google)
            } else {
                credential = try await GoogleSignInFlow.start()
            }
            await signIn(with: credential)
        } catch SocialAuthError.canceled {
        } catch {
            fail(error)
        }
    }

    /// Trade the provider's token for a Wildcard session.
    private func signIn(with credential: SocialCredential) async {
        error = nil
        working = credential.provider == .apple ? .apple : .google
        defer { working = nil }
        do {
            let res: AuthVerifyResponse
            switch credential.provider {
            case .apple:
                res = try await app.api.signInWithApple(AppleAuthRequest(
                    identityToken: credential.token,
                    rawNonce: credential.rawNonce,
                    firstName: credential.givenName,
                    lastName: credential.familyName,
                    authorizationCode: credential.authorizationCode
                ))
                AppleAccount.nameDelivered()
            case .google:
                res = try await app.api.signInWithGoogle(idToken: credential.token, rawNonce: credential.rawNonce)
            }
            Haptics.shared.success()
            await app.didSignIn(res.user)
        } catch {
            fail(error)
        }
    }

    private func show(_ message: String) {
        Haptics.shared.error()
        error = message
    }

    /// An error from a sign-in call: the invite gate changes the screen; anything else shows below.
    private func fail(_ failure: Error) {
        if let e = failure as? APIError, e.code == "INVITE_REQUIRED" {
            inviteMessage = e.localizedDescription
            switchTo(.invite)
            return
        }
        show(failure.localizedDescription)
    }

    // MARK: Invite

    /// The sign-up attempt was the request (ops invite:requests): nothing else to fill in.
    private var inviteForm: some View {
        Button("Back to sign in") { switchTo(.providers) }
            .buttonStyle(.primary)
    }

    private func sendCode() async {
        guard working == nil, canSendCode else { return }
        error = nil
        working = .email
        defer { working = nil }
        #if DEBUG
        if DevLogin.matches(email: email, password: password) {
            do {
                let user = try await DevLogin.signIn(app.api)
                Haptics.shared.success()
                await app.didSignIn(user)
            } catch {
                fail(error)
            }
            return
        }
        #endif
        do {
            let res = try await app.api.startEmailAuth(email: normalizedEmail, password: password)
            if let user = res.user {
                // A demo account: signed in already, no code to enter.
                Haptics.shared.success()
                await app.didSignIn(user)
                return
            }
            #if DEBUG
            // The mock (and the local API) hand back the code.
            if let dev = res.devCode { code = dev }
            #endif
            switchTo(.code)
        } catch {
            fail(error)
        }
    }

    private func verifyCode() async {
        guard working == nil, code.count == Self.signInCodeLength else { return }
        error = nil
        working = .email
        defer { working = nil }
        do {
            let res = try await app.api.verifyEmailAuth(email: normalizedEmail, code: code, password: password)
            Haptics.shared.success()
            await app.didSignIn(res.user)
        } catch let e as APIError where e.code == "WRONG_PASSWORD" {
            // The code was right, the password wasn't: type it again (that sends a new code).
            code = ""
            password = ""
            switchTo(.email)
            focus = .password
            show(e.localizedDescription)
        } catch {
            fail(error)
        }
    }

    private func startReset() async {
        guard working == nil, email.contains("@") else { return }
        error = nil
        working = .email
        defer { working = nil }
        do {
            let res = try await app.api.startPasswordReset(email: normalizedEmail)
            code = ""
            newPassword = ""
            #if DEBUG
            // The mock (and the local API) hand back the code.
            if let dev = res.devCode { code = dev }
            #endif
            switchTo(.reset)
        } catch {
            fail(error)
        }
    }

    private func finishReset() async {
        guard working == nil, canFinishReset else { return }
        error = nil
        working = .email
        defer { working = nil }
        do {
            let res = try await app.api.finishPasswordReset(email: normalizedEmail, code: code, newPassword: newPassword)
            Haptics.shared.success()
            await app.didSignIn(res.user)
        } catch {
            fail(error)
        }
    }

    private var normalizedEmail: String { email.trimmingCharacters(in: .whitespaces).lowercased() }

    private static var demoMode: Mode {
        switch Demo.onboardingStep {
        case "email": .email
        case "code": .code
        default: .providers
        }
    }
}

#if DEBUG
/// Debug builds only: "user" / "pwd" signs straight in as the seeded demo account, with no
/// code to type. Compiled out of Release, so a shipped app has no fixed login.
/// Works with the in-app mock and with the local API (it exposes the code when email goes
/// to the console). Against an API that really sends email there is no code to read, so it
/// says so instead.
enum DevLogin {
    static let username = "user"
    static let password = "pwd"
    /// The account it signs in as: the one `pnpm db:seed` creates (and the mock mirrors).
    static let email = "demo@rip.local"
    static let accountPassword = "wildcard-demo"

    static func matches(email: String, password: String) -> Bool {
        email.trimmingCharacters(in: .whitespaces).lowercased() == username && password == Self.password
    }

    static func signIn(_ api: any APIClient) async throws -> User {
        let start = try await api.startEmailAuth(email: email, password: accountPassword)
        guard let code = start.devCode else {
            throw DevLoginError.noCode
        }
        return try await api.verifyEmailAuth(email: email, code: code, password: accountPassword).user
    }

    enum DevLoginError: LocalizedError {
        case noCode
        var errorDescription: String? { "Dev login needs the local API with console email." }
    }
}
#endif
