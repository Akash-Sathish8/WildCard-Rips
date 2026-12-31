/**
 * Share a pull: the clip plays (the light finds it, the vault's bolts say how rare it is), beside
 * the same thing as a picture. Everything is made here, on the phone, before Share is tapped: Safari
 * only opens its share sheet straight from a tap. Nothing leaves until then.
 */
import { useEffect, useRef, useState } from 'react';
import { modelOf, stillOf } from '../../art/items3d';
import type { PullView } from '../../api/types';
import { useReducedMotion } from '../../art/images';
import { GlassButton, PrimaryButton, SecondaryButton, SheetBar } from '../../design/components';
import { itemLabel } from '../../lib/itemLabel';
import { RARITY_LABEL } from '../../lib/rarity';
import { IN_APP } from '../auth/inApp';
import { Segmented } from '../packs/Segmented';
import { clipName, clipType, recordCanvas } from './shareClip';
import { CLIP_SECONDS, SHARE_H, SHARE_W, shareScene, type ShareScene } from './shareScene';
import '../packs/packs.css';

const MARK = '/img/brand/wordmark-holo-2x.webp';

function load(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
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

const canShareFile = (f: File | null): boolean => !!f && typeof navigator.share === 'function' && navigator.canShare?.({ files: [f] }) === true;

type Kind = 'clip' | 'image';
const COPIED = 'Link copied.';
const NOT_HERE = 'Can’t share from here. Open the site in your browser.';

export default function ShareSheet({ pull, link, onClose }: { pull: PullView; link: string; onClose: () => void }) {
  const reduced = useReducedMotion();
  const [type] = useState(clipType);
  const [kind, setKind] = useState<Kind>(type && !reduced ? 'clip' : 'image');
  const [scene, setScene] = useState<ShareScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [image, setImage] = useState<File | null>(null);
  const [pictureUrl, setPictureUrl] = useState<string | null>(null);
  const [clip, setClip] = useState<File | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  // The picture first: it is ready in a moment, and is what the clip ends on.
  useEffect(() => {
    let live = true;
    let url: string | null = null;
    void (async () => {
      const still = modelOf(pull.item) && stillOf(pull.item);
      const [photo, mark] = await Promise.all([still ? load(still) : null, load(MARK), document.fonts?.load('600 28px "Inter Tight"').catch(() => undefined)]);
      if (!live) return;
      if (!photo) return setFailed(true);
      try {
        const s = shareScene(pull, { photo, mark });
        const c = document.createElement('canvas');
        c.width = SHARE_W * 3;
        c.height = SHARE_H * 3;
        s.draw(c.getContext('2d')!, 3, CLIP_SECONDS);
        const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
        if (!live) return;
        if (!blob) return setFailed(true);
        url = URL.createObjectURL(blob);
        setImage(new File([blob], 'wildcard-pull.png', { type: 'image/png' }));
        setPictureUrl(url);
        setScene(s);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [pull]);

  // The clip plays on a loop, and its first whole run is recorded.
  const recorded = useRef(false);
  useEffect(() => {
    const el = canvas.current;
    if (kind !== 'clip' || !scene || !el || !type) return;
    const ctx = el.getContext('2d')!;
    let live = true;
    let raf = 0;
    let start: number | null = null;
    let rec: ReturnType<typeof recordCanvas> | null = null;
    const begin = () => {
      start = null;
      if (recorded.current) return;
      try {
        scene.draw(ctx, 2, 0);
        rec = recordCanvas(el, type);
      } catch {
        // It can't after all: the picture still can.
        setKind('image');
      }
    };
    const tick = (now: number) => {
      if (!live) return;
      start ??= now;
      const t = (now - start) / 1000;
      scene.draw(ctx, 2, Math.min(t, CLIP_SECONDS));
      if (t >= CLIP_SECONDS) {
        if (rec) {
          const done = rec;
          rec = null;
          void done.stop().then((b) => {
            if (!live) return;
            if (!b) return setKind('image');
            recorded.current = true;
            setClip(new File([b], clipName(type), { type: b.type }));
          });
        }
        if (t >= CLIP_SECONDS + 1.2) start = now;
      }
      raf = requestAnimationFrame(tick);
    };
    // Left for another app part way: frames stop, so that run is thrown away and starts again.
    const seen = () => {
      if (!rec) return;
      rec.cancel();
      rec = null;
      if (document.visibilityState === 'visible') begin();
    };
    const back = () => (document.visibilityState === 'visible' && !rec && !recorded.current && start !== null ? begin() : seen());
    document.addEventListener('visibilitychange', back);
    begin();
    raf = requestAnimationFrame(tick);
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', back);
      rec?.cancel();
    };
  }, [kind, scene, type]);

  const file = kind === 'clip' ? clip : image;
  const text = `I pulled ${itemLabel(pull.item)} (${RARITY_LABEL[pull.rarity]}) from the ${pull.packName} pack.`;
  const native = canShareFile(file ?? image);
  // An app's own browser ignores a download, so it isn't offered there.
  const canSave = !native && !IN_APP;

  const share = async () => {
    setNote(null);
    try {
      if (file && canShareFile(file)) await navigator.share({ files: [file], text: `${text} ${link}` });
      else if (typeof navigator.share === 'function' && !canSave) await navigator.share({ text, url: link });
      else if (file && canSave) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        setNote('Saved.');
      } else setNote(NOT_HERE);
    } catch (e) {
      // Closing the share sheet isn't an error.
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote('Couldn’t share. Try again.');
    }
  };
  const copy = async () => setNote((await copyText(link)) ? COPIED : NOT_HERE);

  return (
    <div className="ios-sheet share-sheet">
      <SheetBar title="Share" leading={<GlassButton onClick={onClose}>Close</GlassButton>} />
      <div className="share-body">
        <div className="share-frame" role="img" aria-label={`${itemLabel(pull.item)}, ${RARITY_LABEL[pull.rarity]}, from the ${pull.packName} pack`}>
          {failed ? (
            <p className="share-failed">Couldn’t load the picture. You can still copy the link.</p>
          ) : kind === 'clip' && scene ? (
            <canvas ref={canvas} width={SHARE_W * 2} height={SHARE_H * 2} />
          ) : pictureUrl ? (
            // A real picture: inside an app with no Share, holding it can still save it.
            <img src={pictureUrl} alt="" />
          ) : (
            <span className="spinner tertiary" />
          )}
        </div>
        {type && !failed && (
          <Segmented
            className="share-kinds"
            label="Share as"
            value={kind}
            onChange={(k) => setKind(k as Kind)}
            tabs={[
              { key: 'clip', label: 'Clip' },
              { key: 'image', label: 'Image' },
            ]}
          />
        )}
        <div className="share-actions">
          {!failed && (
            <PrimaryButton type="button" loading={!file} disabled={!file} onClick={() => void share()}>
              {canSave ? (kind === 'clip' ? 'Save clip' : 'Save image') : 'Share'}
            </PrimaryButton>
          )}
          <SecondaryButton type="button" onClick={() => void copy()}>
            Copy link to this pack
          </SecondaryButton>
        </div>
        <p className="share-note" role="status">
          {note ?? (kind === 'clip' && !clip && !failed ? 'Making your clip…' : null)}
        </p>
      </div>
    </div>
  );
}
