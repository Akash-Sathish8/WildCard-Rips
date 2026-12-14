/**
 * How a fragrance is named on screen. The catalog keeps the retailer feed's spelling of a house
 * and a name (keys, photos and stored rows are matched on it); this is the one place that turns
 * the two into what a player reads, so the house is never said twice.
 *
 * From the 12 Dec 2026 user test: "Coach Coach", "Hugo Boss Boss Bottled", "BDK Parfums Bdk Gris
 * Charnel", "La Nuit De L'Homme Yves Saint Laurent Le Parfum", "Phantom Parfum Parfum 100 ml".
 */

/** Names the feed spells with the house (or its initials) inside, where no rule below is safe. */
const NAME_FIXES: Record<string, string> = {
  'bdk parfums|bdk gris charnel': 'Gris Charnel',
  'afnan perfumes|afnan 9 pm': '9 PM',
  'roja dove|roja amber aoud': 'Amber Aoud',
};

/** Words the feed title-cases that are written in capitals. */
const CAPITALS: Record<string, string> = { dkny: 'DKNY', vip: 'VIP', pm: 'PM', ck: 'CK', nyc: 'NYC' };

/** Lines sold under their own name: the house is not put in front of them. */
const OWN_NAME_LINES: Record<string, readonly string[]> = { 'giorgio armani': ['Emporio Armani'] };

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const sameWords = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((w, i) => fold(w) === fold(b[i]!));

/** The fragrance's own name, cleaned of the house's name and the feed's casing. */
export function fragranceName(brand: string, name: string): string {
  const fixed = NAME_FIXES[`${fold(brand.trim())}|${fold(words(name).join(' '))}`];
  if (fixed) return fixed;
  let w = words(name);
  const b = words(brand);
  // "Sweet Like Candy By" (…Ariana Grande): the feed's dangling "By".
  if (w.length > 1 && fold(w[w.length - 1]!) === 'by') w = w.slice(0, -1);
  // "Mon Paris Intensement Ysl": the house's initials on the end.
  if (b.length > 1 && w.length > 1 && fold(w[w.length - 1]!) === fold(b.map((x) => x[0]).join(''))) w = w.slice(0, -1);
  // "La Nuit De L'Homme Yves Saint Laurent Le Parfum": the whole house inside the name. Only for
  // houses of two words or more: "My Burberry Black" and "Miss Dior" are the names themselves.
  if (b.length > 1 && w.length > b.length) {
    for (let i = 1; i + b.length <= w.length; i++) {
      if (sameWords(w.slice(i, i + b.length), b)) {
        w = [...w.slice(0, i), ...w.slice(i + b.length)];
        break;
      }
    }
  }
  w = w.map((x, i) => CAPITALS[fold(x)] ?? (i > 0 && /^(De|Di|Du|Des)$/.test(x) ? x.toLowerCase() : x));
  return w.join(' ') || name.trim();
}

/** What a card shows on two lines (house above, name below) and on one line (`label`). */
export function fragranceNames(brand: string, name: string): { brand: string | null; name: string; label: string } {
  const house = brand.trim();
  const own = fragranceName(house, name);
  const b = words(house);
  const w = words(own);
  // "Coach" by Coach, "Jessica Mcclintock" by Jessica McClintock: said once, the house's way.
  if (sameWords(w, b)) return { brand: null, name: house, label: house };
  // "Emporio Armani Stronger With You" by Giorgio Armani: the line is the house a player knows.
  for (const line of OWN_NAME_LINES[fold(house)] ?? []) {
    const l = words(line);
    if (sameWords(w.slice(0, l.length), l)) {
      const rest = w.slice(l.length).join(' ');
      return rest ? { brand: line, name: rest, label: `${line} ${rest}` } : { brand: null, name: line, label: line };
    }
  }
  // "Boss Bottled" by Hugo Boss, "Armani Code" by Giorgio Armani, "Herrera" by Carolina Herrera:
  // on one line the shared words are said once ("Hugo Boss Bottled").
  // Not when the name repeats itself on purpose: "Couture Couture" by Juicy Couture reads in full.
  for (let k = Math.min(b.length, w.length); k > 0; k--) {
    if (sameWords(b.slice(-k), w.slice(0, k)) && !sameWords(w.slice(0, k), w.slice(k, 2 * k))) return { brand: house, name: own, label: [...b, ...w.slice(k)].join(' ') };
  }
  return { brand: house, name: own, label: `${house} ${own}` };
}

/** Whether the name already ends in what the concentration would add ("Phantom Parfum" + "Parfum"). */
export function nameSaysConcentration(name: string, abbreviation: string): boolean {
  const w = words(name);
  return w.length > 0 && fold(w[w.length - 1]!) === fold(abbreviation);
}
