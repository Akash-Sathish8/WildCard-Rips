import SwiftUI

/// What to do with the pull: sell back, keep in the vault, or ship.
///
/// Reads like the label on the bottle: house, name, then the details. The value
/// is the hero (it flies in from the stage count-up), the gain sits beside it as a
/// chip, a hit gets the kit's stamp beside its name, and the sell-back button carries its own
/// deadline as a draining band of ice.
struct DecisionPanel: View {
    /// Set by the first tap on Rip another.
    @State private var again = false
    let pull: PullView
    let decision: RipModel.Decision
    var onSell: () -> Void
    var onVault: () -> Void
    var onVerify: () -> Void
    /// Ship it: opens the ship sheet.
    var onShip: () -> Void = {}
    var onAgain: () -> Void
    var onDone: () -> Void
    var onDismissError: () -> Void
    /// The sell offer's window ran out: the owner fetches the pull so the button shows the new offer.
    var onOfferExpired: () -> Void = {}
    /// Panel never grows past this; content scrolls inside instead (large text sizes).
    var maxHeight: CGFloat = .infinity
    /// Shared with the stage's count-up so the number docks into the panel.
    var valueNamespace: Namespace.ID? = nil

    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.vanityStage) private var vanityStage
    /// The value has started counting up, and then arrived.
    @State private var counting = false
    @State private var landed = false

    private var rarity: Rarity { pull.rarity }

    var body: some View {
        // Actions stay pinned; at large text sizes the item details scroll above them, and the
        // market value stays pinned with the actions, so the number is always on screen.
        VStack(alignment: .leading, spacing: 18) {
            ViewThatFits(in: .vertical) {
                VStack(alignment: .leading, spacing: 16) {
                    header
                    valueBlock
                }
                VStack(alignment: .leading, spacing: 16) {
                    ScrollView { header }
                        .scrollBounceBehavior(.basedOnSize)
                        .scrollIndicators(.visible)
                    valueBlock
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            actions
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, Theme.margin)
        .padding(.top, 22)
        .padding(.bottom, 12)
        .frame(maxHeight: maxHeight, alignment: .bottom)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background { PanelSurface(rarity: rarity, vanity: vanityStage) }
        .animation(Motion.standard, value: decision)
        .task { await countUp() }
    }

    /// The last beat of the opening: once the panel has landed, the value runs up from zero
    /// and the result lands with it. A bigger pull gets a longer run.
    private func countUp() async {
        guard !counting else { return }
        if reduceMotion {
            // No run-up or bounce, but the result still lands with its haptic and sound.
            counting = true
            landed = true
            landFeedback()
            return
        }
        // Closing the rip mid-count cancels this task: nothing more plays after that.
        guard (try? await Task.sleep(for: .seconds(Demo.seconds(0.36)))) != nil else { return }
        let run = 0.6 + 0.22 * Double(rarity.rank)
        Haptics.shared.countUp(duration: run)
        Sounds.shared.play([.count0, .count1, .count2, .count3, .count4][rarity.rank], volume: 0.6)
        withAnimation(Animation.timingCurve(0.2, 0.7, 0.2, 1, duration: run).paced) { counting = true }
        guard (try? await Task.sleep(for: .seconds(Demo.seconds(run * 0.9)))) != nil else { return }
        withAnimation(Animation.spring(response: 0.38, dampingFraction: 0.58).paced) { landed = true }
        landFeedback()
    }

    /// A win lands with a success haptic and its sound; anything else with a tap.
    private func landFeedback() {
        if pull.fmvAtRevealCents >= pull.priceCents {
            Haptics.shared.success()
            Sounds.shared.play(.landWin, volume: 0.8)
        } else {
            Haptics.shared.tap()
            Sounds.shared.play(.landEven, volume: 0.7)
        }
    }

    @ViewBuilder
    private var actions: some View {
        switch decision {
        case let .sold(amount):
            outcome(badge: .soldBack, title: "Sold back for \(amount.formatted)", detail: "Added to your balance.")
        case .vaulted:
            outcome(badge: .vaulted, title: "In your collection", detail: "Sell it back any time.")
        case .shipped:
            outcome(badge: .shipped, title: "On its way soon", detail: "We'll add tracking when it ships.")
        default:
            choices.transition(.blurReplace)
        }
    }

    // MARK: Header

    /// Rarity, Provable Odds, and the label (house, name, details). The value block goes under it.
    private var header: some View {
        VStack(alignment: .leading, spacing: 16) {
            AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .center, spacing: 10) {
                RarityChip(rarity: rarity, onStage: true)
                AdaptiveSpacer()
                Button(action: onVerify) {
                    Label("Provable Odds", systemImage: "checkmark.shield")
                        .font(.ripCaption)
                        .foregroundStyle(Theme.stageSecondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .overlay { Capsule().strokeBorder(Theme.stageHairline) }
                        // 44 pt to tap, the capsule to see.
                        .padding(.vertical, 8)
                        .contentShape(.rect)
                }
                .buttonStyle(.pressable)
                .padding(.vertical, -8)
            }

            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    if let brand = pull.item.display.brand {
                        Text(brand.uppercased())
                            .font(.ripCaption)
                            .tracking(1.4)
                            .foregroundStyle(rarity.highlight.opacity(0.85))
                    }
                    Text(pull.item.display.name)
                        .font(.ripProductDisplay)
                        .foregroundStyle(Theme.stageText)
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                        .minimumScaleFactor(0.8)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(metaLine)
                        .font(.ripFootnote)
                        .foregroundStyle(Theme.stageSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if let stamp = HitStamp(rarity: rarity) {
                    stamp
                        .frame(width: 72, height: 72)
                        // Slammed down as the value lands (the hit's beat), or simply there with Reduce Motion.
                        .scaleEffect(landed || reduceMotion ? 1 : 1.6)
                        .rotationEffect(.degrees(landed || reduceMotion ? -8 : -24))
                        .opacity(landed ? 1 : 0)
                }
            }
        }
    }

    private func deltaChip(won: Bool, text: String) -> some View {
        Text(text)
            .font(.ripSubheadline.weight(.semibold).monospacedDigit())
            .foregroundStyle(won ? winColor : Theme.stageSecondary)
            .numberFit(0.75)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background((won ? winColor : Color.white).opacity(won ? 0.13 : 0.06), in: .capsule)
    }

    private var winColor: Color { vanityStage ? VanityStageLight.roseGold : Theme.positive }

    private var metaLine: String {
        // The detail line plus the first badge (fragrance: "Eau de Parfum · 100 ml · Sealed").
        [pull.item.display.detail, pull.item.badges.first]
            .compactMap(\.self)
            .joined(separator: " · ")
    }

    private var valueBlock: some View {
        let delta = pull.fmvAtRevealCents - pull.priceCents
        let won = delta.value >= 0
        return AdaptiveStack(horizontalAlignment: .leading, verticalAlignment: .lastTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Market value").font(.ripCaption).foregroundStyle(Theme.stageSecondary)
                // The final figure holds the space; the running one is drawn over it.
                Text(pull.fmvAtRevealCents.formatted)
                    .font(.system(.title, design: .default).weight(.semibold).monospacedDigit())
                    .numberFit(0.7)
                    .hidden()
                    .overlay(alignment: .leading) {
                        CountingCents(cents: counting ? Double(pull.fmvAtRevealCents.value) : 0)
                            .font(.system(.title, design: .default).weight(.semibold).monospacedDigit())
                            .foregroundStyle(Theme.stageText)
                            .numberFit(0.7)
                    }
                    .accessibilityElement()
                    .accessibilityLabel(pull.fmvAtRevealCents.formatted)
                    .modifier(MatchedValue(namespace: valueNamespace))
            }
            AdaptiveSpacer()
            VStack(alignment: typeSize.isAccessibilitySize ? .leading : .trailing, spacing: 4) {
                // Large text: the multiple goes before the amount is cut short.
                ViewThatFits(in: .horizontal) {
                    deltaChip(won: won, text: (won ? "+" : "") + delta.formatted + (multiple.map { " · \($0)" } ?? ""))
                    deltaChip(won: won, text: (won ? "+" : "") + delta.formatted)
                }
                Text("vs \(pull.priceCents.formatted) pack")
                    .font(.ripCaption)
                    .foregroundStyle(Theme.stageSecondary)
                    .monospacedDigit()
            }
            // The verdict lands with the number, not before it.
            .opacity(landed ? 1 : 0)
            .scaleEffect(landed || reduceMotion ? 1 : 0.85, anchor: typeSize.isAccessibilitySize ? .leading : .trailing)
        }
        .padding(16)
        .background(Color.white.opacity(0.04), in: .rect(cornerRadius: 18, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.stageHairline) }
    }

    /// "8.8×" when the pull beat the pack, from integer cents (tenths, rounded down).
    private var multiple: String? {
        let price = max(pull.priceCents.value, 1)
        let tenths = pull.fmvAtRevealCents.value * 10 / price
        guard tenths >= 10 else { return nil }
        return "\(tenths / 10).\(tenths % 10)×"
    }

    // MARK: Choices

    private var choices: some View {
        VStack(spacing: 10) {
            if case let .failed(error) = decision {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Theme.caution)
                    Text(error.localizedDescription).font(.ripFootnote).foregroundStyle(Theme.stageText)
                    Spacer(minLength: 0)
                    Button("OK", action: onDismissError).font(.ripFootnote.weight(.semibold)).foregroundStyle(Theme.stageSecondary)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(.rect)
                        .padding(.vertical, -12)
                }
                .padding(12)
                .background(Theme.caution.opacity(0.10), in: .rect(cornerRadius: 12, style: .continuous))
            }

            SellButton(offer: pull.buyback, loading: decision == .working(.sell), action: onSell, onExpired: onOfferExpired)
                .disabled(!pull.buyback.available || isWorking)

            AdaptiveStack(horizontalAlignment: .leading, spacing: 10) {
                ActionTile(icon: "cabinet", title: "Keep", detail: "Sell back any time",
                           loading: decision == .working(.vault), action: onVault)
                    .disabled(isWorking)
                ActionTile(icon: "shippingbox", title: "Ship it",
                           detail: Rules.shippingLabel(value: pull.item.fmvCents),
                           action: onShip)
                    .disabled(isWorking)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    // MARK: Outcome

    private func outcome(badge: StatusBadge, title: String, detail: String) -> some View {
        VStack(spacing: 12) {
            AdaptiveStack(horizontalAlignment: .leading, spacing: 14) {
                badge.frame(width: 64, height: 64)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.ripHeadline).foregroundStyle(Theme.stageText).monospacedDigit()
                        .fixedSize(horizontal: false, vertical: true)
                    Text(detail).font(.ripFootnote).foregroundStyle(Theme.stageSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                AdaptiveSpacer()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(14)
            // Room for Share in the corner.
            .padding(.trailing, 30)
            .background(Color.white.opacity(0.04), in: .rect(cornerRadius: 18, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.stageHairline) }
            .overlay(alignment: .topTrailing) {
                SharePullButton(pull: pull, style: .onStage)
                    .labelStyle(.iconOnly)
                    .frame(minWidth: 44)
                    .padding(4)
            }
            if typeSize.isAccessibilitySize {
                // Stacked: primary first, the way iOS orders stacked actions.
                VStack(spacing: 10) {
                    againButton
                    Button("Done", action: onDone).buttonStyle(.secondary)
                }
            } else {
                // "Done" sizes to its label; the primary action takes the rest and never wraps.
                HStack(spacing: 10) {
                    Button(action: onDone) { Text("Done").padding(.horizontal, 18) }
                        .buttonStyle(.secondary)
                        .fixedSize(horizontal: true, vertical: false)
                    againButton
                }
            }
        }
        .transition(.blurReplace)
    }

    private var againButton: some View {
        Button {
            // One tap, one rip: a second tap while the next rip starts does nothing.
            guard !again else { return }
            again = true
            onAgain()
        } label: {
            Text("Rip another · \(pull.priceCents.formattedCompact)").numberFit(0.75)
        }
        .buttonStyle(.primary)
        .disabled(again)
    }

    private var isWorking: Bool {
        if case .working = decision { return true }
        return false
    }
}

// MARK: - Pieces

/// The panel's surface: the kit's raised surface, lit from the top edge in the rarity color.
private struct PanelSurface: View {
    let rarity: Rarity
    var vanity = false

    private var light: Color {
        if vanity { return rarity >= .epic ? VanityStageLight.champagne : VanityStageLight.rose }
        return rarity >= .epic ? Color(hex: 0xE9FF8A) : Color(hex: 0x7CFFC4)
    }

    var body: some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: 32, topTrailingRadius: 32, style: .continuous)
        shape
            .fill(vanity ? VanityStageLight.panel : Theme.surfaceRaised)
            .overlay {
                // Glow spilling down from the reveal above.
                // The kit's light (volt for the top tiers, mint below), not a rarity flood.
                shape.fill(RadialGradient(
                    colors: [light.opacity(rarity.isHit ? 0.14 : 0.06), .clear],
                    center: UnitPoint(x: 0.5, y: 0), startRadius: 0, endRadius: 320
                ))
            }
            .overlay {
                shape.strokeBorder(LinearGradient(
                    colors: [rarity.color.opacity(0.05), rarity.highlight.opacity(rarity.isHit ? 0.55 : 0.2), rarity.color.opacity(0.05)],
                    startPoint: .leading, endPoint: .trailing
                ), lineWidth: 1)
            }
            .ignoresSafeArea(edges: .bottom)
    }
}

/// A dollar amount that can be animated: SwiftUI interpolates the cents, the text follows.
private struct CountingCents: View, Animatable {
    var cents: Double

    var animatableData: Double {
        get { cents }
        set { cents = newValue }
    }

    var body: some View {
        Text(Cents(Int64(cents.rounded())).formatted)
    }
}

/// Docks the value into the panel from the stage count-up, when a namespace is given.
private struct MatchedValue: ViewModifier {
    let namespace: Namespace.ID?

    func body(content: Content) -> some View {
        if let namespace {
            content.matchedGeometryEffect(id: "pull-value", in: namespace, properties: .position)
        } else {
            content
        }
    }
}

/// Primary sell-back action that carries its own deadline: a band of Ice (the kit's sold-back
/// colour) drains across the button while the full-value window runs, and the time sits inside it.
private struct SellButton: View {
    let offer: BuybackOffer
    var loading = false
    var action: () -> Void
    /// Called once the offer's window has run out (and again a few seconds later while the new
    /// offer hasn't arrived), so the button doesn't sit on "Offer updating…" with the old price.
    var onExpired: () -> Void = {}

    /// Length of the full-value window, matching the server's buyback policy.
    private let window = Rules.fullValueWindow
    @Environment(\.vanityStage) private var vanityStage
    /// Ice on the kit's stage; rose gold on a For Her rip.
    private var band: Color { vanityStage ? VanityStageLight.roseGold : Theme.ice }

    var body: some View {
        Button(action: action) {
            TimelineView(.periodic(from: .now, by: Demo.seconds(1))) { context in
                let remaining = offer.nextChangeAt.map { max(0, $0.timeIntervalSince(Demo.clock(context.date))) }
                let fraction = remaining.map { offer.bps == 10_000 ? min(1, $0 / window) : 0 } ?? 1
                VStack(spacing: 2) {
                    Text("Sell back \(offer.offerCents.formatted)")
                        .brandDisplay(16, relativeTo: .headline, tracking: Brand.Tracking.button)
                        .numberFit(0.7)
                    Text(caption(remaining: remaining))
                        .font(.ripCaption)
                        .monospacedDigit()
                        .opacity(0.62)
                        .contentTransition(.numericText(countsDown: true))
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .foregroundStyle(Theme.onInk)
                .frame(maxWidth: .infinity, minHeight: 60)
                .background {
                    // Ice, muted where the full-value window has drained away.
                    GeometryReader { geo in
                        ZStack(alignment: .leading) {
                            band.mix(with: Theme.textSecondary, by: 0.5)
                            // Scaled, not resized: the countdown never re-lays out the button.
                            band
                                .scaleEffect(x: fraction, y: 1, anchor: .leading)
                                .animation(Animation.linear(duration: 1).paced, value: fraction)
                        }
                    }
                }
                .clipShape(.rect(cornerRadius: Theme.radius, style: .continuous))
                .opacity(loading ? 0 : 1)
                .overlay { if loading { ProgressView().tint(Theme.onInk) } }
            }
        }
        .buttonStyle(.pressable)
        .accessibilityLabel("Sell back for \(offer.offerCents.formatted)")
        .task(id: offer.nextChangeAt) {
            // A new offer has a new nextChangeAt, which cancels this and starts the next wait.
            guard let at = offer.nextChangeAt, Demo.freezeAt == nil else { return }
            var wait = Demo.seconds(max(0, at.timeIntervalSince(Demo.clock(.now)))) + 1
            for _ in 0..<3 {
                try? await Task.sleep(for: .seconds(wait))
                if Task.isCancelled { return }
                onExpired()
                wait = 3
            }
        }
    }

    private func caption(remaining: TimeInterval?) -> String {
        Rules.sellOfferCaption(bps: offer.bps, nextBps: offer.nextBps, remaining: remaining)
    }
}

/// Square-ish secondary action: icon, title, one line of detail, optional tag.
private struct ActionTile: View {
    let icon: String
    let title: String
    var detail: String? = nil
    var badge: String? = nil
    var loading = false
    var action: () -> Void
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top) {
                    Image(systemName: icon)
                        .font(.system(size: 17, weight: .medium))
                        .foregroundStyle(Theme.stageText)
                    Spacer(minLength: 4)
                    if let badge {
                        Text(badge.uppercased())
                            .font(.system(size: 10, weight: .semibold))
                            .tracking(0.8)
                            .foregroundStyle(Theme.stageSecondary)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .overlay { Capsule().strokeBorder(Theme.stageHairline) }
                    }
                }
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.ripSubheadline.weight(.semibold)).foregroundStyle(Theme.stageText)
                    if let detail {
                        Text(detail).font(.ripCaption).foregroundStyle(Theme.stageSecondary)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
            .opacity(loading ? 0 : 1)
            .overlay { if loading { ProgressView().tint(Theme.stageText) } }
            .padding(14)
            // Fill the row's height so side-by-side tiles match even when one has less text.
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .background(Color.white.opacity(isEnabled ? 0.06 : 0.03), in: .rect(cornerRadius: 16, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.stageHairline) }
            // "Soon" tiles stay legible; plainly disabled ones recede.
            .opacity(isEnabled ? 1 : (badge != nil ? 0.72 : 0.5))
        }
        .buttonStyle(.pressable)
    }
}

// MARK: - Badges

/// The kit's hit stamp for a pull (06_Stamps_Submarks/Hits): BIG W in volt on a rare, BIG W in
/// holo on an epic, KING PULL on a legendary. None below rare. Decorative: the rarity chip and
/// the value already say it.
struct HitStamp: View {
    let asset: String

    init?(rarity: Rarity) {
        switch rarity {
        case .rare: asset = "BigW_Volt"
        case .epic: asset = "BigW_Holo"
        case .legendary: asset = "KingPull_Burst"
        default: return nil
        }
    }

    var body: some View {
        Image(asset)
            .resizable()
            .interpolation(.high)
            .scaledToFit()
            .accessibilityHidden(true)
    }
}

/// The kit's status badge for where a pull went (06_Stamps_Submarks/Status). Decorative, next to
/// the text that says the same.
enum StatusBadge: View {
    case vaulted, shipped, soldBack

    var body: some View {
        Image(asset)
            .resizable()
            .interpolation(.high)
            .scaledToFit()
            .accessibilityHidden(true)
    }

    private var asset: String {
        switch self {
        case .vaulted: "Vaulted_Tile"
        case .shipped: "Shipped_Tile"
        case .soldBack: "SoldBack_Ring"
        }
    }
}
