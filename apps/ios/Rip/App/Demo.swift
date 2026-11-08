import Foundation

/// Launch flags for simulator QA and screenshots. Debug builds only; every
/// accessor returns nil in Release, so none of this can affect a shipped app.
///
///   DEMO_SCREEN       signin | packs | pack | rip | vault | wallet | profile | fairness
///   DEMO_PACK         pack slug for pack/rip
///   DEMO_SCROLL       top | middle | bottom
///   DEMO_SIGNIN_STEP  email | code
///   DEMO_RIP_STAGE    sealed | tearing | building | revealed | decision | sold | vaulted | error
///   DEMO_RARITY       steer the mock draw (proof stays valid for the nonce used)
///   DEMO_ITEM         steer the mock draw to one fragrance key, e.g. versace-eros-edt-100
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

    /// Rip stage to run to and hold. DEMO_AUTOPLAY is kept as an alias for "decision".
    static var ripStage: String? { value("DEMO_RIP_STAGE") ?? (value("DEMO_AUTOPLAY") != nil ? "decision" : nil) }

    /// True the first time it's called for `key` in this launch. QA navigation lives in
    /// `.task`, which re-runs whenever a view reappears; without this, a reappearing shelf
    /// pushes a second pack page and starts a second rip.
    @MainActor static func once(_ key: String) -> Bool {
        guard !fired.contains(key) else { return false }
        fired.insert(key)
        return true
    }
    @MainActor private static var fired: Set<String> = []

    static func ripReaches(_ stage: String) -> Bool {
        let order = ["sealed", "tearing", "building", "revealed", "decision", "sold"]
        guard let current = ripStage else { return false }
        if current == "vaulted" { return stage != "sold" && order.contains(stage) }
        guard let i = order.firstIndex(of: current), let j = order.firstIndex(of: stage) else { return false }
        return i >= j
    }
}
