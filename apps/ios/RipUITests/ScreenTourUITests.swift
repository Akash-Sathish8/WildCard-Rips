import XCTest

/// The screen tour: every screen, sheet and state the app can show, each launched straight into
/// with the DEMO_* flags (mock server), with a screenshot, Apple's accessibility audit, and a
/// scroll check (scrolled to the end, the last thing on screen must clear the tab bar).
///
/// Runs only when asked, since it takes a few minutes:
///
///     TEST_RUNNER_TOUR=1 xcodebuild … -only-testing:RipUITests/ScreenTourUITests test
///
/// TEST_RUNNER_TOUR_PASS picks the pass: `default`, `xxxl` (the app's largest text size) or
/// `pseudo` (every string doubled, to find text that truncates or collides). Screenshots and the
/// findings are attachments in the result bundle (xcresulttool export attachments). With
/// TEST_RUNNER_TOUR_STRICT=1 any finding fails the test.
@MainActor
final class ScreenTourUITests: XCTestCase {
    private struct Screen {
        let name: String
        let env: [String: String]
        /// Seconds to let it settle (openings play before their panel).
        var wait: TimeInterval = 2.5
        /// Skip the audit (the vault stage is a canvas that animates).
        var audit = true
        /// Wait for this accessibility identifier (then settle) instead of trusting the fixed wait.
        var waitFor: String? = nil
    }

    private static let screens: [Screen] = {
        var s: [Screen] = [
            // A first launch: Packs, signed out (browsing needs no account).
            Screen(name: "browse", env: [:]),
            Screen(name: "signin", env: ["DEMO_SCREEN": "signin"]),
            Screen(name: "signin-email", env: ["DEMO_SCREEN": "signin", "DEMO_SIGNIN_STEP": "email"]),
            Screen(name: "signin-code", env: ["DEMO_SCREEN": "signin", "DEMO_SIGNIN_STEP": "code"]),
            Screen(name: "eligibility", env: ["DEMO_SCREEN": "onboarding", "DEMO_ONBOARDING_STEP": "eligibility"]),
        ]
        for page in 0...4 {
            s.append(Screen(name: "explainer-\(page)", env: ["DEMO_SCREEN": "how-it-works", "DEMO_EXPLAINER_PAGE": "\(page)"], wait: 3))
        }
        s += [
            Screen(name: "terms", env: ["DEMO_SCREEN": "packs", "DEMO_TERMS": "outdated"]),
            Screen(name: "packs", env: ["DEMO_SCREEN": "packs"]),
            Screen(name: "packs-her", env: ["DEMO_SCREEN": "packs", "DEMO_AUDIENCE": "her"]),
        ]
        for slug in ["minis", "daily-wear", "designer-edit", "niche-reserve"] {
            s.append(Screen(name: "pack-\(slug)", env: ["DEMO_SCREEN": "pack", "DEMO_PACK": slug], wait: 3))
        }
        // For Her: the vanity look on every pack page, the shelf on its top pack, and its sheets.
        for slug in ["her-minis", "her-daily-wear", "her-designer-edit", "her-niche-reserve"] {
            s.append(Screen(name: "pack-\(slug)", env: ["DEMO_SCREEN": "pack", "DEMO_PACK": slug], wait: 3))
        }
        s += [
            Screen(name: "packs-her-ace", env: ["DEMO_SCREEN": "packs", "DEMO_PACK": "her-niche-reserve"]),
            Screen(name: "pack-her-odds", env: ["DEMO_SCREEN": "pack", "DEMO_PACK": "her-niche-reserve", "DEMO_SHEET": "odds"], wait: 3.5),
            Screen(name: "pack-her-pay", env: ["DEMO_SCREEN": "pack", "DEMO_PACK": "her-daily-wear", "DEMO_SHEET": "pay"], wait: 3.5),
            Screen(name: "rip-her", env: ["DEMO_SCREEN": "rip", "DEMO_PACK": "her-designer-edit", "DEMO_RARITY": "epic"], wait: 2.5, audit: false, waitFor: "decision-panel"),
        ]
        s += [
            Screen(name: "pack-wild", env: ["DEMO_SCREEN": "pack", "DEMO_PACK": "designer-edit", "DEMO_VOLATILITY": "wild"], wait: 3),
            Screen(name: "pack-odds", env: ["DEMO_SCREEN": "pack", "DEMO_PACK": "niche-reserve", "DEMO_SHEET": "odds"], wait: 3.5),
            Screen(name: "pack-fairness", env: ["DEMO_SCREEN": "pack", "DEMO_PACK": "niche-reserve", "DEMO_SHEET": "fairness"], wait: 4.5),
            Screen(name: "pack-pay", env: ["DEMO_SCREEN": "pack", "DEMO_PACK": "daily-wear", "DEMO_SHEET": "pay"], wait: 3.5),
            // The opening plays for 10 to 14 s before the panel: wait for the panel itself, then let the value land.
            Screen(name: "rip-decision", env: ["DEMO_SCREEN": "rip", "DEMO_PACK": "niche-reserve", "DEMO_RARITY": "legendary"], wait: 2.5, audit: false, waitFor: "decision-panel"),
            Screen(name: "rip-decision-common", env: ["DEMO_SCREEN": "rip", "DEMO_PACK": "daily-wear", "DEMO_RARITY": "common"], wait: 2.5, audit: false, waitFor: "decision-panel"),
            Screen(name: "rip-decision-epic", env: ["DEMO_SCREEN": "rip", "DEMO_PACK": "designer-edit", "DEMO_RARITY": "epic"], wait: 2.5, audit: false, waitFor: "decision-panel"),
            Screen(name: "rip-sold", env: ["DEMO_SCREEN": "rip", "DEMO_RIP_STAGE": "sold", "DEMO_RARITY": "epic", "DEMO_PACK": "niche-reserve"], wait: 2, audit: false, waitFor: "text:Sold back for"),
            Screen(name: "rip-vaulted", env: ["DEMO_SCREEN": "rip", "DEMO_RIP_STAGE": "vaulted", "DEMO_RARITY": "rare"], wait: 2, audit: false, waitFor: "text:In your collection"),
            Screen(name: "rip-error", env: ["DEMO_SCREEN": "rip", "DEMO_RIP_STAGE": "error"], wait: 4, audit: false),
            Screen(name: "collection-empty", env: ["DEMO_SCREEN": "collection"]),
            Screen(name: "collection", env: ["DEMO_SCREEN": "collection", "DEMO_SEED_PULLS": "1"], wait: 3),
            Screen(name: "collection-many", env: ["DEMO_SCREEN": "collection", "DEMO_SEED_PULLS": "24"], wait: 4),
            Screen(name: "item", env: ["DEMO_SCREEN": "collection", "DEMO_SEED_PULLS": "1", "DEMO_SHEET": "item"], wait: 4),
            Screen(name: "ship-address", env: ["DEMO_SCREEN": "collection", "DEMO_SEED_PULLS": "1", "DEMO_SHEET": "ship"], wait: 4.5),
            Screen(name: "ship-confirm", env: ["DEMO_SCREEN": "collection", "DEMO_SEED_PULLS": "1", "DEMO_SHEET": "ship", "DEMO_ADDRESS": "named"], wait: 4.5),
            Screen(name: "collector", env: ["DEMO_SCREEN": "collection", "DEMO_SEED_PULLS": "1", "DEMO_SHEET": "collector"], wait: 3.5),
            Screen(name: "collector-public", env: ["DEMO_SCREEN": "collection", "DEMO_SEED_PULLS": "1", "DEMO_SHEET": "collector", "DEMO_COLLECTOR": "scent.hunter"], wait: 4.5),
            Screen(name: "wallet", env: ["DEMO_SCREEN": "wallet", "DEMO_SEED_PULLS": "1"], wait: 3),
            Screen(name: "deposit", env: ["DEMO_SCREEN": "wallet", "DEMO_SEED_PULLS": "1", "DEMO_SHEET": "deposit"], wait: 3.5),
            Screen(name: "wallet-withdrawals", env: ["DEMO_SCREEN": "wallet", "DEMO_SEED_PULLS": "1", "DEMO_WITHDRAWALS": "1"], wait: 3),
            Screen(name: "profile", env: ["DEMO_SCREEN": "profile"]),
            Screen(name: "fairness", env: ["DEMO_SCREEN": "fairness", "DEMO_SEED_PULLS": "1"], wait: 3),
            Screen(name: "proof", env: ["DEMO_SCREEN": "fairness", "DEMO_SEED_PULLS": "1", "DEMO_SHEET": "proof"], wait: 4),
            Screen(name: "username", env: ["DEMO_SCREEN": "username"]),
            Screen(name: "shipments", env: ["DEMO_SCREEN": "shipments"]),
            Screen(name: "how-it-works", env: ["DEMO_SCREEN": "how-it-works"], wait: 3),
        ]
        return s
    }()

    /// Audit findings we accept, each with why. `element` reads "type:<XCUIElement.ElementType raw> '<label>' <frame>",
    /// or "-" when the audit found text with no element (drawn into an image).
    private struct Allowance: Sendable {
        let type: XCUIAccessibilityAuditType
        let matches: @Sendable (_ element: String, _ issue: String) -> Bool
        let why: String
    }

    /// The y of "(x, y, w, h)" in an element description.
    nonisolated private static func frameMinY(_ element: String) -> Double? {
        guard let open = element.lastIndex(of: "(") else { return nil }
        let parts = element[element.index(after: open)...].split(separator: ",")
        return parts.count > 1 ? Double(parts[1].trimmingCharacters(in: .whitespaces)) : nil
    }

    nonisolated private static let packArtText: Set<String> = ["DEUCE", "JACK", "KING", "ACE", "2", "J", "K", "A"]

    nonisolated private static let allowed: [Allowance] = [
        Allowance(type: .dynamicType, matches: { _, _ in true },
                  why: "text size is capped at xxxLarge by design (Akash, 2026-11-09)"),
        Allowance(type: .sufficientElementDescription, matches: { e, _ in e.contains("'$") || e.contains("'-$") || e.contains("'+$") || e.contains("%'") || e.contains("'@") || e.contains("@example") },
                  why: "amounts, percentages, usernames and emails read correctly in VoiceOver"),
        Allowance(type: .hitRegion, matches: { e, _ in e.hasPrefix("type:35 ") || e.hasPrefix("type:34 ") },
                  why: "system pieces: the onboarding ProgressView and TabView(.page)'s page dots"),
        Allowance(type: .contrast, matches: { e, _ in e.hasPrefix("type:9 ") },
                  why: "Signal Green buttons with Vault Black text are 14:1 (the audit samples their glow); disabled buttons are dimmed on purpose"),
        Allowance(type: .contrast, matches: { e, i in i.contains("nearly passed") || packArtText.contains(where: { e.contains("'\($0)'") }) },
                  why: "text printed on decorative art (pack boxes, bottle label cards), inside an element with its own label"),
        Allowance(type: .contrast, matches: { e, _ in e.hasSuffix(" #vanity-description") },
                  why: "the For Her shelf's pack description: measured 5.4:1 (#7A5560 on #F7E9E6) in the capture; the audit flags it only at xxxLarge"),
        Allowance(type: .contrast, matches: { e, _ in e.contains(" · $") },
                  why: "For Her pack tiles: the label (berry on powder rose, 6.8:1) shares its element with the bottle photo the audit samples"),
        Allowance(type: .contrast, matches: { e, _ in e == "-" || e.contains("'COLLECTION'") },
                  why: "symbols with no element of their own, and the Collection title over the lit shelf wall (Bone on Deep Vault, sampled against the lamp)"),
        Allowance(type: .contrast, matches: { e, _ in (frameMinY(e) ?? 0) > 680 },
                  why: "rows scrolling under the pinned buy bar and the tab bar's fade (overlap, not low contrast)"),
        Allowance(type: .hitRegion, matches: { e, _ in e.hasPrefix("type:49 ") },
                  why: "a text field in a 44pt list row (the row is the target, as in Settings)"),
        Allowance(type: .elementDetection, matches: { e, _ in e == "-" },
                  why: "text drawn into decorative art (How it works cards), which the page's own text says"),
    ]

    private var env: [String: String] { ProcessInfo.processInfo.environment }

    func testTour() throws {
        try XCTSkipUnless(env["TOUR"] == "1", "Set TEST_RUNNER_TOUR=1 to run the screen tour.")
        continueAfterFailure = true
        let pass = env["TOUR_PASS"] ?? "default"
        let only = env["TOUR_ONLY"].map { Set($0.split(separator: ",").map(String.init)) }
        var report: [String] = []

        for screen in Self.screens where only?.contains(screen.name) ?? true {
            do {
                let app = XCUIApplication()
                app.launchEnvironment = screen.env.merging(["RIP_API_MODE": "mock"]) { a, _ in a }
                switch pass {
                case "xxxl": app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryXXXL"]
                case "pseudo": app.launchArguments += ["-NSDoubleLocalizedStrings", "YES"]
                default: break
                }
                // The volatility choice is remembered; every capture starts from the default (Classic).
                app.launchArguments += ["-packs.volatility", "classic"]
                app.launch()
                if let id = screen.waitFor {
                    let target = id.hasPrefix("text:")
                        ? app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", String(id.dropFirst(5)))).firstMatch
                        : app.descendants(matching: .any)[id].firstMatch
                    let found = target.waitForExistence(timeout: 45)
                    if !found { report.append("\(screen.name): never showed '\(id)'") }
                }
                Thread.sleep(forTimeInterval: screen.wait)
                attach(app.screenshot(), "\(pass)-\(screen.name)")

                var findings: [String] = []
                if screen.audit {
                    findings += audit(app)
                }
                // Scrolling under the tab bar only matters on tab pages, not in sheets over them.
                // Every scrolled tab page gets an end shot (content under the bars shows only there).
                if screen.env["DEMO_SHEET"] == nil && !screen.name.hasPrefix("how-it-works") && !screen.name.hasPrefix("rip-") {
                    findings += scrollAudit(app)
                    attach(app.screenshot(), "\(pass)-\(screen.name)~end")
                } else if !findings.isEmpty {
                    attach(app.screenshot(), "\(pass)-\(screen.name)~end")
                }
                report += findings.map { "\(screen.name): \($0)" }
                app.terminate()
            }
        }

        let text = XCTAttachment(string: report.isEmpty ? "No findings." : report.joined(separator: "\n"))
        text.name = "\(pass)-findings"
        text.lifetime = .keepAlways
        add(text)
        // Clipped text is reported for review (most is truncation on purpose: a long name in a
        // fixed row ends in "…"), not failed on.
        if env["TOUR_STRICT"] == "1" {
            for line in report where !line.contains("Text clipped") { XCTFail(line) }
        }
    }

    private func attach(_ shot: XCUIScreenshot, _ name: String) {
        let a = XCTAttachment(screenshot: shot)
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    /// Apple's audit (contrast, hit regions, clipped text, labels, traits), collected, not thrown.
    private func audit(_ app: XCUIApplication) -> [String] {
        final class Lines: @unchecked Sendable { var all: [String] = [] }
        let out = Lines()
        let allowed = Self.allowed
        do {
            try app.performAccessibilityAudit { @Sendable issue in
                let element = issue.element.map { e in
                    "type:\(e.elementType.rawValue) '\(e.label)' \(e.frame.integral)" + (e.identifier.isEmpty ? "" : " #\(e.identifier)")
                } ?? "-"
                if allowed.contains(where: { $0.type == issue.auditType && $0.matches(element, issue.compactDescription) }) {
                    return true
                }
                out.all.append("audit \(issue.compactDescription): \(element)")
                return true
            }
        } catch {
            out.all.append("audit failed to run: \(error)")
        }
        return out.all
    }

    /// Scroll the main scroll view to its end; the last element on screen must clear the tab bar
    /// (and the home indicator), and nothing may sit under a pinned bottom bar.
    private func scrollAudit(_ app: XCUIApplication) -> [String] {
        let scroller = [app.scrollViews.firstMatch, app.collectionViews.firstMatch, app.tables.firstMatch].first { $0.exists && $0.isHittable }
        guard let scroller else { return [] }
        var last = ""
        for _ in 0..<12 {
            scroller.swipeUp(velocity: .fast)
            // Cheap: a full debugDescription snapshot times out on busy screens (the Ace's foil animates).
            let now = "\(scroller.frame)"
            let visible = app.staticTexts.allElementsBoundByIndex.last { $0.exists && $0.isHittable }?.label ?? ""
            if visible + now == last { break }
            last = visible + now
        }
        Thread.sleep(forTimeInterval: 0.8)
        let tabBar = app.tabBars.firstMatch
        guard tabBar.exists, tabBar.frame.height > 0 else { return [] }
        let barTop = tabBar.frame.minY
        let texts = app.staticTexts.allElementsBoundByIndex + app.buttons.allElementsBoundByIndex
        // Scrolled to the end, nothing in the scroll view should straddle the bar's top edge.
        let straddling = texts.filter { e in
            e.exists && e.frame.intersects(scroller.frame) && e.frame.minY < barTop - 1 && e.frame.maxY > barTop + 2
        }
        return straddling
            .prefix(3)
            .map { "covered by the tab bar: '\($0.label)' \($0.frame.integral)" }
    }
}
