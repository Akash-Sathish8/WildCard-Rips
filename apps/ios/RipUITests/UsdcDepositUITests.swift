import XCTest

/// Add funds with USDC against a real local API and a local Solana validator (test mint, no real
/// money). Something on the host must send the exact amount the sheet shows (the USDC end-to-end
/// helper does it by watching for the open deposit), so this only runs when asked:
///
///   TEST_RUNNER_RIP_LIVE_API=http://localhost:4430 TEST_RUNNER_RIP_USDC_ADDRESS=<owner> TEST_RUNNER_RIP_USDC_MINT=<mint> \
///     xcodebuild test ... -only-testing:RipUITests/UsdcDepositUITests
@MainActor
final class UsdcDepositUITests: XCTestCase {
    func testAddFundsWithUsdcIsCreditedFromTheChain() throws {
        let env = ProcessInfo.processInfo.environment
        guard let api = env["RIP_LIVE_API"], let address = env["RIP_USDC_ADDRESS"], let mint = env["RIP_USDC_MINT"] else {
            throw XCTSkip("Set TEST_RUNNER_RIP_LIVE_API, TEST_RUNNER_RIP_USDC_ADDRESS and TEST_RUNNER_RIP_USDC_MINT")
        }
        let app = XCUIApplication()
        app.launchEnvironment = ["RIP_API_MODE": "live", "RIP_API_BASE_URL": api, "RIP_USDC_ADDRESS": address, "RIP_USDC_MINT": mint]
        app.launch()
        if app.buttons["Continue with email"].waitForExistence(timeout: 8) {
            app.buttons["Continue with email"].waitAndTap()
            app.textFields["Email"].fill("user\n")
            app.typeText("pwd")
            app.buttons.named("Continue").waitAndTap()
        }
        XCTAssertTrue(app.tabBars.buttons["Wallet"].waitForExistence(timeout: 15))
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for notNow in [app.buttons["Not Now"], springboard.buttons["Not Now"]] where notNow.waitForExistence(timeout: 3) {
            notNow.tap()
        }
        app.tabBars.buttons["Wallet"].tap()
        button(app, "Add funds").waitAndTap()
        button(app, "$50").waitAndTap()
        keep(app, "usdc-1-amount")
        button(app, "Add $50.00").waitAndTap()

        let amount = app.staticTexts["usdc-amount"]
        XCTAssertTrue(amount.waitForExistence(timeout: 10), "the USDC sheet shows the exact amount")
        XCTAssertTrue(app.descendants(matching: .any)["usdc-address"].exists)
        XCTAssertEqual(app.descendants(matching: .any)["usdc-address"].label, address, "the full address, exactly")
        keep(app, "usdc-2-send")

        // The host sends it; tap "I've sent it" until the sheet closes on the credit.
        let sent = button(app, "I've sent it")
        let deadline = Date().addingTimeInterval(120)
        while sent.exists && Date() < deadline {
            if sent.isHittable { sent.tap() }
            Thread.sleep(forTimeInterval: 6)
        }
        XCTAssertFalse(sent.exists, "credited and closed within 2 minutes")
        keep(app, "usdc-3-credited")
    }

    /// Brand buttons draw their titles in capitals; match the label either way.
    private func button(_ app: XCUIApplication, _ label: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
    }

    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
