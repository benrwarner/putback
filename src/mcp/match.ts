/** Forgiving text matching for names people say out loud: "M3 screws", "10 k resistor", "esp-32", "the servo". No I/O here. */

const FILLER = new Set(['a', 'an', 'the', 'my', 'some', 'of', 'any', 'our', 'those', 'these', 'that', 'this']);

function singular(w: string): string {
  if (/\ds$/.test(w)) return w.slice(0, -1); // esp32s
  if (w === 'ics') return 'ic';
  if (w.length <= 3) return w;
  if (/[a-z]{2}ies$/.test(w)) return `${w.slice(0, -3)}y`;
  if (/(ch|sh|x|ss|zz)es$/.test(w)) return w.slice(0, -2);
  if (/[^sui]s$/.test(w)) return w.slice(0, -1);
  return w;
}

/** Words of a text in a form where the usual spelling differences are gone. */
export function tokens(s: string): string[] {
  return s.normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[µμ]/g, 'u').replace(/[Ωω]/g, 'ohm')
    .replace(/(\d)\s*[x×]\s*(\d)/g, '$1x$2') // M3 x 10
    .replace(/(\d)\s+(k|m|r|u|n|p|[kmunp]?(?:ohms?|f|h|v|a|w|hz|ah|m))\b/g, '$1$2') // 10 k, 100 nF, 5 V
    .replace(/(\d[kmr])ohms?\b/g, '$1').replace(/(\d)ohms?\b/g, '$1r') // 10kohm = 10k, 220 ohm = 220r
    .replace(/(\dx[\d.]+)mm\b/g, '$1') // M3x10mm = M3x10
    .replace(/([a-z])[-_](\d)/g, '$1$2') // ESP-32, SG-90
    .split(/[^a-z0-9.]+/).map((w) => singular(w.replace(/^\.+|\.+$/g, ''))).filter(Boolean);
}
const queryTokens = (s: string) => { const t = tokens(s); const kept = t.filter((w) => !FILLER.has(w)); return kept.length ? kept : t; };

/** "10" must not find "100k", and "1k" must not find "1k5", but "esp32" should find "esp32c3". */
function wordHits(word: string, token: string): boolean {
  if (token === word) return true;
  if (!token.startsWith(word)) return word.length >= 4 && /^[a-z]+$/.test(word) && token.includes(word);
  return !(/^\d/.test(token.slice(word.length)) && (/\d$/.test(word) || /^\d+[a-z]$/.test(word)));
}

/** Every word of the query is somewhere in the fields. */
export function matchesWords(query: string, fields: string[]): boolean {
  const q = queryTokens(query);
  const perField = fields.map(tokens);
  const hay = perField.flat();
  // "usb-c" is written "usbc" and the other way round
  const pairs = new Set(perField.flatMap((t) => t.slice(1).map((w, i) => t[i]! + w)));
  const has = (w: string) => pairs.has(w) || hay.some((t) => wordHits(w, t));
  const joined = (i: number) => i >= 0 && i + 1 < q.length && hay.includes(q[i]! + q[i + 1]!); // "esp 32"
  if (!q.every((w, i) => has(w) || joined(i) || joined(i - 1))) return false;
  return q.length > 0;
}

const plain = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const canonical = (s: string) => queryTokens(s).sort().join(' ');

/** How alike two texts are, 0..1, for "did you mean". Shared letter pairs survive typos. */
function likeness(a: string, b: string): number {
  const grams = (s: string) => { const t = queryTokens(s).join(' '); return new Set([...t].slice(1).map((c, i) => t[i]! + c)); };
  const [x, y] = [grams(a), grams(b)];
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const g of x) if (y.has(g)) shared++;
  return (2 * shared) / (x.size + y.size);
}

export interface Searchable<T> { item: T; id: string; name: string; /** exact identifiers, e.g. part number, catalog id */ codes: string[]; /** other text worth matching words in */ more: string[] }
export type Match<T> = { kind: 'one'; item: T } | { kind: 'many'; items: T[] } | { kind: 'none'; near: T[] };

/** id, then exact code, then exact name, then all words. Anything but a single hit at the first level that hits is left to the person. */
export function findOne<T>(query: string, all: Searchable<T>[]): Match<T> {
  const q = plain(query);
  const levels: ((s: Searchable<T>) => boolean)[] = [
    (s) => s.id === query.trim(),
    (s) => s.codes.some((c) => c !== '' && plain(c) === q),
    (s) => plain(s.name) === q,
    (s) => canonical(s.name) === canonical(query),
    (s) => matchesWords(query, [s.name, ...s.codes, ...s.more]),
  ];
  if (q) for (const level of levels) {
    const hits = all.filter(level);
    if (hits.length === 1) return { kind: 'one', item: hits[0]!.item };
    // Best looking first: the name says it all, rather than the description mentioning it
    if (hits.length) return { kind: 'many', items: hits.sort((a, b) => likeness(query, b.name) - likeness(query, a.name)).map((h) => h.item) };
  }
  return { kind: 'none', near: nearest(query, all) };
}

export function nearest<T>(query: string, all: Searchable<T>[], limit = 3): T[] {
  return all.map((s) => ({ s, score: Math.max(...[s.name, ...s.codes].map((t) => likeness(query, t))) }))
    .filter((x) => x.score >= 0.3).sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.s.item);
}
