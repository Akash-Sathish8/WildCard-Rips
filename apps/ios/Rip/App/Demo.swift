import Foundation

/// Launch flags for simulator QA and screenshots. Debug builds only; every
/// accessor returns nil in Release, so none of this can affect a shipped app.
///
///   DEMO_SCREEN       signin | packs | pack | rip | vault | wallet | profile | fairness
///                     | vault-open (the vault sequence on its own; DEMO_ITEM picks the bottle inside)
///   DEMO_PACK         pack slug for pack/rip (her-daily-wear etc. switch to the For Her shelf)
///   DEMO_AUDIENCE     him | her: which shelf the Packs tab shows
///   DEMO_SCROLL       top | middle | bottom
///   DEMO_SIGNIN_STEP  email | code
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
    static var signInStep: String? { value("DEMO_SIGNIN_STEP") }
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
