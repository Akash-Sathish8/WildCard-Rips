import StripePaymentSheet
import SwiftUI

/// Card and Apple Pay for deposits, through Stripe's own sheet. The server starts the payment
/// (a PaymentIntent) and hands back its client secret plus the matching publishable key, so the
/// app never holds a key of its own and test/live can't get out of step.
enum CardPayment {
    /// Apple Developer > Identifiers > Merchant IDs, from the APPLE_MERCHANT_ID build setting
    /// (project.yml), which also fills Rip.entitlements. Empty hides Apple Pay; cards still work.
    static let merchantId = (Bundle.main.object(forInfoDictionaryKey: "AppleMerchantID") as? String) ?? ""

    static func sheet(clientSecret: String, publishableKey: String) -> PaymentSheet {
        var config = PaymentSheet.Configuration()
        config.merchantDisplayName = "WildCard"
        config.apiClient = STPAPIClient(publishableKey: publishableKey)
        if !merchantId.isEmpty {
            config.applePay = .init(merchantId: merchantId, merchantCountryCode: "US")
        }
        // Only methods that settle right away; bank debits clear days later.
        config.allowsDelayedPaymentMethods = false
        config.appearance = .wildCard
        return PaymentSheet(paymentIntentClientSecret: clientSecret, configuration: config)
    }
}

private extension PaymentSheet.Appearance {
    /// The app's tokens, light and dark. Flat: no shadows, hairline borders.
    static var wildCard: Self {
        var a = PaymentSheet.Appearance()
        a.colors.primary = UIColor(Theme.textPrimary)
        a.colors.background = UIColor(Theme.background)
        a.colors.componentBackground = UIColor(Theme.surface)
        a.colors.componentBorder = UIColor(Theme.hairlineStrong)
        a.colors.componentDivider = UIColor(Theme.hairline)
        a.colors.text = UIColor(Theme.textPrimary)
        a.colors.textSecondary = UIColor(Theme.textSecondary)
        a.colors.componentText = UIColor(Theme.textPrimary)
        a.colors.componentPlaceholderText = UIColor(Theme.textTertiary)
        a.colors.icon = UIColor(Theme.textSecondary)
        a.colors.danger = UIColor(Theme.negative)
        a.cornerRadius = Theme.radiusSmall + 2
        a.shadow = .disabled
        a.primaryButton.backgroundColor = UIColor(Theme.ink)
        a.primaryButton.textColor = UIColor(Theme.onInk)
        a.primaryButton.successBackgroundColor = UIColor(Theme.positive)
        a.primaryButton.cornerRadius = Theme.radius
        a.primaryButton.height = 54
        a.primaryButton.shadow = .disabled
        a.primaryButton.font = .preferredFont(forTextStyle: .headline)
        return a
    }
}
