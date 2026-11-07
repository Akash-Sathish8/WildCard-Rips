import SwiftUI

extension View {
    /// Applies DEMO_SCROLL as the scroll view's anchor. No-op unless the flag is set (Debug only).
    func demoScrollAnchor() -> some View {
        modifier(DemoScrollAnchor())
    }
}

private struct DemoScrollAnchor: ViewModifier {
    func body(content: Content) -> some View {
        switch Demo.scroll {
        case "bottom":
            content.defaultScrollAnchor(.bottom, for: .initialOffset).defaultScrollAnchor(.bottom, for: .sizeChanges)
        case "middle":
            content.defaultScrollAnchor(.center, for: .initialOffset).defaultScrollAnchor(.center, for: .sizeChanges)
        default:
            content
        }
    }
}
