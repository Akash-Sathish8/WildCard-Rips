import SwiftUI

/// What deleting the account gives up, in words. The user reads this before confirming.
enum DeleteAccountCopy {
    /// `shipping` of the `bottles` are waiting to ship: their shipment is canceled too.
    static func message(balance: Cents, bottles: Int, noun: Noun = Noun(one: "bottle", many: "bottles"), shipping: Int = 0) -> String {
        var losses: [String] = []
        if balance > .zero { losses.append("your \(balance.formatted) balance") }
        if bottles > 0 { losses.append("\(noun.count(bottles)) in your collection\(shipping > 0 ? " (\(shipping) waiting to ship, canceled without a fee refund)" : "")") }
        let tail = "This can't be undone."
        guard !losses.isEmpty else { return "Your account will be gone for good. \(tail)" }
        return "You'll give up \(losses.joined(separator: " and ")). Your account will be gone for good. \(tail)"
    }

    static let minimum = Cents(1_000)

    static func message(_ preview: DeletionPreview, noun: Noun) -> String {
        let loss = message(balance: preview.balanceCents, bottles: preview.items, noun: noun, shipping: preview.shippingItems)
        let amount = preview.withdrawableCents
        guard preview.withdrawalsEnabled, amount > .zero, amount < minimum else { return loss }
        return "Withdrawals start at \(minimum.formatted), so your \(amount.formatted) can't be withdrawn. \(loss)"
    }

    /// Why the account can't be deleted yet, or nil. The server refuses the same cases (WITHDRAW_FIRST).
    static func blocker(_ preview: DeletionPreview) -> String? {
        if preview.paymentsHold == true { return "A payment is under review. Email support@ripwildcard.com for help closing your account." }
        let pending = preview.pendingWithdrawals.reduce(Cents.zero) { $0 + $1.amountCents }
        if pending > .zero { return "Your \(pending.formatted) withdrawal is in progress. Delete your account once it settles." }
        if let unused = preview.ripFirstCents, unused > .zero {
            return "Your \(unused.formatted) in added funds is unused. Email support@ripwildcard.com to close without buying a pack."
        }
        if preview.withdrawalsEnabled && preview.withdrawableCents >= minimum {
            return "Withdraw your \(preview.withdrawableCents.formatted) first, then delete your account."
        }
        if preview.withdrawalsEnabled, let later = preview.withdrawableLaterCents, later >= minimum, let day = preview.clearsAt {
            return "Your \(later.formatted) is clearing. Withdraw it from \(day.formatted(date: .abbreviated, time: .omitted)), then delete your account."
        }
        return nil
    }

    static let loading = "Checking your balance…"
    static let loadFailed = "Couldn't load your balance. Try again."
}

private struct DeleteAccountConfirmation: ViewModifier {
    @Environment(AppModel.self) private var app
    @Binding var isPresented: Bool
    /// Balance, bottles and pending withdrawals, fetched fresh when the dialog opens and sent back with the delete.
    @State private var preview: DeletionPreview?
    /// The numbers changed between showing and deleting: the fresh ones, to confirm again.
    @State private var changed: DeletionPreview?
    @State private var deleting = false
    @State private var error: String?
    /// The server wants a fresh sign-in before deleting (the session is older than 10 minutes).
    @State private var needsSignIn = false
    /// The dialog itself. iOS freezes a confirmation dialog's text and buttons once it is up, so it
    /// opens only after the fresh numbers arrive (isPresented is the request to open it).
    @State private var showing = false

    private var message: String {
        guard let preview else { return DeleteAccountCopy.loading }
        return DeleteAccountCopy.blocker(preview) ?? DeleteAccountCopy.message(preview, noun: app.noun)
    }

    func body(content: Content) -> some View {
        content
            .confirmationDialog("Delete your account?", isPresented: $showing, titleVisibility: .visible) {
                if let preview, DeleteAccountCopy.blocker(preview) == nil {
                    Button("Delete account", role: .destructive) { Task { await delete(preview) } }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text(message)
            }
            .alert("Your balance changed", isPresented: Binding(get: { changed != nil }, set: { if !$0 { changed = nil } }), presenting: changed) { fresh in
                if DeleteAccountCopy.blocker(fresh) == nil {
                    Button("Delete account", role: .destructive) { Task { await delete(fresh) } }
                }
                Button("Cancel", role: .cancel) { changed = nil }
            } message: { fresh in
                Text(DeleteAccountCopy.blocker(fresh) ?? DeleteAccountCopy.message(fresh, noun: app.noun))
            }
            .alert("Couldn't delete your account", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                if needsSignIn {
                    Button("Sign in again") {
                        error = nil
                        needsSignIn = false
                        Task { await app.signOut() }
                    }
                    Button("Cancel", role: .cancel) { error = nil; needsSignIn = false }
                } else {
                    Button("OK") { error = nil }
                }
            } message: {
                Text(error ?? "")
            }
            .task(id: isPresented) {
                guard isPresented else { return }
                preview = nil
                if await loadPreview() != nil {
                    showing = true
                } else {
                    isPresented = false
                    error = DeleteAccountCopy.loadFailed
                }
            }
            .onChange(of: showing) { _, open in
                if !open { isPresented = false }
            }
            .disabled(deleting)
    }

    @discardableResult
    private func loadPreview() async -> DeletionPreview? {
        do {
            let fresh = try await app.api.deletionPreview()
            preview = fresh
            return fresh
        } catch {
            return nil
        }
    }

    private func delete(_ shown: DeletionPreview) async {
        changed = nil
        deleting = true
        defer { deleting = false }
        do {
            try await app.deleteAccount(expecting: shown)
            Haptics.shared.success()
        } catch {
            if (error as? APIError)?.code == "BALANCE_CHANGED", let fresh = await loadPreview() {
                changed = fresh
                return
            }
            Haptics.shared.error()
            needsSignIn = (error as? APIError)?.code == "REAUTH_REQUIRED"
            self.error = error.localizedDescription
        }
    }
}

extension View {
    /// The system confirmation for deleting the account, saying exactly what is given up.
    func deleteAccountConfirmation(isPresented: Binding<Bool>) -> some View {
        modifier(DeleteAccountConfirmation(isPresented: isPresented))
    }
}
