/**
 * "Share this pull": opens the share sheet (ShareSheet.tsx), which makes a picture and a short clip
 * of the item, its pack and its rarity, with a link back to that pack. Nothing private is on either,
 * and nothing is sent until Share is tapped there.
 */
import { Suspense, useState } from 'react';
import type { PullView } from '../../api/types';
import { lazyRetry } from '../../app/recovery';
import { Sheet } from '../../design/components';
import { usePacks } from '../../lib/categories';
import { ShareIcon } from './icons';
import { shareLink } from './shareClip';
import './share.css';

const ShareSheet = lazyRetry(() => import('./ShareSheet'));

export function SharePullButton({ pull, slug, className, iconOnly, onOpenChange }: { pull: PullView; /** The pack's, when the caller has it. */ slug?: string; className?: string; iconOnly?: boolean; /** The sheet over the page: its owner leaves the keys alone meanwhile. */ onOpenChange?: (open: boolean) => void }) {
  const [open, setOpenState] = useState(false);
  const setOpen = (on: boolean) => {
    setOpenState(on);
    onOpenChange?.(on);
  };
  const packs = usePacks();
  const link = shareLink(slug ?? packs.data?.packs.find((p) => p.id === pull.packId)?.slug);
  return (
    <>
      <button type="button" className={`share-pull ${className ?? ''}`} onPointerDown={() => void ShareSheet.preload()} onClick={() => setOpen(true)} aria-label="Share this pull">
        <ShareIcon />
        {!iconOnly && <span>Share</span>}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Share this pull">
        <Suspense fallback={<div className="share-loading"><span className="spinner tertiary" role="status" aria-label="Loading" /></div>}>
          <ShareSheet pull={pull} link={link} onClose={() => setOpen(false)} />
        </Suspense>
      </Sheet>
    </>
  );
}
