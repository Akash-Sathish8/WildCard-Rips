import Foundation

/// Launch flags for simulator QA and screenshots. Debug builds only; every
/// accessor returns nil in Release, so none of this can affect a shipped app.
///
///   DEMO_SCREEN       onboarding | signin (the sign-in sheet over Packs) | packs | pack | rip | collection | wallet | profile | fairness
///                     | username | shipments (pushed from Profile)
///                     | vault-open (the vault sequence on its own; DEMO_ITEM picks the bottle inside,
///                       DEMO_RARITY overrides its tier)
///                     | how-it-works (the explainer as the Profile sheet)
///   DEMO_ONBOARDING_STEP  account | email | code | eligibility (with onboarding; signin is the
///                     same as onboarding at the account step). The explainer is no longer part of
///                     sign-up: use DEMO_SCREEN=how-it-works with DEMO_EXPLAINER_PAGE.
///   DEMO_EXPLAINER_PAGE   0-4: which explainer page to open on
///   DEMO_ADDRESS      search | manual: open the address step searching or with fields filled;
///                     named: the mock address has a recipient, so Ship goes straight to confirm
///   DEMO_PACK         pack slug for pack/rip (her-daily-wear etc. switch to the For Her shelf)
///   DEMO_SHELF        categoryId:shelf, e.g. fragrances:her: which shelf the Packs tab shows
///   DEMO_AUDIENCE     him | her (legacy alias for DEMO_SHELF=fragrances:<value>)
///   DEMO_VOLATILITY   steady | classic | wild: the odds picked on the pack page
///   DEMO_SCROLL       top | middle | bottom (on the collection, bottom = the last shelf)
///   DEMO_SIGNIN_STEP  email | code (alias for DEMO_ONBOARDING_STEP)
///   DEMO_RIP_STAGE    decision | sold | vaulted | error (the opening plays itself; sold and
///                     vaulted pick that action once the panel is up, error fails the purchase)
///   DEMO_RARITY       steer the mock draw (proof stays valid for the nonce used)
///   DEMO_ITEM         steer the mock draw to one fragrance key, e.g. versace-eros-edt-100;
///                     with vault-open, the bottle the vault reveals
///   DEMO_SHEET        item | ship | collector (collection) | deposit (wallet) | pay | odds |
///                     fairness (pack page; pay starts with a $20 balance) | proof (Provable Odds)
///   DEMO_COLLECTOR    a username (scent.hunter, oud_queen): with DEMO_SHEET=collector, open it
///   DEMO_SIGNED_OUT   1 = any screen above, browsing signed out (packs, pack)
///   DEMO_TERMS        outdated: the Terms changed since the user accepted them
///   DEMO_BALANCE      cents, e.g. 9999999: start with that balance (stress-test money layouts)
///   DEMO_STILLS_SITE  where the list of models and their stills come from instead of the live site, e.g.
///                     http://localhost:5173, or http://localhost:9 to see every picture fail
///   DEMO_SEED_PULLS   1 = pre-fill the mock collection (five bottles, one per tier) and reveal
///                     the seed; a larger number = that many bottles, for a full wall of shelves
///   DEMO_CUE_LOG      1 = log every sound played, with its time, to tmp/cues.log in the app's
///                     container (tools/promo lays them back under screen recordings)
///   DEMO_WITHDRAWALS  1 = the mock server has withdrawals switched on (they're off by default)
///   DEMO_TIME_SCALE   e.g. 5 = the rip runs five times slower (animations, effects, pauses, the
///                     sell timer), so the simulator can draw every frame of a recording;
///                     tools/promo speeds the footage back up
///   DEMO_FREEZE_AT    e.g. 4.2 = the vault opening stops dead 4.2 s after it starts, every
///                     animation and effect drawn exactly as it stands at that moment (apps/web
///                     parity compares single frames). The purchase counts as landing at 0, the
///                     sell timer as having run for that long; what comes after the opening (the
///                     panel, the count-up) plays normally.
///                   | rip-stage (DEMO_SCREEN): the pack opening on its own against the mock
///                     server, whatever RIP_API_MODE says, so nothing is bought for real. DEMO_PACK
///                     picks the pack, DEMO_ITEM and DEMO_RARITY steer the draw, DEMO_RIP_STAGE works.
enum Demo {
    /// How many times slower than real time the rip runs. 1 unless DEMO_TIME_SCALE says
    /// otherwise, and always 1 in Release.
    nonisolated static let timeScale: Double = value("DEMO_TIME_SCALE").flatMap(Double.init).map { max(1, $0) } ?? 1
    /// A length of time on the demo clock.
    nonisolated static func seconds(_ s: Double) -> Double { s * timeScale }
    /// A wall-clock moment on the demo clock, where time since launch runs `timeScale` times
    /// slower. Every timeline and timestamp in the rip goes through this.
    nonisolated static func clock(_ date: Date) -> Date {
        if let freezeAt { return frozenEpoch.addingTimeInterval(freezeAt) }
        return timeScale == 1 ? date : launch.addingTimeInterval(date.timeIntervalSince(launch) / timeScale)
    }
    /// Frozen: the moment the opening started (purchases, the sell timer). The vault keeps its own
    /// time while it runs to the frozen moment (`VaultClock`).
    nonisolated static var now: Date { freezeAt == nil ? clock(.now) : frozenEpoch }
    nonisolated private static let launch = Date.now

    /// DEMO_FREEZE_AT: seconds into the vault opening to hold on. nil = time runs. Debug only.
    nonisolated static let freezeAt: Double? = value("DEMO_FREEZE_AT").flatMap(Double.init).map { max(0, $0) }
    /// Where a frozen run's clock starts: a fixed date, so everything driven by the time of day
    /// (the smoke's noise, the tremor, the dust) draws the same on every launch. The web port
    /// (apps/web/src/features/vault/demo.ts) uses the same one.
    nonisolated static let frozenEpoch = Date(timeIntervalSinceReferenceDate: 800_000_000)

    nonisolated static func value(_ key: String) -> String? {
        #if DEBUG
        // Or as a launch argument (`-DEMO_SCREEN packs`), for tools that can't set the environment.
        ProcessInfo.processInfo.environment[key] ?? UserDefaults.standard.volatileDomain(forName: UserDefaults.argumentDomain)[key].map { "\($0)" }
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
        guard let screen, value("DEMO_SIGNED_OUT") != "1" else { return .signedOut }
        guard screen == "onboarding" || screen == "signin" else { return .onboarded }
        switch onboardingStep {
        case "about", "eligibility": return .fresh
        case "explainer": return .eligible
        default: return .signedOut
        }
    }
    static var sheet: String? { value("DEMO_SHEET") }
    /// How many bottles to pre-fill: 0 = none, 1 = the standard five, more = that many.
    static var seedPulls: Int { value("DEMO_SEED_PULLS").flatMap(Int.init) ?? 0 }

    static var ripStage: String? { value("DEMO_RIP_STAGE") }
    static var withdrawalsOn: Bool { value("DEMO_WITHDRAWALS") == "1" }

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
