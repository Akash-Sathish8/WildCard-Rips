import XCTest

/// End to end against a real API in Stripe test mode: dev login, Add funds, pay in Stripe's sheet
/// with the 4242 test card, and see the balance go up once the webhook lands.
///
/// Skipped unless the API is given, since it needs the local API with PAYMENTS_PROVIDER=stripe
/// and `stripe listen` forwarding webhooks to it:
///
///     TEST_RUNNER_RIP_E2E_API_BASE_URL=http://localhost:4001 xcodebuild test \
///       -only-testing:RipUITests/CardDepositUITests ...
final class CardDepositUITests: XCTestCase {
    func testCardDepositCreditsBalance() throws {
        guard let base = ProcessInfo.processInfo.environment["RIP_E2E_API_BASE_URL"] else {
            throw XCTSkip("Set TEST_RUNNER_RIP_E2E_API_BASE_URL to run against a Stripe test-mode API")
        }
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["RIP_API_MODE"] = "live"
        app.launchEnvironment["RIP_API_BASE_URL"] = base
        app.launch()

        // Signed out: the debug-only login goes straight in as the seeded demo account.
        if app.buttons["Continue with email"].waitForExistence(timeout: 8) {
            app.buttons["Continue with email"].tap()
            let email = app.textFields["Email"]
            XCTAssertTrue(email.waitForExistence(timeout: 5))
            email.tap()
            email.typeText("user\n")
            app.typeText("pwd")
            app.buttons["Continue"].tap()
        }
        let walletTab = app.tabBars.buttons["Wallet"]
        XCTAssertTrue(walletTab.waitForExistence(timeout: 10))
        dismissSavePassword(app)
        walletTab.tap()
        XCTAssertTrue(app.navigationBars["Wallet"].waitForExistence(timeout: 5) || app.staticTexts["Wallet"].waitForExistence(timeout: 5))

        let dollars = NSPredicate(format: "label MATCHES %@", #"^\$[0-9,]+\.[0-9]{2}$"#)
        let balanceText = app.staticTexts.matching(dollars).firstMatch
        XCTAssertTrue(balanceText.waitForExistence(timeout: 10))
        let before = cents(balanceText.label)

        app.buttons["Add funds"].firstMatch.tap()
        app.buttons["$25"].firstMatch.tapWhenReady()
        app.buttons["Add $25.00"].tapWhenReady()

        // Stripe's sheet.
        let number = app.textFields["Card number"]
        if !number.waitForExistence(timeout: 15) {
            attach(app, "payment sheet")
            // Some layouts list methods first.
            app.buttons["Card"].firstMatch.tapWhenReady()
        }
        XCTAssertTrue(number.waitForExistence(timeout: 10))
        attach(app, "payment sheet")
        number.tap()
        number.typeText("4242424242424242")
        app.typeText("1234")   // MM/YY: focus moves on by itself
        app.typeText("123")    // CVC
        let zip = app.textFields["ZIP"]
        if zip.waitForExistence(timeout: 2) {
            if !zip.hasFocus { zip.tap() }
            zip.typeText("27514")
        }
        let pay = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Pay'")).firstMatch
        XCTAssertTrue(pay.waitForExistence(timeout: 5))
        attach(app, "card filled")
        pay.tap()

        // Back in the app: the sheet closes once the deposit is credited, and the wallet reloads.
        let expected = format(before + 2_500)
        let credited = app.staticTexts[expected]
        if !credited.waitForExistence(timeout: 40) { attach(app, "after paying") }
        XCTAssertTrue(credited.exists, "Wallet should show \(expected)")
        attach(app, "credited")
    }

    /// iOS offers to save the typed password; it covers the tab bar. Shown by the app or by SpringBoard.
    private func dismissSavePassword(_ app: XCUIApplication) {
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for host in [app, springboard] {
            let notNow = host.buttons["Not Now"]
            if notNow.waitForExistence(timeout: 3) {
                notNow.tap()
                return
            }
        }
    }

    private func cents(_ label: String) -> Int {
        let digits = label.filter(\.isNumber)
        return Int(digits) ?? -1
    }

    private func format(_ cents: Int) -> String {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.locale = Locale(identifier: "en_US")
        return f.string(from: NSNumber(value: Double(cents) / 100))!
    }

    private func attach(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
        let tree = XCTAttachment(string: app.debugDescription)
        tree.name = "\(name) tree"
        tree.lifetime = .keepAlways
        add(tree)
    }
}

private extension XCUIElement {
    func tapWhenReady(timeout: TimeInterval = 8) {
        XCTAssertTrue(waitForExistence(timeout: timeout), "\(self) never appeared")
        let deadline = Date().addingTimeInterval(timeout)
        while !isHittable && Date() < deadline { Thread.sleep(forTimeInterval: 0.2) }
        tap()
    }

    var hasFocus: Bool { (value(forKey: "hasKeyboardFocus") as? Bool) ?? false }
}
