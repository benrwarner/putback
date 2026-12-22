import type { CatalogPart, CatalogProvider, Options } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { classify } from './categories.js';
import { arr, fetchJson, link, obj, RateLimit, str } from './http.js';
import { partName } from './naming.js';
import { findPackage, specsFromFields, specsFromText } from './specs.js';

/** "$1,234.50", "0,102 €", "0.10" */
export function money(v: unknown): number | undefined {
  let s = str(v).replace(/[^\d.,]/g, '');
  if (/,\d+$/.test(s) && !/,\d{3}$/.test(s) || /\.\d{3},/.test(s) || /^0,/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s.replace(/,/g, ''));
  return s && Number.isFinite(n) && n > 0 ? n : undefined;
}

export function fromMouser(raw: unknown): CatalogPart | null {
  const p = obj(raw), partNumber = str(p['ManufacturerPartNumber']), sku = str(p['MouserPartNumber']);
  if (!partNumber) return null;
  const description = str(p['Description']);
  const { category, noun } = classify(str(p['Category']), description);
  const fields = arr(p['ProductAttributes']).map((a) => ({ label: str(obj(a)['AttributeName']), value: str(obj(a)['AttributeValue']) }));
  const pkg = fields.find((f) => /^(package ?\/ ?case|case code)/i.test(f.label))?.value ?? findPackage(description);
  const specs = specsFromFields(fields, category);
  for (const s of specsFromText(description, category)) if (specs.length < 8 && !specs.some((x) => x.label === s.label)) specs.push(s);
  const br = obj(arr(p['PriceBreaks'])[0]), amount = money(br['Price']), stock = str(p['AvailabilityInStock']);
  const url = link(p['ProductDetailUrl']), image = link(p['ImagePath']);
  return {
    provider: 'mouser', id: sku && sku !== 'N/A' ? sku : partNumber, ...(url && { url }), partNumber, manufacturer: str(p['Manufacturer']),
    name: partName({ category, noun, partNumber, package: pkg, specs, description }), description: description.slice(0, 500), category, package: pkg, specs,
    datasheetUrl: link(p['DataSheetUrl']), ...(image && { imageUrl: image }),
    ...(amount !== undefined && { unitPrice: { amount, currency: str(br['Currency']) || 'USD' } }), ...(/^\d+$/.test(stock) && { stock: Number(stock) }),
  };
}

export function parseMouser(body: unknown): CatalogPart[] {
  const b = obj(body), errors = arr(b['Errors']).map((e) => str(obj(e)['Message'])).filter(Boolean);
  if (errors.length) throw new AppError('unavailable', `Mouser refused the lookup: ${errors[0]!.slice(0, 200)} If this keeps happening, check the Mouser API key in settings.`);
  return arr(obj(b['SearchResults'])['Parts']).flatMap((p) => fromMouser(p) ?? []);
}

export function createMouser(options: Options): CatalogProvider {
  const key = String(options['apiKey'] ?? '').trim();
  if (!key) throw new AppError('invalid', 'Mouser needs a Search API key. Get a free one at mouser.com/api-search and paste it here.');
  const limit = new RateLimit('Mouser', 30, 1000);
  const post = async (what: string, body: unknown) => {
    limit.take();
    return parseMouser(await fetchJson(`https://api.mouser.com/api/v1/search/${what}?apiKey=${encodeURIComponent(key)}`, { label: 'Mouser', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  };
  return {
    async lookup(raw) {
      const id = raw.trim();
      // Mouser takes 3 to 40 characters and reads "|" as a list separator
      if (id.length < 3 || id.length > 40 || id.includes('|')) return [];
      const same = id.toLowerCase();
      return (await post('partnumber', { SearchByPartRequest: { mouserPartNumber: id, partSearchOptions: 'None' } }))
        .filter((p) => p.id.toLowerCase() === same || p.partNumber.toLowerCase() === same);
    },
    async search(q, max) {
      return (await post('keyword', { SearchByKeywordRequest: { keyword: q.trim(), records: Math.min(max, 50), startingRecord: 0, searchOptions: 'None', searchWithYourSignUpLanguage: 'en' } })).slice(0, max);
    },
  };
}
