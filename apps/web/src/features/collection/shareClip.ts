/** What a shared pull is sent as, and the link it carries. */
const ORIGIN = 'https://ripwildcard.com';

/** The pack it came from; the shelf when that pack is no longer sold. */
export function shareLink(slug: string | null | undefined): string {
  return slug ? `${ORIGIN}/packs/${encodeURIComponent(slug)}` : `${ORIGIN}/packs`;
}

/** What a canvas can be recorded as here. */
const TYPES = ['video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

/** The first type this browser records, MP4 before WebM (Instagram and Messages take MP4). Null: no clips here. */
export function clipType(can: (type: string) => boolean = (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)): string | null {
  if (typeof HTMLCanvasElement !== 'undefined' && !('captureStream' in HTMLCanvasElement.prototype)) return null;
  return TYPES.find(can) ?? null;
}

export const clipName = (type: string): string => `wildcard-pull.${type.startsWith('video/mp4') ? 'mp4' : 'webm'}`;

/** Starts recording; `stop` gives the clip (null if it came to nothing), `cancel` throws it away. */
export function recordCanvas(canvas: HTMLCanvasElement, type: string): { stop: () => Promise<Blob | null>; cancel: () => void } {
  const stream = canvas.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
  const parts: Blob[] = [];
  let failed = false;
  rec.ondataavailable = (e) => e.data.size > 0 && parts.push(e.data);
  const ended = new Promise<void>((resolve) => {
    rec.onstop = () => resolve();
    rec.onerror = () => {
      failed = true;
      resolve();
    };
  });
  rec.start();
  const end = () => {
    if (rec.state !== 'inactive') rec.stop();
  };
  const release = () => stream.getTracks().forEach((t) => t.stop());
  return {
    stop: async () => {
      end();
      await ended;
      release();
      return failed || parts.length === 0 ? null : new Blob(parts, { type: type.split(';')[0] });
    },
    cancel: () => {
      end();
      release();
    },
  };
}
