/** What a bag label says. `ids` are the numbers worth looking up, best first. */
export interface Scan { label: 'lcsc' | 'ecia'; ids: string[]; partNumber?: string; quantity?: number }

const count = (s: string | undefined) => { const n = Number(s); return s && Number.isInteger(n) && n > 0 && n <= 1_000_000_000 ? n : undefined; };
const scan = (label: Scan['label'], ids: (string | undefined)[], partNumber?: string, quantity?: number): Scan | null => {
  const list = [...new Set(ids.map((i) => i?.trim()).filter((i): i is string => !!i))];
  return list.length ? { label, ids: list, ...(partNumber && { partNumber }), ...(quantity && { quantity }) } : null;
};

/** {pbn:PICK..,on:SO..,pc:C312270,pm:ST-1-102-A01-T000-RS,qty:2,mc:,cc:1,pdi:34421807} */
function lcsc(text: string): Scan | null {
  const body = /^\{(.*)\}$/s.exec(text)?.[1];
  if (!body) return null;
  // Part numbers can contain commas, so split only where a new "key:" starts
  const f = new Map(body.split(/,(?=[a-z]{1,4}:)/).map((p) => { const i = p.indexOf(':'); return [p.slice(0, i).trim(), p.slice(i + 1).trim()] as const; }));
  if (!f.has('pc') && !f.has('pm')) return null;
  const pc = /^C\d+$/i.test(f.get('pc') ?? '') ? f.get('pc')!.toUpperCase() : undefined;
  return scan('lcsc', [pc, f.get('pm')], f.get('pm'), count(f.get('qty') ?? f.get('qc')));
}

/** ISO 15434 format 06, used by DigiKey, Mouser and most other distributors. Data identifiers follow ANSI MH10.8.2. */
function ecia(raw: string): Scan | null {
  // Scanner apps may show the control characters as symbols or names
  const text = raw.replace(/\u241d|<GS>|\{GS\}|\\x1d|\\u001d/gi, '\x1d').replace(/\u241e|<RS>|\{RS\}|\\x1e|\\u001e/gi, '\x1e').replace(/\u2404|<EOT>|\{EOT\}|\\x04|\\u0004/gi, '\x04');
  const m = /^>?\[\)>\x1e?06(\x1d?)(.*)$/s.exec(text);
  if (!m) return null;
  if (!m[2]!.includes('\x1d')) return stripped(m[2]!.replace(/[\x04\x1e\s]+$/g, ''));
  const f = new Map<string, string>();
  for (const part of m[2]!.replace(/\x1e?\x04?\s*$/, '').split('\x1d')) { const x = /^(\d{0,2}[A-Z])(.*)$/s.exec(part.trim()); if (x && !f.has(x[1]!)) f.set(x[1]!, x[2]!.trim()); }
  const p = f.get('P'), mpn = f.get('1P');
  // P is the customer's own number; on DigiKey bags it is the DigiKey number unless the buyer typed something else
  return scan('ecia', [f.get('30P'), p && /-ND$/i.test(p) ? p : undefined, mpn, mpn ? undefined : p], mpn, count(f.get('Q')));
}

/**
 * Many handheld scanners type the label without its separators. The fields then run into each other, so only
 * the fixed layouts DigiKey and Mouser print are read, and only where there is exactly one way to read them.
 */
function stripped(t: string): Scan | null {
  const all = (re: RegExp) => [...t.matchAll(re)];
  const dk = /^P(.*)30P([^\s]+?-ND)K/s.exec(t);
  if (dk && all(/30P/g).length === 1) {
    const before = dk[1]!, number = dk[2]!;
    const mpn = before.startsWith(`${number}1P`) ? before.slice(number.length + 2) : before.split('1P').length === 2 ? before.split('1P')[1] : undefined;
    const q = all(/4L[A-Z]{2}Q(\d+?)11ZPICK/g);
    return scan('ecia', [number, mpn], mpn, q.length === 1 ? count(q[0]![1]) : undefined);
  }
  const mouser = /^K.*?14K\d{3}1P(.+)Q(\d+)11K\d+4L[A-Z]{2}(?:1V.*)?$/s.exec(t);
  if (mouser && all(/14K\d{3}1P/g).length === 1) return scan('ecia', [mouser[1]], mouser[1], count(mouser[2]));
  return null;
}

/** null when the text is not a label: then it is simply an id the person typed. */
export function parseScan(input: string): Scan | null {
  const text = input.replace(/^[\s\x00-\x1c]+|[ \r\n\t]+$/g, '');
  const page = /^https?:\/\/(?:[\w-]+\.)*(?:lcsc|jlcpcb)\.com\/\S*?\b(C\d{1,10})(?:\.html)?(?:[?#].*)?$/i.exec(text);
  if (page) return { label: 'lcsc', ids: [page[1]!.toUpperCase()] };
  return lcsc(text) ?? ecia(text);
}
/** True for text that was clearly meant as a label but could not be read */
export const looksLikeLabel = (input: string) => /^\s*>?\[\)>/.test(input);
