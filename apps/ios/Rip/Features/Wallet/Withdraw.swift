import StripeIdentity
import SwiftUI
import UIKit

/// Stripe Identity's ID check (document + selfie), needed once before the first withdrawal.
/// The result reaches the server by webhook; the app only learns whether the flow finished.
enum IdentityCheck {
    enum Outcome { case completed, canceled, failed(String) }

    @MainActor
    static func present(sessionId: String, ephemeralKeySecret: String) async -> Outcome {
        guard let presenter = topViewController() else { return .failed("Couldn't open the ID check. Try again.") }
        let logo = UIImage(systemName: "checkmark.shield.fill") ?? UIImage()
        let sheet = IdentityVerificationSheet(
            verificationSessionId: sessionId,
            ephemeralKeySecret: ephemeralKeySecret,
            configuration: .init(brandLogo: logo)
        )
        return await withCheckedContinuation { continuation in
            sheet.present(from: presenter) { result in
                switch result {
                case .flowCompleted: continuation.resume(returning: .completed)
                case .flowCanceled: continuation.resume(returning: .canceled)
                case .flowFailed(let error): continuation.resume(returning: .failed(error.localizedDescription))
                @unknown default: continuation.resume(returning: .canceled)
                }
            }
        }
    }

    @MainActor
    private static func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive }
        var top = scene?.keyWindow?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }
}

/// How much to cash out. Only money that has been played (and sell-backs) can go.
struct WithdrawSheet: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let withdrawable: Cents
    @State private var text = ""
    @State private var working = false
    @State private var error: String?
    @State private var done = false
    @State private var key = IdempotencyKey.make("withdraw")

    private var amount: Cents { Cents.parse(text) ?? withdrawable }
    private var allowed: Bool { amount >= Cents(1_000) && amount <= withdrawable }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 20) {
                Text(amount.formatted)
                    .font(.ripValue)
                    .foregroundStyle(Theme.textPrimary)
                    .contentTransition(.numericText(value: Double(amount.value)))
                    .animation(Motion.snappy, value: amount)
                Text("Up to \(withdrawable.formatted)").font(.ripSubheadline).foregroundStyle(Theme.textSecondary)
                TextField("Amount", text: $text)
                    .keyboardType(.decimalPad)
                    .padding(.horizontal, 14)
                    .frame(height: 48)
                    .surfaceCard()
                    .disabled(working || done)
                    .onChange(of: text) { key = IdempotencyKey.make("withdraw"); error = nil }
                if let error {
                    Text(error).font(.ripFootnote).foregroundStyle(Theme.negative)
                } else if !text.isEmpty && amount < Cents(1_000) {
                    Text("Minimum $10.00").font(.ripFootnote).foregroundStyle(Theme.textSecondary)
                }
                Spacer()
                if done {
                    Text("Requested. We'll send it within a few business days.")
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.textSecondary)
                    Button("Done") { dismiss() }.buttonStyle(.primary)
                } else {
                    Button("Withdraw \(amount.formatted)") { Task { await submit() } }
                        .buttonStyle(.primary(loading: working))
                        .disabled(working || !allowed)
                }
            }
            .padding(20)
            .background(Theme.background)
            .navigationTitle("Withdraw")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Cancel") { dismiss() } } }
        }
        .presentationDetents([.medium])
    }

    private func submit() async {
        working = true
        error = nil
        do {
            let res = try await app.api.requestWithdrawal(amount: amount, idempotencyKey: key)
            app.apply(balance: res.balanceCents)
            Haptics.shared.success()
            done = true
        } catch {
            Haptics.shared.error()
            self.error = error.localizedDescription
        }
        working = false
    }
}
