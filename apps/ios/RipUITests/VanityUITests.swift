import XCTest

/// For Her's vanity shelf: switching shelves swaps the box carousel for the mirrored shelf and
/// back, the pack tiles move the shelf, and leaving and returning to the tab keeps the look.
@MainActor
final class VanityUITests: XCTestCase {
    func testShelfSwitchesAndPicker() {
        let app = XCUIApplication()
        app.launchEnvironment = ["RIP_API_MODE": "mock", "DEMO_SCREEN": "packs", "DEMO_AUDIENCE": "him"]
        app.launchArguments += ["-packs.volatility", "classic"]
        app.launch()

        let viewPack = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'View pack, '")).firstMatch
        let forHer = app.buttons["For Her"]
        XCTAssertTrue(forHer.waitForExistence(timeout: 15))
        // For Him: the box carousel (its View pack button is hidden from VoiceOver; the name opens it).
        XCTAssertFalse(viewPack.exists)

        forHer.tap()
        XCTAssertTrue(viewPack.waitForExistence(timeout: 5), "For Her shows the vanity shelf")
        XCTAssertEqual(viewPack.label, "View pack, $15.00")
        pause()

        // A tile brings its pack to the middle of the shelf.
        app.buttons["Ace, $250.00"].firstMatch.tap()
        XCTAssertTrue(app.buttons["View pack, $250.00"].waitForExistence(timeout: 5))
        pause()

        // Away and back: the For Her look comes back with the tab.
        app.tabBars.buttons["Wallet"].tap()
        pause()
        app.tabBars.buttons["Packs"].tap()
        XCTAssertTrue(app.buttons["View pack, $250.00"].waitForExistence(timeout: 5))
        pause()

        // Into the pack: the mirror page, then back.
        app.buttons["View pack, $250.00"].tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'Rip'")).firstMatch.waitForExistence(timeout: 8))
        pause()
        app.navigationBars.buttons.firstMatch.tap()
        pause()

        app.buttons["For Him"].tap()
        XCTAssertTrue(viewPack.waitForNonExistence(timeout: 5), "For Him goes back to the box carousel")
        pause()
    }

    /// Long enough to see each step settle when recording (TEST_RUNNER_VANITY_PAUSE seconds).
    private func pause() {
        let s = ProcessInfo.processInfo.environment["VANITY_PAUSE"].flatMap(Double.init) ?? 0.4
        Thread.sleep(forTimeInterval: s)
    }
}
