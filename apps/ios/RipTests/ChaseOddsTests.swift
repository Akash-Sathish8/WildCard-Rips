import Foundation
import Testing
@testable import Rip

/// The fixed chase line matches the web (apps/web/src/lib/volatility.ts chaseOddsLine).
@Suite struct ChaseOddsTests {
    private let consoles = Noun(one: "console", many: "consoles")

    @Test func oneChaseItem() {
        #expect(chaseOddsLine(oneIn: 500, count: 1, noun: consoles) == "Any console: 1 in 500")
    }

    @Test func splitBetweenSeveral() {
        #expect(chaseOddsLine(oneIn: 500, count: 3, noun: consoles) == "Any console: 1 in 500 · each of 3 consoles: 1 in 1,500")
        #expect(chaseOddsLine(oneIn: 1000, count: 3, noun: consoles) == "Any console: 1 in 1,000 · each of 3 consoles: 1 in 3,000")
    }
}
