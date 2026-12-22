import type { Allocation, AppEvent, Category, Movement, MapUnit, ModelRef, Part, Project, Reservation, Spec } from './types.js';

/** Describes one setting so the UI can draw the form and env vars / config can be validated generically. */
export interface OptionField {
  key: string; label: string;
  type: 'text' | 'url' | 'secret' | 'number' | 'boolean' | 'select';
  required?: boolean; default?: string | number | boolean; placeholder?: string; help?: string;
  choices?: { value: string; label: string }[];
}
export type Options = Record<string, string | number | boolean | undefined>;

/** Every pluggable thing is one of these. `load` must dynamic-import heavy dependencies so unused adapters cost nothing. */
export interface AdapterDef<T, C = AdapterContext> {
  id: string; label: string; description: string;
  /** where it lives, used to group in the UI */
  runs: 'local' | 'self-hosted' | 'cloud';
  options: OptionField[];
  create(options: Options, ctx: C): Promise<T>;
}
export interface AdapterContext { dataDir: string; log: Logger }
export interface Logger { info(msg: string, extra?: unknown): void; warn(msg: string, extra?: unknown): void; error(msg: string, extra?: unknown): void }

/* ---------- where inventory data lives ---------- */
export interface Store {
  /** Create/upgrade schema. Idempotent. */
  init(): Promise<void>;
  close(): Promise<void>;
  /** Cheap liveness check; throws with a useful message */
  ping(): Promise<void>;
  /** Everything runs in one atomic, isolated transaction; rolls back if fn throws. */
  tx<T>(fn: (t: StoreTx) => Promise<T>, opts?: { readonly?: boolean }): Promise<T>;
}
export interface StoreTx {
  listParts(): Promise<Part[]>;
  /** lock:true must stop another tx from changing this part's stock until we commit */
  getPart(id: string, opts?: { lock?: boolean }): Promise<Part | null>;
  putPart(p: Part): Promise<void>;
  deletePart(id: string): Promise<void>;
  listProjects(): Promise<Project[]>;
  getProject(id: string): Promise<Project | null>;
  putProject(p: Project): Promise<void>;
  deleteProject(id: string): Promise<void>;
  listAllocations(f?: { partId?: string; projectId?: string | null }): Promise<Allocation[]>;
  putAllocation(a: Allocation): Promise<void>;
  deleteAllocation(id: string): Promise<void>;
  listReservations(f?: { partId?: string; projectId?: string }): Promise<Reservation[]>;
  putReservation(r: Reservation): Promise<void>;
  deleteReservation(id: string): Promise<void>;
  listMapUnits(): Promise<MapUnit[]>;
  putMapUnit(u: MapUnit): Promise<void>;
  deleteMapUnit(id: string): Promise<void>;
  addMovement(m: Movement): Promise<void>;
  /** newest first */
  listMovements(f?: { partId?: string; projectId?: string; limit?: number }): Promise<Movement[]>;
  /** remove everything (used by restore/migrate) */
  clear(): Promise<void>;
}
export type StoreDef = AdapterDef<Store>;

/* ---------- where photos and 3D files live ---------- */
export interface BlobStore {
  put(key: string, data: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<{ data: Uint8Array; contentType: string } | null>;
  delete(key: string): Promise<void>;
  ping(): Promise<void>;
  close?(): Promise<void>;
}
export type BlobDef = AdapterDef<BlobStore>;

/* ---------- apps that hear about changes ---------- */
export interface Connection {
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Must never throw into the caller; retry/queue internally with a small bounded buffer */
  handle(e: AppEvent): Promise<void>;
  /** Sends something visible so the person can confirm it works. Throws with a useful message. */
  test(): Promise<string>;
  status(): { state: 'ok' | 'connecting' | 'error'; detail?: string };
}
export interface ConnectionContext extends AdapterContext { service: import('./service.js').InventoryService; publicUrl: string; appName: string }
export type ConnectionDef = AdapterDef<Connection, ConnectionContext>;

/* ---------- apps we can pull an existing inventory from ---------- */
export interface ImportRow { name: string; category?: Category; partNumber?: string; manufacturer?: string; description?: string; package?: string; specs?: Spec[]; notes?: string; quantity: number; lowAt?: number; shelf?: string; bucket?: string; datasheetUrl?: string; imageUrl?: string; externalId?: string }
export interface Importer { preview(): Promise<ImportRow[]> }
export type ImporterDef = AdapterDef<Importer>;

/* ---------- catalogs: look up an exact component by its id ---------- */
export interface CatalogPart {
  provider: string; id: string; url?: string;
  name: string; partNumber: string; manufacturer: string; description: string;
  category: Category; package: string; specs: Spec[]; datasheetUrl: string; imageUrl?: string;
  unitPrice?: { amount: number; currency: string }; stock?: number;
  /** LCSC id if known: unlocks exact 3D models */
  lcscId?: string;
}
export interface CatalogProvider {
  /** Exact id lookup. [] when unknown. */
  lookup(id: string): Promise<CatalogPart[]>;
  search?(q: string, limit: number): Promise<CatalogPart[]>;
}
export interface CatalogDef extends AdapterDef<CatalogProvider> {
  /** True if this id has this provider's own shape, e.g. C25804 for LCSC. Used to try the right one first. */
  matches(id: string): boolean;
}

/* ---------- 3D models ---------- */
export interface FoundModel { format: ModelRef['format']; match: 'exact' | 'package'; source: string; sourceUrl?: string; license?: string; fetch(): Promise<Uint8Array> }
export interface ModelProvider { find(p: { lcscId?: string; partNumber: string; package: string; category: Category }): Promise<FoundModel | null> }
export type ModelDef = AdapterDef<ModelProvider>;
