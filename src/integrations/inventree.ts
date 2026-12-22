import type { ImportRow, ImporterDef, OptionField } from '../core/adapters.js';
import type { Spec } from '../core/types.js';
import { compact } from './csv.js';
import { guessCategory, shelfAndBucket } from './guess.js';
import { ask, HttpError } from './http.js';
import { httpUrl, settle, under } from './settings.js';

/*
 * Written against github.com/inventree/schema export/310/api.yaml and checked against the serializers in InvenTree master
 * (API v605: part/serializers.py PartSerializer, stock/serializers.py StockItemSerializer and LocationSerializer).
 * GET /api/part/, /api/stock/ and /api/stock/location/ answer { count, next, previous, results } and take limit and offset.
 * Login is "Authorization: Token ...". pathstring is the location's full path, joined with "/".
 */
interface Part { pk: number; name: string; IPN?: string | null; description?: string; category_name?: string | null; default_location?: number | null; minimum_stock?: number | string; revision?: string | null; units?: string | null; link?: string | null; virtual?: boolean; is_template?: boolean }
interface Stock { pk: number; part: number; quantity: number | string; location: number | null; MPN?: string | null }
interface Place { pk: number; pathstring: string }

const PAGE = 250;

const options: OptionField[] = [
  { key: 'url', label: 'InvenTree address', type: 'url', required: true, placeholder: 'http://inventree.local' },
  { key: 'token', label: 'API token', type: 'secret', required: true, placeholder: 'inv-...', help: 'In InvenTree, open your account settings, then Access tokens.' },
];

export const inventreeImporter: ImporterDef = {
  id: 'inventree', label: 'InvenTree', runs: 'self-hosted', options,
  description: 'Active parts with their stock and location. Nothing in InvenTree changes.',
  async create(o) {
    const s = settle('InvenTree', options, o);
    const base = httpUrl('InvenTree', s.text('url'));
    base.pathname = base.pathname.replace(/\/api\/?$/, '/');
    const authorization = `Token ${s.text('token').replace(/^Token\s+/i, '')}`;

    const all = async <T>(path: string, query: Record<string, string>): Promise<T[]> => {
      const out: T[] = [];
      for (;;) {
        const url = under(base, `api/${path}`);
        url.pathname += '/';
        url.search = String(new URLSearchParams({ ...query, limit: String(PAGE), offset: String(out.length) }));
        const r = await ask('InvenTree', url, { headers: { authorization, accept: 'application/json' }, maxBytes: 32 * 1024 * 1024 });
        let page: { count: number; results: T[] } | undefined;
        try { page = JSON.parse(r.text); } catch { /* handled below */ }
        if (!Array.isArray(page?.results)) throw new HttpError('That address did not answer like InvenTree. Check it, and leave out anything after the port.');
        out.push(...page.results);
        if (!page.results.length || out.length >= page.count) return out;
      }
    };
    return {
      async preview() {
        const parts = await all<Part>('part', { active: 'true', ordering: 'pk' });
        const stock = await all<Stock>('stock', { in_stock: 'true', ordering: 'pk' });
        const places = new Map((await all<Place>('stock/location', { ordering: 'pk' })).map((p) => [p.pk, p.pathstring]));
        const byPart = new Map<number, Stock[]>();
        for (const x of new Map(stock.map((x) => [x.pk, x])).values()) byPart.set(x.part, [...(byPart.get(x.part) ?? []), x]);
        return parts
          // Software and services, and templates that only group their variants, are not things in a drawer.
          .filter((p) => !p.virtual && !(p.is_template && !byPart.has(p.pk)))
          .map((p) => toRow(p, byPart.get(p.pk) ?? [], places));
      },
    };
  },
};

function toRow(p: Part, stock: Stock[], places: Map<number, string>): ImportRow {
  const at = new Map<number | null, number>();
  for (const x of stock) at.set(x.location, (at.get(x.location) ?? 0) + Number(x.quantity));
  const total = [...at.values()].reduce((a, b) => a + b, 0);
  // Partwall keeps a part in one drawer: take the place that holds the most and mention the others.
  const [main, ...others] = [...at].filter(([pk]) => pk !== null).sort((a, b) => b[1] - a[1]);
  const path = places.get(main?.[0] ?? p.default_location ?? -1) ?? '';
  const mpn = stock.find((x) => x.MPN)?.MPN ?? '';
  const specs: Spec[] = [];
  if (mpn && p.IPN) specs.push({ label: 'Internal number', value: p.IPN });
  if (p.revision) specs.push({ label: 'Revision', value: p.revision });
  if (p.units) specs.push({ label: 'Counted in', value: p.units });
  const notes = [
    others.length && `Also in: ${others.map(([pk, n]) => `${places.get(pk!) ?? 'unknown place'} (${n})`).join(', ')}.`,
    !Number.isInteger(total) && `InvenTree had ${total}${p.units ? ` ${p.units}` : ''}.`,
    p.link,
  ].filter(Boolean).join('\n');
  return compact({
    name: p.name, category: guessCategory(p.category_name ?? '', p.name, p.description), partNumber: mpn || p.IPN || '', description: p.description, notes, specs,
    quantity: Math.max(0, Math.floor(total)), lowAt: Math.ceil(Number(p.minimum_stock) || 0), ...shelfAndBucket(path.split('/')), externalId: String(p.pk),
  } as ImportRow);
}
