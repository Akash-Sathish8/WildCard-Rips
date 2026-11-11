import Foundation

/// Username rules, the same as apps/api/src/community.ts. The app checks the format as you
/// type; the server (and the mock) also refuse reserved and offensive names and taken ones.
enum Username {
    static let minLength = 3
    static let maxLength = 20

    /// Lower-cased, without a leading "@" or spaces.
    static func normalize(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespaces).lowercased()
        if s.hasPrefix("@") { s.removeFirst() }
        return s
    }

    /// A short hint when the format is wrong, nil when it's fine.
    static func formatProblem(_ raw: String) -> String? {
        let s = normalize(raw)
        if s.count < minLength || s.count > maxLength { return "3 to 20 characters." }
        if s.contains(where: { !($0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == ".")) }) {
            return "Letters, numbers, _ and . only."
        }
        if s.hasPrefix(".") || s.hasSuffix(".") || s.contains("..") { return "No dot at the start or end, or two in a row." }
        return nil
    }

    /// Reserved or offensive (the mock's copy of the server list).
    static func isBlocked(_ raw: String) -> Bool {
        let squashed = normalize(raw).filter { $0 != "." && $0 != "_" }
        let leet = String(squashed.map { ["0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t"][$0] ?? $0 })
        return reserved.contains(squashed) || blockedExact.contains(leet)
            || blockedAnywhere.contains { squashed.contains($0) || leet.contains($0) }
    }

    private static let reserved: Set<String> = [
        "admin", "administrator", "root", "support", "help", "staff", "mod", "moderator", "official", "team",
        "wildcard", "wildcardrips", "rip", "rips", "system", "security", "billing", "payments", "apple", "google",
        "null", "undefined", "me", "you", "everyone", "anonymous", "deleted", "test", "owner", "ceo", "founder",
    ]
    private static let blockedAnywhere = [
        "fuck", "shit", "cunt", "bitch", "pussy", "whore", "slut", "nigger", "nigga", "faggot", "retard", "nazi", "hitler",
        "kike", "tranny", "chink", "porn", "penis", "vagina", "rapist",
    ]
    private static let blockedExact: Set<String> = ["dick", "cock", "cum", "anal", "sex", "rape", "spic", "fag", "ass", "tits", "nude", "nudes"]
}
