import SwiftUI

/// The brand's holo button (the site's .btn): the one primary action on a screen.
struct PrimaryButtonStyle: ButtonStyle {
    var isLoading = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        ZStack {
            configuration.label
                .font(.ripHeadline)
                .opacity(isLoading ? 0 : 1)
            if isLoading {
                ProgressView().tint(Theme.onInk)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 54)
        .foregroundStyle(Theme.onInk)
        .background(Brand.holo, in: .rect(cornerRadius: Theme.radius, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: Theme.radius, style: .continuous)
                .strokeBorder(Color.white.opacity(0.28), lineWidth: 1)
        }
        .shadow(color: Brand.accent.opacity(isEnabled || isLoading ? 0.35 : 0), radius: 14, y: 8)
        .opacity(isEnabled || isLoading ? 1 : 0.4)
        .contentShape(.rect(cornerRadius: Theme.radius, style: .continuous))
        .scaleEffect(configuration.isPressed ? 0.97 : 1)
        .animation(Motion.press, value: configuration.isPressed)
        .pressFeedback(.impact(weight: .medium, intensity: 0.7), pressed: configuration.isPressed)
    }
}

/// Quiet bordered button for secondary actions.
struct SecondaryButtonStyle: ButtonStyle {
    var compact = false
    var isLoading = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        ZStack {
            configuration.label.opacity(isLoading ? 0 : 1)
            if isLoading { ProgressView().tint(Theme.textSecondary) }
        }
            .font(compact ? .ripSubheadline.weight(.semibold) : .ripHeadline)
            .foregroundStyle(Theme.textPrimary.opacity(isEnabled || isLoading ? 1 : 0.35))
            .frame(maxWidth: compact ? nil : .infinity, minHeight: compact ? 40 : 54)
            .padding(.horizontal, compact ? 14 : 0)
            .background(configuration.isPressed ? Theme.surfacePressed : Theme.surfaceRaised, in: .rect(cornerRadius: compact ? Theme.radiusSmall + 2 : Theme.radius, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: compact ? Theme.radiusSmall + 2 : Theme.radius, style: .continuous)
                    .strokeBorder(Theme.hairline)
            }
            .contentShape(.rect(cornerRadius: Theme.radius, style: .continuous))
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(Motion.press, value: configuration.isPressed)
            .pressFeedback(.impact(weight: .light, intensity: 0.7), pressed: configuration.isPressed)
    }
}

/// Press feedback for custom tappable surfaces (cards, rows).
struct PressableStyle: ButtonStyle {
    var scale: CGFloat = 0.98
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? scale : 1)
            .animation(Motion.press, value: configuration.isPressed)
            .pressFeedback(.impact(flexibility: .soft, intensity: 0.6), pressed: configuration.isPressed)
    }
}

private extension View {
    /// A tap under the finger the moment a button goes down: the heavier the action, the
    /// firmer the tap. Nothing on release; what the action did speaks for itself.
    func pressFeedback(_ feedback: SensoryFeedback, pressed: Bool) -> some View {
        hapticFeedback(feedback, trigger: pressed) { _, now in now }
    }
}

extension ButtonStyle where Self == PrimaryButtonStyle {
    static var primary: PrimaryButtonStyle { PrimaryButtonStyle() }
    static func primary(loading: Bool) -> PrimaryButtonStyle { PrimaryButtonStyle(isLoading: loading) }
}

extension ButtonStyle where Self == SecondaryButtonStyle {
    static var secondary: SecondaryButtonStyle { SecondaryButtonStyle() }
    static var secondaryCompact: SecondaryButtonStyle { SecondaryButtonStyle(compact: true) }
}

extension ButtonStyle where Self == PressableStyle {
    static var pressable: PressableStyle { PressableStyle() }
}
