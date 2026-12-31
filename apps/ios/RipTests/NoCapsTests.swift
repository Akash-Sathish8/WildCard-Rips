import CryptoKit
import Foundation
import Testing

/// "Joker", never "JOKER": names and labels show as written, as on the web (apps/web/test/no-caps.test.ts).
/// Only LEGO and the Wildcard logo are in capitals.
@Suite struct NoCapsTests {
    private static let ios = URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()

    private func sources() throws -> [(name: String, text: String)] {
        let files = FileManager.default.enumerator(at: Self.ios.appending(path: "Rip"), includingPropertiesForKeys: nil)?.compactMap { $0 as? URL } ?? []
        let swift = try files.filter { $0.pathExtension == "swift" }.map { ($0.lastPathComponent, try String(contentsOf: $0, encoding: .utf8)) }
        try #require(swift.count > 50)
        return swift
    }

    @Test func noStyleTurnsTextIntoCapitals() throws {
        let caps = try sources().filter { $0.text.range(of: #"textCase\(\s*\.uppercase|[sS]mallCaps|\.uppercase\b"#, options: .regularExpression) != nil }
        #expect(caps.map(\.name) == [])
    }

    /// First letters and state codes only.
    @Test func noNameIsPutInCapitals() throws {
        let allowed = ["words.prefix(1).uppercased()", "expected.prefix(1).uppercased()", ".first.map { String($0).uppercased() }",
                       "region.uppercased()", "code.uppercased()", ".map(String.init).joined().uppercased()"]
        for (name, text) in try sources() {
            for line in text.split(separator: "\n") where line.contains("uppercased(") || line.contains("localizedUppercase") {
                #expect(allowed.contains { line.contains($0) }, "\(name): \(line.trimmingCharacters(in: .whitespaces))")
            }
        }
    }

    @Test func noLabelIsWrittenInCapitals() throws {
        // Two or more words, or one of four letters and up, in capitals, in something shown.
        let shown = #"\b(Text|Label|Button|Link|Toggle|Section|navigationTitle|brandNavigationTitle)\(\s*"(?!LEGO)[A-Z]{2,}([ A-Z]{2,})[^a-z"]*""#
        for (name, text) in try sources() {
            #expect(text.range(of: shown, options: .regularExpression) == nil, "\(name)")
        }
    }

    /// The badges with words in them are the kit's, redrawn in sentence case.
    @Test(arguments: ["Status/Vaulted_Tile", "Status/SoldBack_Ring", "Status/Shipped_Tile", "Hits/BigW_Holo", "Hits/BigW_Volt", "Hits/KingPull_Burst"])
    func theBadgesAreTheKits(_ badge: String) throws {
        let kit = Self.ios.appending(path: "../../brand/wildcard-kit-v1/06_Stamps_Submarks")
        let name = String(badge.split(separator: "/")[1])
        for end in [".png", "@2x.png"] {
            let ours = try Data(contentsOf: Self.ios.appending(path: "Rip/Resources/Assets.xcassets/\(name).imageset/\(name)\(end)"))
            #expect(SHA256.hash(data: ours) == SHA256.hash(data: try Data(contentsOf: kit.appending(path: "\(badge)\(end)"))), "\(name)\(end)")
        }
    }
}
