import XCTest

/// Hidden categories against a real local API (the mock only knows fragrances). The signed-in
/// demo user has Makeup and Bags switched on (`ops flag:user demo@rip.local category:makeup on`):
/// For Her gets a category row, each category its own vanity shelf, and a makeup pack rips.
///
///   TEST_RUNNER_RIP_LIVE_API=http://localhost:4420 xcodebuild test ... -only-testing:RipUITests/CategoryRowUITests
///
/// Skipped without TEST_RUNNER_RIP_LIVE_API. Screenshots are kept as attachments.
@MainActor
final class CategoryRowUITests: XCTestCase {
    func testForHerCategoryRowAndAMakeupRip() throws {
        guard let api = ProcessInfo.processInfo.environment["RIP_LIVE_API"] else {
            throw XCTSkip("Set TEST_RUNNER_RIP_LIVE_API to a local API with Makeup and Bags flagged on for demo@rip.local")
        }
        let app = XCUIApplication()
        // DEMO_SHELF, not a -packs.shelf launch argument: an argument would pin the stored shelf.
        app.launchEnvironment = ["RIP_API_MODE": "live", "RIP_API_BASE_URL": api, "DEMO_SHELF": "fragrances:him"]
        app.launch()

        // Debug sign-in: user / pwd is the seeded demo account.
        if app.buttons["Continue with email"].waitForExistence(timeout: 8) {
            app.buttons["Continue with email"].waitAndTap()
            app.textFields["Email"].fill("user\n")
            app.typeText("pwd")
            app.buttons.named("Continue").waitAndTap()
        }
        XCTAssertTrue(app.tabBars.buttons["Packs"].waitForExistence(timeout: 15))
        // The simulator offers to save the (test) password: decline it.
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for notNow in [app.buttons["Not Now"], springboard.buttons["Not Now"]] where notNow.waitForExistence(timeout: 3) {
            notNow.tap()
        }

        // For Him: one category, no row.
        XCTAssertTrue(app.buttons["For Her"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Makeup"].exists)
        app.buttons["For Her"].tap()
        XCTAssertTrue(app.buttons["Makeup"].waitForExistence(timeout: 5), "For Her has a category row")
        XCTAssertTrue(app.buttons["Bags"].exists)
        keep(app, "for-her-fragrances")

        app.buttons["Makeup"].tap()
        XCTAssertTrue(app.buttons["View pack, $15.00"].waitForExistence(timeout: 5))
        keep(app, "makeup-shelf")

        app.buttons["Bags"].tap()
        XCTAssertTrue(app.buttons["View pack, $100.00"].waitForExistence(timeout: 5))
        keep(app, "bags-shelf")

        // The Vault tab: every category, a For Him filter, one category's packs.
        app.buttons["Vault"].tap()
        // A previous run may have left a category picked: start from All.
        // The look cross-fades (For Her -> Vault) under a snapshot window: wait until it's gone.
        let all = app.scrollViews.buttons["All"]
        XCTAssertTrue(all.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 1.5)
        // Chips in a horizontal scroll inside the page's scroll report not hittable to XCUITest;
        // tap where they are drawn (a missed tap fails the checks below).
        all.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.buttons["Golf"].waitForExistence(timeout: 5), "Vault lists every category")
        XCTAssertTrue(app.staticTexts["GOLD & SILVER"].exists || app.buttons["Gold & Silver"].exists)
        keep(app, "vault-all")
        app.scrollViews.buttons["Golf"].coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Golf Deuce'")).firstMatch.waitForExistence(timeout: 5))
        keep(app, "vault-golf")
        // Men's wallets sit under For Him.
        app.buttons["For Him"].tap()
        XCTAssertTrue(app.buttons["Wallets"].waitForExistence(timeout: 5))
        app.buttons["For Her"].tap()

        // A makeup Deuce: open it, rip it, and see the reveal.
        app.buttons["Makeup"].tap()
        app.buttons["View pack, $15.00"].waitAndTap()
        let rip = app.buttons.matching(NSPredicate(format: "label BEGINSWITH[c] 'Rip'")).firstMatch
        XCTAssertTrue(rip.waitForExistence(timeout: 8))
        keep(app, "makeup-pack")
        rip.tap()
        Thread.sleep(forTimeInterval: 6)
        keep(app, "makeup-opening")
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Keep'")).firstMatch.waitForExistence(timeout: 40))
        keep(app, "makeup-reveal")
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        Thread.sleep(forTimeInterval: 1.2)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
