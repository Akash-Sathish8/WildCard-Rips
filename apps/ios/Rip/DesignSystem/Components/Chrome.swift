import SwiftUI

// Screen and sheet chrome shared by every screen, so headers, bar buttons, the balance pill and
// icon buttons look the same everywhere (design review 2026-11-22, round 4).

/// A bar button (Done, Cancel, Close, View) on the kit's surface with its line, bone text.
/// iOS 26 would otherwise wrap it in neutral grey glass, the one cold grey in a green-tinted app.
struct BarButton: View {
    let title: String
    var prominent = false
    let action: () -> Void

    init(_ title: String, prominent: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.prominent = prominent
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.ripSubheadline.weight(.semibold))
                .foregroundStyle(prominent ? Theme.positive : Theme.textPrimary)
                .lineLimit(1)
                .fixedSize()
                .padding(.horizontal, 14)
                .frame(minHeight: 36)
                .background(Theme.surfaceRaised, in: .capsule)
                .overlay { Capsule().strokeBorder(Theme.line) }
                .frame(minHeight: 44)
                .contentShape(.rect)
        }
        .buttonStyle(.pressable)
        .fixedSize()
    }
}

/// How a sheet closes. Info sheets (nothing to lose) say Done on the right; task sheets (money,
/// an address, a username) say Cancel on the left and carry their action pinned at the bottom.
enum SheetRole {
    case info
    case task
}

/// The sheet's close button, without the system glass behind it.
struct SheetDismissItem: ToolbarContent {
    let role: SheetRole
    var label: String? = nil
    var disabled = false
    let dismiss: () -> Void

    var body: some ToolbarContent {
        if #available(iOS 26.0, *) {
            item.sharedBackgroundVisibility(.hidden)
        } else {
            item
        }
    }

    private var item: some ToolbarContent {
        ToolbarItem(placement: role == .info ? .topBarTrailing : .topBarLeading) {
            BarButton(label ?? (role == .info ? "Done" : "Cancel"), action: dismiss)
                .disabled(disabled)
        }
    }
}

/// A small close (x) at the top right, for a sheet that only asks something of the user (the
/// sign-in gate): iOS 26's own close button, a plain xmark before it.
struct SheetCloseItem: ToolbarContent {
    let dismiss: () -> Void

    var body: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) {
            if #available(iOS 26.0, *) {
                Button(role: .close, action: dismiss)
                    // Quiet: the accent would make closing the loudest thing on the sheet.
                    .tint(Theme.textSecondary)
                    .accessibilityLabel("Close")
            } else {
                Button(action: dismiss) {
                    Image(systemName: "xmark")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(Theme.textSecondary)
                        .frame(width: 30, height: 30)
                        .background(Theme.surfaceRaised, in: .circle)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .accessibilityLabel("Close")
            }
        }
    }
}

/// Any other bar button (Back, View), without the system glass.
struct BarButtonItem: ToolbarContent {
    let placement: ToolbarItemPlacement
    let title: String
    var prominent = false
    var disabled = false
    let action: () -> Void

    var body: some ToolbarContent {
        if #available(iOS 26.0, *) {
            item.sharedBackgroundVisibility(.hidden)
        } else {
            item
        }
    }

    private var item: some ToolbarContent {
        ToolbarItem(placement: placement) {
            BarButton(title, prominent: prominent, action: action).disabled(disabled)
        }
    }
}

/// The kit's Compact lockup at the bar's leading edge (web: the desktop bar's .tabbar-brand). The
/// holo one is drawn for black; For Her (light) gets it in berry and rose gold
/// (tools/images/vanity-lockup.py).
struct BrandLockupItem: ToolbarContent {
    let scheme: ColorScheme

    var body: some ToolbarContent {
        if #available(iOS 26.0, *) {
            item.sharedBackgroundVisibility(.hidden)
        } else {
            item
        }
    }

    private var item: some ToolbarContent {
        // A new item when the look changes, like the balance pill: the bar redraws it at once.
        ToolbarItem(id: "brand-\(scheme)", placement: .topBarLeading) {
            Image(scheme == .light ? "BrandLockupVanity" : "BrandLockup")
                .resizable()
                .scaledToFit()
                // Sized outright: a bar shrinks an image it's left to size to icon size.
                .frame(width: 111, height: 30)
                .fixedSize()
                .accessibilityLabel("Wildcard")
                .accessibilityAddTraits(.isHeader)
        }
    }
}

/// The balance pill in a navigation bar: our own pill, not the system glass around it. Signed
/// out it's "Sign in" (AccountPill).
struct BalanceToolbarItem: ToolbarContent {
    let balance: Cents
    var action: (() -> Void)? = nil
    /// The look the pill must draw in, where a screen sets its own (the Packs tab: For Her is
    /// light). A bar item's host can miss the window's switch, so it is told, not left to inherit.
    var scheme: ColorScheme? = nil

    var body: some ToolbarContent {
        if #available(iOS 26.0, *) {
            item.sharedBackgroundVisibility(.hidden)
        } else {
            item
        }
    }

    private var item: some ToolbarContent {
        // A new item (not just new content) when the look changes: the bar redraws it at once.
        ToolbarItem(id: "balance-\(scheme.map { "\($0)" } ?? "")", placement: .topBarTrailing) {
            AccountPill(balance: balance, action: action)
                .transformEnvironment(\.colorScheme) { if let scheme { $0 = scheme } }
        }
    }
}

extension View {
    /// The one sheet header: an inline title in the brand's caps, Done (info) on the right or
    /// Cancel (task) on the left. Use inside the sheet's NavigationStack.
    func sheetChrome(_ title: String, role: SheetRole, dismissLabel: String? = nil, dismissDisabled: Bool = false, dismiss: @escaping () -> Void) -> some View {
        self
            .brandNavigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { SheetDismissItem(role: role, label: dismissLabel, disabled: dismissDisabled, dismiss: dismiss) }
    }

    /// A tab or pushed page whose content scrolls under its title: a hard edge under the bar, so
    /// rows and amounts never show through the title (iOS 26 leaves the bar transparent).
    func brandScreen() -> some View {
        hardTopScrollEdge()
    }
}

/// An icon-only button drawn at the full 44 pt target (the rip's close, a sheet's close).
struct IconButtonStyle: ButtonStyle {
    /// Over the always-dark rip stage.
    var onStage = false

    func makeBody(configuration: Configuration) -> some View {
        IconButtonBody(configuration: configuration, onStage: onStage)
    }
}

private struct IconButtonBody: View {
    let configuration: ButtonStyleConfiguration
    let onStage: Bool
    /// A For Her rip: the stage's plum, not the kit's green.
    @Environment(\.vanityStage) private var vanity

    var body: some View {
        configuration.label
            .font(.system(.subheadline, weight: .semibold))
            .foregroundStyle(onStage ? Theme.stageText : Theme.textPrimary)
            .frame(width: 44, height: 44)
            .background(onStage ? (vanity ? VanityStageLight.panel : Color(hex: 0x111A15)) : Theme.surfaceRaised, in: .circle)
            .overlay { Circle().strokeBorder(onStage ? (vanity ? VanityStageLight.rose.opacity(0.14) : Color(hex: 0x1E2E25)) : Theme.line) }
            .scaleEffect(configuration.isPressed ? 0.94 : 1)
            .animation(Motion.press, value: configuration.isPressed)
            .contentShape(.circle)
    }
}

extension ButtonStyle where Self == IconButtonStyle {
    static var icon: IconButtonStyle { IconButtonStyle() }
    static var stageIcon: IconButtonStyle { IconButtonStyle(onStage: true) }
}

/// Row labels with their icons in one fixed-width column, so every title starts at the same x
/// whatever the symbol's width (Profile rows, How it works page 3).
struct FixedIconLabelStyle: LabelStyle {
    var width: CGFloat = 28
    var spacing: CGFloat = 12

    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: spacing) {
            configuration.icon
                .foregroundStyle(Theme.textSecondary)
                .frame(width: width, alignment: .center)
            configuration.title
                // Row separators start under the title, as with the system's own labels.
                .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
        }
    }
}

extension LabelStyle where Self == FixedIconLabelStyle {
    static var fixedIcon: FixedIconLabelStyle { FixedIconLabelStyle() }
}

/// A checkbox row for agreeing to something (Terms): still a Toggle, so VoiceOver and the
/// binding behave as one, drawn as the box people expect for agreeing.
struct CheckboxToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button {
            configuration.isOn.toggle()
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Image(systemName: configuration.isOn ? "checkmark.square.fill" : "square")
                    .font(.title3)
                    .foregroundStyle(configuration.isOn ? Theme.positive : Theme.textSecondary)
                    .contentTransition(.symbolEffect(.replace))
                configuration.label
                    .foregroundStyle(Theme.textPrimary)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        // VoiceOver: a switch with its state ("checkbox, checked"), not a selected button.
        .accessibilityRemoveTraits(.isButton)
        .accessibilityAddTraits(.isToggle)
        .accessibilityValue(configuration.isOn ? "Checked" : "Not checked")
    }
}

extension ToggleStyle where Self == CheckboxToggleStyle {
    static var checkbox: CheckboxToggleStyle { CheckboxToggleStyle() }
}

extension View {
    /// A static price: the display face with the price tracking. Counting values stay `.ripValue`.
    func brandPrice(_ size: CGFloat = 17, relativeTo style: UIFont.TextStyle = .headline) -> some View {
        brandDisplay(size, relativeTo: style, tracking: Brand.Tracking.price)
            .monospacedDigit()
    }
}
