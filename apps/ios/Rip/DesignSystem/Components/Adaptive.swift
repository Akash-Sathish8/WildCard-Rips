import SwiftUI

/// A row that becomes a column at accessibility text sizes, the way Apple's own
/// apps reflow. Use for any horizontal arrangement of text that must stay legible.
struct AdaptiveStack<Content: View>: View {
    var horizontalAlignment: HorizontalAlignment = .leading
    var verticalAlignment: VerticalAlignment = .center
    var spacing: CGFloat? = nil
    @ViewBuilder var content: Content
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: horizontalAlignment, spacing: spacing))
            : AnyLayout(HStackLayout(alignment: verticalAlignment, spacing: spacing))
        layout { content }
    }
}

extension View {
    /// Money and other numbers must never break across lines. Shrinks slightly instead.
    func numberFit(_ minimumScale: CGFloat = 0.6) -> some View {
        lineLimit(1).minimumScaleFactor(minimumScale)
    }
}

/// A Spacer that disappears at accessibility sizes, for use inside AdaptiveStack.
struct AdaptiveSpacer: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        if !typeSize.isAccessibilitySize { Spacer(minLength: 8) }
    }
}

extension View {
    /// iOS 26: a hard edge under the navigation bar for image-heavy scroll content (shelves of
    /// bottles, the pack's art), so photos don't show through the title as they scroll under it.
    @ViewBuilder func hardTopScrollEdge() -> some View {
        if #available(iOS 26.0, *) {
            scrollEdgeEffectStyle(.hard, for: .top)
        } else {
            self
        }
    }
}
