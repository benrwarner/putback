import { z } from 'zod';
import type { CatalogPart, ImportRow } from '../core/adapters.js';
import { FEATURE_IDS } from '../core/features.js';
import { AppError, CATEGORIES, type PartInput, type PartPatch, type ProjectInput, type Snapshot } from '../core/types.js';
import { SET } from './config.js';
import { MODEL_FORMATS, readCapped, validKey } from './files.js';

const category = z.enum(CATEGORIES);
const whole = z.number().int().min(0).max(1_000_000_000);
const spec = z.object({ label: z.string(), value: z.string() });
const httpUrl = z.string().max(2000).refine((u) => u === '' || /^https?:\/\//i.test(u), 'must start with http:// or https://');
const catalogRef = z.object({ provider: z.string().max(60), id: z.string().max(200), url: httpUrl.optional(), lcscId: z.string().max(40).optional() });
const id = z.string().min(1).max(100);

const partFields = {
  name: z.string(), category: category.optional(), partNumber: z.string().optional(), manufacturer: z.string().optional(), description: z.string().optional(),
  package: z.string().optional(), specs: z.array(spec).optional(), notes: z.string().optional(), datasheetUrl: z.string().optional(), lowAt: whole.optional(),
  shelf: z.string().optional(), bucket: z.string().optional(), icon: z.string().nullable().optional(), catalog: catalogRef.nullable().optional(),
};
export const partInput = z.object({ ...partFields, quantity: whole.optional() });
export const partPatch = z.strictObject(partFields, { error: (i) => (i.code === 'unrecognized_keys' && i.keys?.includes('quantity') ? 'Stock is changed with use, return, restock, consume or count, so the history adds up.' : undefined) }).partial();
export const reservation = z.object({ projectId: id, quantity: z.number() });
export const move = z.object({ quantity: z.number().optional(), projectId: id.nullable().optional(), note: z.string().optional() });
export const count = z.object({ inDrawer: z.number(), note: z.string().optional() });
const status = z.enum(['planned', 'active', 'done']);
export const projectInput = z.object({ name: z.string(), description: z.string().optional(), status: status.optional() });
export const projectPatch = projectInput.partial();
export const partQuery = z.object({
  q: z.string().max(200).optional(), category: category.optional(), shelf: z.string().optional(), bucket: z.string().optional(), projectId: id.optional(),
  status: z.enum(['available', 'low', 'out', 'in_use']).optional(), sort: z.enum(['name', 'available', 'quantity', 'updated', 'location']).optional(),
});
export const movementQuery = z.object({ partId: id.optional(), projectId: id.optional(), limit: z.coerce.number().int().min(1).max(500).optional() });

const options = z.record(z.string().max(60), z.union([z.string().max(8000), z.number(), z.boolean()]).nullish().transform((v) => v ?? undefined));
const adapterId = z.string().min(1).max(60);
export const setupPatch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  features: z.partialRecord(z.enum(FEATURE_IDS), z.boolean()).optional(),
  catalogs: z.record(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,59}$/), z.object({ enabled: z.boolean(), options: options.optional() })).optional(),
  connections: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,60}$/).optional(), adapter: adapterId, label: z.string().max(80).optional(), enabled: z.boolean().optional(), options: options.optional() })).max(50).optional(),
  token: z.string().max(500).nullable().optional(), setupDone: z.boolean().optional(),
}).refine((p) => !p.token || p.token === SET || p.token.length >= 8, { path: ['token'], message: 'must be at least 8 characters' });
export const setupTest = z.object({ kind: z.enum(['store', 'files', 'connection', 'catalog', 'importer']), adapter: adapterId, options: options.default({}), id: z.string().optional() });
export const moveStorage = z.object({ adapter: adapterId, options: options.default({}), copy: z.boolean(), overwrite: z.boolean().optional() });
export const moveFiles = moveStorage.omit({ overwrite: true });
export const cloudConnect = z.object({ url: z.string().min(1).max(500), token: z.string().trim().min(8).max(500) });
export const cloudPreview = z.object({ url: z.string().min(1).max(500).optional(), token: z.string().trim().min(8).max(500).optional() });
export const login = z.object({ token: z.string().max(500) });

const catalogPart = z.object({
  provider: z.string().max(60), id: z.string().min(1).max(200), url: httpUrl.optional(), name: z.string(), partNumber: z.string().default(''), manufacturer: z.string().default(''), description: z.string().default(''),
  category: category.default('other'), package: z.string().default(''), specs: z.array(spec).default([]), datasheetUrl: z.string().default(''), imageUrl: z.string().max(2000).optional(),
  unitPrice: z.object({ amount: z.number(), currency: z.string() }).optional(), stock: z.number().optional(), lcscId: z.string().max(40).optional(),
});
export const lookupAdd = z.object({ part: catalogPart, quantity: whole.default(0), shelf: z.string().optional(), bucket: z.string().optional(), lowAt: whole.optional(), withModel: z.boolean().optional() });
export const libraryInstall = z.object({ source: z.string().min(1).max(60) });

const importRow = z.object({
  name: z.string().trim().min(1), category: category.optional(), partNumber: z.string().optional(), manufacturer: z.string().optional(), description: z.string().optional(), package: z.string().optional(),
  specs: z.array(spec).optional(), notes: z.string().optional(), quantity: whole, lowAt: whole.optional(), shelf: z.string().optional(), bucket: z.string().optional(), datasheetUrl: z.string().optional(), imageUrl: z.string().max(2000).optional(), externalId: z.string().optional(),
});
const existing = z.enum(['restock', 'skip', 'separate']).optional();
export const importRows = z.object({ rows: z.array(importRow).min(1).max(20_000), existing });
const shipmentLine = z.object({ ...partFields, name: z.string().trim().min(1), quantity: whole, partId: id.optional() });
export const shipment = z.object({ lines: z.array(shipmentLine).min(1).max(500), existing });
export const shipmentUndo = z.object({ received: z.array(z.object({ partId: id, name: z.string().max(200), quantity: whole, created: z.boolean(), movementId: id.nullable() })).min(1).max(500) });
export const importPreview = z.object({ adapter: adapterId.default('csv'), options: options.optional(), text: z.string().optional() });

const fraction = z.number().min(0).max(1);
const spot = z.object({ id: id.optional(), shelf: z.string().max(80).default(''), bucket: z.string().max(80).default(''), x: fraction, y: fraction, w: fraction, h: fraction });
export const mapUnitInput = z.object({ name: z.string().max(200), aspect: z.number().positive().optional(), spots: z.array(spot).max(200).optional() });
export const mapUnitPatch = mapUnitInput.partial();

/* A backup is written straight into the store, so it is checked field by field. */
const key = z.string().refine(validKey, 'is not a valid file name').nullable();
const when = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'is not a date');
const str = z.string().max(5000);
export const snapshot = z.object({
  format: z.literal('putback'), version: z.literal(1), exportedAt: z.string(),
  parts: z.array(z.object({
    id, name: str.min(1), category, partNumber: str, manufacturer: str, description: str, package: str, specs: z.array(spec).max(8), notes: str, datasheetUrl: httpUrl, quantity: whole, lowAt: whole,
    shelf: str, bucket: str, icon: str.nullable(), imageKey: key,
    model: z.object({ key: z.string().refine(validKey, 'is not a valid file name'), format: z.enum(MODEL_FORMATS), match: z.enum(['exact', 'package', 'uploaded']), source: str, sourceUrl: httpUrl.optional(), license: str.optional() }).nullable(),
    catalog: catalogRef.nullable(), createdAt: when, updatedAt: when,
  })),
  projects: z.array(z.object({ id, name: str.min(1), description: str, status, imageKey: key, createdAt: when, updatedAt: when })),
  allocations: z.array(z.object({ id, partId: id, projectId: id.nullable(), quantity: whole.min(1), updatedAt: when })),
  reservations: z.array(z.object({ id, partId: id, projectId: id, quantity: whole.min(1), actor: str, updatedAt: when })).optional(),
  mapUnits: z.array(z.object({ id, name: str.min(1), imageKey: key, aspect: z.number().positive().max(10), spots: z.array(spot.extend({ id })).max(200), createdAt: when, updatedAt: when })).max(60).optional(),
  movements: z.array(z.object({ id, at: when, kind: z.enum(['added', 'used', 'returned', 'consumed', 'counted', 'moved']), partId: id, partName: str, projectId: id.nullable(), projectName: str.nullable(), quantity: whole, actor: str, note: str })),
});
/** Shape is right; now check that it hangs together. */
export function checkSnapshot(s: z.infer<typeof snapshot>): Snapshot {
  const bad = (m: string) => new AppError('invalid', `This backup is damaged: ${m} Nothing was changed.`);
  const parts = new Map(s.parts.map((p) => [p.id, p])), projects = new Set(s.projects.map((p) => p.id));
  if (parts.size !== s.parts.length || projects.size !== s.projects.length) throw bad('the same id appears twice.');
  const out = new Map<string, number>(), places = new Set<string>();
  for (const a of s.allocations) {
    if (!parts.has(a.partId) || (a.projectId && !projects.has(a.projectId))) throw bad('some parts are out in a project that is not in the file.');
    const place = `${a.partId} ${a.projectId}`;
    if (places.has(place)) throw bad('a part is listed twice in one project.');
    places.add(place); out.set(a.partId, (out.get(a.partId) ?? 0) + a.quantity);
  }
  for (const [pid, n] of out) if (n > parts.get(pid)!.quantity) throw bad(`more ${parts.get(pid)!.name} is out than you own.`);
  const held = new Set<string>();
  for (const r of s.reservations ?? []) {
    if (!parts.has(r.partId) || !projects.has(r.projectId)) throw bad('some parts are reserved for a project that is not in the file.');
    if (held.has(`${r.partId} ${r.projectId}`)) throw bad('a part is reserved twice for one project.');
    held.add(`${r.partId} ${r.projectId}`); out.set(r.partId, (out.get(r.partId) ?? 0) + r.quantity);
  }
  for (const [pid, n] of out) if (n > parts.get(pid)!.quantity) throw bad(`more ${parts.get(pid)!.name} is out and reserved than you own.`);
  return s as Snapshot;
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const i = r.error.issues[0]!, path = i.path.join('.');
  const all = r.error.issues.slice(0, 10).map((x) => ({ path: x.path.join('.'), message: x.message }));
  throw new AppError('invalid', i.message.endsWith('.') ? i.message : `${path ? `"${path}": ` : ''}${i.message}.`, all);
}
export const BIG = 64 * 1024 * 1024;
export async function readJson<T extends z.ZodType>(req: Request, schema: T, max = 1024 * 1024): Promise<z.output<T>> {
  const body = await readCapped(req, max);
  let v: unknown;
  try { v = body.length ? JSON.parse(new TextDecoder().decode(body)) : {}; } catch { throw new AppError('invalid', 'That is not valid JSON.'); }
  return parse(schema, v);
}
/** zod marks absent optionals as `T | undefined`; the core types want them absent. Leaves out undefined keys. */
export const tidy = <T extends object>(o: T): { [K in keyof T]: Exclude<T[K], undefined> } => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as never;
export type { PartInput, PartPatch, ProjectInput, ImportRow, CatalogPart };
