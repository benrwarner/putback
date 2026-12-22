import type { CatalogPart } from '../core/adapters.js';
import { classify } from './categories.js';
import { link, obj, str } from './http.js';
import { makerName, partName } from './naming.js';
import { specsFromFields, specsFromText } from './specs.js';

export const lcscId = (v: unknown): string => { const m = /^C?(\d{1,10})$/i.exec(str(v)); return m ? `C${m[1]}` : ''; };
export const lcscUrl = (id: string) => `https://www.lcsc.com/product-detail/${id}.html`;

/** Unit price for the smallest quantity. Seen as 0.0052, "0.02", "1-999:0.0041,1000-:0.0032" and '[{"price":0.0041}]'. */
export function firstPrice(v: unknown): number | undefined {
  let n: unknown = v;
  const s = str(v);
  if (typeof v === 'string') {
    if (s.startsWith('[')) { try { n = obj((JSON.parse(s) as unknown[])[0])['price']; } catch { return undefined; } }
    else n = s.includes(':') ? s.split(',')[0]!.split(':')[1] : s;
  }
  const p = n === '' || n == null ? NaN : Number(n);
  return Number.isFinite(p) && p > 0 ? p : undefined;
}

/** One row of the JLCPCB parts table, as served by jlcsearch and in the JLCPCB CSV. */
export function fromJlcRow(row: Record<string, unknown>, provider: string): CatalogPart | null {
  const id = lcscId(row['lcsc']), partNumber = str(row['mfr']);
  if (!id || !partNumber) return null;
  const text = str(row['description']).replace(/\s*ROHS\s*$/i, '').replace(/\s+/g, ' ');
  const { category, noun } = classify(str(row['subcategory']), str(row['category']), text);
  let attributes: Record<string, unknown> = {};
  try { attributes = obj(typeof row['attributes'] === 'string' ? JSON.parse(row['attributes'] || '{}') : row['attributes']); } catch { /* a damaged cell only costs the extra fields */ }
  const fields = Object.entries(attributes).map(([label, value]) => ({ label, value: str(value) }));
  const specs = fields.length ? specsFromFields(fields, category) : specsFromText(text, category);
  const pkg = str(row['package']).replace(/^-$/, '').replace(/,(?=\S)/g, ', ');
  const price = firstPrice(row['price']), stock = row['stock'] == null || row['stock'] === '' ? NaN : Number(row['stock']);
  return {
    provider, id, lcscId: id, url: lcscUrl(id), partNumber, manufacturer: makerName(str(row['manufacturer'])),
    name: partName({ category, noun, partNumber, package: pkg, specs, description: text }),
    description: text.slice(0, 500), category, package: pkg, specs, datasheetUrl: link(row['datasheet']) || `https://www.lcsc.com/datasheet/${id}.pdf`,
    ...(price !== undefined && { unitPrice: { amount: price, currency: 'USD' } }), // A stock figure from a file is out of date
    ...(provider !== 'library' && Number.isFinite(stock) && { stock }),
  };
}
