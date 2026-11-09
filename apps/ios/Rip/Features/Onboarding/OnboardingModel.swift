import Foundation

/// The first-run flow, in order. Account comes first; the rest resume where the user left off.
enum OnboardingStep: Int, CaseIterable, Comparable, Sendable {
    case account, about, address, howItWorks

    static func < (a: Self, b: Self) -> Bool { a.rawValue < b.rawValue }

    /// Where to start (or resume) for this user. Nil means signed out.
    static func first(for user: User?) -> OnboardingStep {
        guard let user else { return .account }
        if user.legalName == nil || user.dateOfBirth == nil { return .about }
        if user.address == nil { return .address }
        return .howItWorks
    }

    /// Position in the progress bar. The account step sits outside it.
    var progressIndex: Int? {
        switch self {
        case .account: nil
        case .about: 0
        case .address: 1
        case .howItWorks: 2
        }
    }

    static let progressCount = 3
}

// MARK: - Birthday

/// Birthday helpers around the system date picker and calendar. Stored as `YYYY-MM-DD`.
enum Birthday {
    static let minimumAge = 18

    /// The picker's range: nobody under 18 can be picked, and nothing before 1900.
    static func range(today: Date = .now, calendar: Calendar = .current) -> ClosedRange<Date> {
        let latest = calendar.date(byAdding: .year, value: -minimumAge, to: today) ?? today
        let earliest = calendar.date(from: DateComponents(year: 1900, month: 1, day: 1)) ?? .distantPast
        return earliest...latest
    }

    /// Where the wheel starts when nothing is saved yet.
    static func suggested(calendar: Calendar = .current) -> Date {
        calendar.date(from: DateComponents(year: 2000, month: 1, day: 1)) ?? .now
    }

    private static func style(_ calendar: Calendar) -> Date.ISO8601FormatStyle {
        Date.ISO8601FormatStyle(timeZone: calendar.timeZone).year().month().day().dateSeparator(.dash)
    }

    /// The calendar date the user picked, as `YYYY-MM-DD` (in their time zone, not UTC).
    static func iso(_ date: Date, calendar: Calendar = .current) -> String {
        date.formatted(style(calendar))
    }

    static func date(fromISO iso: String, calendar: Calendar = .current) -> Date? {
        try? style(calendar).parse(iso)
    }

    /// Whole years, by the calendar (leap days included).
    static func age(of birthday: Date, on today: Date = .now, calendar: Calendar = .current) -> Int? {
        calendar.dateComponents([.year], from: birthday, to: today).year
    }
}

// MARK: - US states

struct USState: Hashable, Identifiable, Sendable {
    let code: String
    let name: String
    var id: String { code }

    static func named(_ code: String) -> String { all.first { $0.code == code.uppercased() }?.name ?? code }

    static func code(forName name: String) -> String? {
        let n = name.trimmingCharacters(in: .whitespaces)
        return all.first { $0.code.caseInsensitiveCompare(n) == .orderedSame || $0.name.caseInsensitiveCompare(n) == .orderedSame }?.code
    }

    static let all: [USState] = [
        ("AL", "Alabama"), ("AK", "Alaska"), ("AZ", "Arizona"), ("AR", "Arkansas"), ("CA", "California"),
        ("CO", "Colorado"), ("CT", "Connecticut"), ("DE", "Delaware"), ("DC", "District of Columbia"),
        ("FL", "Florida"), ("GA", "Georgia"), ("HI", "Hawaii"), ("ID", "Idaho"), ("IL", "Illinois"),
        ("IN", "Indiana"), ("IA", "Iowa"), ("KS", "Kansas"), ("KY", "Kentucky"), ("LA", "Louisiana"),
        ("ME", "Maine"), ("MD", "Maryland"), ("MA", "Massachusetts"), ("MI", "Michigan"), ("MN", "Minnesota"),
        ("MS", "Mississippi"), ("MO", "Missouri"), ("MT", "Montana"), ("NE", "Nebraska"), ("NV", "Nevada"),
        ("NH", "New Hampshire"), ("NJ", "New Jersey"), ("NM", "New Mexico"), ("NY", "New York"),
        ("NC", "North Carolina"), ("ND", "North Dakota"), ("OH", "Ohio"), ("OK", "Oklahoma"), ("OR", "Oregon"),
        ("PA", "Pennsylvania"), ("RI", "Rhode Island"), ("SC", "South Carolina"), ("SD", "South Dakota"),
        ("TN", "Tennessee"), ("TX", "Texas"), ("UT", "Utah"), ("VT", "Vermont"), ("VA", "Virginia"),
        ("WA", "Washington"), ("WV", "West Virginia"), ("WI", "Wisconsin"), ("WY", "Wyoming"),
    ].map { USState(code: $0.0, name: $0.1) }
}

enum PostalCode {
    /// ZIP or ZIP+4.
    static func isValid(_ s: String) -> Bool {
        s.wholeMatch(of: #/\d{5}(-\d{4})?/#) != nil
    }
}
