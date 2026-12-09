/**
 * DEV ONLY: concept prototypes for the phone / desk split, on real data and the real pack art.
 * /lab/phone-a … /lab/desk-c, ?shelf=her for the vanity look. Removed before the redesign lands.
 */
import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useParams } from 'react-router';
import type { PackSummary } from '../../api/types';
import { PackBox } from '../../art/PackBox';
import { usePacks } from '../../lib/categories';
import { usePackLook } from '../../lib/look';
import { cents, formatMoney } from '../../lib/money';
import { packColors, tierClass, tierName, tierNumeral } from '../../features/packs/theme';
import './lab.css';

const money = (c: string) => formatMoney(cents(c));

function useShelf() {
  const her = new URLSearchParams(location.search).get('shelf') === 'her';
  const packs = usePacks().data?.packs ?? [];
  const shelf = useMemo(
    () => packs.filter((p) => p.categoryId === 'fragrances' && p.shelf === (her ? 'her' : 'him')).sort((a, b) => Number(BigInt(a.priceCents) - BigInt(b.priceCents))),
    [packs, her],
  );
  usePackLook(her ? 'rose' : 'standard');
  return { shelf, her };
}

const hero = (p: PackSummary) => p.topItems.find((i) => i.imageUrl) ?? p.topItems[0] ?? null;
const heroes = (p: PackSummary) => p.topItems.filter((i) => i.imageUrl);
const lit = (p: PackSummary) => ({ '--lit': packColors(p.tier, p.palette).light } as CSSProperties);

function Lockup() {
  return <img className="lab-lockup" src="/img/brand/lockup-compact-holo.png" srcSet="/img/brand/lockup-compact-holo@2x.png 2x" alt="Wildcard" />;
}
function Balance() {
  return <span className="lab-balance">$2,000.00</span>;
}
function Switch({ her }: { her: boolean }) {
  return (
    <div className="lab-switch">
      <a href="?shelf=him" data-on={!her || undefined}>For Him</a>
      <a href="?shelf=her" data-on={her || undefined}>For Her</a>
      <a href="#">Vault</a>
    </div>
  );
}
function PhoneNav() {
  return (
    <nav className="lab-pnav">
      {['Packs', 'Collection', 'Wallet', 'Profile'].map((t, i) => (
        <span key={t} data-on={i === 0 || undefined}>{t}</span>
      ))}
    </nav>
  );
}

/** A playing card: the tier's rank in the corners, the pack box in the middle. */
function Card({ p, big, style, onClick }: { p: PackSummary; big?: boolean; style?: CSSProperties; onClick?: () => void }) {
  return (
    <button type="button" className={`lab-card${big ? ' big' : ''}`} style={{ ...lit(p), ...style }} onClick={onClick}>
      <span className="lab-pip tl">{tierNumeral(p.tier)}</span>
      <span className="lab-pip br">{tierNumeral(p.tier)}</span>
      <PackBox pack={p} front={hero(p)} heroes={heroes(p)} rotatesHero={big} sheen={{ idleDelay: 0.4 }} className="lab-card-box" />
      <span className={`lab-card-name ${tierClass(p.tier)}`}>{tierName(p.tier)}</span>
    </button>
  );
}

// ---------------------------------------------------------------- phone

/** A: the deck. One pack per screen, snapping vertically; its rank, huge, behind it. */
function PhoneA() {
  const { shelf, her } = useShelf();
  return (
    <div className="lab-phone pa">
      <header className="pa-top">
        <Switch her={her} />
        <Balance />
      </header>
      <div className="pa-deck">
        {shelf.map((p) => (
          <section key={p.id} className="pa-slide" style={lit(p)}>
            <span className="pa-rank" aria-hidden>{tierNumeral(p.tier)}</span>
            <PackBox pack={p} front={hero(p)} heroes={heroes(p)} rotatesHero sheen={{ idleDelay: 0.6 }} className="pa-box" />
            <div className="pa-meta">
              <h2 className={`pa-name ${tierClass(p.tier)}`}>{tierName(p.tier)}</h2>
              <p className="pa-line">{p.poolSize} bottles · best {money(p.topItems[0]?.fmvCents ?? '0')}</p>
            </div>
            <button type="button" className="pa-rip">Rip · {money(p.priceCents)}</button>
          </section>
        ))}
      </div>
      <PhoneNav />
    </div>
  );
}

/** B: the dial. Turn the vault's dial to a rank; that pack rises above it. */
function PhoneB() {
  const { shelf, her } = useShelf();
  const [i, setI] = useState(0);
  const p = shelf[i];
  if (!p) return null;
  return (
    <div className="lab-phone pb" style={lit(p)}>
      <header className="pa-top">
        <Switch her={her} />
        <Balance />
      </header>
      <div className="pb-stage">
        <PackBox key={p.id} pack={p} front={hero(p)} heroes={heroes(p)} rotatesHero sheen={{ idleDelay: 0.2 }} className="pb-box" />
        <h2 className={`pb-name ${tierClass(p.tier)}`}>{tierName(p.tier)}</h2>
        <p className="pb-price">{money(p.priceCents)}</p>
      </div>
      <div className="pb-dial" style={{ '--turn': `${-i * 40 + 60}deg` } as CSSProperties}>
        <div className="pb-ring">
          {Array.from({ length: 36 }, (_, k) => (
            <i key={k} style={{ transform: `rotate(${k * 10}deg)` }} />
          ))}
          {shelf.map((q, k) => (
            <button key={q.id} type="button" className="pb-stop" data-on={k === i || undefined} style={{ transform: `rotate(${k * 40 - 60}deg) translateY(-118px) rotate(${-(k * 40 - 60)}deg)` }} onClick={() => setI(k)}>
              {tierNumeral(q.tier)}
            </button>
          ))}
        </div>
        <button type="button" className="pb-rip">RIP</button>
      </div>
      <PhoneNav />
    </div>
  );
}

/** C: the hand. The four ranks fanned in the thumb zone; the one you pick is dealt up, big. */
function PhoneC() {
  const { shelf, her } = useShelf();
  const [i, setI] = useState(1);
  const p = shelf[i];
  if (!p) return null;
  const n = shelf.length;
  return (
    <div className="lab-phone pc" style={lit(p)}>
      <header className="pa-top">
        <Switch her={her} />
        <Balance />
      </header>
      <div className="pc-dealt">
        <Card key={p.id} p={p} big />
        <div className="pc-row">
          <span className="pc-price">{money(p.priceCents)}</span>
          <button type="button" className="pc-rip">Rip pack</button>
        </div>
      </div>
      <div className="pc-hand">
        {shelf.map((q, k) => {
          const a = (k - (n - 1) / 2) * 11;
          return (
            <Card key={q.id} p={q} style={{ transform: `translateX(${(k - (n - 1) / 2) * 62}px) translateY(${Math.abs(a) * 1.1 + (k === i ? -26 : 0)}px) rotate(${a}deg)`, zIndex: k, opacity: k === i ? 1 : 0.92 }} onClick={() => setI(k)} />
          );
        })}
      </div>
      <PhoneNav />
    </div>
  );
}

// ---------------------------------------------------------------- desk

function DeskTop({ her, rail }: { her: boolean; rail?: boolean }) {
  return rail ? (
    <aside className="dk-rail">
      <Lockup />
      <nav>
        {['Packs', 'Collection', 'Wallet', 'Profile'].map((t, k) => (
          <span key={t} data-on={k === 0 || undefined}>{t}</span>
        ))}
      </nav>
      <Balance />
    </aside>
  ) : (
    <header className="dk-top">
      <Lockup />
      <Switch her={her} />
      <nav>
        {['Packs', 'Collection', 'Wallet', 'Profile'].map((t, k) => (
          <span key={t} data-on={k === 0 || undefined}>{t}</span>
        ))}
      </nav>
      <Balance />
    </header>
  );
}

/** A: the showroom. Every rank on one lit plinth; a spotlight follows the cursor; huge type behind. */
function DeskA() {
  const { shelf, her } = useShelf();
  const room = useRef<HTMLDivElement>(null);
  const [hot, setHot] = useState<string | null>(null);
  const move = (e: PointerEvent) => {
    const r = room.current!.getBoundingClientRect();
    room.current!.style.setProperty('--mx', `${((e.clientX - r.left) / r.width) * 100}%`);
    room.current!.style.setProperty('--my', `${((e.clientY - r.top) / r.height) * 100}%`);
  };
  return (
    <div className="lab-desk da" ref={room} onPointerMove={move}>
      <DeskTop her={her} />
      <span className="da-word" aria-hidden>{her ? 'FOR HER' : 'FOR HIM'}</span>
      <div className="da-plinth">
        {shelf.map((p) => (
          <button key={p.id} type="button" className="da-item" data-hot={hot === p.id || undefined} style={lit(p)} onPointerEnter={() => setHot(p.id)} onPointerLeave={() => setHot(null)}>
            <PackBox pack={p} front={hero(p)} heroes={heroes(p)} rotatesHero={hot === p.id} sheen={{ idleDelay: 0.5 }} className="da-box" />
            <span className={`da-name ${tierClass(p.tier)}`}>{tierName(p.tier)}</span>
            <span className="da-price">{money(p.priceCents)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** B: the table. The hand fanned across the middle; the hovered card is lifted, its details beside. */
function DeskB() {
  const { shelf, her } = useShelf();
  const [i, setI] = useState(2);
  const p = shelf[i];
  if (!p) return null;
  const n = shelf.length;
  return (
    <div className="lab-desk db" style={lit(p)}>
      <DeskTop her={her} rail />
      <main className="db-main">
        <Switch her={her} />
        <div className="db-hand">
          {shelf.map((q, k) => {
            const a = (k - (n - 1) / 2) * 9;
            return (
              <Card key={q.id} p={q} style={{ transform: `translateX(${(k - (n - 1) / 2) * 190}px) translateY(${Math.abs(a) * 2.2 + (k === i ? -40 : 0)}px) rotate(${a}deg) scale(${k === i ? 1.06 : 1})`, zIndex: k === i ? 9 : k }} onClick={() => setI(k)} />
            );
          })}
        </div>
        <div className="db-detail">
          <h2 className={`db-name ${tierClass(p.tier)}`}>{tierName(p.tier)}</h2>
          <p>{p.description}</p>
          <div className="db-buy">
            <span>{money(p.priceCents)}</span>
            <button type="button" className="pc-rip">Rip pack</button>
          </div>
        </div>
      </main>
    </div>
  );
}

/** C: the bento. One pack as the hero tile, the rest as tiles, the latest pulls running underneath. */
function DeskC() {
  const { shelf, her } = useShelf();
  const [first, ...rest] = shelf;
  if (!first) return null;
  const pulls = shelf.flatMap((p) => p.topItems.slice(0, 4).map((t) => ({ t, p })));
  return (
    <div className="lab-desk dc">
      <DeskTop her={her} />
      <div className="dc-grid">
        <article className="dc-hero" style={lit(first)}>
          <PackBox pack={first} front={hero(first)} heroes={heroes(first)} rotatesHero sheen={{ idleDelay: 0.3 }} className="dc-hero-box" />
          <div>
            <span className="dc-eyebrow">Start here</span>
            <h2 className={`dc-name ${tierClass(first.tier)}`}>{tierName(first.tier)}</h2>
            <p>{first.description}</p>
            <button type="button" className="pc-rip">Rip · {money(first.priceCents)}</button>
          </div>
        </article>
        {rest.map((p) => (
          <article key={p.id} className="dc-tile" style={lit(p)}>
            <PackBox pack={p} front={hero(p)} className="dc-tile-box" />
            <span className={`dc-tile-name ${tierClass(p.tier)}`}>{tierName(p.tier)}</span>
            <span className="da-price">{money(p.priceCents)}</span>
          </article>
        ))}
      </div>
      <div className="dc-ticker">
        <div>
          {[...pulls, ...pulls].map(({ t, p }, k) => (
            <span key={k}>
              {t.imageUrl ? <img src={t.imageUrl} alt="" /> : null}
              {t.title} <b>{money(t.fmvCents)}</b> <em>{tierName(p.tier)}</em>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const CONCEPTS: Record<string, () => React.JSX.Element | null> = { 'phone-a': PhoneA, 'phone-b': PhoneB, 'phone-c': PhoneC, 'desk-a': DeskA, 'desk-b': DeskB, 'desk-c': DeskC };

export default function Lab() {
  const { concept = 'phone-a' } = useParams();
  const C = CONCEPTS[concept] ?? PhoneA;
  return <C />;
}
