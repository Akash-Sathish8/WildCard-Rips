/** The 3D preview, /3d: three products made by hand, and every catalog item that passed. Not linked from anywhere, and search engines are told to skip it. */
import { useEffect, useRef, useState } from 'react';
import { type Action, type Item, Stage, type StageHost } from '../../art/three/stage';
import { andiamo } from '../../art/three/items/andiamo';
import { intrecciatoWallet } from '../../art/three/items/intrecciatoWallet';
import { makerOf } from '../../art/three/generators/catalog';
import { sauvage } from '../../art/three/items/sauvage';
import { pictured, stillOf } from '../../art/items3d';
import { stageKey, StageKeys } from '../../art/StageKeys';
import '../../art/art.css';
import './three.css';

interface Entry {
  id: string;
  tab?: string;
  name: string;
  make: (host: StageHost) => Item;
  /** The model whose still stands in where there is no WebGL. */
  still?: string;
}
const ITEMS: Entry[] = [
  { id: 'bottle', tab: 'Bottle', name: 'Dior Sauvage', make: sauvage, still: 'dior-sauvage-edt-100' },
  { id: 'wallet', tab: 'Wallet', name: 'Bottega Veneta Bifold', make: intrecciatoWallet, still: 'wallets-bottega-veneta-intrecciato-piccolo-leather-bifold-wallet-deep-sea' },
  { id: 'bag', tab: 'Bag', name: 'Bottega Veneta Andiamo', make: andiamo },
];

/** A catalog item that passed as a real render (three-items/_passes.json). */
interface Listed {
  id: string;
  title: string;
}
const json = async (file: string) => {
  const r = await fetch(`/three-items/${file}.json`);
  if (!r.ok) throw new Error(`${file} ${r.status}`);
  return r.json();
};

export default function ThreePage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [item, setItem] = useState(ITEMS[0]!);
  const [list, setList] = useState<Listed[]>([]);
  const [words, setWords] = useState('');
  /** The last item asked for: a slower one before it is dropped. */
  const wanted = useRef('');
  const [ui, setUi] = useState<{ actions: Action[]; hint: string }>({ actions: [], hint: '' });
  const [flat, setFlat] = useState(false);
  const [reduced, setReduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const meta = Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' });
    document.head.append(meta);
    const q = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(q.matches);
    q.addEventListener('change', on);
    return () => {
      meta.remove();
      q.removeEventListener('change', on);
    };
  }, []);

  useEffect(() => {
    if (flat) return;
    let s: Stage;
    try {
      s = new Stage(
        canvas.current!,
        reduced,
        () => setUi({ actions: s.item?.actions() ?? [], hint: s.item?.hint() ?? '' }),
        () => setFlat(true),
      );
    } catch {
      // No WebGL here: the still.
      setFlat(true);
      return;
    }
    stage.current = window.__three = s;
    // The item stands between its name and the switch, touching neither.
    const bar = new ResizeObserver(() => {
      const c = canvas.current!.getBoundingClientRect();
      s.setInset(title.current!.getBoundingClientRect().bottom - c.top + 12, c.bottom - foot.current!.getBoundingClientRect().top);
    });
    bar.observe(canvas.current!);
    bar.observe(foot.current!);
    return () => {
      bar.disconnect();
      s.dispose();
      stage.current = null;
      delete window.__three;
    };
  }, [reduced, flat]);

  useEffect(() => {
    stage.current?.show(item.make);
    // The part that moves stirs once, unless the player found it first.
    const t = setTimeout(() => stage.current?.nudge(), 1300);
    return () => clearTimeout(t);
  }, [item, reduced, flat]);

  const open = async (id: string) => {
    wanted.current = id;
    try {
      const fitted = await json(id);
      const make = await makerOf(fitted);
      if (make && wanted.current === id) setItem({ id, name: fitted.title, make });
    } catch {
      // Offline: what is on the stage stays.
    }
  };
  useEffect(() => {
    json('_passes').then(
      (all: Listed[]) => {
        setList(all);
        const id = new URLSearchParams(location.search).get('item');
        if (id && all.some((i) => i.id === id)) void open(id);
      },
      () => {},
    );
  }, []);
  const at = list.findIndex((i) => i.id === item.id);
  const go = (by: number) => void open(list[(at < 0 ? (by > 0 ? 0 : list.length - 1) : at + by + list.length) % list.length]!.id);
  const said = words.toLowerCase().split(/\s+/).filter(Boolean);
  const found = said.length ? list.filter((i) => said.every((w) => i.title.toLowerCase().includes(w))).slice(0, 6) : [];

  const still = stillOf(pictured(item.still ?? item.id));
  const press = (a: Action, down: boolean) => stage.current?.act(a.id, down);
  return (
    <main className="three">
      <h1 className="three-name" ref={title}>{item.name}</h1>
      {flat ? (
        still ? (
          <img className="three-photo" src={still} alt={item.name} />
        ) : (
          <p className="three-photo three-none">3D needs a newer browser.</p>
        )
      ) : (
        <canvas
          ref={canvas}
          className="three-canvas"
          tabIndex={0}
          role="application"
          aria-label={`${item.name} in 3D. Arrow keys turn it, plus and minus zoom, Tab for its parts.`}
          onKeyDown={(e) => stageKey(e, stage.current)}
        />
      )}
      {!flat && <StageKeys label={item.name} actions={ui.actions} press={press} />}
      <div className="three-foot" ref={foot}>
        <p className="three-hint" data-on={(!flat && !!ui.hint) || undefined} aria-hidden="true">
          {ui.hint}
        </p>
        <div className="three-tabs" role="group" aria-label="Item">
          {ITEMS.map((i) => (
            <button
              key={i.id}
              type="button"
              aria-pressed={i === item}
              onClick={() => {
                wanted.current = i.id;
                setItem(i);
              }}
            >
              {i.tab}
            </button>
          ))}
        </div>
        {list.length > 0 && (
          <div className="three-pick" role="group" aria-label="All items">
            {found.length > 0 && (
              <ul>
                {found.map((i) => (
                  <li key={i.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setWords('');
                        void open(i.id);
                      }}
                    >
                      {i.title}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" aria-label="Previous item" onClick={() => go(-1)}>
              ‹
            </button>
            <input
              type="search"
              aria-label="Search items"
              placeholder={at < 0 ? `Search ${list.length} items` : `${at + 1} of ${list.length}`}
              value={words}
              onChange={(e) => setWords(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !found[0]) return;
                setWords('');
                void open(found[0].id);
              }}
            />
            <button type="button" aria-label="Next item" onClick={() => go(1)}>
              ›
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
