import AuthenticationServices
import CryptoKit
@preconcurrency import GoogleSignIn
import SwiftUI

/// What the account step gets back from Apple or Google before calling the API.
struct SocialCredential: Sendable {
    enum Provider: Sendable { case apple, google }
    let provider: Provider
    /// Apple identity token or Google ID token.
    let token: String
    /// The nonce whose sha256 went into the request; the server checks the token against it.
    let rawNonce: String
    /// Names to prefill "About you" with. Apple sends them on the first authorization only.
    let givenName: String?
    let familyName: String?
    /// Apple only: the one-time code the server trades for a revocable token.
    var authorizationCode: String? = nil
}

enum SocialAuthError: LocalizedError, Equatable {
    case canceled
    case notConfigured(String)
    case failed(String)

    var errorDescription: String? {
        switch self {
        case .canceled: nil
        case let .notConfigured(m), let .failed(m): m
        }
    }
}

// MARK: - Nonce

/// A one-time value tying an ID token to this sign-in: the raw value goes to our server,
/// Apple or Google sees only its sha256 and echoes that inside the token.
enum SignInNonce {
    static func random(bytes: Int = 32) -> String {
        var data = [UInt8](repeating: 0, count: bytes)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes, &data)
        return data.map { String(format: "%02x", $0) }.joined()
    }

    static func sha256(_ s: String) -> String {
        SHA256.hash(data: Data(s.utf8)).map { String(format: "%02x", $0) }.joined()
    }
}

// MARK: - Apple

/// What Sign in with Apple leaves on the device: the Apple user id (to notice when access is
/// revoked in Settings) and the name, which Apple hands over on the first authorization only.
@MainActor
enum AppleAccount {
    private static let keychain = Keychain(service: "dev.akash.Rip.apple")

    static var userID: String? { keychain.read("user") }

    /// Call as soon as Apple answers, before the API request: if that request fails, a retry
    /// gets no name from Apple, so it has to come from here.
    static func remember(_ credential: ASAuthorizationAppleIDCredential) {
        keychain.write("user", credential.user)
        if let given = credential.fullName?.givenName, !given.isEmpty { keychain.write("given", given) }
        if let family = credential.fullName?.familyName, !family.isEmpty { keychain.write("family", family) }
    }

    static var name: (given: String?, family: String?) { (keychain.read("given"), keychain.read("family")) }

    /// The server has the name now.
    static func nameDelivered() {
        keychain.delete("given")
        keychain.delete("family")
    }

    static func forget() {
        keychain.delete("user")
        nameDelivered()
    }

    /// True when this Apple ID stopped sharing with the app (Settings > Sign in with Apple > Stop Using).
    static func isRevoked() async -> Bool {
        guard let userID else { return false }
        let state = try? await ASAuthorizationAppleIDProvider().credentialState(forUserID: userID)
        return state == .revoked
    }
}

// MARK: - Google

@MainActor
enum GoogleSignInFlow {
    /// The iOS OAuth client id from Info.plist (`GIDClientID`, set by the GOOGLE_IOS_CLIENT_ID build setting).
    static var clientID: String? {
        let id = Bundle.main.object(forInfoDictionaryKey: "GIDClientID") as? String
        guard let id, !id.isEmpty, !id.hasPrefix("$(") else { return nil }
        return id
    }

    static var isConfigured: Bool { clientID != nil }

    static func start() async throws -> SocialCredential {
        // The SDK raises an Objective-C exception without a client id, so check first.
        guard isConfigured else { throw SocialAuthError.notConfigured("Google sign-in isn't set up yet.") }
        guard let presenter = UIApplication.shared.keyWindow?.rootViewController?.topmostPresented else {
            throw SocialAuthError.failed("Google sign-in failed. Try again.")
        }
        do {
            let rawNonce = SignInNonce.random()
            let result = try await GIDSignIn.sharedInstance.signIn(
                withPresenting: presenter, hint: nil, additionalScopes: nil, nonce: SignInNonce.sha256(rawNonce)
            )
            guard let token = result.user.idToken?.tokenString else {
                throw SocialAuthError.failed("Google sign-in failed. Try again.")
            }
            return SocialCredential(
                provider: .google,
                token: token,
                rawNonce: rawNonce,
                givenName: result.user.profile?.givenName,
                familyName: result.user.profile?.familyName
            )
        } catch let error as SocialAuthError {
            throw error
        } catch {
            if (error as NSError).code == GIDSignInError.canceled.rawValue { throw SocialAuthError.canceled }
            throw SocialAuthError.failed("Google sign-in failed. Try again.")
        }
    }

    /// Forget the Google account on this device, so the next sign-in asks which one to use.
    static func signOut() {
        guard isConfigured else { return }
        GIDSignIn.sharedInstance.signOut()
    }

    /// Account deletion: also withdraw the access the user granted Wildcard at Google.
    static func disconnect() async {
        guard isConfigured, GIDSignIn.sharedInstance.currentUser != nil else { return }
        try? await GIDSignIn.sharedInstance.disconnect()
    }

    /// Hand the OAuth redirect back to the SDK.
    static func handle(_ url: URL) -> Bool { GIDSignIn.sharedInstance.handle(url) }
}

// MARK: - Mock

/// Canned credentials for the in-memory API, so the flow runs in the simulator with no accounts.
enum MockSocialAuth {
    static func credential(_ provider: SocialCredential.Provider) async -> SocialCredential {
        try? await Task.sleep(for: .milliseconds(450))
        switch provider {
        case .apple: return SocialCredential(provider: .apple, token: "mock-apple", rawNonce: SignInNonce.random(), givenName: "Jordan", familyName: "Ellis")
        case .google: return SocialCredential(provider: .google, token: "mock-google", rawNonce: SignInNonce.random(), givenName: "Jordan", familyName: "Ellis")
        }
    }
}

// MARK: - Helpers

extension UIApplication {
    var keyWindow: UIWindow? {
        connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first(where: \.isKeyWindow)
    }
}

private extension UIViewController {
    var topmostPresented: UIViewController {
        presentedViewController?.topmostPresented ?? self
    }
}
