/**
 * The art port (apps/ios/Rip/Features/Rip/Art): everything other parts may want.
 *
 *   ItemVisual        an item: its photo; for bottle-art categories the drawn bottle while it loads / without one
 *   PackBox           the gift box for a pack (PackArt), with its sheen and rotating window
 *   PackPanel         the dark panel a pack is shown on (pack page hero)
 *   ItemFrontCard     the face-up collector card; BottleThumb the small tile for lists and odds
 *   BottleArt         the procedural bottle as a component; drawBottle to draw it on a canvas
 *   bottleSpec(item)  how a bottle-art item is drawn, from its display.art hints; isBottle(item)
 *   packTheme(tier, palette)  a pack's colours (light/base/deep, foil, panel, numeral…)
 *   guillocheRosette / guillocheWaves  security-print paths (Path2D)
 */
export { ItemVisual, type ItemVisualProps } from './ItemVisual';
export { ObjectArt } from './ObjectArt';
export { PackBox, type PackBoxProps, type PackSheen } from './PackBox';
export { PackPanel, type PackPanelProps } from './PackPanel';
export { BottleThumb, CardMetrics, ItemFrontCard, Monogram, type ItemFrontCardProps } from './Cards';
export { BottleArt, fitAspect, type BottleArtProps } from './BottleArt';
export { BOTTLE_ASPECT, drawBottle, type Tilt } from './drawBottle';
export { BoxGeometry, drawFoilSeal, drawPackFace, PACK_ASPECT } from './drawPack';
export {
  bottleSpec,
  isBottle,
  juiceForFamily,
  type BottleSpec,
  type Cap,
  type Silhouette,
} from './bottle';
export { packTheme, type PackTheme } from './packTheme';
export { alpha, css, hex, mix, type RGBA } from './color';
export { guillocheRosette, guillocheWaves } from './Guilloche';
export { cachedImage, loadImage } from './images';
