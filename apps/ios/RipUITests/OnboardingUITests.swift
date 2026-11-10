import XCTest

/// Drives the onboarding flow with real taps against the in-memory API.
final class OnboardingUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchEnvironment["RIP_API_MODE"] = "mock"
        app.launch()
    }

    func testAppleSignUpThroughToPacks() {
        // 1. Account
        app.buttons["Continue with Apple"].waitAndTap()

        // 2. About you: Apple shared the name, so it's prefilled; the birthday is not.
        XCTAssertTrue(app.navigationBars["About you"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.textFields.element(boundBy: 0).value as? String, "Jordan")
        XCTAssertEqual(app.textFields.element(boundBy: 1).value as? String, "Ellis")
        XCTAssertTrue(app.staticTexts["You must be 18 or older."].exists)
        XCTAssertFalse(app.buttons["Continue"].isEnabled)
        app.buttons["Add birthday"].waitAndTap()
        // The system date wheel; it stops at 18 years ago, so there's no under-18 date to pick.
        let year = app.datePickers.pickerWheels.element(boundBy: 2)
        XCTAssertTrue(year.waitForExistence(timeout: 3))
        year.adjust(toPickerWheelValue: "1996")
        app.buttons["Continue"].waitAndTap()

        // 3. Address, typed by hand, first in a blocked state.
        XCTAssertTrue(app.navigationBars["Home address"].waitForExistence(timeout: 5))
        app.textFields["Street address"].fill("1 Pike St\n") // return moves on: apt, city, ZIP
        app.typeText("\n")
        app.typeText("Seattle\n")
        app.typeText("98101")
        app.swipeDown() // put the keyboard away to reach the state picker
        app.buttons["State, Choose"].waitAndTap()
        app.pickState("Washington")
        app.buttons["Continue"].waitAndTap()
        XCTAssertTrue(app.staticTexts["Not available in Washington yet."].waitForExistence(timeout: 5))
        // The menu reopens at the current choice, so pick a neighbour.
        app.buttons["State, Washington"].tap()
        app.pickState("Virginia")
        app.buttons["Continue"].waitAndTap()

        // 4. How it works: five pages, including the authenticity receipt.
        XCTAssertTrue(app.staticTexts["Pick a pack"].waitForExistence(timeout: 5))
        for _ in 0..<3 { app.buttons["Next"].waitAndTap() }
        XCTAssertTrue(app.staticTexts["Verified real"].waitForExistence(timeout: 3))
        app.buttons["Next"].waitAndTap()
        XCTAssertTrue(app.staticTexts["Provable Odds"].waitForExistence(timeout: 3))
        app.buttons["Start ripping"].waitAndTap()

        // 5. Packs
        XCTAssertTrue(app.tabBars.buttons["Packs"].waitForExistence(timeout: 5))
    }

    func testEmailSignUpLandsOnAboutYou() {
        app.buttons["Continue with email"].waitAndTap()
        app.textFields["Email"].fill("new@example.com\n") // return moves on to the password
        XCTAssertTrue(app.secureTextFields["Password"].hasFocus)
        app.typeText("short")
        app.buttons["Continue"].tap()
        XCTAssertTrue(app.staticTexts["Password needs at least 8 characters."].waitForExistence(timeout: 5))
        app.secureTextFields["Password"].fill("-and-now-long-enough")
        app.buttons["Continue"].tap()
        XCTAssertTrue(app.staticTexts["Check your email"].waitForExistence(timeout: 5))
        // Debug builds fill the dev code in.
        app.buttons["Sign in"].waitAndTap()
        XCTAssertTrue(app.navigationBars["About you"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.textFields.element(boundBy: 0).value as? String, "Required") // nothing to prefill from email
    }

    /// Debug shortcut: "user" / "pwd" goes straight to the app, no code, no onboarding.
    func testDevLoginGoesStraightIn() {
        app.buttons["Continue with email"].waitAndTap()
        app.textFields["Email"].fill("user\n")
        app.typeText("pwd")
        app.buttons["Continue"].waitAndTap()
        XCTAssertTrue(app.tabBars.buttons["Packs"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["Check your email"].exists)
    }

    func testSignOutMidFlowReturnsToAccount() {
        app.buttons["Continue with Google"].waitAndTap()
        XCTAssertTrue(app.navigationBars["About you"].waitForExistence(timeout: 5))
        settle()
        app.buttons["More"].tap()
        app.buttons["Sign out"].waitAndTap()
        XCTAssertTrue(app.buttons["Continue with Apple"].waitForExistence(timeout: 5))
    }

    func testDeleteAccountMidFlowAsksFirstThenReturnsToAccount() {
        app.buttons["Continue with Google"].waitAndTap()
        XCTAssertTrue(app.navigationBars["About you"].waitForExistence(timeout: 5))
        settle()
        app.buttons["More"].tap()
        app.buttons["Delete account"].waitAndTap()
        // The system dialog says what is given up; a new mock account starts with a balance.
        XCTAssertTrue(app.staticTexts["Delete your account?"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "This can't be undone.")).firstMatch.exists)
        app.buttons["Delete account"].waitAndTap()
        XCTAssertTrue(app.buttons["Continue with Apple"].waitForExistence(timeout: 5))
    }
}

private func settle() {
    // Let the step's entrance finish before tapping chrome that's still fading in.
    Thread.sleep(forTimeInterval: 0.8)
}

private extension XCUIApplication {
    /// The state menu builds its rows lazily, so scroll until the state shows up.
    func pickState(_ name: String) {
        let row = buttons[name]
        let list = collectionViews.firstMatch
        XCTAssertTrue(list.waitForExistence(timeout: 3))
        var swipes = 0
        while list.exists && !row.isHittable && swipes < 12 {
            list.swipeUp(velocity: .slow)
            swipes += 1
        }
        row.tap()
    }
}

private extension XCUIElement {
    /// Tap until the field has keyboard focus, then type into it.
    func fill(_ text: String) {
        XCTAssertTrue(waitForExistence(timeout: 5))
        for _ in 0..<3 where !hasFocus {
            tap()
            Thread.sleep(forTimeInterval: 0.3)
        }
        typeText(text)
    }

    var hasFocus: Bool { (value(forKey: "hasKeyboardFocus") as? Bool) ?? false }

    func waitAndTap(timeout: TimeInterval = 5, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(waitForExistence(timeout: timeout), "\(self) never appeared", file: file, line: line)
        tap()
    }
}

/// The Packs shelf: tap a neighbour to bring it to the middle, tap again to open it.
final class ShelfUITests: XCTestCase {
    func testTapNeighbourThenOpen() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["RIP_API_MODE"] = "mock"
        app.launchEnvironment["DEMO_SCREEN"] = "packs"
        app.launchEnvironment["DEMO_AUDIENCE"] = "him"
        app.launch()

        let jack = app.buttons["Jack, $25.00"].firstMatch
        XCTAssertTrue(jack.waitForExistence(timeout: 5))
        XCTAssertEqual(app.buttons.matching(identifier: "Deuce, $15.00").count, 2) // the box and the name
        jack.tap()
        // Jack is in the middle now: its name shows under the shelf.
        let deadline = Date().addingTimeInterval(3)
        while app.buttons.matching(identifier: "Jack, $25.00").count < 2, Date() < deadline { RunLoop.current.run(until: Date().addingTimeInterval(0.1)) }
        XCTAssertEqual(app.buttons.matching(identifier: "Jack, $25.00").count, 2)
        app.buttons["Jack, $25.00"].firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Jack"].waitForExistence(timeout: 5))
    }
}
