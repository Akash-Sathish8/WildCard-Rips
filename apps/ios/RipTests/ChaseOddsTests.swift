import Foundation
import Testing
@testable import Rip

/// The fixed chase lines match the web (apps/web/src/lib/volatility.ts chaseOddsLines).
@Suite struct ChaseOddsTests {
    private let consoles = Noun(one: "console", many: "consoles")

    @Test func oneGroup() {
        #expect(chaseOddsLines([ChaseGroupOdds(group: "new", oneIn: 500, items: 1)], noun: consoles) == ["Any console: 1 in 500"])
        #expect(chaseOddsLines([ChaseGroupOdds(group: "new", oneIn: 1000, items: 3)], noun: consoles) == ["Any console: 1 in 1,000 · each of 3: 1 in 3,000"])
    }

    @Test func twoGroupsEachOnItsOwnLine() {
        let groups = [ChaseGroupOdds(group: "new", oneIn: 500, items: 3), ChaseGroupOdds(group: "retro", oneIn: 200, items: 8)]
        #expect(chaseOddsLines(groups, noun: consoles) == ["Any new console: 1 in 500 · each of 3: 1 in 1,500", "Any retro console: 1 in 200 · each of 8: 1 in 1,600"])
    }
}
