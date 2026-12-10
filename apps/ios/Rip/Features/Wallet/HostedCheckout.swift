import SwiftUI
import WebKit

/// Whop's hosted checkout (card, Apple Pay, Google Pay) for a deposit, in a web view. The server
/// makes the checkout for this deposit; when it's done Whop sends the page to the return URL
/// (WHOP_RETURN_URL on the server) with `status=succeeded|failed|canceled`, and the app ends the
/// sheet there instead of loading it. The balance still only changes when Whop's webhook reaches
/// the server.
///
/// No scripts are injected into the page: WebKit turns Apple Pay off in web views that inject them.
struct HostedCheckoutSheet: View {
    enum Outcome: Equatable { case paid, declined, closed }

    let url: URL
    let title: String
    let onFinish: (Outcome) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var loading = true
    @State private var finished = false

    var body: some View {
        NavigationStack {
            CheckoutWebView(url: url, loading: $loading) { finish($0) }
                .ignoresSafeArea(edges: .bottom)
                .overlay {
                    if loading { ProgressView().controlSize(.large) }
                }
                .background(Theme.background)
                .sheetChrome(title, role: .task) { finish(.closed) }
        }
        // A swipe shouldn't throw away a half-typed card; Cancel is right there.
        .interactiveDismissDisabled()
        .onDisappear { if !finished { finished = true; onFinish(.closed) } }
    }

    private func finish(_ outcome: Outcome) {
        guard !finished else { return }
        finished = true
        onFinish(outcome)
        dismiss()
    }
}

/// Where the checkout comes back: the app's own scheme, or the web app's return page. A navigation
/// there ends the checkout (it's never loaded), and its `status` says how it went.
enum CheckoutReturn {
    static let scheme = "wildcardrips"

    static func matches(_ url: URL) -> Bool {
        if url.scheme?.lowercased() == scheme { return true }
        return url.scheme?.lowercased() == "https" && url.host.map { Links.hosts.contains($0.lowercased()) } == true && url.path == "/wallet/return"
    }

    /// succeeded = paid; failed = declined; canceled (or nothing said) = closed.
    static func outcome(_ url: URL) -> HostedCheckoutSheet.Outcome {
        let status = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "status" }?.value
        switch status {
        case "succeeded": return .paid
        case "failed": return .declined
        default: return .closed
        }
    }
}

private struct CheckoutWebView: UIViewRepresentable {
    let url: URL
    @Binding var loading: Bool
    let onFinish: (HostedCheckoutSheet.Outcome) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = .clear
        web.load(URLRequest(url: url))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.parent = self
    }

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.stopLoading()
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var parent: CheckoutWebView
        init(_ parent: CheckoutWebView) { self.parent = parent }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .allow }
            if CheckoutReturn.matches(url) {
                parent.onFinish(CheckoutReturn.outcome(url))
                return .cancel
            }
            // Bank and wallet apps the checkout hands off to.
            if let scheme = url.scheme?.lowercased(), !["http", "https", "about", "blob", "data"].contains(scheme) {
                await UIApplication.shared.open(url)
                return .cancel
            }
            return .allow
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { parent.loading = false }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { parent.loading = false }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { parent.loading = false }

        // Links that open a new window (terms, privacy) go to Safari.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url { UIApplication.shared.open(url) }
            return nil
        }
    }
}
