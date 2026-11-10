import Foundation

/// Integer cents. The API sends money as a decimal string ("2500" = $25.00);
/// it never touches floating point anywhere in the app.
struct Cents: Hashable, Comparable, Sendable, Codable, CustomStringConvertible {
    let value: Int64

    init(_ value: Int64) { self.value = value }

    static let zero = Cents(0)
    /// Deposit limits, matching the server (`MIN_DEPOSIT_CENTS` / `MAX_DEPOSIT_CENTS`).
    static let minDeposit = Cents(1_000)
    static let maxDeposit = Cents(1_000_000)

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        let raw = try container.decode(String.self)
        guard let v = Int64(raw) else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Cents must be an integer string, got \"\(raw)\"")
        }
        value = v
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(String(value))
    }

    static func < (a: Cents, b: Cents) -> Bool { a.value < b.value }
    static func + (a: Cents, b: Cents) -> Cents { Cents(a.value + b.value) }
    static func - (a: Cents, b: Cents) -> Cents { Cents(a.value - b.value) }

    /// value * bps / 10000, rounded toward zero (matches the server).
    func applying(bps: Int) -> Cents { Cents(value * Int64(bps) / 10_000) }

    /// "$1,234.56", "-$0.05". Integer formatting only.
    var formatted: String {
        let negative = value < 0
        let abs = negative ? -value : value
        let dollars = abs / 100
        let rem = abs % 100
        var digits = String(dollars)
        var grouped = ""
        while digits.count > 3 {
            grouped = "," + digits.suffix(3) + grouped
            digits = String(digits.dropLast(3))
        }
        grouped = digits + grouped
        return "\(negative ? "-" : "")$\(grouped).\(rem < 10 ? "0" : "")\(rem)"
    }

    /// Drops ".00" on whole-dollar amounts ("$25", "$3,050"); keeps real cents ("$22.69").
    var formattedCompact: String {
        let full = formatted
        return value % 100 == 0 ? String(full.dropLast(3)) : full
    }

    var description: String { formatted }

    /// Parses "25", "25.5", "25.50", "$1,000". Rejects more than two decimals.
    static func parse(_ input: String) -> Cents? {
        let s = input.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "$", with: "").replacingOccurrences(of: ",", with: "")
        let parts = s.split(separator: ".", omittingEmptySubsequences: false)
        guard (1...2).contains(parts.count), let whole = Int64(parts[0]), whole >= 0 else { return nil }
        var frac: Int64 = 0
        if parts.count == 2 {
            let f = parts[1]
            guard (1...2).contains(f.count), f.allSatisfy(\.isNumber), let fv = Int64(f) else { return nil }
            frac = f.count == 1 ? fv * 10 : fv
        }
        return Cents(whole * 100 + frac)
    }
}

enum Ratio {
    /// "90.2%" from basis points.
    static func percent(bps: Int, decimals: Int = 1) -> String {
        let scaled = Double(bps) / 100
        return String(format: "%.\(decimals)f%%", scaled)
    }

    /// "1.25%" from parts per million; shows "<0.01%" for tiny odds.
    static func percent(ppm: Int) -> String {
        if ppm == 0 { return "0%" }
        if ppm < 100 { return "<0.01%" }
        let pct = Double(ppm) / 10_000
        return pct >= 10 ? String(format: "%.1f%%", pct) : String(format: "%.2f%%", pct)
    }

    /// "1 in 48" style odds.
    static func oneIn(ppm: Int) -> String {
        guard ppm > 0 else { return "—" }
        let n = (1_000_000 + ppm / 2) / ppm
        return "1 in \(n.formatted())"
    }
}
