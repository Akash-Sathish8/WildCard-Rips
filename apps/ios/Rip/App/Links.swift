import Foundation

/// Wildcard's public pages. App Review needs the privacy policy reachable in the app.
enum Links {
    static let site = URL(string: "https://ripwildcard.com")!
    static let terms = site.appending(path: "terms")
    static let privacy = site.appending(path: "privacy")
    static let support = site.appending(path: "support")
    /// The web app (the same site since 2026-12-10): universal links open these paths in the app,
    /// and shared links point here.
    static let app = site
    /// Hosts whose links are ours: the site, and app. (redirects there now; links shared before).
    static let hosts: Set<String> = ["ripwildcard.com", "app.ripwildcard.com", "www.ripwildcard.com"]

    static func pack(_ slug: String) -> URL { app.appending(path: "packs").appending(path: slug) }
    static func collector(_ username: String) -> URL {
        var c = URLComponents(url: app.appending(path: "collection"), resolvingAgainstBaseURL: false)!
        c.queryItems = [URLQueryItem(name: "collector", value: username)]
        return c.url!
    }
}

/// A place in the app a link (universal link, `wildcardrips://`, or another screen) can open. The
/// same paths and `?sheet=` values as the web app (apps/web/src/app/App.tsx), so one link works in both.
enum AppRoute: Equatable, Sendable {
    enum PackSheet: String, Sendable { case odds, fairness, pay }
    enum WalletSheet: String, Sendable { case deposit, verify }
    enum ProfilePage: String, Sendable { case fairness, shipments, username, address, howItWorks = "how-it-works" }

    /// `/packs?shelf=her`
    case packs(shelf: String?)
    /// `/packs/<slug>?sheet=odds|fairness|pay`
    case pack(slug: String, sheet: PackSheet?)
    /// `/collection`, `?sheet=item` (the newest bottle), `?collector=<username>`
    case collection(openNewest: Bool, collector: String?)
    /// `/wallet?sheet=deposit|verify`
    case wallet(sheet: WalletSheet?)
    /// `/profile`, `/profile/fairness|shipments|username|address`, `/profile?sheet=how-it-works`
    case profile(ProfilePage?)

    /// Only ripwildcard.com (and app., where links pointed before; and the app's own scheme);
    /// anything else isn't ours to open.
    init?(url: URL) {
        let scheme = url.scheme?.lowercased()
        let host = url.host?.lowercased()
        var parts: [String]
        if scheme == "https" || scheme == "http" {
            guard let host, Links.hosts.contains(host) else { return nil }
            parts = url.pathComponents.filter { $0 != "/" }
        } else if scheme == "wildcardrips" {
            // wildcardrips://packs/jack: the host is the first path part.
            parts = ([host].compactMap { $0 } + url.pathComponents.filter { $0 != "/" })
        } else {
            return nil
        }
        parts = parts.map { $0.removingPercentEncoding ?? $0 }
        let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func q(_ name: String) -> String? {
            query.first { $0.name == name }?.value.flatMap { $0.isEmpty ? nil : $0 }
        }
        switch parts.first?.lowercased() {
        case nil, "packs":
            if parts.count >= 2 {
                self = .pack(slug: parts[1], sheet: q("sheet").flatMap(PackSheet.init(rawValue:)))
            } else {
                // `audience` is the old name of `shelf`.
                self = .packs(shelf: q("shelf") ?? q("audience"))
            }
        case "collection":
            self = .collection(openNewest: q("sheet") == "item" || q("sheet") == "ship", collector: q("collector").map(Username.normalize))
        case "wallet":
            // /wallet/return is the checkout's way back, handled by the checkout itself.
            if parts.count >= 2 { return nil }
            self = .wallet(sheet: q("sheet").flatMap(WalletSheet.init(rawValue:)))
        case "profile":
            if parts.count >= 2 {
                self = .profile(ProfilePage(rawValue: parts[1]))
            } else {
                self = .profile(q("sheet") == "how-it-works" ? .howItWorks : nil)
            }
        default:
            return nil
        }
    }

    /// The tab this route lives on.
    var tab: MainTabs.TabID {
        switch self {
        case .packs, .pack: .packs
        case .collection: .collection
        case .wallet: .wallet
        case .profile: .profile
        }
    }

    /// Routes that need an account (everything but browsing packs).
    var needsAccount: Bool {
        switch self {
        case .packs, .pack: false
        case .profile(.howItWorks?): false
        default: true
        }
    }
}
