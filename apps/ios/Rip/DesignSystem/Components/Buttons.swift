import SwiftUI

/// The primary button (kit: solid Signal Green, Vault Black label in the display face's caps): the one
/// primary action on a screen. Holo stays off buttons; it belongs to the reveal.
struct PrimaryButtonStyle: ButtonStyle {
    var isLoading = false
    /// Add funds: a deeper green and no glow, so money in never shouts.
    var calm = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let live = isEnabled || isLoading
        let glow = calm ? (color: Color.clear, radius: CGFloat(0)) : configuration.isPressed ? Brand.glowStrong : Brand.glow
        ZStack {
            configuration.label
                .brandDisplay(16, relativeTo: .headline, tracking: Brand.Tracking.button)
                // A margin inside the fill, so a label that has to shrink (large text) never
                // runs to the button's edges.
                .padding(.horizontal, 14)
                .opacity(isLoading ? 0 : 1)
            if isLoading {
                ProgressView().tint(Theme.onInk)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 54)
        .foregroundStyle(Theme.onInk)
        .background(calm ? Brand.accentCalm : Brand.accent, in: .rect(cornerRadius: Theme.radius, style: .continuous))
        .shadow(color: live ? glow.color : .clear, radius: glow.radius)
        .opacity(live ? 1 : 0.4)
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
    /// Keep the system type: a sign-in provider's button, set like Sign in with Apple beside it.
    var systemType = false
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        ZStack {
            configuration.label.opacity(isLoading ? 0 : 1)
            if isLoading { ProgressView().tint(Theme.textSecondary) }
        }
            .modifier(SecondaryType(compact: compact, systemType: systemType))
            .foregroundStyle(Theme.textPrimary.opacity(isEnabled || isLoading ? 1 : 0.35))
            .frame(maxWidth: compact ? nil : .infinity, minHeight: compact ? 44 : 54)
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

/// The secondary button's type: the brand's display caps, or the system's for provider buttons.
private struct SecondaryType: ViewModifier {
    let compact: Bool
    let systemType: Bool

    func body(content: Content) -> some View {
        if systemType {
            content.font(compact ? .ripSubheadline.weight(.semibold) : .ripHeadline)
        } else {
            content.brandDisplay(compact ? 13 : 16, relativeTo: compact ? .subheadline : .headline, tracking: Brand.Tracking.button)
        }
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
    /// Add funds: the primary in a deeper green, without the glow.
    static var primaryCalm: PrimaryButtonStyle { PrimaryButtonStyle(calm: true) }
}

extension ButtonStyle where Self == SecondaryButtonStyle {
    static var secondary: SecondaryButtonStyle { SecondaryButtonStyle() }
    static var secondaryCompact: SecondaryButtonStyle { SecondaryButtonStyle(compact: true) }
}

extension ButtonStyle where Self == PressableStyle {
    static var pressable: PressableStyle { PressableStyle() }
}

/// A text-only action ("Forgot password?", "Change"): the words dim while pressed, and the whole
/// 44pt-tall row is the target, not just the glyphs.
struct TextActionStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        TextActionBody(configuration: configuration)
    }

    private struct TextActionBody: View {
        let configuration: Configuration
        @Environment(\.isEnabled) private var isEnabled

        var body: some View {
            configuration.label
                .frame(minHeight: 44)
                .contentShape(.rect)
                .opacity(!isEnabled ? 0.4 : configuration.isPressed ? 0.55 : 1)
                .animation(Motion.press, value: configuration.isPressed)
        }
    }
}

extension ButtonStyle where Self == TextActionStyle {
    static var textAction: TextActionStyle { TextActionStyle() }
}
