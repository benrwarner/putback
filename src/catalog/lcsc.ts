import type { CatalogPart, CatalogProvider, Options } from '../core/adapters.js';
import { classify } from './categories.js';
import { easyedaPart, type EasyedaPart } from './easyeda.js';
import { arr, fetchJson, obj, RateLimit } from './http.js';
import { fromJlcRow, lcscId, lcscUrl } from './jlc.js';
import { partName } from './naming.js';

const API = 'https://jlcsearch.tscircuit.com';

export function parseJlcsearch(body: unknown): CatalogPart[] {
  return arr(obj(body)['components']).flatMap((c) => fromJlcRow(obj(c), 'lcsc') ?? []);
}

function fromEasyeda(e: EasyedaPart): CatalogPart {
  const { category, noun } = classify(e.package.replace(/[_-]/g, ' '));
  return {
    provider: 'lcsc', id: e.id, lcscId: e.id, url: lcscUrl(e.id), partNumber: e.partNumber, manufacturer: e.manufacturer, description: '',
    name: partName({ category, noun, partNumber: e.partNumber, package: '', specs: [], description: '' }),
    category, package: e.package.replace(/_.*$/, ''), specs: [], datasheetUrl: `https://www.lcsc.com/datasheet/${e.id}.pdf`, ...(e.imageUrl && { imageUrl: e.imageUrl }),
    ...(e.price !== undefined && { unitPrice: { amount: e.price, currency: 'USD' } }), ...(e.stock !== undefined && { stock: e.stock }),
  };
}

export function createLcsc(options: Options): CatalogProvider {
  const limit = new RateLimit('LCSC search', 60);
  // The hosted service passes `easyeda: false`: then EasyEDA is never asked, not even for a number jlcsearch doesn't know
  const easyeda = options['easyeda'] !== false;
  const details = easyeda && options['details'] !== false && options['details'] !== 'false';
  const ask = async (path: string) => { limit.take(); return parseJlcsearch(await fetchJson(API + path, { label: 'LCSC search (jlcsearch)' })); };

  return {
    async lookup(raw) {
      const q = raw.trim(), id = /^C\d+$/i.test(q) ? lcscId(q) : '';
      const list = ask(`/components/list.json?search=${encodeURIComponent(id || q)}&full=true`);
      if (!id) return (await list).filter((p) => p.partNumber.toLowerCase() === q.toLowerCase());

      // jlcsearch knows category, values and price; EasyEDA knows the maker and has a photo
      const [found, extra] = await Promise.allSettled([list, details ? easyedaPart(id) : Promise.resolve(null)]);
      const hit = found.status === 'fulfilled' ? found.value.find((p) => p.id === id) : undefined;
      const more = extra.status === 'fulfilled' ? extra.value : null;
      if (hit) return [{ ...hit, manufacturer: hit.manufacturer || more?.manufacturer || '', ...(more?.imageUrl && { imageUrl: more.imageUrl }) }];
      const second = more ?? (details || !easyeda ? null : await easyedaPart(id));
      if (second) return [fromEasyeda(second)];
      if (found.status === 'rejected') throw found.reason;
      return [];
    },
    async search(q, max) {
      return (await ask(`/api/search?q=${encodeURIComponent(q.trim())}&limit=${max}&full=true`)).slice(0, max);
    },
  };
}
