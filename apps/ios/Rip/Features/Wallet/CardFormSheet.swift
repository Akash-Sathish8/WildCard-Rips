import SwiftUI
import WebKit

/// Pays a deposit by card on processors that tokenize in the page (NMI's Collect.js). The card
/// number, expiry and CVV are typed into NMI's own frames inside a small web view of our page
/// (never into the app); the name on the card and the billing ZIP are native fields. Collect.js
/// hands back a single-use token, which the app sends to POST /wallet/deposits/:id/pay. A decline
/// keeps the deposit open, so another card can be tried right here. Port of the web's CardFields.
struct CardFormSheet: View {
    let form: CardForm
    let depositId: String
    let amount: Cents
    /// The server's answer once the card was charged. Called just before the sheet closes.
    let onCharged: (DepositStatusResponse) -> Void

    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    @State private var bridge = CardFieldsBridge()
    @State private var name = ""
    @State private var zip = ""
    @State private var working = false
    @State private var error: String?
    @FocusState private var focus: Field?

    enum Field: Hashable { case name, zip }

    private var cardholder: String { name.split(whereSeparator: \.isWhitespace).joined(separator: " ") }
    private var detailsValid: Bool { cardholder.count >= 2 && PostalCode.isValid(zip) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    TextField("Name on card", text: $name)
                        .textContentType(.name)
                        .textInputAutocapitalization(.words)
                        .autocorrectionDisabled()
                        // The card fields are the processor's iframes: no app code can move focus
                        // into them, so the key says what it does (closes the keyboard).
                        .submitLabel(.done)
                        .focused($focus, equals: .name)
                        .padding(.horizontal, 14)
                        .frame(height: 48)
                        .surfaceCard()
                    CardFieldsWebView(form: form, bridge: bridge)
                        .frame(height: CardFieldsWebView.height)
                        .overlay {
                            if !bridge.ready && bridge.loadError == nil { ProgressView() }
                        }
                    TextField("Billing ZIP", text: $zip)
                        .textContentType(.postalCode)
                        .keyboardType(.numberPad)
                        .focused($focus, equals: .zip)
                        .padding(.horizontal, 14)
                        .frame(height: 48)
                        .surfaceCard()
                        .onChange(of: zip) { _, new in
                            let digits = String(new.filter(\.isNumber).prefix(5))
                            if digits != new { zip = digits }
                        }
                    if let message = error ?? bridge.loadError {
                        Text(message)
                            .font(.ripFootnote)
                            .foregroundStyle(Theme.negative)
                            .padding(.top, 8)
                    }
                }
                .disabled(working)
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Theme.background)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                Button("Pay \(amount.formatted)") { Task { await pay() } }
                    .buttonStyle(.primary(loading: working))
                    .disabled(working || !bridge.ready || !detailsValid)
                    .padding(.horizontal, 20)
                    .padding(.top, 10)
                    .padding(.bottom, 8)
                    .background(Theme.background)
            }
            .brandNavigationTitle("Pay by card")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Cancel") { dismiss() }.disabled(working)
                }
            }
        }
        // Not while a card is being charged: the answer has to land here.
        .interactiveDismissDisabled(working)
        .onAppear(perform: prefill)
        .onChange(of: name) { error = nil }
        .onChange(of: zip) { error = nil }
    }

    /// The legal name and the saved address's ZIP, when there are any.
    private func prefill() {
        guard name.isEmpty, zip.isEmpty, let user = app.user else { return }
        if let legal = user.legalName { name = "\(legal.first) \(legal.last)" }
        if let postal = user.address?.postalCode { zip = String(postal.prefix(5)) }
    }

    private func pay() async {
        focus = nil
        error = nil
        working = true
        defer { working = false }
        do {
            let token = try await bridge.tokenize()
            let res = try await app.api.payDeposit(id: depositId, token: token, cardholderName: cardholder, billingZip: zip)
            onCharged(res)
            dismiss()
        } catch let failure as APIError where failure.code == "PAYMENT_DECLINED" {
            Haptics.shared.error()
            error = "That card was declined. Try another card."
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
    }
}

/// What the web view's page reports, and the one request the app makes of it (a token).
@MainActor @Observable
final class CardFieldsBridge {
    static let checkCard = "Check your card number, expiry and CVV."

    /// Collect.js has drawn its fields.
    var ready = false
    var loadError: String?

    @ObservationIgnored fileprivate weak var webView: WKWebView?
    @ObservationIgnored private var valid: [String: Bool] = [:]
    @ObservationIgnored private var pending: CheckedContinuation<String, Error>?

    /// Every field has said it is valid (an untouched field hasn't said anything).
    private var allValid: Bool { ["ccnumber", "ccexp", "cvv"].allSatisfy { valid[$0] == true } }

    func tokenize() async throws -> String {
        guard ready, let webView else { throw CardFormError("The card form is still loading.") }
        // The field typed in last reports when it loses focus, a moment after the tap.
        for _ in 0..<4 where !allValid { try? await Task.sleep(for: .milliseconds(100)) }
        guard allValid else { throw CardFormError(Self.checkCard) }
        pending?.resume(throwing: CardFormError(Self.checkCard))
        return try await withCheckedThrowingContinuation { continuation in
            pending = continuation
            webView.evaluateJavaScript("wcPay()", completionHandler: nil)
        }
    }

    fileprivate func receive(_ body: Any) {
        guard let message = body as? [String: Any], let type = message["type"] as? String else { return }
        switch type {
        case "ready":
            ready = true
        case "loadError":
            loadError = "The card form did not load. Check your connection and try again."
        case "valid":
            if let field = message["field"] as? String { valid[field] = (message["ok"] as? Bool) == true }
        case "token":
            if let token = message["token"] as? String { finish(.success(token)) } else { finish(.failure(CardFormError(Self.checkCard))) }
        case "error":
            finish(.failure(CardFormError((message["message"] as? String) ?? Self.checkCard)))
        default:
            break
        }
    }

    private func finish(_ result: Result<String, Error>) {
        pending?.resume(with: result)
        pending = nil
    }

    /// The sheet went away mid-request: nobody is waiting for the token any more.
    fileprivate func cancel() {
        finish(.failure(CancellationError()))
    }
}

struct CardFormError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

/// Our own small page with NMI's three card fields, loaded with the web app's origin (Collect.js
/// checks where it runs). Messages come back on the `card` handler.
private struct CardFieldsWebView: UIViewRepresentable {
    /// Card number, then expiry and CVV side by side: two 48pt rows 8pt apart.
    static let height: CGFloat = 104
    static let origin = URL(string: "https://app.ripwildcard.com")!

    let form: CardForm
    let bridge: CardFieldsBridge

    func makeCoordinator() -> Coordinator { Coordinator(bridge) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        // A weak proxy: the content controller retains its handlers.
        config.userContentController.add(WeakMessageHandler(context.coordinator), name: "card")
        config.websiteDataStore = .nonPersistent()
        let web = WKWebView(frame: .zero, configuration: config)
        web.uiDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        web.scrollView.backgroundColor = .clear
        bridge.webView = web
        web.loadHTMLString(Self.page(form), baseURL: Self.origin)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "card")
        web.stopLoading()
        coordinator.bridge.cancel()
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKUIDelegate {
        let bridge: CardFieldsBridge
        init(_ bridge: CardFieldsBridge) { self.bridge = bridge }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            bridge.receive(message.body)
        }

        // Nothing here opens windows; if the processor's frames try, Safari gets the link.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url, url.scheme == "https" { UIApplication.shared.open(url) }
            return nil
        }
    }

    /// The page: settings go in as JSON (never pasted into markup), the script is added from them.
    static func page(_ form: CardForm) -> String {
        let settings: [String: String] = ["scriptUrl": form.scriptUrl, "key": form.tokenizationKey, "checkCard": CardFieldsBridge.checkCard]
        let json = (try? JSONSerialization.data(withJSONObject: settings)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        let safeJSON = json.replacingOccurrences(of: "<", with: "\\u003c")
        return """
        <!doctype html>
        <html><head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
        <style>
        html,body{margin:0;padding:0;background:transparent;-webkit-text-size-adjust:100%;color-scheme:light}
        .f{box-sizing:border-box;height:48px;padding:0 14px;border-radius:14px;background:#111a15;box-shadow:inset 0 0 0 1px rgba(210,255,230,.09);display:flex;align-items:center}
        .f:focus-within{box-shadow:inset 0 0 0 1.5px rgba(57,255,122,.7)}
        .f iframe{width:100%!important;height:28px!important;color-scheme:light}
        .row{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
        </style>
        </head><body>
        <div class="f" id="card-number"></div>
        <div class="row"><div class="f" id="card-exp"></div><div class="f" id="card-cvv"></div></div>
        <script>
        var CFG = \(safeJSON);
        var requesting = false;
        function post(m) { try { window.webkit.messageHandlers.card.postMessage(m); } catch (e) {} }
        function fail(msg) { if (requesting) { requesting = false; post({ type: 'error', message: msg }); } }
        function wcPay() {
          if (!window.CollectJS) { post({ type: 'error', message: 'The card form is still loading.' }); return; }
          requesting = true;
          try { window.CollectJS.startPaymentRequest(); } catch (e) { fail(CFG.checkCard); }
        }
        (function () {
          var s = document.createElement('script');
          s.src = CFG.scriptUrl;
          s.setAttribute('data-tokenization-key', CFG.key);
          s.onerror = function () { post({ type: 'loadError' }); };
          s.onload = function () {
            if (!window.CollectJS) { post({ type: 'loadError' }); return; }
            var css = { color: '#f2f5f3', 'background-color': 'transparent', 'font-size': '17px', 'font-family': '-apple-system, sans-serif', border: 'none', outline: 'none', padding: '0' };
            window.CollectJS.configure({
              variant: 'inline',
              paymentSelector: '#collectjs-unused-pay-button',
              customCss: css,
              invalidCss: { color: '#ff6b6b' },
              placeholderCss: { color: '#8a948e' },
              fields: {
                ccnumber: { selector: '#card-number', title: 'Card number', placeholder: 'Card number' },
                ccexp: { selector: '#card-exp', title: 'Expiry', placeholder: 'MM / YY' },
                cvv: { display: 'show', selector: '#card-cvv', title: 'CVV', placeholder: 'CVV' }
              },
              fieldsAvailableCallback: function () { post({ type: 'ready' }); },
              validationCallback: function (field, ok) {
                post({ type: 'valid', field: field, ok: !!ok });
                if (!ok) fail(CFG.checkCard);
              },
              timeoutDuration: 15000,
              timeoutCallback: function () { fail('The card check timed out. Try again.'); },
              callback: function (res) {
                if (!requesting) return;
                requesting = false;
                if (res && res.token) post({ type: 'token', token: res.token });
                else post({ type: 'error', message: CFG.checkCard });
              }
            });
          };
          document.head.appendChild(s);
        })();
        </script>
        </body></html>
        """
    }
}
