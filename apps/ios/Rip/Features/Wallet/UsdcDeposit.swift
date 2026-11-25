import CoreImage.CIFilterBuiltins
import SwiftUI
import UIKit

/// Where players send USDC: Wildcard Inc.'s Altitude account. Pinned in the app as well as on the
/// server (packages/core/src/payments/solana.ts): the deposit screen refuses to show any other
/// address, so a tampered API response can't send anyone's money elsewhere.
enum UsdcTarget {
    static let owner = "RCQnqnF5zhotUEByBL5KMtXwib6Bx2DGj9UDqCVyNpu"
    /// Its USDC token account (shown instead when the API's USDC_DISPLAY=ata).
    static let tokenAccount = "EURU1frrsam7reAP6ugpAgEakri9YTMVzkiEEJ3Cw7TX"
    static let mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"

    static func isTrusted(_ u: UsdcInstructions) -> Bool {
        isTrusted(address: u.address, mint: u.mint) && u.network == "solana" && u.token == "USDC"
    }

    static func isTrusted(_ r: UsdcReceive) -> Bool {
        isTrusted(address: r.address, mint: r.mint) && r.network == "solana" && r.token == "USDC"
    }

    private static func isTrusted(address: String, mint: String) -> Bool {
        var addresses = [owner, tokenAccount]
        var mints = [mint]
        #if DEBUG
        // Debug builds only: a local test chain (RIP_USDC_ADDRESS / RIP_USDC_MINT). Release never reads these.
        let env = ProcessInfo.processInfo.environment
        if let a = env["RIP_USDC_ADDRESS"], let m = env["RIP_USDC_MINT"] {
            addresses = [a]
            mints = [m]
        }
        #endif
        return addresses.contains(address) && mints.contains(mint)
    }

    /// Open a page inside a wallet app's own browser (it has the wallet; Safari doesn't).
    static func openInWallet(_ wallet: String, _ page: URL) -> URL? {
        let enc = { (s: String) in s.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? s }
        let origin = "\(page.scheme ?? "https")://\(page.host ?? "")"
        switch wallet {
        case "Phantom": return URL(string: "https://phantom.app/ul/browse/\(enc(page.absoluteString))?ref=\(enc(origin))")
        case "Solflare": return URL(string: "https://solflare.com/ul/v1/browse/\(enc(page.absoluteString))?ref=\(enc(origin))")
        default: return page
        }
    }

    /// A Solana address as people paste it: base58, 32 to 44 characters.
    static func looksLikeAddress(_ s: String) -> Bool {
        s.range(of: "^[1-9A-HJ-NP-Za-km-z]{32,44}$", options: .regularExpression) != nil
    }
}

/// One USDC deposit waiting for its transfer, shown as a sheet.
struct UsdcPayment: Identifiable {
    let id = UUID()
    let depositId: String
    let usdc: UsdcInstructions
}

/// Add funds with USDC on Solana: the exact amount, the address, a QR code and a live status. The
/// server credits the deposit once the transfer is final on-chain; this polls for it, and
/// "I've sent it" asks the server to look right away.
struct UsdcDepositSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let payment: UsdcPayment
    /// What the player asked for (the exact amount adds a few cents).
    let requested: Cents
    let onCredited: (Cents) -> Void
    @State private var checking = false
    @State private var checkedOnce = false
    @State private var copied: String?
    @State private var credited = false

    private var usdc: UsdcInstructions { payment.usdc }

    var body: some View {
        NavigationStack {
            Group {
                if UsdcTarget.isTrusted(usdc) {
                    content
                } else {
                    SheetScaffold {
                        Text("Something is wrong with this deposit address, so we won't show it. Don't send anything. Write to support@ripwildcard.com.")
                            .font(.ripSubheadline)
                            .foregroundStyle(Theme.negative)
                    } footer: {
                        Button("Close") { dismiss() }.buttonStyle(.primary)
                    }
                }
            }
            .sheetChrome("Send USDC", role: .info) { dismiss() }
        }
        .presentationDetents([.large])
        .task(id: payment.depositId) { await poll() }
        .onDisappear {
            // Closed before the transfer landed: keep watching so the balance updates by itself.
            if !credited { app.watchDeposit(payment.depositId) }
        }
    }

    private var content: some View {
        SheetScaffold {
            field("Send exactly") {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(usdc.amount).font(.ripValue).monospacedDigit().foregroundStyle(Theme.textPrimary)
                        .accessibilityIdentifier("usdc-amount")
                    Text("USDC").font(.ripHeadline).foregroundStyle(Theme.textSecondary)
                    Spacer()
                    copyButton(usdc.amount, label: "amount")
                }
                let extra = usdc.amountCents - requested
                if extra > Cents(0) {
                    Text("The extra \(extra.formatted) tells us it's yours. It goes to your balance.")
                        .font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            field("To this Solana address") {
                HStack(alignment: .center, spacing: 12) {
                    // Two fixed lines: never wrapped by the text system, which would hyphenate the
                    // address ("9F7g-Fxb1") and invite someone typing it to add a dash.
                    let half = usdc.address.count / 2
                    VStack(alignment: .leading, spacing: 2) {
                        Text(usdc.address.prefix(half)).foregroundStyle(Theme.textSecondary)
                        Text(usdc.address.dropFirst(half).dropLast(6)).foregroundStyle(Theme.textSecondary)
                            + Text(usdc.address.suffix(6)).foregroundStyle(Theme.textPrimary).bold()
                    }
                    .font(.system(.subheadline, design: .monospaced))
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(usdc.address)
                    .accessibilityIdentifier("usdc-address")
                    copyButton(usdc.address, label: "address")
                }
                Text("USDC on the Solana network only. Anything else can't be recovered.")
                    .font(.ripFootnote.weight(.semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let qr = Self.qr(usdc.address) {
                Image(uiImage: qr)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 148, height: 148)
                    .padding(8)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel("QR code of the address")
            }
            VStack(alignment: .leading, spacing: 6) {
                Text("1. In Cash App or your wallet, send **USDC** on the **Solana** network.")
                Text("2. Paste the address. Enter the exact amount.")
                Text("3. Your balance updates about a minute after it's sent.")
            }
            .font(.ripSubheadline)
            .foregroundStyle(Theme.textSecondary)
            .fixedSize(horizontal: false, vertical: true)
        } footer: {
            TimelineView(.periodic(from: .now, by: 15)) { ctx in
                let left = usdc.expiresAt.timeIntervalSince(ctx.date)
                HStack(spacing: 8) {
                    ProgressView().controlSize(.small)
                    Text(left > 0 ? "Waiting for your transfer · \(Int((left / 60).rounded(.up))) min left" : "Still watching. If you've sent it, it will show up here.")
                }
                .font(.ripFootnote)
                .foregroundStyle(Theme.textSecondary)
                .frame(maxWidth: .infinity)
            }
            if checkedOnce {
                Text("Not on-chain yet. Transfers can take a minute or two.")
                    .font(.ripFootnote).foregroundStyle(Theme.textSecondary)
            }
            Button("I've sent it") { Task { await sent() } }
                .buttonStyle(.primary(loading: checking))
                .disabled(checking)
        }
    }

    private func field(_ label: String, @ViewBuilder _ body: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.ripFootnote).foregroundStyle(Theme.textSecondary)
            body()
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .surfaceCard()
    }

    private func copyButton(_ text: String, label: String) -> some View {
        Button(copied == text ? "Copied" : "Copy") {
            UIPasteboard.general.string = text
            Haptics.shared.select()
            copied = text
            Task {
                try? await Task.sleep(for: .seconds(1.5))
                if copied == text { copied = nil }
            }
        }
        .buttonStyle(.secondaryCompact)
        .fixedSize()
        .accessibilityLabel("Copy \(label)")
    }

    private func poll() async {
        while !Task.isCancelled && !credited {
            try? await Task.sleep(for: .seconds(5))
            guard let res = try? await app.api.depositStatus(id: payment.depositId) else { continue }
            if res.deposit.status == "succeeded" { done(res.balanceCents) }
        }
    }

    private func sent() async {
        checking = true
        if let res = try? await app.api.checkDeposit(id: payment.depositId), res.deposit.status == "succeeded" {
            done(res.balanceCents)
            return
        }
        checkedOnce = true
        checking = false
    }

    private func done(_ balance: Cents) {
        guard !credited else { return }
        credited = true
        onCredited(balance)
        dismiss()
    }

    /// The address as a QR code, for scanning from another phone's wallet.
    static func qr(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let image = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
              let cg = CIContext().createCGImage(image, from: image.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}

/// Add funds from a linked wallet: no amount to pick and nothing exact to type. The player sends any
/// amount of USDC from a wallet they linked; the server credits it to them. Waits for the balance to rise.
struct LinkedUsdcSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let receive: UsdcReceive
    let from: [LinkedWallet]
    let startBalance: Cents
    let onCredited: (Cents) -> Void
    @State private var checking = false
    @State private var checkedOnce = false
    @State private var copied = false
    @State private var credited = false

    var body: some View {
        NavigationStack {
            Group {
                if UsdcTarget.isTrusted(receive) {
                    content
                } else {
                    SheetScaffold {
                        Text("Something is wrong with this deposit address, so we won't show it. Don't send anything. Write to support@ripwildcard.com.")
                            .font(.ripSubheadline)
                            .foregroundStyle(Theme.negative)
                    } footer: {
                        Button("Close") { dismiss() }.buttonStyle(.primary)
                    }
                }
            }
            .sheetChrome("Send USDC", role: .info) { dismiss() }
        }
        .presentationDetents([.large])
        .task { await poll() }
    }

    private var content: some View {
        SheetScaffold {
            card("From your linked wallet") {
                Text(from.map(\.short).joined(separator: ", "))
                    .font(.system(.subheadline, design: .monospaced))
                    .foregroundStyle(Theme.textPrimary)
                    .accessibilityIdentifier("usdc-linked-from")
                Text("Send any amount. No exact amount needed.")
                    .font(.ripFootnote).foregroundStyle(Theme.textSecondary)
            }
            card("To this Solana address") {
                HStack(alignment: .center, spacing: 12) {
                    let half = receive.address.count / 2
                    VStack(alignment: .leading, spacing: 2) {
                        Text(receive.address.prefix(half)).foregroundStyle(Theme.textSecondary)
                        Text(receive.address.dropFirst(half).dropLast(6)).foregroundStyle(Theme.textSecondary)
                            + Text(receive.address.suffix(6)).foregroundStyle(Theme.textPrimary).bold()
                    }
                    .font(.system(.subheadline, design: .monospaced))
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(receive.address)
                    .accessibilityIdentifier("usdc-address")
                    Button(copied ? "Copied" : "Copy") {
                        UIPasteboard.general.string = receive.address
                        Haptics.shared.select()
                        copied = true
                        Task {
                            try? await Task.sleep(for: .seconds(1.5))
                            copied = false
                        }
                    }
                    .buttonStyle(.secondaryCompact)
                    .fixedSize()
                    .accessibilityLabel("Copy address")
                }
                Text("USDC on the Solana network only. Anything else can't be recovered.")
                    .font(.ripFootnote.weight(.semibold))
                    .foregroundStyle(Theme.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let qr = UsdcDepositSheet.qr(receive.address) {
                Image(uiImage: qr)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 148, height: 148)
                    .padding(8)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .frame(maxWidth: .infinity)
                    .accessibilityLabel("QR code of the address")
            }
        } footer: {
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text("Waiting for your transfer")
            }
            .font(.ripFootnote)
            .foregroundStyle(Theme.textSecondary)
            .frame(maxWidth: .infinity)
            if checkedOnce {
                Text("Not on-chain yet. Transfers can take a minute or two.")
                    .font(.ripFootnote).foregroundStyle(Theme.textSecondary)
            }
            Button("I've sent it") { Task { await sent() } }
                .buttonStyle(.primary(loading: checking))
                .disabled(checking)
        }
    }

    private func card(_ label: String, @ViewBuilder _ body: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.ripFootnote).foregroundStyle(Theme.textSecondary)
            body()
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .surfaceCard()
    }

    private func poll() async {
        while !Task.isCancelled && !credited {
            try? await Task.sleep(for: .seconds(5))
            if let w = try? await app.api.wallet() { arrived(w.balanceCents) }
        }
    }

    private func sent() async {
        checking = true
        if let res = try? await app.api.checkUsdc() { arrived(res.balanceCents) }
        checkedOnce = true
        checking = false
    }

    private func arrived(_ balance: Cents) {
        guard !credited, balance > startBalance else { return }
        credited = true
        onCredited(balance)
        dismiss()
    }
}

/// Where withdrawals go: USDC to the player's own Solana address, or a bank transfer.
struct PayoutDestinationSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let current: PayoutDestination?
    let onSaved: (PayoutDestination) -> Void
    @State private var usdc = true
    @State private var address = ""
    @State private var working = false
    @State private var error: String?
    @State private var needsSignIn: String?
    @FocusState private var focused: Bool

    private var trimmed: String { address.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var valid: Bool { !usdc || UsdcTarget.looksLikeAddress(trimmed) }

    var body: some View {
        NavigationStack {
            SheetScaffold {
                Picker("Send withdrawals to", selection: $usdc) {
                    Text("USDC").tag(true)
                    Text("Bank").tag(false)
                }
                .pickerStyle(.segmented)
                if usdc {
                    TextField("Your Solana address", text: $address)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .font(.system(.subheadline, design: .monospaced))
                        .focused($focused)
                        .ripInput(focused: focused)
                        .accessibilityIdentifier("payout-address")
                    Text("Your wallet's USDC receive address on Solana (in Cash App: receive USDC on Solana). We send USDC on Solana only. Check it: a wrong address can't be undone.")
                        .font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    Text("We'll email you to confirm your bank details before the first transfer.")
                        .font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                }
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative)
                }
            } footer: {
                Button("Save") { Task { await save() } }
                    .buttonStyle(.primary(loading: working))
                    .disabled(working || !valid)
            }
            .sheetChrome("Send withdrawals to", role: .task) { dismiss() }
        }
        .presentationDetents([.medium, .large])
        .onAppear {
            usdc = current?.method != "bank"
            address = current?.address ?? ""
        }
        .alert("Sign in again", isPresented: Binding(get: { needsSignIn != nil }, set: { if !$0 { needsSignIn = nil } })) {
            Button("Cancel", role: .cancel) {}
            Button("Sign in again") { Task { await app.signOut() } }
        } message: {
            Text(needsSignIn ?? "")
        }
    }

    private func save() async {
        working = true
        error = nil
        do {
            let saved = try await app.api.setPayoutDestination(method: usdc ? "usdc_solana" : "bank", address: usdc ? trimmed : nil)
            Haptics.shared.success()
            onSaved(saved)
            dismiss()
        } catch let failure as APIError where failure.code == "REAUTH_REQUIRED" {
            needsSignIn = failure.localizedDescription
        } catch {
            self.error = error.localizedDescription
        }
        working = false
    }
}
