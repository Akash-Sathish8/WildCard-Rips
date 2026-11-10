import XCTest

/// The vault opening on its own (DEMO_SCREEN=vault-open): it plays through to the bottle,
/// and a tap skips straight there.
final class VaultOpeningUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchEnvironment["RIP_API_MODE"] = "mock"
        app.launchEnvironment["DEMO_SCREEN"] = "vault-open"
    }

    /// The opening reads as one element; its label changes once the bottle is out.
    private var opened: XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Vault open.")).firstMatch
    }

    func testPlaysThroughToTheBottle() {
        // A common: no climb, so the shortest full run.
        app.launchEnvironment["DEMO_RARITY"] = "common"
        app.launch()
        XCTAssertFalse(opened.exists)
        XCTAssertTrue(opened.waitForExistence(timeout: 20))
        XCTAssertTrue(opened.label.hasSuffix("Common"))
    }

    func testTapSkipsToTheBottle() {
        // A legendary takes the longest to play; skipped, it's there at once.
        app.launchEnvironment["DEMO_RARITY"] = "legendary"
        app.launch()
        // Mid-countdown.
        Thread.sleep(forTimeInterval: 3)
        XCTAssertFalse(opened.exists)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        XCTAssertTrue(opened.waitForExistence(timeout: 2.5))
        XCTAssertTrue(opened.label.hasSuffix("Legendary"))
    }
}
