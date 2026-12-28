/**
 * Switches for parts of the opening that need a product (and legal) decision before they're on
 * for everyone. Read at build time from Vite env:
 *
 *   VITE_VAULT_LIGHT=0    the vault opens by itself, as before First Light (by hand by default)
 *   VITE_VAULT_SECOND=0   turn off the legendary second vault (on by default)
 *   VITE_VAULT_TELL=1     turn on the tell (off by default)
 *
 * The second vault plays only after the tier light has already climbed to legendary, so it
 * celebrates an outcome the user can already see. It is on by default, but listed here so it
 * can be switched off without a code change.
 *
 * The tell lights the door's seams in the pull's tier colour during the held breath, before the
 * blast, for epic and legendary pulls only, and only when the pull really is that tier. A hint
 * of the outcome before the reveal is the kind of anticipation cue the gaming-law review is
 * about, so it stays OFF until Akash decides, after counsel has weighed in.
 */
export const VaultFlags = {
  firstLight: import.meta.env.VITE_VAULT_LIGHT !== '0',
  secondVault: import.meta.env.VITE_VAULT_SECOND !== '0',
  tell: import.meta.env.VITE_VAULT_TELL === '1',
  /**
   * VITE_IOS_SWITCH_HAPTICS=1: on iOS Safari (no Vibration API), tap the Taptic Engine by toggling
   * a hidden `<input type="checkbox" switch>`. Undocumented behaviour of iOS 18+; off until it has
   * been felt on a real iPhone.
   */
  iosSwitchHaptics: import.meta.env.VITE_IOS_SWITCH_HAPTICS === '1',
  /**
   * VITE_AR=1: "View in AR" (item sheet) and "Your shelves in AR" (Collection). OFF for now
   * (Akash, 2026-11-20): placement, scale and frame rate haven't been checked on a real iPhone.
   */
  ar: import.meta.env.VITE_AR === '1',
};
