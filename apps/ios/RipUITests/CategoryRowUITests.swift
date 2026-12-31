import XCTest

/// Every category against a real local API (the mock only knows fragrances): each has its own tab of
/// boxes, the Vault tab has everything, and a bags pack says "Not available yet".
///
///   TEST_RUNNER_RIP_LIVE_API=http://localhost:4420 xcodebuild test ... -only-testing:RipUITests/CategoryRowUITests
///
/// Skipped without TEST_RUNNER_RIP_LIVE_API. Screenshots are kept as attachments.
@MainActor
final class CategoryRowUITests: XCTestCase {
    func testATabForEachCategoryAndTheVault() throws {
        guard let api = ProcessInfo.processInfo.environment["RIP_LIVE_API"] else {
            throw XCTSkip("Set TEST_RUNNER_RIP_LIVE_API to a seeded local API")
        }
        let app = XCUIApplication()
        // DEMO_SHELF, not a -packs.shelf launch argument: an argument would pin the stored shelf.
        app.launchEnvironment = ["RIP_API_MODE": "live", "RIP_API_BASE_URL": api, "DEMO_SHELF": "fragrances:him"]
        app.launch()

        // Debug sign-in: user / pwd is the seeded demo account.
        app.signInWithDevAccount()
        XCTAssertTrue(app.tabBars.buttons["Packs"].waitForExistence(timeout: 15))
        // The simulator offers to save the (test) password: decline it.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for notNow in [app.buttons["Not Now"], springboard.buttons["Not Now"]] where notNow.waitForExistence(timeout: 3) {
            notNow.tap()
        }

        // Tabs in a horizontal scroll inside the page's scroll report not hittable to XCUITest: tap
        // where they are drawn (a missed tap fails the check after it). The row centres each pick,
        // so the next one along is always in view.
        func tab(_ name: String) {
            let button = app.buttons[name].firstMatch
            XCTAssertTrue(button.waitForExistence(timeout: 10), name)
            button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            XCTAssertTrue(button.wait(for: \.isSelected, toEqual: true, timeout: 5), "\(name) is picked")
            Thread.sleep(forTimeInterval: 0.6)
        }
        XCTAssertTrue(app.buttons["Colognes"].waitForExistence(timeout: 10))
        for gone in ["For Him", "For Her", "Fragrances"] { XCTAssertFalse(app.buttons[gone].exists, gone) }
        for (name, first) in [("Perfumes", "$15.00"), ("Makeup", "$15.00"), ("Wallets", "$75.00"), ("Tech", "$50.00"), ("Golf", "$50.00"), ("LEGO", "$25.00"), ("Bags", "$100.00")] {
            tab(name)
            XCTAssertTrue(app.buttons["Deuce, \(first)"].waitForExistence(timeout: 5), "\(name): its boxes")
            keep(app, "tab-\(name.lowercased())")
        }

        // A bags Deuce: its page, where Rip pack is "Not available yet".
        app.buttons["Deuce, $100.00"].firstMatch.waitAndTap()
        XCTAssertTrue(app.staticTexts["Not available yet"].waitForExistence(timeout: 8))
        XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] 'Rip'")).firstMatch.exists)
        app.navigationBars.buttons.firstMatch.tap()

        // The Vault: always in view, every tab's packs.
        tab("Vault")
        for name in ["Colognes", "Perfumes", "Makeup"] {
            XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "\(name) Deuce")).firstMatch.waitForExistence(timeout: 5), "Vault has \(name)")
        }
        keep(app, "vault")
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        Thread.sleep(forTimeInterval: 1.2)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
