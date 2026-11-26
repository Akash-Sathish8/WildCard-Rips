import SwiftUI
import UIKit

// For Her's vanity look (design 2026-11-22, direction "B · Vanity"): blush, berry ink and rose
// gold. Since 2026-11-25 the shelf and the pack page show the same Deuce/Jack/King/Ace boxes as
// For Him, drawn in blush (PackTheme.vanity); the colours themselves are the light side of the
// Theme tokens (the For Her shelf turns the Packs tab light). What's left here: the look's
// cross-fade and the rip's vanity light. Web: apps/web/src/lib/look.ts (same values).

/// The look switching (For Him <-> For Her, or leaving the Packs tab) would flip every colour in
/// one frame. Instead the screen as it was fades out over the new look: a snapshot of the window,
/// laid on top and dissolved. Call it just before the change.
@MainActor
enum LookCrossfade {
    /// A fade is under way (its snapshot is still on screen).
    private static var active = false

    /// Fade unless one is already running (the change it covers is this one).
    static func runIfIdle() {
        if !active { run() }
    }

    static func run(duration: Double = 0.35) {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
        guard let window = windows.first(where: \.isKeyWindow) ?? windows.first,
              let snapshot = window.snapshotView(afterScreenUpdates: false) else { return }
        snapshot.frame = window.bounds
        snapshot.isUserInteractionEnabled = false
        window.addSubview(snapshot)
        active = true
        UIView.animate(withDuration: Demo.seconds(duration), delay: 0, options: [.curveEaseOut, .allowUserInteraction, .beginFromCurrentState]) {
            snapshot.alpha = 0
        } completion: { _ in
            snapshot.removeFromSuperview()
            active = false
        }
    }
}

/// The rip of a For Her pack: the same always-dark stage, vault and explosion, lit in the vanity's
/// rose and champagne instead of the kit's mint and volt, on a plum-black ground. Set by RipView.
enum VanityStageLight {
    /// The ground under the vault.
    static let stage = Color(hex: 0x0E080B)
    /// The decision panel's face.
    static let panel = Color(hex: 0x1F161C)
    /// The light up to rare (the kit's mint here).
    static let rose = Color(hex: 0xF2B8C0)
    /// The light for epic and legendary (the kit's volt here).
    static let champagne = Color(hex: 0xF6D7B0)
    /// Sell back and wins (the kit's ice and green here): rose gold.
    static let roseGold = Color(hex: 0xE8B4A0)
}

extension EnvironmentValues {
    /// The rip on show is a For Her pack's (VanityStageLight).
    @Entry var vanityStage = false
}
