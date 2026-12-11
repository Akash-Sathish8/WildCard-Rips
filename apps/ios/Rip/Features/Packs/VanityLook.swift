import SwiftUI
import UIKit

// For Her's light on the rip. Since the minimal pass (12/11) there is one look: the page is black
// for both shelves and For Her's boxes are pearl (PackTheme.vanity). What's left here is the
// vault's own light on a For Her rip (rose and champagne), which the vault reads through
// `vanityStage`; the vault is kept as it was.

/// The rip of a For Her pack: the same always-dark stage, vault and explosion, the vault lit in
/// rose and champagne instead of the kit's mint and volt. Set by RipView.
enum VanityStageLight {
    /// The light up to rare (the kit's mint here).
    static let rose = Color(hex: 0xF2B8C0)
    /// The light for epic and legendary (the kit's volt here).
    static let champagne = Color(hex: 0xF6D7B0)
}

extension EnvironmentValues {
    /// The rip on show is a For Her pack's (VanityStageLight).
    @Entry var vanityStage = false
}
