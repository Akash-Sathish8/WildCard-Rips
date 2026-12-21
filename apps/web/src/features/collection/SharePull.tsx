/**
 * "Share a pull": a card drawn on a canvas (the bottle, its name, rarity and value, the Wildcard
 * mark) handed to the system share sheet with a link. Without file sharing it shares the link;
 * without any share sheet it downloads the card and copies the link. Mirrors
 * apps/ios/Rip/Features/Collection/SharePull.swift. Nothing private goes on the card.
 */
import { useEffect, useState } from 'react';
import type { PullView, User } from '../../api/types';
import { useApp } from '../../app/model';
import { drawPhoto } from '../../art/images';
import { formatMoney } from '../../lib/money';
import { itemLabel } from '../../lib/itemLabel';
import { RARITY_HEX, RARITY_LABEL } from '../../lib/rarity';
import { IN_APP } from '../auth/inApp';
import { ShareIcon } from './icons';
import { shareNote } from './shareNote';

const ORIGIN = 'https://ripwildcard.com';

/** The sharer's public shelves when they have them; otherwise the packs. */
export function shareLink(user: User | null | undefined): string {
  if (user?.username && user.collectionPublic) return `${ORIGIN}/u/${encodeURIComponent(user.username)}`;
  return `${ORIGIN}/packs`;
}

function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const W = 360;
const H = 450;
const SCALE = 3;

/** The card as a PNG: 1080 x 1350 (a 4:5 post), always the dark stage. */
export async function drawShareCard(pull: PullView, link: string): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);
  await document.fonts?.load('700 26px "Inter Tight"').catch(() => undefined);
  const [photo, mark] = await Promise.all([pull.item.imageUrl ? load(pull.item.imageUrl) : null, load('/img/brand/wordmark-holo-2x.png')]);
  const tint = RARITY_HEX[pull.rarity].core;

  ctx.fillStyle = '#050806';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 200, 0, W / 2, 200, 190);
  glow.addColorStop(0, `${tint}6b`);
  glow.addColorStop(0.5, `${tint}14`);
  glow.addColorStop(1, `${tint}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  if (mark) {
    const h = 22;
    drawPhoto(() => ctx.drawImage(mark, 24, 24, (mark.naturalWidth / mark.naturalHeight) * h, h));
  }
  // Rarity pill, top right.
  const label = RARITY_LABEL[pull.rarity].toUpperCase();
  ctx.font = '700 12px Inter, system-ui, sans-serif';
  const lw = ctx.measureText(label).width + 20;
  ctx.strokeStyle = `${tint}b3`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(W - 24 - lw, 22, lw, 24, 12);
  ctx.stroke();
  ctx.fillStyle = tint;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, W - 24 - lw / 2, 34.5);

  // The bottle, fitted into the middle.
  if (photo) {
    const box = { x: 40, y: 70, w: W - 80, h: 230 };
    const r = Math.min(box.w / photo.naturalWidth, box.h / photo.naturalHeight);
    const w = photo.naturalWidth * r;
    const h = photo.naturalHeight * r;
    ctx.save();
    ctx.shadowColor = `${tint}80`;
    ctx.shadowBlur = 24;
    drawPhoto(() => ctx.drawImage(photo, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h));
    ctx.restore();
  }

  const d = pull.item.display;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  let y = 330;
  if (d.brand) {
    ctx.font = '600 12px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#a7b3ac';
    ctx.fillText(d.brand.toUpperCase(), W / 2, y);
    y += 30;
  }
  ctx.font = '700 26px "Inter Tight", system-ui, sans-serif';
  ctx.fillStyle = '#f2f5f3';
  ctx.fillText(d.name ?? pull.item.title, W / 2, y, W - 48);
  y += 26;
  ctx.font = '500 13px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#a7b3ac';
  ctx.fillText(`${formatMoney(BigInt(pull.item.fmvCents))} retail value · from a ${pull.packName} pack`, W / 2, y, W - 48);
  ctx.font = '500 11px Inter, system-ui, sans-serif';
  ctx.fillStyle = '#a7b3acb3';
  ctx.fillText(new URL(link).host, W / 2, H - 22);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function SharePullButton({ pull, className, iconOnly }: { pull: PullView; className?: string; iconOnly?: boolean }) {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note || !iconOnly) return;
    const t = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(t);
  }, [note, iconOnly]);

  const share = async () => {
    setBusy(true);
    setNote(null);
    const link = shareLink(app.user);
    const name = itemLabel(pull.item);
    const text = `I pulled ${name} (${RARITY_LABEL[pull.rarity]}) on Wildcard.`;
    try {
      const blob = await drawShareCard(pull, link).catch(() => null);
      const file = blob ? new File([blob], 'wildcard-pull.png', { type: 'image/png' }) : null;
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: name, text: `${text} ${link}` });
      } else if (navigator.share) {
        await navigator.share({ title: name, text, url: link });
      } else {
        // No share sheet (a desktop, or an Android app's own browser): save the card, copy the
        // link, and say only what happened. An app's browser ignores a download, so it isn't tried.
        const saved = !!blob && !IN_APP;
        if (saved) {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'wildcard-pull.png';
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }
        const copied = await copyText(`${text} ${link}`);
        setNote(shareNote(saved, copied));
      }
    } catch (e) {
      // Closing the share sheet isn't an error.
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote('Couldn’t share. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className={`share-pull ${className ?? ''}`} onClick={() => void share()} disabled={busy} aria-busy={busy || undefined} aria-label="Share this pull">
        <ShareIcon />
        {!iconOnly && <span>Share</span>}
      </button>
      <span className="visually-hidden" role="status">
        {note ?? ''}
      </span>
      {note && !iconOnly && <span className="share-pull-note t-footnote tertiary">{note}</span>}
      {/* Beside the icon alone (the reveal), the note shows for a moment, so a tap never looks dead. */}
      {note && iconOnly && (
        <span className="share-pull-tip t-footnote" aria-hidden="true">
          {note}
        </span>
      )}
    </>
  );
}
