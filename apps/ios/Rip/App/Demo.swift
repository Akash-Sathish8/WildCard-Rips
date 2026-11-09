import Foundation

/// Launch flags for simulator QA and screenshots. Debug builds only; every
/// accessor returns nil in Release, so none of this can affect a shipped app.
///
///   DEMO_SCREEN       onboarding | signin | packs | pack | rip | vault | wallet | profile | fairness
///                     | vault-open (the vault sequence on its own; DEMO_ITEM picks the bottle inside)
///                     | how-it-works (the explainer as the Profile sheet)
///   DEMO_ONBOARDING_STEP  account | email | code | about | address | explainer (with onboarding;
///                     signin is the same as onboarding at the account step)
///   DEMO_EXPLAINER_PAGE   0-3: which explainer page to open on
///   DEMO_ADDRESS      search | manual: open the address step searching or with fields filled
///   DEMO_PACK         pack slug for pack/rip (her-daily-wear etc. switch to the For Her shelf)
///   DEMO_AUDIENCE     him | her: which shelf the Packs tab shows
///   DEMO_SCROLL       top | middle | bottom
///   DEMO_SIGNIN_STEP  email | code (alias for DEMO_ONBOARDING_STEP)
///   DEMO_RIP_STAGE    decision | sold | vaulted | error (the opening plays itself; sold and
///                     vaulted pick that action once the panel is up, error fails the purchase)
///   DEMO_RARITY       steer the mock draw (proof stays valid for the nonce used)
///   DEMO_ITEM         steer the mock draw to one fragrance key, e.g. versace-eros-edt-100;
///                     with vault-open, the bottle the vault reveals
///   DEMO_SHEET        item | deposit | proof | fairness
///   DEMO_SEED_PULLS   1 = pre-fill the mock vault and reveal the seed
enum Demo {
    static func value(_ key: String) -> String? {
        #if DEBUG
        ProcessInfo.processInfo.environment[key]
        #else
        nil
        #endif
    }

    static var screen: String? { value("DEMO_SCREEN") }
    static var pack: String? { value("DEMO_PACK") }
    static var scroll: String? { value("DEMO_SCROLL") }
    static var onboardingStep: String? { value("DEMO_ONBOARDING_STEP") ?? value("DEMO_SIGNIN_STEP") }
    static var explainerPage: Int? { value("DEMO_EXPLAINER_PAGE").flatMap(Int.init) }
    static var address: String? { value("DEMO_ADDRESS") }

    /// Where the mock account starts: signed out for the account step, partway through
    /// onboarding for the later steps, fully set up for every other screen.
    static var mockStart: MockAPIClient.Start {
        guard let screen else { return .signedOut }
        guard screen == "onboarding" || screen == "signin" else { return .onboarded }
        switch onboardingStep {
        case "about": return .fresh
        case "address": return .profiled
        case "explainer": return .addressed
        default: return .signedOut
        }
    }
    static var sheet: String? { value("DEMO_SHEET") }
    static var seedPulls: Bool { value("DEMO_SEED_PULLS") == "1" }

    static var ripStage: String? { value("DEMO_RIP_STAGE") }

    /// True the first time it's called for `key` in this launch. QA navigation lives in
    /// `.task`, which re-runs whenever a view reappears; without this, a reappearing shelf
    /// pushes a second pack page and starts a second rip.
    @MainActor static func once(_ key: String) -> Bool {
        guard !fired.contains(key) else { return false }
        fired.insert(key)
        return true
    }
    @MainActor private static var fired: Set<String> = []
}
