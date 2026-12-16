/**
 * Whether to hold back downloads nobody has asked for yet (warming other shelves' photos): the
 * player turned on Data Saver / Low Data Mode, or the connection is 3G or slower. Those bytes then
 * compete with the pack on screen and the first tap. Chrome and Android report this; Safari
 * doesn't (navigator.connection is missing there), so it warms as before.
 */
interface ConnectionInfo {
  saveData?: boolean;
  effectiveType?: string;
}

export function holdBackPrefetch(nav: { connection?: ConnectionInfo } = navigator as { connection?: ConnectionInfo }): boolean {
  const c = nav.connection;
  if (!c) return false;
  return c.saveData === true || c.effectiveType === 'slow-2g' || c.effectiveType === '2g' || c.effectiveType === '3g';
}
