import SwiftUI

extension View {
    /// Input chrome: a 54pt surface that rings in ink when focused and in red when invalid.
    func ripInput(focused: Bool = false, invalid: Bool = false) -> some View {
        modifier(RipInputChrome(focused: focused, invalid: invalid))
    }
}

private struct RipInputChrome: ViewModifier {
    let focused: Bool
    let invalid: Bool

    func body(content: Content) -> some View {
        content
            .font(.ripBody)
            .foregroundStyle(Theme.textPrimary)
            .padding(.horizontal, 16)
            .frame(minHeight: 54)
            .background(Theme.surfaceRaised, in: .rect(cornerRadius: Theme.radius, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: Theme.radius, style: .continuous)
                    .strokeBorder(invalid ? Theme.negative : focused ? Theme.positive.opacity(0.7) : Theme.hairline, lineWidth: invalid || focused ? 1.5 : 1)
            }
            .contentShape(.rect(cornerRadius: Theme.radius, style: .continuous))
            .animation(Motion.snappy, value: focused)
            .animation(Motion.snappy, value: invalid)
    }
}
