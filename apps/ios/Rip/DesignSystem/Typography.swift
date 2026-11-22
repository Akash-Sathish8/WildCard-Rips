import SwiftUI

/// SF Pro for body text and numbers: it ships optical sizes and tracking tables, and it reads
/// as native and trustworthy. Hierarchy comes from weight + size + tracking together.
/// Every style scales with Dynamic Type. Titles, pack names, prices, buttons and labels are the
/// brand's Russo One (`brandDisplay`, Brand.swift); counting money stays here, in tabular figures.
extension Font {
    static let ripDisplay = Font.system(.largeTitle, design: .default).weight(.semibold)
    static let ripTitle = Font.system(.title2, design: .default).weight(.semibold)
    static let ripHeadline = Font.system(.headline, design: .default).weight(.semibold)
    static let ripBody = Font.system(.body)
    static let ripCallout = Font.system(.callout)
    static let ripSubheadline = Font.system(.subheadline)
    static let ripFootnote = Font.system(.footnote)
    static let ripCaption = Font.system(.caption).weight(.medium)
    /// Large money figures. Tabular digits so counting never jitters.
    static let ripValue = Font.system(.largeTitle, design: .default).weight(.semibold).monospacedDigit()
    static let ripValueSmall = Font.system(.headline, design: .default).weight(.semibold).monospacedDigit()
    static let ripMono = Font.system(.footnote, design: .monospaced)

    /// Product names (packs and bottles) set in New York, the way fragrance houses
    /// set a name on a label. Chrome, numbers and controls stay in SF Pro.
    static let ripProductDisplay = Font.system(.largeTitle, design: .serif).weight(.regular)
    static let ripProductTitle = Font.system(.title2, design: .serif).weight(.regular)
    static let ripProductHeadline = Font.system(.title3, design: .serif).weight(.regular)
}

extension View {
    /// Tight tracking for large display text.
    func displayTracking() -> some View { tracking(-0.6) }
    /// Small-caps labels above values: Russo One in sage, tracked wide (kit label, .3em).
    func eyebrow() -> some View {
        // Capped: at its wide tracking a label past 14 pt crowds the value beside it.
        brandDisplay(11, relativeTo: .caption1, tracking: Brand.Tracking.label, maxSize: 14)
            .foregroundStyle(Theme.sage)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
    }
}
