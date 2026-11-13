/**
 * The item card lives with the art (src/art/Cards.tsx, a port of Cards.swift). This wrapper keeps
 * earlier imports of the collection's interim card working: as before, a `className` sets the
 * width (the art card otherwise fills its container). New code imports from '../../art/Cards'.
 */
import { ItemFrontCard as ArtItemFrontCard, type ItemFrontCardProps } from '../../art/Cards';

export function ItemFrontCard({ style, ...props }: ItemFrontCardProps) {
  return <ArtItemFrontCard {...props} style={{ width: undefined, ...style }} />;
}
