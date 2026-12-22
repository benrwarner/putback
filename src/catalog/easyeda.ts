import { AppError } from '../core/types.js';
import { arr, fetchJson, link, obj, RateLimit, str } from './http.js';
import { makerName } from './naming.js';

/** EasyEDA's component service has no published terms for outside apps, so it is asked only for one part at a time, when a person asks. */
export interface EasyedaPart { id: string; partNumber: string; manufacturer: string; package: string; imageUrl: string; stock?: number; price?: number; modelId: string }

const limit = new RateLimit('EasyEDA', 30);
const known = new Map<string, Promise<EasyedaPart | null>>();

export function parseEasyeda(result: unknown): EasyedaPart | null {
  const r = obj(result), lcsc = obj(r['lcsc']), sz = obj(r['szlcsc']);
  const para = obj(obj(obj(r['dataStr'])['head'])['c_para']);
  const id = str(lcsc['number']) || str(sz['number']) || str(para['Supplier Part']);
  if (!id) return null;
  let modelId = '';
  for (const s of arr(obj(obj(r['packageDetail'])['dataStr'])['shape'])) {
    if (typeof s !== 'string' || !s.startsWith('SVGNODE~')) continue;
    try {
      const attrs = obj(obj(JSON.parse(s.slice(8)))['attrs']);
      if (attrs['c_etype'] === 'outline3D' && /^[a-f0-9]{32}$/i.test(str(attrs['uuid']))) { modelId = str(attrs['uuid']); break; }
    } catch { /* not the shape we want */ }
  }
  return {
    id, partNumber: str(para['Manufacturer Part']) || str(para['BOM_Manufacturer Part']) || str(r['title']),
    manufacturer: makerName(str(para['Manufacturer']) || str(para['BOM_Manufacturer'])), package: str(para['package']),
    imageUrl: link(sz['image']), modelId,
    ...(typeof lcsc['stock'] === 'number' && { stock: lcsc['stock'] }), ...(Number(lcsc['price']) > 0 && { price: Number(lcsc['price']) }),
  };
}

export function easyedaPart(id: string): Promise<EasyedaPart | null> {
  const key = id.toUpperCase();
  if (!/^C\d{1,10}$/.test(key)) return Promise.resolve(null);
  let p = known.get(key);
  if (!p) {
    p = (async () => {
      limit.take();
      const body = obj(await fetchJson(`https://easyeda.com/api/products/${key}/components?version=6.4.19.5`, { label: 'EasyEDA', maxBytes: 8_000_000 }));
      if (body['success'] === false || !body['result']) return null;
      const part = parseEasyeda(body['result']);
      // The wrong part would be worse than none
      if (part && part.id.toUpperCase() !== key) throw new AppError('unavailable', `EasyEDA answered with ${part.id} instead of ${key}.`);
      return part;
    })();
    if (known.size >= 50) known.delete(known.keys().next().value!);
    known.set(key, p);
    p.then((v) => { if (!v) known.delete(key); }, () => known.delete(key));
  }
  return p;
}
export const forgetEasyeda = () => known.clear();
/** A picture or file address on EasyEDA or LCSC, which the hosted service doesn't fetch unless EasyEDA is switched on there. */
export function onEasyedaSite(url: string): boolean {
  try { return /(^|\.)(easyeda|lcsc|szlcsc)\.com\.?$/i.test(new URL(url).hostname); } catch { return false; }
}
