import SwiftUI

/// SF Pro for body text and numbers: it ships optical sizes and tracking tables, and it reads
/// as native and trustworthy. Hierarchy comes from weight + size + tracking together.
/// Every style scales with Dynamic Type. Titles, pack names, prices, buttons and labels are the
/// brand's Inter Tight Bold (`brandDisplay`, Brand.swift); counting money stays here, in tabular figures.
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

    /// Product names (packs and bottles): bold SF Pro at the title sizes, as the web sets them
    /// (--font-sans). Brand display type is Inter Tight (Brand.swift).
    static let ripProductDisplay = Font.system(.largeTitle).weight(.bold)
    static let ripProductTitle = Font.system(.title2).weight(.semibold)
    static let ripProductHeadline = Font.system(.title3).weight(.semibold)
}

extension View {
    /// Tight tracking for large display text.
    func displayTracking() -> some View { tracking(-0.6) }
    /// Small-caps labels above values: the display face in sage, tracked wide (Brand.Tracking.label).
    func eyebrow() -> some View {
        // Capped: at its wide tracking a label past 14 pt crowds the value beside it.
        brandDisplay(11, relativeTo: .caption1, tracking: Brand.Tracking.label, maxSize: 14)
            .foregroundStyle(Theme.sage)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
    }
}
