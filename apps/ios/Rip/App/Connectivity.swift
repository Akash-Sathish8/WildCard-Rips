import Network
import SwiftUI

/// Whether the device has a network path, for the "You're offline" pill (the web's matches).
@Observable @MainActor
final class Connectivity {
    static let shared: Connectivity = {
        let c = Connectivity()
        c.watch()
        return c
    }()
    private(set) var offline = false
    private let monitor = NWPathMonitor()

    private let stills: ItemStills

    init(stills: ItemStills = .shared) { self.stills = stills }

    private func watch() {
        monitor.pathUpdateHandler = { path in
            let offline = path.status != .satisfied
            Task { @MainActor in Connectivity.shared.update(offline) }
        }
        monitor.start(queue: DispatchQueue(label: "connectivity"))
    }

    func update(_ value: Bool) {
        guard value != offline else { return }
        if !value { stills.reconnected() }
        withAnimation(Motion.standard) { offline = value }
        AccessibilityNotification.Announcement(value ? "You're offline" : "Back online").post()
    }
}

/// A small capsule under the status bar while there's no connection.
struct OfflinePill: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Label("You're offline", systemImage: "wifi.slash")
            .font(.ripFootnote.weight(.semibold))
            .foregroundStyle(Theme.textPrimary)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .background(.regularMaterial, in: .capsule)
            .overlay { Capsule().strokeBorder(Theme.hairline) }
            .shadow(color: .black.opacity(0.3), radius: 12, y: 4)
            .accessibilityAddTraits(.isStaticText)
            // Reduce Motion: it fades, without dropping in from the top.
            .transition(reduceMotion ? .opacity : .move(edge: .top).combined(with: .opacity))
    }
}
