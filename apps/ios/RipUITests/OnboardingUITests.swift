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

    /// A first launch browses: Packs, a pack and its odds need no account. Rip asks for one in a
    /// sheet (account, then state + 18+, no tour) and comes back to the same pack.
    func testBrowseSignedOutThenSignUpFromRip() {
        XCTAssertTrue(app.tabBars.buttons["Packs"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["account-sign-in"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Continue with Apple"].exists)

        // The personal tabs say what they're for, with Sign in.
        app.tabBars.buttons["Collection"].tap()
        XCTAssertTrue(app.staticTexts["Everything you pull lands here."].waitForExistence(timeout: 5))
        app.tabBars.buttons["Packs"].tap()

        // Open the middle pack; its page and odds are open to everyone.
        let pack = app.buttons.matching(NSPredicate(format: "label CONTAINS ', $'")).firstMatch
        XCTAssertTrue(pack.waitForExistence(timeout: 5))
        openMiddlePack()
        let rip = app.buttons.named("Rip pack")
        XCTAssertTrue(rip.waitForExistence(timeout: 5), app.debugDescription)
        XCTAssertFalse(app.staticTexts["Balance too low"].exists)

        // 1. Account, in a sheet over the pack.
        rip.tap()
        app.buttons["Continue with Apple"].waitAndTap()

        // 2. Before you rip: your state and one switch for 18+ and the Terms.
        XCTAssertTrue(app.navigationBars["BEFORE YOU RIP"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons.named("Continue").isEnabled)
        app.buttons["State, Choose"].waitAndTap()
        app.pickState("Washington")
        app.switches["I'm 18 or older and agree to the Terms and Privacy Policy"].turnOn()
        app.buttons.named("Continue").waitAndTap()
        XCTAssertTrue(app.staticTexts["Not available in Washington yet."].waitForExistence(timeout: 5))
        // The menu reopens at the current choice, so pick a neighbour.
        app.buttons["State, Washington"].tap()
        app.pickState("Virginia")
        app.buttons.named("Continue").waitAndTap()

        // 3. Straight back to the same pack (no tour), signed in: the bar shows the balance.
        XCTAssertTrue(app.buttons.named("Rip pack").waitForExistence(timeout: 8) || app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'and rip'")).firstMatch.exists)
        XCTAssertFalse(app.navigationBars["BEFORE YOU RIP"].exists)
        XCTAssertFalse(app.staticTexts["Pick a pack"].exists)
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Balance'")).firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["account-sign-in"].exists)
    }

    func testEmailSignUpLandsOnBeforeYouRip() {
        app.buttons["account-sign-in"].waitAndTap()
        app.buttons["Continue with email"].waitAndTap()
        app.textFields["Email"].fill("new@example.com\n") // return moves on to the password
        XCTAssertTrue(app.secureTextFields["Password"].hasFocus)
        app.typeText("short")
        app.buttons.named("Continue").tap()
        XCTAssertTrue(app.staticTexts["Password needs at least 8 characters."].waitForExistence(timeout: 5))
        app.secureTextFields["Password"].fill("-and-now-long-enough")
        app.buttons.named("Continue").tap()
        XCTAssertTrue(app.staticTexts["Check your email"].waitForExistence(timeout: 5))
        // Debug builds fill the dev code in. (Not the bar's Sign in, under the sheet.)
        app.buttons.matching(NSPredicate(format: "label ==[c] 'Sign in' AND identifier != 'account-sign-in'")).firstMatch.waitAndTap()
        XCTAssertTrue(app.navigationBars["BEFORE YOU RIP"].waitForExistence(timeout: 5))
    }

    /// Debug shortcut: "user" / "pwd" is a finished account, so the sheet just closes.
    func testDevLoginGoesStraightIn() {
        app.signInWithDevAccount()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Balance'")).firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["Check your email"].exists)
        XCTAssertFalse(app.buttons["account-sign-in"].exists)
    }

    /// Close halfway (account made, no state yet): still browsing, signed in, and Profile can sign out.
    func testCancelMidSignUpThenSignOut() {
        app.buttons["account-sign-in"].waitAndTap()
        app.buttons["Continue with Google"].waitAndTap()
        XCTAssertTrue(app.navigationBars["BEFORE YOU RIP"].waitForExistence(timeout: 5))
        settle()
        app.buttons.named("Close").waitAndTap()
        XCTAssertTrue(app.tabBars.buttons["Packs"].waitForExistence(timeout: 5))
        app.tabBars.buttons["Profile"].tap()
        let signOut = app.buttons["Sign out"]
        for _ in 0..<4 where !signOut.isHittable { app.swipeUp() }
        signOut.waitAndTap()
        app.tabBars.buttons["Packs"].tap()
        XCTAssertTrue(app.buttons["account-sign-in"].waitForExistence(timeout: 5))
    }

    /// The shelf's middle pack: its name under the shelf is the second button with its label.
    private func openMiddlePack() {
        let deadline = Date().addingTimeInterval(5)
        while Date() < deadline {
            let labels = app.buttons.matching(NSPredicate(format: "label CONTAINS ', $'")).allElementsBoundByIndex.map { $0.label }
            if let middle = labels.first(where: { l in labels.filter { $0 == l }.count >= 2 }) {
                app.buttons[middle].firstMatch.tap()
                return
            }
            RunLoop.current.run(until: Date().addingTimeInterval(0.2))
        }
        XCTFail("no pack in the middle of the shelf")
    }
}

private func settle() {
    // Let the step's entrance finish before tapping chrome that's still fading in.
    Thread.sleep(forTimeInterval: 0.8)
}

extension XCUIApplication {
    /// Debug sign-in from the bar's Sign in: "user" / "pwd" is the seeded, finished demo account.
    func signInWithDevAccount() {
        let signIn = buttons["account-sign-in"]
        guard signIn.waitForExistence(timeout: 8) else { return }
        signIn.tap()
        buttons["Continue with email"].waitAndTap()
        textFields["Email"].fill("user\n")
        typeText("pwd")
        buttons.named("Continue").waitAndTap()
    }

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

extension XCUIElementQuery {
    /// An element by its label, ignoring case: the brand's buttons set their titles in caps
    /// (the display face, `.textCase(.uppercase)`), and SwiftUI reports the label as drawn.
    func named(_ label: String) -> XCUIElement {
        matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
    }
}

extension XCUIElement {
    /// A Form switch: tap the switch itself (its right end), not the label.
    func turnOn() {
        XCTAssertTrue(waitForExistence(timeout: 5))
        if (value as? String) != "1" { coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap() }
        XCTAssertEqual(value as? String, "1")
    }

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
        // The pack page is open (its bar title stays empty until the big name scrolls away).
        let packPage = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'Rip pack' OR label CONTAINS[c] 'and rip'")).firstMatch
        XCTAssertTrue(packPage.waitForExistence(timeout: 5), app.debugDescription)
    }
}

/// The Terms changed since the player accepted them: asked again, then the app opens.
final class TermsUpdateUITests: XCTestCase {
    func testOutdatedTermsAskAgainThenOpen() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchEnvironment["RIP_API_MODE"] = "mock"
        app.launchEnvironment["DEMO_SCREEN"] = "packs"
        app.launchEnvironment["DEMO_TERMS"] = "outdated"
        app.launch()

        XCTAssertTrue(app.staticTexts.named("We updated our Terms").waitForExistence(timeout: 5))
        XCTAssertFalse(app.tabBars.buttons["Packs"].exists)
        app.buttons.named("I'm 18 or older and accept").waitAndTap()
        XCTAssertTrue(app.tabBars.buttons["Packs"].waitForExistence(timeout: 5))
    }
}
