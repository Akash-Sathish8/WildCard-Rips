import MapKit
import Observation

/// US street-address autocomplete on MapKit: type, pick a suggestion, get the parts.
@MainActor
@Observable
final class AddressSearch: NSObject {
    struct Suggestion: Identifiable, Hashable {
        let id = UUID()
        let title: String
        let subtitle: String
        fileprivate let completion: MKLocalSearchCompletion

        static func == (a: Self, b: Self) -> Bool { a.id == b.id }
        func hash(into h: inout Hasher) { h.combine(id) }
    }

    struct Resolved: Equatable {
        var line1: String
        var city: String
        var region: String
        var postalCode: String
    }

    var query = "" {
        didSet {
            if query.trimmed.count >= 3 { completer.queryFragment = query } else { clear() }
        }
    }
    private(set) var suggestions: [Suggestion] = []
    private(set) var failed = false

    private let completer = MKLocalSearchCompleter()

    override init() {
        super.init()
        completer.resultTypes = .address
        // Contiguous US, so suggestions lean American without hard-filtering.
        completer.region = MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: 39.5, longitude: -98.35),
            span: MKCoordinateSpan(latitudeDelta: 30, longitudeDelta: 60)
        )
        completer.delegate = self
    }

    func clear() {
        suggestions = []
        failed = false
    }

    /// Look up the full address behind a suggestion. Nil when MapKit can't place it
    /// in a US state (the user can still type it in by hand).
    func resolve(_ suggestion: Suggestion) async -> Resolved? {
        let search = MKLocalSearch(request: MKLocalSearch.Request(completion: suggestion.completion))
        guard let item = try? await search.start().mapItems.first else { return nil }
        // MKMapItem.placemark is deprecated in iOS 26, but the replacement (MKAddress)
        // has no separate street, state and ZIP fields yet, and this app targets iOS 18.
        let p = item.placemark
        guard p.isoCountryCode == "US", let state = p.administrativeArea, let region = USState.code(forName: state) else { return nil }
        let street = [p.subThoroughfare, p.thoroughfare].compactMap { $0 }.joined(separator: " ")
        return Resolved(
            line1: street.isEmpty ? suggestion.title : street,
            city: p.locality ?? "",
            region: region,
            postalCode: p.postalCode ?? ""
        )
    }
}

extension AddressSearch: @preconcurrency MKLocalSearchCompleterDelegate {
    func completerDidUpdateResults(_ completer: MKLocalSearchCompleter) {
        failed = false
        suggestions = completer.results
            .filter { $0.subtitle.isEmpty || $0.subtitle.contains("United States") || $0.subtitle.range(of: #", [A-Z]{2}\b"#, options: .regularExpression) != nil }
            .prefix(5)
            .map { Suggestion(title: $0.title, subtitle: $0.subtitle.replacingOccurrences(of: ", United States", with: ""), completion: $0) }
    }

    func completer(_ completer: MKLocalSearchCompleter, didFailWithError error: Error) {
        suggestions = []
        failed = true
    }
}
