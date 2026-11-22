/**
 * The page's look (PackLook on iOS): the For Her shelf and its packs are ivory, everything else
 * the brand's dark. The root carries `data-look="ivory"` while a screen asks for it; tokens.css
 * swaps every token under it. Only the packs screens ask, so leaving them always returns to dark.
 */
import { useEffect } from 'react';
import { isIvory } from '../art/packTheme';
import type { PackPalette } from '../api/types';

export function usePackLook(palette: PackPalette | null | undefined): void {
  const ivory = isIvory(palette);
  useEffect(() => {
    const root = document.documentElement;
    if (ivory) root.dataset.look = 'ivory';
    else delete root.dataset.look;
    // The browser chrome (Safari's toolbar tint) follows the page.
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const before = meta?.content;
    if (meta && ivory) meta.content = '#f5eee0';
    return () => {
      delete root.dataset.look;
      if (meta && before !== undefined) meta.content = before;
    };
  }, [ivory]);
}
