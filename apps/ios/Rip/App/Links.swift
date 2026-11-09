import Foundation

/// WildCard's public pages. App Review needs the privacy policy reachable in the app.
enum Links {
    static let site = URL(string: "https://wildcard.akashsathish.com")!
    static let terms = site.appending(path: "terms")
    static let privacy = site.appending(path: "privacy")
    static let support = site.appending(path: "support")
}
