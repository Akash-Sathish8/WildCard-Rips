/**
 * OWNER: art. "View in AR" on iPhone and iPad: Safari hands a USDZ to AR Quick Look when an
 * `<a rel="ar">` holding an `<img>` is followed. The model is made on the device (model.ts), so a
 * Blob URL is enough; nothing is uploaded.
 *
 * Android is not covered: Scene Viewer runs as a separate app and needs a public HTTPS URL for the
 * model, which needs the image CDN (R2) to host generated models. Until then the button only shows
 * where Quick Look exists.
 */
import type { BottleSource } from './model';
import { VaultFlags } from '../../features/vault/flags';

/**
 * True on browsers that open AR Quick Look (iOS/iPadOS Safari and its WebViews), and only while
 * the AR flag is on (VaultFlags.ar, VITE_AR=1). Every AR button checks this, so the flag hides them all.
 */
export function canQuickLook(): boolean {
  if (!VaultFlags.ar) return false;
  if (typeof document === 'undefined') return false;
  const a = document.createElement('a');
  return a.relList?.supports?.('ar') ?? false;
}

function open(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.rel = 'ar';
  // Life-size: don't let pinch scale it (the point is how big it really is).
  a.href = `${url}#allowsContentScaling=0`;
  // Quick Look only follows an AR link that contains an image.
  a.appendChild(document.createElement('img'));
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 60_000);
}

/** One bottle, life-size, on the nearest table. Resolves false if it couldn't be built. */
export async function viewBottleInAR(bottle: BottleSource): Promise<boolean> {
  const { bottleModel, toUsdz } = await import('./model');
  const model = await bottleModel(bottle);
  if (!model) return false;
  open(await toUsdz(model));
  return true;
}

/** The whole collection on oak shelves, life-size. */
export async function viewShelfInAR(bottles: BottleSource[]): Promise<boolean> {
  const { shelfModel, toUsdz } = await import('./model');
  const model = await shelfModel(bottles);
  if (!model) return false;
  open(await toUsdz(model));
  return true;
}
