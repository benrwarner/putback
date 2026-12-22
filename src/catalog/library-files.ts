import type { CatalogPart } from '../core/adapters.js';
import { AppError, CATEGORIES, type Category } from '../core/types.js';
import { classify } from './categories.js';
import { link, obj, str } from './http.js';
import { firstPrice, fromJlcRow, lcscId, lcscUrl } from './jlc.js';
import { partName } from './naming.js';
import { specsFromFields, specsFromText } from './specs.js';

export type Row = Record<string, unknown>;
const MAX_ROW = 1_000_000;
const tooLong = () => new AppError('invalid', 'One row is longer than 1 MB. A quote or bracket is probably never closed.');

/* All three readers hold one row at a time, so a 1 GB file needs no more memory than a small one. */

export async function* csvRows(chunks: AsyncIterable<string>): AsyncGenerator<Row> {
  let head: string[] | null = null, sep = ',', row: string[] = [], cell = '', quoted = false, closing = false, start = true, size = 0;
  const finish = (): Row | null => {
    row.push(cell); cell = ''; size = 0;
    const r = row; row = [];
    if (r.length === 1 && !r[0]!.trim()) return null;
    if (!head) { head = r.map((h) => h.trim()); return null; }
    return Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']));
  };
  for await (let chunk of chunks) {
    if (start && chunk) {
      start = false;
      chunk = chunk.replace(/^\uFEFF/, '');
      const line = chunk.split(/\r?\n/, 1)[0]!;
      sep = [',', ';', '\t'].map((s) => ({ s, n: line.split(s).length })).sort((a, b) => b.n - a.n)[0]!.s;
    }
    for (const c of chunk) {
      if (++size > MAX_ROW) throw tooLong();
      if (quoted) {
        if (closing) { closing = false; if (c === '"') { cell += '"'; continue; } quoted = false; }
        else { if (c === '"') closing = true; else cell += c; continue; }
      }
      if (c === '"' && !cell) quoted = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') { const r = finish(); if (r) yield r; }
      else if (c !== '\r') cell += c;
    }
  }
  if (cell || row.length) { const r = finish(); if (r) yield r; }
}

/** null = a line that is not a JSON object */
export async function* jsonlRows(chunks: AsyncIterable<string>): AsyncGenerator<Row | null> {
  let rest = '';
  const parse = (l: string): Row | null => { try { const v: unknown = JSON.parse(l); return Object.keys(obj(v)).length ? obj(v) : null; } catch { return null; } };
  for await (const chunk of chunks) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop()!;
    if (rest.length > MAX_ROW) throw tooLong();
    for (const l of lines) if (l.trim()) yield parse(l.replace(/^\uFEFF/, ''));
  }
  if (rest.trim()) yield parse(rest);
}

/** The objects in the first list of the file: [{...}] or {"parts":[{...}]} */
export async function* jsonRows(chunks: AsyncIterable<string>): AsyncGenerator<Row | null> {
  let inList = false, depth = 0, text = '', inString = false, escaped = false;
  for await (const chunk of chunks) for (const c of chunk) {
    if (depth) { text += c; if (text.length > MAX_ROW) throw tooLong(); }
    if (inString) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === '"') inString = false; continue; }
    if (c === '"') inString = true;
    else if (!inList) { if (c === '[') inList = true; }
    else if (c === '{') { if (!depth) text = c; depth++; }
    else if (c === '}') { if (!--depth) { try { yield obj(JSON.parse(text)); } catch { yield null; } text = ''; } }
    else if (c === ']' && !depth) return;
  }
  if (depth) throw new AppError('invalid', 'The file ends in the middle of a part.');
}

/**
 * Columns for your own files (CSV headers or JSON keys). Case, spaces and underscores do not matter.
 * Only `id` or `part_number` is needed. Any other column becomes a labelled field on the part.
 */
export const LIBRARY_COLUMNS: Record<string, { help: string; also?: string[] }> = {
  id: { help: 'The number you will type or scan to find it', also: ['sku', 'code', 'catalognumber'] },
  part_number: { help: 'Manufacturer part number', also: ['mpn', 'manufacturerpartnumber', 'mfrpartnumber', 'mfrpart'] },
  name: { help: 'What to call it. Made up from the other columns when empty' },
  category: { help: `One of ${CATEGORIES.join(', ')}, or a supplier's category name`, also: ['type'] },
  manufacturer: { help: 'Who makes it', also: ['brand', 'maker', 'mfr'] },
  package: { help: 'Package or size, such as 0603 or M3x10', also: ['footprint', 'size', 'case'] },
  description: { help: 'One line about it', also: ['desc'] },
  datasheet_url: { help: 'Link to the datasheet', also: ['datasheet'] },
  image_url: { help: 'Link to a photo', also: ['image', 'photo'] },
  url: { help: 'Link to the product page', also: ['link', 'producturl'] },
  lcsc_id: { help: 'LCSC number such as C25804. Gives access to an exact 3D model', also: ['lcsc', 'lcscpart', 'lcscpartnumber'] },
  price: { help: 'Unit price', also: ['unitprice'] },
  currency: { help: 'Currency of the price, USD when empty' },
  specs: { help: 'Extra fields in one column: Voltage=50 V; Tolerance=1%' },
};
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const COLUMN = new Map(Object.entries(LIBRARY_COLUMNS).flatMap(([k, v]) => [[plain(k), k], ...(v.also ?? []).map((a) => [a, k])] as [string, string][]));

export function rowToPart(row: Row): CatalogPart | null {
  if ('lcsc' in row && 'mfr' in row) return fromJlcRow(row, 'library');
  const v: Record<string, string> = {}, extra: { label: string; value: string }[] = [];
  for (const [k, raw] of Object.entries(row)) {
    const col = COLUMN.get(plain(k));
    if (col === 'specs') {
      if (typeof raw === 'string') for (const one of raw.split(';')) { const [label, ...value] = one.split(/[=:]/); if (value.length) extra.push({ label: label!.trim(), value: value.join('=').trim() }); }
      else for (const one of Array.isArray(raw) ? raw.map(obj) : Object.entries(obj(raw)).map(([label, value]) => ({ label, value }))) extra.push({ label: str(one['label']), value: str(one['value']) });
    } else if (col) v[col] ||= str(raw);
    else if (str(raw)) extra.push({ label: k.trim(), value: str(raw) });
  }
  const get = (k: string) => v[k] ?? '';
  const id = get('id') || get('part_number') || get('lcsc_id');
  if (!id) return null;
  const partNumber = get('part_number') || (get('name') ? '' : id), description = get('description'), lcsc = lcscId(get('lcsc_id')) || (/^C\d{3,10}$/i.test(id) ? id.toUpperCase() : '');
  const own = CATEGORIES.includes(get('category').toLowerCase() as Category) ? get('category').toLowerCase() as Category : null;
  const guess = classify(own ? undefined : get('category'), description, get('name'));
  const category = own ?? guess.category, noun = own && guess.category !== own ? (own === 'other' ? '' : own === 'ic' ? 'IC' : own === 'led' ? 'LED' : own) : guess.noun;
  const specs = extra.length ? specsFromFields(extra, category) : specsFromText(description, category);
  const price = firstPrice(get('price')), image = link(get('image_url')), url = link(get('url')) || (lcsc ? lcscUrl(lcsc) : '');
  return {
    provider: 'library', id, ...(url && { url }), partNumber, manufacturer: get('manufacturer'), description, category, package: get('package'), specs,
    name: (get('name') || partName({ category, noun, partNumber, package: get('package'), specs, description })).slice(0, 120),
    datasheetUrl: link(get('datasheet_url')), ...(image && { imageUrl: image }), ...(lcsc && { lcscId: lcsc }),
    ...(price !== undefined && { unitPrice: { amount: price, currency: get('currency').toUpperCase() || 'USD' } }),
  };
}
