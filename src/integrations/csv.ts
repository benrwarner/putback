import type { ImportRow, ImporterDef, OptionField } from '../core/adapters.js';
import { AppError, type PartView, type Spec } from '../core/types.js';
import { guessCategory, shelfAndBucket } from './guess.js';
import { settle } from './settings.js';

/* ---------- writing ---------- */

const COLUMNS: [string, (p: PartView) => string | number][] = [
  ['Name', (p) => p.name], ['Category', (p) => p.category], ['Part number', (p) => p.partNumber], ['Manufacturer', (p) => p.manufacturer],
  ['Description', (p) => p.description], ['Package', (p) => p.package], ['Quantity', (p) => p.quantity], ['Available', (p) => p.available],
  ['Low at', (p) => p.lowAt], ['Shelf', (p) => p.shelf], ['Bucket', (p) => p.bucket], ['Extra fields', (p) => packSpecs(p.specs)],
  ['Datasheet', (p) => p.datasheetUrl], ['Notes', (p) => p.notes], ['Id', (p) => p.id],
];

/**
 * Excel and friends run a cell that starts with = + - @ as a formula. An apostrophe in front makes it text.
 * Values that already look guarded get one more, so reading back removes exactly what was added.
 */
const RISKY = /^'*[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/;
const guard = (s: string) => (RISKY.test(s) ? `'${s}` : s);
const unguard = (s: string) => (s.startsWith("'") && RISKY.test(s) ? s.slice(1) : s);

function cell(v: string | number): string {
  if (typeof v === 'number') return String(v);
  const s = guard(v);
  return /[",;\r\n\t]|^\s|\s$/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** RFC 4180, with a byte order mark because Excel otherwise garbles "10 kΩ". */
export function toCsv(parts: PartView[]): string {
  const rows = [COLUMNS.map(([name]) => name).join(','), ...parts.map((p) => COLUMNS.map(([, get]) => cell(get(p))).join(','))];
  return `\uFEFF${rows.join('\r\n')}\r\n`;
}

/** "Voltage: 5 V; Pitch: 2.54 mm", with \ in front of any : ; or \ that belongs to the text */
const escape = (s: string) => s.replace(/[\\:;]/g, '\\$&');
const packSpecs = (specs: Spec[]) => specs.map((s) => `${escape(s.label)}: ${escape(s.value)}`).join('; ');
function unpackSpecs(s: string): Spec[] {
  const out: Spec[] = [];
  let label: string | null = null, cur = '';
  const done = () => { if (label !== null || cur.trim()) out.push({ label: (label ?? '').trim(), value: cur.trim() }); label = null; cur = ''; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '\\' && i + 1 < s.length) cur += s[++i];
    else if (c === ':' && label === null) { label = cur; cur = ''; }
    else if (c === ';') done();
    else cur += c;
  }
  done();
  return out;
}

/* ---------- reading ---------- */

type Field = 'name' | 'category' | 'partNumber' | 'manufacturer' | 'description' | 'package' | 'quantity' | 'lowAt' | 'shelf' | 'bucket' | 'location' | 'specs' | 'datasheetUrl' | 'notes' | 'externalId' | 'imageUrl';

/** Lower case, letters and digits only. Best name first. Covers Partwall, Homebox, Part-DB, KiCad BOMs, LCSC, Mouser and DigiKey. */
const HEADERS: Record<Field, string[]> = {
  name: ['name', 'partname', 'itemname', 'item', 'part', 'component', 'title', 'product', 'value'],
  category: ['category', 'type', 'kind', 'group', 'tags', 'labels'],
  partNumber: ['partnumber', 'mpn', 'manufacturerpartnumber', 'manufacturepartnumber', 'manufacturerproductnumber', 'mfrpartnumber', 'mfrno', 'mfrpart', 'mfgpartnumber', 'modelnumber', 'model', 'partno', 'ipn', 'sku', 'lcscpartnumber', 'lcscpart', 'digikeypart', 'digikeypartnumber', 'mouserno'],
  manufacturer: ['manufacturer', 'mfr', 'mfg', 'brand', 'maker', 'vendor'],
  description: ['description', 'desc', 'details', 'productdescription'],
  package: ['package', 'footprint', 'size', 'case', 'packagecase'],
  quantity: ['quantity', 'qty', 'orderqty', 'orderedqty', 'count', 'amount', 'instock', 'stock', 'onhand', 'totalinstock', 'units', 'available'],
  lowAt: ['lowat', 'minimumstock', 'minstock', 'minqty', 'minimum', 'min', 'minamount', 'reorderpoint', 'reorderlevel', 'reorderat', 'alertat'],
  shelf: ['shelf', 'shelfnumber', 'shelfno', 'rack'],
  bucket: ['bucket', 'bucketnumber', 'bucketno', 'bin', 'binnumber', 'drawer', 'box'],
  location: ['location', 'storagelocation', 'place', 'storage', 'where'],
  specs: ['extrafields', 'specs', 'fields', 'parameters'],
  datasheetUrl: ['datasheet', 'datasheeturl', 'datasheetlink'],
  notes: ['notes', 'note', 'comment', 'comments', 'remarks'],
  externalId: ['id', 'externalid', 'importref', 'assetid'],
  imageUrl: ['image', 'imageurl', 'picture', 'photo'],
};
/** Known columns that would only be noise as extra fields */
const IGNORED = /^(available|inuse|status|index|no|url|archived|insured|soldto|soldprice|soldtime|solddate|soldnotes|lifetimewarranty|warranty.*|purchase.*|unitprice.*|extprice.*|extendedprice.*|ordernumber|customerno|customerreference|backorder|rohs|reference|references|referencedesignator|designator)$/;

const MAX_ROWS = 50_000;

export function parseCsv(text: string): ImportRow[] {
  const src = text.replace(/^\uFEFF/, '');
  const [head, ...body] = readRecords(src, delimiterOf(src));
  if (!head || head.cells.every((c) => !c.trim())) throw new AppError('invalid', 'The file is empty. The first row must hold the column names, such as Name and Quantity.');
  if (body.length > MAX_ROWS) throw new AppError('invalid', `That file has ${body.length} rows. Split it into files of at most ${MAX_ROWS}.`);

  const names = head.cells.map((h) => h.trim().replace(/^HB\./i, '').toLowerCase().replace(/[^a-z0-9]/g, ''));
  const at = {} as Record<Field, number>;
  const used = new Set<number>();
  for (const field of Object.keys(HEADERS) as Field[]) {
    const hit = HEADERS[field].map((alias) => names.findIndex((n, i) => n === alias && !used.has(i))).find((i) => i >= 0);
    at[field] = hit ?? -1;
    if (hit !== undefined) used.add(hit);
  }
  if (at.name < 0 && at.partNumber < 0 && at.description < 0) {
    throw new AppError('invalid', `No column with part names was found. Call one of them "Name". The file has: ${head.cells.map((c) => c.trim()).filter(Boolean).slice(0, 12).join(', ')}.`);
  }
  const extras = names.flatMap((n, i) => (used.has(i) || !n || IGNORED.test(n) ? [] : [{ i, label: head.cells[i]!.trim().replace(/^HB\.(field\.)?/i, '').slice(0, 40) }]));

  return body.flatMap(({ cells, line }): ImportRow[] => {
    if (cells.every((c) => !c.trim())) return [];
    const get = (f: Field) => (at[f] < 0 ? '' : unguard(cells[at[f]] ?? '').trim());
    const name = get('name') || get('partNumber') || get('description');
    if (!name) throw new AppError('invalid', `Line ${line} has no name. Fill it in or remove the line.`);
    const whole = (f: 'quantity' | 'lowAt') => wholeNumber(get(f), line, head.cells[at[f]] ?? f);
    const place = get('location') ? shelfAndBucket(get('location').split(/\s*[/>\\|→]\s*/)) : {};
    const specs = [...unpackSpecs(get('specs')), ...extras.flatMap(({ i, label }) => { const value = unguard(cells[i] ?? '').trim(); return value ? [{ label, value }] : []; })].slice(0, 8);
    return [compact({
      name, category: guessCategory(get('category'), name, get('description')), partNumber: get('partNumber'), manufacturer: get('manufacturer'),
      description: get('description'), package: get('package'), quantity: whole('quantity'), lowAt: whole('lowAt'),
      shelf: get('shelf') || place.shelf, bucket: get('bucket') || place.bucket, specs, datasheetUrl: webAddress(get('datasheetUrl')),
      notes: get('notes'), imageUrl: webAddress(get('imageUrl')), externalId: get('externalId'),
    })];
  });
}

/** Leaves out what the source did not say, so the preview shows only real values. */
export function compact(r: { [K in keyof ImportRow]: ImportRow[K] | undefined }): ImportRow {
  return Object.fromEntries(Object.entries(r).filter(([k, v]) => k === 'quantity' || (v !== undefined && v !== '' && v !== 0 && !(Array.isArray(v) && !v.length)))) as unknown as ImportRow;
}

export const webAddress = (s: string) => (/^https?:\/\//i.test(s) ? s : undefined);

function wholeNumber(raw: string, line: number, column: string): number {
  if (!raw || /^(-|n\/?a|none)$/i.test(raw)) return 0;
  const m = /^(\d{1,3}(?:[,' ]\d{3})+|\d+)(?:\.0+)?(?:\s*(pcs?|pieces?|x|ea|units?|st)\.?)?$/i.exec(raw);
  if (!m) throw new AppError('invalid', `Line ${line}: "${raw.slice(0, 40)}" in the column "${column.trim()}" is not a whole number.`);
  return Number(m[1]!.replace(/\D/g, ''));
}

/** Whichever separator the header row uses most, outside quotes */
function delimiterOf(src: string): string {
  const seen: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const c of src) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && c in seen) seen[c]!++;
  }
  return Object.entries(seen).sort((a, b) => b[1] - a[1])[0]![0];
}

function readRecords(src: string, sep: string): { cells: string[]; line: number }[] {
  const out: { cells: string[]; line: number }[] = [];
  let cells: string[] = [], cur = '', quoted = false, opened = 0, line = 1, start = 1;
  const endRow = () => { cells.push(cur); out.push({ cells, line: start }); cells = []; cur = ''; };
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === '\n' || (c === '\r' && src[i + 1] !== '\n')) line++;
    if (quoted) {
      if (c !== '"') cur += c;
      else if (src[i + 1] === '"') { cur += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cur === '') { quoted = true; opened = line; }
    else if (c === sep) { cells.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') { i++; line++; } endRow(); start = line; }
    else cur += c;
  }
  if (quoted) throw new AppError('invalid', `A quote opened on line ${opened} is never closed. Fix that line and try again.`);
  if (cur || cells.length) endRow();
  return out;
}

const options: OptionField[] = [{ key: 'text', label: 'CSV file', type: 'text', required: true, help: 'The first row holds the column names. Name and Quantity are enough; other columns are matched by name.' }];

export const csvImporter: ImporterDef = {
  id: 'csv', label: 'CSV file', runs: 'local', options,
  description: 'A spreadsheet, a KiCad parts list, or an order from LCSC, Mouser or DigiKey.',
  async create(o) {
    const s = settle('The import', options, o);
    return { preview: async () => parseCsv(s.text('text')) };
  },
};
