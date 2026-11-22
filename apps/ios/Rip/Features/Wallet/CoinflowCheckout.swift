import SwiftUI
import WebKit

/// Coinflow's hosted checkout (card and Apple Pay) for a deposit. The server makes the link, bound
/// to this deposit and this device's IP; the app shows it in a web view and listens for the end:
/// Coinflow posts "success" (or "authDeclined") to a message handler that must be named
/// `ReactNativeWebView`, and after a successful payment it redirects to the return URL
/// (COINFLOW_RETURN_URL on the server, `wildcardrips://…`). Either one means paid. The balance
/// still only changes when Coinflow's webhook reaches the server.
///
/// No scripts are injected into the page: WebKit turns Apple Pay off in web views that inject them.
struct CoinflowCheckoutSheet: View {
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
                .brandNavigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Cancel") { finish(.closed) } } }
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

/// The scheme of the server's return URL. Navigations to it end the checkout instead of loading.
enum CoinflowReturn {
    static let scheme = "wildcardrips"
    static func matches(_ url: URL) -> Bool { url.scheme?.lowercased() == scheme }
}

private struct CheckoutWebView: UIViewRepresentable {
    let url: URL
    @Binding var loading: Bool
    let onFinish: (CoinflowCheckoutSheet.Outcome) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        // A weak proxy: the content controller retains its handlers.
        config.userContentController.add(WeakMessageHandler(context.coordinator), name: "ReactNativeWebView")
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
        web.configuration.userContentController.removeScriptMessageHandler(forName: "ReactNativeWebView")
        web.stopLoading()
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        var parent: CheckoutWebView
        init(_ parent: CheckoutWebView) { self.parent = parent }

        // The page's own success / declined messages.
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            switch Self.event(in: message.body) {
            case "success": parent.onFinish(.paid)
            case "authDeclined": parent.onFinish(.declined)
            default: break
            }
        }

        /// "success", or JSON such as {"data":"success","info":{"paymentId":…}} (as a string or an object).
        static func event(in body: Any) -> String? {
            var object: Any = body
            if let text = body as? String {
                guard let data = text.data(using: .utf8), let parsed = try? JSONSerialization.jsonObject(with: data) else { return text }
                object = parsed
            }
            guard let dict = object as? [String: Any] else { return nil }
            return (dict["data"] as? String) ?? (dict["method"] as? String) ?? (dict["event"] as? String)
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .allow }
            if CoinflowReturn.matches(url) {
                parent.onFinish(.paid)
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

/// Shared with CardFormSheet.
final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}
