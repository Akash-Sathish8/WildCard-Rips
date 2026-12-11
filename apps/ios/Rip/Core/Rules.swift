import Foundation

/// Small client rules both apps share (the web's lib/rules.ts says the same). The server decides;
/// these are the labels and timings the screens show.
enum Rules {
    /// The full-value window the Sell button's light band drains over (the server's 2 minutes).
    static let fullValueWindow: TimeInterval = 120
    /// Shipping is free on items worth this much or more.
    static let freeShippingFrom = Cents(10_000)
    /// Otherwise, ground shipping from the balance.
    static let shippingFee = Cents(999)

    /// The sell-back rate on the Sell button (the rip's panel and the collection): "Full value for
    /// 1:42 · then 90%", "90% of value for 23h 5m · then 80%", "80% of value". Of the value at pull
    /// (the server's schedule: 100% for 2 minutes, 90% until 24 hours, then 80%).
    static func sellOfferCaption(bps: Int, nextBps: Int?, remaining: TimeInterval?) -> String {
        let pct = Ratio.percent(bps: bps, decimals: 0)
        guard let remaining, let next = nextBps else { return "\(pct) of value" }
        if remaining <= 0 { return "Offer updating…" }
        let s = Int(remaining.rounded(.up))
        let then = Ratio.percent(bps: next, decimals: 0)
        if bps == 10_000 { return "Full value for " + String(format: "%d:%02d", s / 60, s % 60) + " · then \(then)" }
        let time = s >= 3600 ? "\(s / 3600)h \((s % 3600) / 60)m" : "\(max(1, (s + 59) / 60))m"
        return "\(pct) of value for \(time) · then \(then)"
    }

    /// The whole schedule in one line, for the explainers.
    static let sellBackSchedule = "Full value for 2 minutes after the pull, 90% for 24 hours, then 80% of the value at pull."

    /// "Free shipping" or "$9.99 shipping" for an item of this value.
    static func shippingLabel(value: Cents) -> String {
        value >= freeShippingFrom ? "Free shipping" : "\(shippingFee.formatted) shipping"
    }
}
