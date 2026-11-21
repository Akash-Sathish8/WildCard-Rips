/**
 * Draws a product by art kind (watch, bag, lipstick, compact, sneaker, ring) from its
 * ProductSpec: an item with no photo yet still looks like what it is. 72×100, standing on the
 * bottom edge, like the drawn bottle. Mirrored in apps/ios/Rip/Features/Rip/Art/ProductArt.swift.
 */
import { useId, useMemo, type CSSProperties, type ReactNode } from 'react';
import type { ItemCard } from '../../api/types';
import { productSpec, type ProductKind, type ProductSpec } from './productSpec';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** n mixed toward white (t > 0) or black (t < 0). */
function shade(n: number, t: number): string {
  const ch = (c: number) => Math.round(t >= 0 ? c + (255 - c) * t : c * (1 + t));
  return `rgb(${ch((n >> 16) & 255)} ${ch((n >> 8) & 255)} ${ch(n & 255)})`;
}

interface Ink {
  id: (name: string) => string;
  url: (name: string) => string;
}

/** Shared gradients: the body in its tint (lit left, shadowed right), the metal, a gloss. */
function Defs({ s, ink }: { s: ProductSpec; ink: Ink }) {
  const [ml, mm, md] = s.metal;
  return (
    <defs>
      <linearGradient id={ink.id('body')} x1="0" y1="0" x2="1" y2="0.25">
        <stop offset="0" stopColor={shade(s.tint, 0.22)} />
        <stop offset="0.45" stopColor={hex(s.tint)} />
        <stop offset="1" stopColor={shade(s.tint, -0.45)} />
      </linearGradient>
      <linearGradient id={ink.id('bodyV')} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={shade(s.tint, 0.18)} />
        <stop offset="1" stopColor={shade(s.tint, -0.35)} />
      </linearGradient>
      <linearGradient id={ink.id('metal')} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor={hex(md)} />
        <stop offset="0.3" stopColor={hex(ml)} />
        <stop offset="0.55" stopColor={hex(mm)} />
        <stop offset="0.8" stopColor={hex(ml)} />
        <stop offset="1" stopColor={hex(md)} />
      </linearGradient>
      <radialGradient id={ink.id('dial')} cx="0.38" cy="0.32" r="0.8">
        <stop offset="0" stopColor={shade(s.tint, 0.25)} />
        <stop offset="1" stopColor={shade(s.tint, -0.4)} />
      </radialGradient>
      <linearGradient id={ink.id('gloss')} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity={0.38} />
        <stop offset="0.45" stopColor="#fff" stopOpacity={0} />
      </linearGradient>
      <radialGradient id={ink.id('shadow')} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#000" stopOpacity={0.35} />
        <stop offset="1" stopColor="#000" stopOpacity={0} />
      </radialGradient>
    </defs>
  );
}

const Floor = ({ ink, w = 44 }: { ink: Ink; w?: number }) => <ellipse cx="36" cy="98" rx={w / 2} ry="2.2" fill={ink.url('shadow')} />;

function Watch({ s, ink }: { s: ProductSpec; ink: Ink }) {
  const metalStrap = s.r[0] > 0.55;
  const strap = metalStrap ? ink.url('metal') : shade(s.r[1] > 0.5 ? 0x2a1a12 : 0x5a3620, 0);
  const cx = 36;
  const cy = 54;
  const links = metalStrap ? [10, 16, 22, 28, 80, 86, 92] : [];
  const caseShape: ReactNode =
    s.variant === 'square' ? (
      <rect x={cx - 18} y={cy - 18} width="36" height="36" rx="6" fill={ink.url('metal')} />
    ) : s.variant === 'tonneau' ? (
      <path d={`M${cx - 15} ${cy - 21} Q${cx} ${cy - 25} ${cx + 15} ${cy - 21} Q${cx + 21} ${cy} ${cx + 15} ${cy + 21} Q${cx} ${cy + 25} ${cx - 15} ${cy + 21} Q${cx - 21} ${cy} ${cx - 15} ${cy - 21} Z`} fill={ink.url('metal')} />
    ) : (
      <circle cx={cx} cy={cy} r="20" fill={ink.url('metal')} />
    );
  const dialShape: ReactNode =
    s.variant === 'square' ? (
      <rect x={cx - 14} y={cy - 14} width="28" height="28" rx="3.5" fill={ink.url('dial')} />
    ) : s.variant === 'tonneau' ? (
      <path d={`M${cx - 11.5} ${cy - 17} Q${cx} ${cy - 20} ${cx + 11.5} ${cy - 17} Q${cx + 16.5} ${cy} ${cx + 11.5} ${cy + 17} Q${cx} ${cy + 20} ${cx - 11.5} ${cy + 17} Q${cx - 16.5} ${cy} ${cx - 11.5} ${cy - 17} Z`} fill={ink.url('dial')} />
    ) : (
      <circle cx={cx} cy={cy} r="16" fill={ink.url('dial')} />
    );
  const light = (s.tint & 0xff) + ((s.tint >> 8) & 0xff) + ((s.tint >> 16) & 0xff) > 500;
  const mark = light ? '#2a2a2e' : '#f3efe6';
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = (i * Math.PI) / 6;
    const r1 = i % 3 === 0 ? 11 : 12.5;
    return <line key={i} x1={cx + Math.sin(a) * r1} y1={cy - Math.cos(a) * r1} x2={cx + Math.sin(a) * 14} y2={cy - Math.cos(a) * 14} stroke={mark} strokeWidth={i % 3 === 0 ? 1.3 : 0.6} strokeLinecap="round" opacity={0.9} />;
  });
  // 10:10, the way every watch is shown.
  const hand = (deg: number, len: number, w: number) => {
    const a = (deg * Math.PI) / 180;
    return <line x1={cx} y1={cy} x2={cx + Math.sin(a) * len} y2={cy - Math.cos(a) * len} stroke={mark} strokeWidth={w} strokeLinecap="round" />;
  };
  return (
    <>
      <Floor ink={ink} w={30} />
      <rect x={cx - 10} y="2" width="20" height="34" rx="3" fill={strap} />
      <rect x={cx - 10} y="72" width="20" height="25" rx="3" fill={strap} />
      {links.map((y) => (
        <line key={y} x1={cx - 10} y1={y} x2={cx + 10} y2={y} stroke="#000" strokeOpacity={0.25} strokeWidth="0.6" />
      ))}
      {!metalStrap && <line x1={cx - 7.5} y1="4" x2={cx - 7.5} y2="34" stroke="#fff" strokeOpacity={0.12} strokeDasharray="1.2 1.4" strokeWidth="0.5" />}
      {!metalStrap && <line x1={cx + 7.5} y1="4" x2={cx + 7.5} y2="34" stroke="#fff" strokeOpacity={0.12} strokeDasharray="1.2 1.4" strokeWidth="0.5" />}
      <rect x={cx + (s.variant === 'round' ? 19 : 17.5)} y={cy - 3} width="4" height="6" rx="1.2" fill={ink.url('metal')} />
      {caseShape}
      {dialShape}
      {ticks}
      {hand(-60, 8, 1.6)}
      {hand(60, 12, 1.1)}
      <circle cx={cx} cy={cy} r="1.3" fill={mark} />
      <ellipse cx={cx - 6} cy={cy - 9} rx="9" ry="5" fill="#fff" opacity={0.1} transform={`rotate(-30 ${cx - 6} ${cy - 9})`} />
    </>
  );
}

function Bag({ s, ink }: { s: ProductSpec; ink: Ink }) {
  switch (s.variant) {
    case 'clutch':
      return (
        <>
          <Floor ink={ink} w={64} />
          <rect x="5" y="58" width="62" height="38" rx="5" fill={ink.url('body')} />
          <path d="M5 63 Q5 58 10 58 L62 58 Q67 58 67 63 L67 74 L36 84 L5 74 Z" fill={ink.url('bodyV')} />
          <path d="M8 74 L36 83 L64 74" fill="none" stroke="#000" strokeOpacity={0.2} strokeWidth="0.8" />
          <rect x="31" y="78" width="10" height="6" rx="1.5" fill={ink.url('metal')} />
          <rect x="5" y="58" width="62" height="38" rx="5" fill={ink.url('gloss')} />
        </>
      );
    case 'bucket':
      return (
        <>
          <Floor ink={ink} w={50} />
          <path d="M22 34 Q36 4 50 34" fill="none" stroke={shade(s.tint, -0.3)} strokeWidth="3.2" strokeLinecap="round" />
          <path d="M12 38 L60 38 L56 88 Q55 97 46 97 L26 97 Q17 97 16 88 Z" fill={ink.url('body')} />
          <ellipse cx="36" cy="38" rx="24" ry="4.5" fill={shade(s.tint, -0.5)} />
          <ellipse cx="36" cy="38" rx="24" ry="4.5" fill="none" stroke={shade(s.tint, 0.15)} strokeWidth="1" />
          <path d="M14 44 Q36 50 58 44" fill="none" stroke={ink.url('metal')} strokeWidth="1.4" />
          <circle cx="20" cy="34" r="2" fill={ink.url('metal')} />
          <circle cx="52" cy="34" r="2" fill={ink.url('metal')} />
          <path d="M12 38 L60 38 L56 88 Q55 97 46 97 L26 97 Q17 97 16 88 Z" fill={ink.url('gloss')} />
        </>
      );
    case 'satchel':
      return (
        <>
          <Floor ink={ink} w={60} />
          <path d="M24 42 L24 30 Q24 22 32 22 L40 22 Q48 22 48 30 L48 42" fill="none" stroke={shade(s.tint, -0.3)} strokeWidth="3.4" />
          <path d="M8 46 Q8 40 14 40 L58 40 Q64 40 64 46 L66 92 Q66 97 61 97 L11 97 Q6 97 6 92 Z" fill={ink.url('body')} />
          <path d="M8 46 Q8 40 14 40 L58 40 Q64 40 64 46 L64.6 70 Q36 76 7.4 70 Z" fill={ink.url('bodyV')} />
          <path d="M8.6 69 Q36 75 63.4 69" fill="none" stroke="#000" strokeOpacity={0.22} strokeWidth="0.8" />
          <rect x="31" y="66" width="10" height="9" rx="2" fill={ink.url('metal')} />
          <rect x="34" y="68.5" width="4" height="4" rx="1" fill={shade(s.tint, -0.4)} />
          <path d="M8 46 Q8 40 14 40 L58 40 Q64 40 64 46 L66 92 Q66 97 61 97 L11 97 Q6 97 6 92 Z" fill={ink.url('gloss')} />
        </>
      );
    default:
      // Tote: two strap handles over an open top.
      return (
        <>
          <Floor ink={ink} w={60} />
          <path d="M20 40 Q22 8 30 8 Q34 8 34 40" fill="none" stroke={shade(s.tint, -0.25)} strokeWidth="3" />
          <path d="M38 40 Q38 8 42 8 Q50 8 52 40" fill="none" stroke={shade(s.tint, -0.4)} strokeWidth="3" />
          <path d="M10 38 L62 38 L66 97 L6 97 Z" fill={ink.url('body')} />
          <path d="M10 38 L62 38 L62.4 43 L9.6 43 Z" fill={shade(s.tint, -0.3)} />
          {[20, 34, 38, 52].map((x) => (
            <rect key={x} x={x - 1.5} y="39" width="3" height="6" rx="0.8" fill={ink.url('metal')} />
          ))}
          <path d="M10 38 L62 38 L66 97 L6 97 Z" fill={ink.url('gloss')} />
        </>
      );
  }
}

function Lipstick({ s, ink }: { s: ProductSpec; ink: Ink }) {
  const slim = s.variant === 'slim';
  const w = slim ? 16 : 22;
  const x = 36 - w / 2;
  const bw = w - 5;
  const bx = 36 - bw / 2;
  return (
    <>
      <Floor ink={ink} w={w + 14} />
      {/* The bullet, cut at a slant. */}
      <path d={`M${bx} 46 L${bx} ${slim ? 20 : 24} Q${bx} ${slim ? 14 : 18} ${bx + bw * 0.35} ${slim ? 12 : 15} L${bx + bw} ${slim ? 22 : 26} L${bx + bw} 46 Z`} fill={ink.url('body')} />
      <path d={`M${bx + 1.5} 44 L${bx + 1.5} ${slim ? 22 : 26}`} stroke="#fff" strokeOpacity={0.35} strokeWidth="1.2" strokeLinecap="round" />
      <rect x={x + 1.5} y="44" width={w - 3} height="14" rx="1" fill={ink.url('metal')} />
      <rect x={x} y="56" width={w} height="41" rx="2" fill={ink.url('metal')} />
      <rect x={x} y="56" width={w} height="41" rx="2" fill={hex(s.tint)} opacity={0.14} />
      <line x1={x} y1="58" x2={x + w} y2="58" stroke="#000" strokeOpacity={0.25} strokeWidth="0.6" />
    </>
  );
}

function Compact({ s, ink }: { s: ProductSpec; ink: Ink }) {
  const square = s.variant === 'square';
  const shape = (cy: number, r: number, fill: string, extra?: CSSProperties) =>
    square ? <rect x={36 - r} y={cy - r * 0.62} width={r * 2} height={r * 1.24} rx={r * 0.22} fill={fill} style={extra} /> : <ellipse cx="36" cy={cy} rx={r} ry={r * 0.62} fill={fill} style={extra} />;
  return (
    <>
      <Floor ink={ink} w={60} />
      {/* The open lid: its mirror. */}
      {shape(40, 28, ink.url('metal'))}
      {shape(40, 24.5, '#cfd6de')}
      {shape(40, 24.5, ink.url('gloss'))}
      <rect x="31" y="56" width="10" height="5" rx="1.5" fill={ink.url('metal')} />
      {/* The base, with the powder pan. */}
      {shape(78, 28, ink.url('metal'))}
      {shape(77, 22, ink.url('bodyV'))}
      {shape(76, 14, shade(s.tint, 0.12), { opacity: 0.6 })}
    </>
  );
}

function Sneaker({ s, ink }: { s: ProductSpec; ink: Ink }) {
  const high = s.variant === 'high';
  const top = high ? 52 : 66;
  const stripe = s.r[0] > 0.5 ? shade(s.tint, s.tint > 0x888888 ? -0.6 : 0.7) : hex(s.metal[1]);
  return (
    <>
      <Floor ink={ink} w={70} />
      {/* Upper */}
      <path d={`M6 88 L7 ${top + 14} Q8 ${top + 6} 15 ${top + 4} L${high ? 26 : 24} ${top} Q30 ${top - 1} 32 ${top + 4} L38 ${top + 13} Q50 ${top + 17} 60 ${top + 20} Q68 ${top + 23} 68 88 Z`} fill={ink.url('body')} />
      {/* Toe cap and heel counter */}
      <path d={`M48 88 Q50 ${top + 17} 60 ${top + 20} Q68 ${top + 23} 68 88 Z`} fill={shade(s.tint, -0.12)} />
      <path d={`M6 88 L7 ${top + 14} Q8 ${top + 8} 13 ${top + 6} L14 88 Z`} fill={shade(s.tint, -0.25)} />
      {/* A plain stripe (no maker's marks). */}
      <path d={`M22 86 Q30 ${top + 18} 46 ${top + 16}`} fill="none" stroke={stripe} strokeWidth="3" strokeLinecap="round" />
      {/* Laces */}
      {[0, 1, 2, 3].map((i) => (
        <line key={i} x1={30 + i * 4} y1={top + 5 + i * 3} x2={34 + i * 4} y2={top + 3 + i * 3} stroke="#fff" strokeOpacity={0.85} strokeWidth="1.2" strokeLinecap="round" />
      ))}
      {/* Sole */}
      <path d="M4 86 L69 86 Q71 86 71 89 L70 93 Q69 96 65 96 L8 96 Q4 96 4 92 Z" fill="#f4f1ea" />
      <path d="M4 92 L71 92" stroke="#000" strokeOpacity={0.12} strokeWidth="0.8" />
      <path d={`M6 88 L7 ${top + 14} Q8 ${top + 6} 15 ${top + 4} L${high ? 26 : 24} ${top} Q30 ${top - 1} 32 ${top + 4} L38 ${top + 13} Q50 ${top + 17} 60 ${top + 20} Q68 ${top + 23} 68 88 Z`} fill={ink.url('gloss')} />
    </>
  );
}

function Ring({ s, ink }: { s: ProductSpec; ink: Ink }) {
  const gem = s.variant !== 'band';
  return (
    <>
      <Floor ink={ink} w={44} />
      <ellipse cx="36" cy="74" rx="21" ry="21" fill="none" stroke={ink.url('metal')} strokeWidth={s.variant === 'band' ? 7 : 4.2} />
      <ellipse cx="36" cy="74" rx="21" ry="21" fill="none" stroke="#000" strokeOpacity={0.12} strokeWidth="0.6" />
      {gem && (
        <>
          {s.variant === 'halo' && <circle cx="36" cy="46" r="11" fill={ink.url('metal')} />}
          {s.variant === 'halo' &&
            Array.from({ length: 12 }, (_, i) => {
              const a = (i * Math.PI) / 6;
              return <circle key={i} cx={36 + Math.cos(a) * 9.4} cy={46 + Math.sin(a) * 9.4} r="1.3" fill="#fff" opacity={0.9} />;
            })}
          <path d="M28 50 L32 55 L40 55 L44 50 Z" fill={ink.url('metal')} />
          {/* A brilliant cut: crown and pavilion facets. */}
          <path d="M27 44 L31 38 L41 38 L45 44 L36 56 Z" fill={hex(s.tint)} />
          <path d="M27 44 L45 44 M31 38 L34 44 L36 38 L38 44 L41 38 M27 44 L36 56 L45 44 M34 44 L36 56 L38 44" fill="none" stroke="#fff" strokeOpacity={0.55} strokeWidth="0.5" />
          <path d="M31 38 L36 38 L34 44 L27 44 Z" fill="#fff" opacity={0.35} />
        </>
      )}
      {!gem && <path d="M18 66 Q22 58 30 55" fill="none" stroke="#fff" strokeOpacity={0.5} strokeWidth="1.4" strokeLinecap="round" />}
    </>
  );
}

const DRAW: Record<ProductKind, (p: { s: ProductSpec; ink: Ink }) => ReactNode> = {
  watch: Watch,
  bag: Bag,
  lipstick: Lipstick,
  compact: Compact,
  sneaker: Sneaker,
  ring: Ring,
};

export function ProductArt({ item, kind, style }: { item: Pick<ItemCard, 'display' | 'title'>; kind: ProductKind; style?: CSSProperties }) {
  const spec = useMemo(() => productSpec(item, kind), [item, kind]);
  const uid = useId().replace(/:/g, '');
  const ink: Ink = { id: (n) => `${uid}-${n}`, url: (n) => `url(#${uid}-${n})` };
  const Draw = DRAW[kind];
  return (
    <svg viewBox="0 0 72 100" preserveAspectRatio="xMidYMax meet" width="100%" height="100%" style={{ display: 'block', overflow: 'visible', ...style }} aria-hidden="true">
      <Defs s={spec} ink={ink} />
      <Draw s={spec} ink={ink} />
    </svg>
  );
}
