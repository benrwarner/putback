import type { CatalogDef, CatalogPart, CatalogProvider } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { looksLikeLabel, parseScan } from './scan.js';

export interface Failure { provider: string; message: string }
export interface LookupResult { query: string; scanned?: { quantity?: number }; results: CatalogPart[]; failures: Failure[] }
interface Entry { def: CatalogDef; provider: CatalogProvider }

const DAY = 86_400_000, KEEP = 300, PATIENCE = 15_000;
const low = (s: string | undefined) => (s ?? '').trim().toLowerCase();
const maker = (s: string) => low(s).replace(/[^a-z0-9]/g, '');
const sameMaker = (a: string, b: string) => { const [x, y] = [maker(a), maker(b)]; return !!x && !!y && (x.startsWith(y) || y.startsWith(x)); };
/** Two suppliers listing one product. The same number from two makers is two products. */
const samePart = (a: CatalogPart, b: CatalogPart) => {
  if (a.provider === b.provider) return a.id === b.id;
  if (a.lcscId && b.lcscId) return a.lcscId === b.lcscId;
  return !!a.partNumber && low(a.partNumber) === low(b.partNumber) && sameMaker(a.manufacturer, b.manufacturer);
};

function merge(list: CatalogPart[]): CatalogPart[] {
  const out: CatalogPart[] = [];
  for (const p of list) {
    const i = out.findIndex((o) => samePart(o, p));
    if (i < 0) { out.push(p); continue; }
    const a = out[i]!, specs = p.specs.length > a.specs.length ? p.specs : a.specs;
    out[i] = {
      ...a, specs, manufacturer: a.manufacturer || p.manufacturer, description: a.description || p.description, package: a.package || p.package, partNumber: a.partNumber || p.partNumber,
      category: a.category === 'other' ? p.category : a.category, datasheetUrl: a.datasheetUrl || p.datasheetUrl,
      ...((a.url ?? p.url) && { url: a.url ?? p.url }), ...((a.imageUrl ?? p.imageUrl) && { imageUrl: a.imageUrl ?? p.imageUrl }),
      ...((a.unitPrice ?? p.unitPrice) && { unitPrice: a.unitPrice ?? p.unitPrice }), ...((a.stock ?? p.stock) !== undefined && { stock: a.stock ?? p.stock }), ...((a.lcscId ?? p.lcscId) && { lcscId: a.lcscId ?? p.lcscId }),
    } as CatalogPart;
  }
  return out;
}

export class Lookup {
  private cache = new Map<string, { until: number; value: Promise<{ results: CatalogPart[]; failures: Failure[] }> }>();
  constructor(private providers: Entry[]) {}

  /** An id, a part number, or the text of a scanned bag label. Only exact matches come back. */
  async lookup(input: string): Promise<LookupResult> {
    const text = input.trim();
    if (!text) throw new AppError('invalid', 'Type or scan a part number.');
    const label = parseScan(input);
    if (!label && looksLikeLabel(input)) throw new AppError('invalid', 'This label could not be read reliably, because the scanner left out the separators. Type the part number that is printed on the bag.');
    if (!label && text.length > 100) throw new AppError('invalid', 'That is too long for a part number.');
    const ids = label?.ids ?? [text];
    const found = await this.remember(`id ${ids.join('\n').toLowerCase()}`, () => this.find(ids));
    return { query: ids[0]!, ...(label && { scanned: label.quantity ? { quantity: label.quantity } : {} }), ...found };
  }

  /** Free text. Same shape as lookup, best matches first. */
  async search(q: string, limit = 20): Promise<LookupResult> {
    const text = q.trim().slice(0, 100), max = Math.min(Math.max(1, Math.trunc(limit) || 20), 50);
    if (parseScan(q)) return this.lookup(q);
    if (!text) return { query: '', results: [], failures: [] };
    const found = await this.remember(`q ${max} ${text.toLowerCase()}`, async () => {
      const r = await this.ask(this.providers.filter((e) => e.provider.search), (p) => p.search!(text, max));
      const exact = (p: CatalogPart) => (low(p.id) === low(text) || low(p.partNumber) === low(text) ? 0 : 1);
      return { results: merge(r.results).sort((a, b) => exact(a) - exact(b)).slice(0, max), failures: r.failures };
    });
    return { query: text, ...found };
  }

  private async find(ids: string[]) {
    const failures: Failure[] = [], asked = new Set<string>();
    const round = async (id: string, entries: Entry[]) => {
      const fresh = entries.filter((e) => !asked.has(`${e.def.id} ${id}`) && !failures.some((f) => f.provider === e.def.id));
      for (const e of fresh) asked.add(`${e.def.id} ${id}`);
      const r = await this.ask(fresh, (p) => p.lookup(id));
      failures.push(...r.failures);
      return r.results;
    };
    const done = (list: CatalogPart[]) => ({ results: merge(list).sort((a, b) => this.rank(a, ids) - this.rank(b, ids)), failures });
    // The provider whose number this is answers alone when it can: the others do not know it, and every call counts against a daily limit
    for (const id of ids) { const r = await round(id, this.providers.filter((e) => e.def.matches(id))); if (r.length) return done(r); }
    // On a label the maker's number comes last, and that is the one every supplier knows
    for (const id of [...ids].reverse()) { const r = await round(id, this.providers); if (r.length) return done(r); }
    return done([]);
  }
  private rank(p: CatalogPart, ids: string[]) { const i = ids.findIndex((id) => low(p.id) === low(id) || low(p.lcscId) === low(id)); return i < 0 ? ids.length : i; }

  private async ask(entries: Entry[], fn: (p: CatalogProvider) => Promise<CatalogPart[]>) {
    const one = async ({ def, provider }: Entry, patience: number) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new AppError('unavailable', `${def.label} took too long to answer.`)), patience); });
        return { results: await Promise.race([fn(provider), late]) };
      } catch (e) {
        return { results: [], failure: { provider: def.id, message: e instanceof AppError ? e.message : `${def.label} could not be used: ${e instanceof Error ? e.message : String(e)}` } };
      } finally { clearTimeout(timer); }
    };
    // The library on this server answers in milliseconds. Once it knows the part, a slow internet connection is not waited for.
    const local = await Promise.all(entries.filter((e) => e.def.runs === 'local').map((e) => one(e, PATIENCE)));
    const known = local.some((a) => a.results.length > 0);
    const answers = [...await Promise.all(entries.filter((e) => e.def.runs !== 'local').map((e) => one(e, known ? 3000 : PATIENCE))), ...local];
    return { results: answers.flatMap((a) => a.results), failures: answers.flatMap((a) => (a.failure ? [a.failure] : [])) };
  }

  /** Good answers are kept for a day. Failures and "not found" are not, so trying again really tries again. */
  private remember(key: string, fn: () => Promise<{ results: CatalogPart[]; failures: Failure[] }>) {
    const hit = this.cache.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = fn();
    this.cache.delete(key);
    if (this.cache.size >= KEEP) this.cache.delete(this.cache.keys().next().value!);
    const entry = { until: Date.now() + DAY, value };
    this.cache.set(key, entry);
    const drop = () => { if (this.cache.get(key) === entry) this.cache.delete(key); };
    value.then((r) => { if (r.failures.length || !r.results.length) drop(); }, drop);
    return value;
  }
}
