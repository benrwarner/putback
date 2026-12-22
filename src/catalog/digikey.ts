import type { CatalogPart, CatalogProvider, Options } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { classify } from './categories.js';
import { arr, fetchJson, link, obj, RateLimit, str } from './http.js';
import { partName } from './naming.js';
import { specsFromFields } from './specs.js';

const API = 'https://api.digikey.com';

/** Category names from the most specific child up */
function categoryNames(node: unknown): string[] {
  const n = obj(node), kids = arr(n['ChildCategories']);
  return [...(kids.length ? categoryNames(kids[0]) : []), str(n['Name'])].filter(Boolean);
}

export function fromDigikey(raw: unknown, currency: string): CatalogPart | null {
  const p = obj(raw), partNumber = str(p['ManufacturerProductNumber']);
  if (!partNumber) return null;
  const d = obj(p['Description']), short = str(d['ProductDescription']), description = str(d['DetailedDescription']) || short;
  const { category, noun } = classify(...categoryNames(p['Category']), description);
  const fields = arr(p['Parameters']).map((x) => ({ label: str(obj(x)['ParameterText']), value: str(obj(x)['ValueText']) }));
  const field = (re: RegExp) => fields.find((f) => re.test(f.label) && !/^-?$/.test(f.value))?.value ?? '';
  const pkg = (field(/^Supplier Device Package/i) || field(/^Package \/ Case/i)).split(',')[0]!.replace(/\s*\(\d+ Metric\)/i, '').trim();
  const specs = specsFromFields(fields, category);
  const variations = arr(p['ProductVariations']).map(obj);
  // Cut tape and bulk come before full reels, whose number and minimum order nobody restocking a drawer wants
  const v = variations.find((x) => !/reel/i.test(str(obj(x['PackageType'])['Name']))) ?? variations[0] ?? {};
  const amount = Number(p['UnitPrice']) || Number(obj(arr(v['StandardPricing'])[0])['UnitPrice']);
  const url = link(p['ProductUrl']), image = link(p['PhotoUrl']);
  return {
    provider: 'digikey', id: str(v['DigiKeyProductNumber']) || partNumber, ...(url && { url }), partNumber, manufacturer: str(obj(p['Manufacturer'])['Name']),
    name: partName({ category, noun, partNumber, package: pkg, specs, description: short }), description: description.slice(0, 500), category, package: pkg, specs,
    datasheetUrl: link(p['DatasheetUrl']), ...(image && { imageUrl: image }), ...(amount > 0 && { unitPrice: { amount, currency } }),
    ...(typeof p['QuantityAvailable'] === 'number' && { stock: p['QuantityAvailable'] }),
  };
}

/** DigiKey sometimes answers with a similar part, so check that this product really carries the id that was asked for. */
export function isProduct(raw: unknown, id: string): boolean {
  const p = obj(raw), want = id.trim().toLowerCase();
  return [str(p['ManufacturerProductNumber']), ...arr(p['ProductVariations']).map((v) => str(obj(v)['DigiKeyProductNumber'])), ...arr(p['OtherNames']).map(str)].some((n) => n.toLowerCase() === want);
}

export function createDigikey(o: Options): CatalogProvider {
  const text = (k: string, d = '') => String(o[k] ?? '').trim() || d;
  const id = text('clientId'), secret = text('clientSecret'), currency = text('currency', 'USD').toUpperCase();
  if (!id || !secret) throw new AppError('invalid', 'DigiKey needs a client ID and a client secret. Create a free production app at developer.digikey.com and paste both here.');
  const limit = new RateLimit('DigiKey', 120, 1000);
  let token: { value: string; until: number } | null = null;

  const login = async () => {
    if (token && token.until > Date.now()) return token.value;
    let body: Record<string, unknown>;
    try {
      body = obj(await fetchJson(`${API}/v1/oauth2/token`, {
        label: 'DigiKey sign-in', method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }).toString(),
      }));
    } catch (e) {
      const status = e instanceof AppError ? obj(e.details)['status'] : 0;
      if (status === 400 || status === 401 || status === 403) throw new AppError('unavailable', 'DigiKey did not accept the client ID and secret. Check them in settings.');
      throw e;
    }
    const value = str(body['access_token']);
    if (!value) throw new AppError('unavailable', 'DigiKey did not hand out an access token. Check the client ID and secret in settings.');
    token = { value, until: Date.now() + Math.max(30, (Number(body['expires_in']) || 600) - 60) * 1000 };
    return value;
  };
  const call = async (path: string, body?: unknown, again = true): Promise<unknown> => {
    const value = await login();
    limit.take();
    try {
      return await fetchJson(`${API}/products/v4${path}`, {
        label: 'DigiKey', ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }),
        headers: {
          authorization: `Bearer ${value}`, 'X-DIGIKEY-Client-Id': id, 'X-DIGIKEY-Locale-Site': text('site', 'US').toUpperCase(), 'X-DIGIKEY-Locale-Language': 'en', 'X-DIGIKEY-Locale-Currency': currency,
          ...(text('accountId') && { 'X-DIGIKEY-Account-Id': text('accountId') }), ...(body !== undefined && { 'content-type': 'application/json' }),
        },
      });
    } catch (e) {
      if (!(e instanceof AppError) || obj(e.details)['status'] !== 401) throw e;
      token = null;
      if (again) return call(path, body, false);
      throw new AppError('unavailable', 'DigiKey refused access. Check that your DigiKey app includes "Product Information V4".');
    }
  };
  const paid = (r: Record<string, unknown>) => str(obj(r['SearchLocaleUsed'])['Currency']) || currency;

  return {
    async lookup(raw) {
      const want = raw.trim();
      if (!want) return [];
      const r = obj(await call(`/search/${encodeURIComponent(want)}/productdetails`));
      const part = isProduct(r['Product'], want) ? fromDigikey(r['Product'], paid(r)) : null;
      // Keep the number that is on the person's bag, not the first of its siblings
      return part ? [/-ND$/i.test(want) ? { ...part, id: want.toUpperCase() } : part] : [];
    },
    async search(q, max) {
      const r = obj(await call('/search/keyword', { Keywords: q.trim(), Limit: Math.min(max, 50) }));
      return arr(r['Products']).flatMap((p) => fromDigikey(p, paid(r)) ?? []).slice(0, max);
    },
  };
}
