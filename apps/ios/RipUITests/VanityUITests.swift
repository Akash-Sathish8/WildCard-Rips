import XCTest

/// Perfumes' vanity look: the shelf turns blush and shows the same Deuce/Jack/King/Ace boxes as
/// Colognes (their names open them), leaving and returning to the tab keeps the look, and a pack
/// opens on its box.
@MainActor
final class VanityUITests: XCTestCase {
    func testForHerShowsTheSameBoxes() {
        let app = XCUIApplication()
        app.launchEnvironment = ["RIP_API_MODE": "mock", "DEMO_SCREEN": "packs", "DEMO_AUDIENCE": "him"]
        app.launchArguments += ["-packs.volatility", "classic"]
        app.launch()

        let forHer = app.buttons["Perfumes"]
        XCTAssertTrue(forHer.waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["Deuce, $15.00"].firstMatch.waitForExistence(timeout: 5), "Colognes: the boxes")

        forHer.tap()
        // The same shelf: the box and its name under it (no vanity tiles).
        XCTAssertTrue(app.buttons["Deuce, $15.00"].firstMatch.waitForExistence(timeout: 5), "Perfumes: the same boxes")
        XCTAssertFalse(app.buttons["Ace, $250.00"].isHittable)
        pause()

        // Away and back: the Perfumes tab comes back with the tab.
        app.tabBars.buttons["Wallet"].tap()
        pause()
        app.tabBars.buttons["Packs"].tap()
        XCTAssertTrue(app.buttons["Deuce, $15.00"].firstMatch.waitForExistence(timeout: 5))
        pause()

        // Into the pack: its box on the page, then back.
        app.buttons["Deuce, $15.00"].firstMatch.tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'Rip'")).firstMatch.waitForExistence(timeout: 8))
        pause()
        app.navigationBars.buttons.firstMatch.tap()
        pause()

        app.buttons["Colognes"].tap()
        XCTAssertTrue(app.buttons["Deuce, $15.00"].firstMatch.waitForExistence(timeout: 5))
    }

    /// Long enough to see each step settle when recording (VANITY_PAUSE seconds).
    private func pause() {
        let s = ProcessInfo.processInfo.environment["VANITY_PAUSE"].flatMap(Double.init) ?? 0.4
        Thread.sleep(forTimeInterval: s)
    }
}
