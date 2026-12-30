// A distributor's price list into gaming catalog rows, plus every rejected line with its reasons.
//   pnpm exec tsx tools/catalog/gaming-import.ts --config <config.json> --file <list.csv> [--out <dir>]
// The config maps the file's own column names to ours (see gaming-import/sample-config.json).
// Writes <dir>/import-rows.csv (same columns as docs/designs/gaming-prices.csv) and <dir>/import-rejected.csv.
// Duplicates are checked by UPC within the file and against docs/designs/gaming-prices.csv. No network.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export type ImportConfig = {
  /** Short supplier id, used in keys (g-<supplier>-<upc>) and as the retailer. */
  supplier: string;
  /** Display name of the supplier. */
  supplierName: string;
  /** Our field -> the column name in the supplier's file. condition, type and platform are optional. */
  columns: { sku: string; upc: string; name: string; brand: string; cost: string; msrp: string; stock: string; date: string; condition?: string; type?: string; platform?: string };
  /** Oldest price list date accepted, in days before `today`. */
  maxAgeDays: number;
};

export type ImportedRow = Record<(typeof COLUMNS)[number], string>;
export type Rejected = { line: number; sku: string; upc: string; name: string; reasons: string[] };

/** The columns of docs/designs/gaming-prices.csv, in order. */
export const COLUMNS = ['key', 'in_catalog', 'exclusion', 'brand', 'name', 'type', 'platform', 'retailer', 'retailer_id', 'id_type', 'identifier', 'url', 'condition', 'regular_price_usd', 'current_price_usd', 'stock', 'shipping_to_winner_usd', 'shipping_source', 'checked_utc', 'modeled_cost_usd', 'second_source', 'second_source_url', 'second_source_price_usd', 'second_source_stock', 'second_source_checked_utc', 'disagreement_pct', 'flag_over_5pct', 'chase', 'pools', 'seasonal', 'character'] as const;

const BANNED: Array<[RegExp, string]> = [
  [/\b(used|pre-?owned|refurbished|renewed|open[- ]box)\b/i, 'not new'],
  [/\b(replacement|spare)\b|\bparts?\b|\bcables?\b|\bcords?\b|\badapters?\b|\bscrews?\b|\bbatter(y|ies)\b/i, 'spare part or cable'],
  [/\bgift ?cards?\b|\bdownload\b|\bdigital (code|download)\b|\bvoucher\b|\be-?code\b/i, 'gift card or download code'],
  [/\b(baby|infant|toddler|pacifier|bib)\b/i, 'baby item'],
];
/** Character goods stay out of the default packs (owner, 2026-12-29). */
const CHARACTER = /amiibo|ornament|plush|\bpins?\b|badge|figure|figurine|statue|funko|pok[eé]mon|mario|zelda|kirby|sonic|pikachu|minecraft creeper|hello kitty|marvel|star wars|disney|batman|spider-?man/i;

/** One CSV line into cells (quoted cells may hold commas and "" for a quote). */
export function csvCells(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { cells.push(cell); cell = ''; }
    else cell += ch;
  }
  cells.push(cell);
  return cells;
}

const csvLine = (cells: readonly string[]) => cells.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',');

/** "$12.99" or "12.99" into cents; null when blank or not a price. */
function cents(s: string | undefined): number | null {
  const t = (s ?? '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Valid UPC-A or EAN-13 check digit. */
export function validUpc(upc: string): boolean {
  if (!/^(\d{12}|\d{13})$/.test(upc)) return false;
  const d = [...upc].map(Number).reverse();
  const sum = d.slice(1).reduce((n, x, i) => n + x * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === d[0];
}

/** Packs a product of this value can sit in, as the catalog build assigns them. */
export function poolsFor(valueCents: number, type: string): string[] {
  if (type === 'Console') return ['g10', 'g25', 'g75'];
  const v = valueCents / 100;
  return [...(v >= 5.99 && v <= 80 ? ['g10'] : []), ...(v >= 10 && v <= 200 ? ['g25'] : []), ...(v >= 30 ? ['g75'] : [])];
}

export function importPriceList(text: string, config: ImportConfig, opts: { today: Date; knownUpcs?: ReadonlySet<string> }): { rows: ImportedRow[]; rejected: Rejected[] } {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  const head = csvCells(lines[0] ?? '').map((h) => h.trim());
  const index = Object.fromEntries(Object.entries(config.columns).map(([ours, theirs]) => [ours, head.indexOf(theirs!)]));
  const missing = Object.entries(index).filter(([ours, i]) => i < 0 && ['sku', 'upc', 'name', 'brand', 'cost', 'msrp', 'stock', 'date'].includes(ours));
  if (missing.length) throw Error(`price list lacks columns: ${missing.map(([ours]) => config.columns[ours as keyof ImportConfig['columns']]).join(', ')}`);
  const seen = new Map<string, number>();
  const rows: ImportedRow[] = [];
  const rejected: Rejected[] = [];
  lines.slice(1).forEach((line, n) => {
    const cells = csvCells(line);
    const get = (f: string) => (index[f] !== undefined && index[f]! >= 0 ? (cells[index[f]!] ?? '').trim() : '');
    const [sku, upc, name, brand] = [get('sku'), get('upc').replace(/\D/g, ''), get('name'), get('brand')];
    const [cost, msrp, stock] = [cents(get('cost')), cents(get('msrp')), get('stock')];
    const type = get('type') || 'Accessory';
    const reasons: string[] = [];
    if (!name) reasons.push('no name');
    if (!brand) reasons.push('no brand');
    if (!validUpc(upc)) reasons.push('no valid UPC');
    const condition = get('condition');
    if (condition && !/^new$/i.test(condition)) reasons.push(`condition ${condition}, not New`);
    if (msrp === null) reasons.push('no regular price (MSRP)');
    if (cost === null) reasons.push('no cost');
    if (msrp !== null && cost !== null && cost > msrp) reasons.push('cost above regular price');
    const qty = Number(stock.replace(/,/g, ''));
    if (!(/^\d[\d,]*$/.test(stock) ? qty > 0 : /^(in ?stock|available|yes)$/i.test(stock))) reasons.push(`stock ${JSON.stringify(stock)}`);
    const date = new Date(get('date'));
    if (Number.isNaN(date.getTime())) reasons.push('no price date');
    else if (opts.today.getTime() - date.getTime() > config.maxAgeDays * 86_400_000) reasons.push(`price list older than ${config.maxAgeDays} days`);
    for (const [re, why] of BANNED) if (re.test(name)) reasons.push(why);
    if (type === 'Console') reasons.push('console: needs an in-stock second source, checked by hand');
    if (upc && seen.has(upc)) reasons.push(`duplicate UPC of line ${seen.get(upc)}`);
    else if (upc && opts.knownUpcs?.has(upc)) reasons.push('UPC already in the catalog');
    if (upc && !seen.has(upc)) seen.set(upc, n + 2);
    const pools = msrp === null ? [] : poolsFor(Math.ceil(msrp / 100) * 100, type);
    if (msrp !== null && !pools.length) reasons.push('value below the $10 pack range ($5.99 minimum)');
    if (msrp !== null && msrp > 10_000) reasons.push('over $100: needs an in-stock second source, checked by hand');
    if (reasons.length) { rejected.push({ line: n + 2, sku, upc, name, reasons }); return; }
    const character = CHARACTER.test(name) ? 'yes' : '';
    rows.push({
      key: `g-${config.supplier}-${upc}`, in_catalog: character ? 'no' : 'yes', exclusion: character ? 'character item (kept out of the default packs)' : '',
      brand, name, type, platform: get('platform'), retailer: config.supplierName, retailer_id: config.supplier, id_type: 'UPC', identifier: upc,
      url: '', condition: 'New', regular_price_usd: (msrp! / 100).toFixed(2), current_price_usd: (msrp! / 100).toFixed(2), stock: `InStock (${stock})`,
      shipping_to_winner_usd: '', shipping_source: '', checked_utc: date.toISOString(), modeled_cost_usd: (cost! / 100).toFixed(2),
      second_source: '', second_source_url: '', second_source_price_usd: '', second_source_stock: '', second_source_checked_utc: '',
      disagreement_pct: '', flag_over_5pct: '', chase: 'no', pools: pools.join('|'), seasonal: '', character,
    });
  });
  return { rows, rejected };
}

function main() {
  const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const configPath = arg('config');
  const file = arg('file');
  if (!configPath || !file) throw Error('usage: gaming-import.ts --config <config.json> --file <list.csv> [--out <dir>]');
  const out = arg('out') ?? 'research-out/import';
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as ImportConfig;
  const [head, ...catalog] = readFileSync('docs/designs/gaming-prices.csv', 'utf8').trim().split(/\r?\n/).map(csvCells);
  const id = head!.indexOf('identifier');
  const knownUpcs = new Set(catalog.map((r) => r[id]!.replace(/\D/g, '')).filter((u) => u.length >= 12));
  const { rows, rejected } = importPriceList(readFileSync(file, 'utf8'), config, { today: new Date(), knownUpcs });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'import-rows.csv'), [csvLine(COLUMNS), ...rows.map((r) => csvLine(COLUMNS.map((c) => r[c])))].join('\n') + '\n');
  writeFileSync(join(out, 'import-rejected.csv'), [csvLine(['line', 'sku', 'upc', 'name', 'reasons']), ...rejected.map((r) => csvLine([String(r.line), r.sku, r.upc, r.name, r.reasons.join('; ')]))].join('\n') + '\n');
  console.log(`${rows.length} rows (${rows.filter((r) => r.character).length} character), ${rejected.length} rejected -> ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
