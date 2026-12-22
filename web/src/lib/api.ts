import type { CatalogPart, ConnectionDef, ImportRow, OptionField, Options } from '../../../src/core/adapters';
import type { Existing, Receipt, Received, ShipmentLine } from '../../../src/core/shipments';
import type { CostReport, FeatureId, FeatureInfo, Features, PresetId } from '../../../src/core/features';
import type {
  MapUnit, MapUnitInput, Movement, PartDetail, PartInput, PartPatch, PartView, Project, ProjectDetail, ProjectInput, ProjectView, Snapshot, Summary,
} from '../../../src/core/types';

export type { CatalogPart, ImportRow, OptionField, Options, CostReport, FeatureId, FeatureInfo, Features, PresetId };

export interface AppInfo { name: string; version: string; setupDone: boolean; authRequired: boolean; authed: boolean; features: Features; publicUrl: string; cloud?: { online: boolean };
  /** Set when this page is served by putback cloud, where people sign in with an account. */ hosted?: boolean;
  /** False in the cloud without an active plan: everything can be seen and downloaded, nothing changed. */ writable?: boolean }
export interface CloudAccount {
  email: string; entitled: boolean;
  /** One sentence about the plan, such as when it renews */ plan: string;
  /** Has paid before, so there is a billing page to open */ billing: boolean;
  /** Tokens made here and apps that signed in by themselves */
  connections: { id: string; name: string; app: boolean; createdAt: number; lastUsedAt: number | null }[];
}
/** An adapter as the browser sees it: the definition without its code. */
export type Adapter = Pick<ConnectionDef, 'id' | 'label' | 'description' | 'runs' | 'options'>;
export interface ConnectionConfig { id: string; adapter: string; label: string; enabled: boolean; options: Options }
export interface AppConfig {
  setupDone: boolean; name: string; features: Features;
  cloud: { url: string; online: boolean } | null;
  storage: { adapter: string; options: Options }; files: { adapter: string; options: Options };
  catalogs: Record<string, { enabled: boolean; options: Options }>; connections: ConnectionConfig[];
}
export interface Status { state: 'ok' | 'connecting' | 'error'; detail?: string }
export interface SetupInfo {
  config: AppConfig; presets: Record<PresetId, { label: string; description: string; features: Features }>;
  features: FeatureInfo[]; costs: CostReport | null;
  stores: Adapter[]; files: Adapter[]; catalogs: Adapter[]; connections: Adapter[]; importers: Adapter[];
  locked: string[]; status: { storage: Status; files: Status; connections: Record<string, Status> };
}
export interface SetupPatch { name?: string; features?: Features; catalogs?: AppConfig['catalogs']; connections?: ConnectionConfig[]; token?: string; setupDone?: boolean }
export interface LookupResult { query: string; scanned?: { quantity?: number }; results: CatalogPart[]; failures: { provider: string; message: string }[] }
export interface LibraryInfo { installed: boolean; parts: number; updatedAt: string | null; sources: { id: string; label: string; description: string; sizeNote: string }[] }
export type MoveKind = 'use' | 'return' | 'restock' | 'consume';

export interface MoveCounts { parts: number; projects: number; files: number }
export interface Moved extends MoveCounts { missing: number; backup: string | null }

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) { super(message); }
}

const listeners = new Set<(e: 'offline' | 'online' | 'unauthorized') => void>();
/** Lets the app react to a lost connection or an expired login wherever the request came from. */
export const onApiState = (fn: (e: 'offline' | 'online' | 'unauthorized') => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const tell = (e: 'offline' | 'online' | 'unauthorized') => listeners.forEach((l) => l(e));

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const raw = body instanceof Blob;
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method, credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': raw ? body.type || 'application/octet-stream' : 'application/json' },
      ...(body !== undefined && { body: raw ? body : JSON.stringify(body) }),
    });
  } catch {
    tell('offline');
    throw new ApiError('offline', 'putback is not answering. Check that it is running and that you are on the same network.', 0);
  }
  if (res.status === 502 || res.status === 504) { tell('offline'); throw new ApiError('offline', 'putback is not answering. Check that it is running.', res.status); }
  tell('online');
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null) as { error?: { code: string; message: string } } | null;
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') tell('unauthorized');
    throw new ApiError(data?.error?.code ?? 'unavailable', data?.error?.message ?? `That did not work (error ${res.status}). Try again.`, res.status);
  }
  return data as T;
}
const get = <T,>(p: string) => call<T>('GET', p);
const post = <T,>(p: string, b: unknown = {}) => call<T>('POST', p, b);

export const api = {
  movements: async (limit = 30) => (await get<{ movements: Movement[] }>(`/movements?limit=${limit}`)).movements,
  account: () => get<CloudAccount>('/account'),
  createToken: (name: string) => post<{ token: string }>('/account/tokens', { name }),
  revokeToken: (id: string) => call<void>('DELETE', `/account/tokens/${encodeURIComponent(id)}`),
  signOut: (everywhere: boolean) => post<unknown>('/account/signout', { everywhere }),
  app: () => get<AppInfo>('/app'),
  login: (token: string) => post<unknown>('/login', { token }),
  logout: () => post<unknown>('/logout'),
  summary: () => get<Summary>('/summary'),
  parts: async () => (await get<{ parts: PartView[] }>('/parts?sort=location')).parts,
  part: (id: string) => get<PartDetail>(`/parts/${id}`),
  createPart: (p: PartInput) => post<PartView>('/parts', p),
  updatePart: (id: string, p: PartPatch) => call<PartView>('PATCH', `/parts/${id}`, p),
  deletePart: (id: string) => call<void>('DELETE', `/parts/${id}`),
  move: (id: string, kind: MoveKind, b: { quantity: number; projectId?: string | null; note?: string }) => post<{ part: PartView; movement: Movement }>(`/parts/${id}/${kind}`, b),
  count: (id: string, inDrawer: number, note?: string) => post<{ part: PartView; movement: Movement }>(`/parts/${id}/count`, { inDrawer, note }),
  putImage: (id: string, file: Blob) => call<PartView>('PUT', `/parts/${id}/image`, file),
  deleteImage: (id: string) => call<unknown>('DELETE', `/parts/${id}/image`),
  putModel: (id: string, format: string, file: Blob) => call<PartView>('PUT', `/parts/${id}/model?format=${format}`, file),
  deleteModel: (id: string) => call<unknown>('DELETE', `/parts/${id}/model`),
  findModel: (id: string) => post<{ part: PartView; found: boolean; message: string }>(`/parts/${id}/model/find`),
  /** quantity is the new total held for the project; 0 releases it */
  reserve: (id: string, projectId: string, quantity: number) => post<{ part: PartView }>(`/parts/${id}/reserve`, { projectId, quantity }),
  startBuild: (projectId: string) => post<{ taken: { part: PartView; quantity: number }[] }>(`/projects/${projectId}/start`),
  map: async () => (await get<{ units: MapUnit[] }>('/map')).units,
  createUnit: (u: MapUnitInput) => post<MapUnit>('/map/units', u),
  updateUnit: (id: string, u: Partial<MapUnitInput>) => call<MapUnit>('PATCH', `/map/units/${id}`, u),
  deleteUnit: (id: string) => call<void>('DELETE', `/map/units/${id}`),
  putUnitImage: (id: string, file: Blob) => call<MapUnit>('PUT', `/map/units/${id}/image`, file),
  projects: async () => (await get<{ projects: ProjectView[] }>('/projects')).projects,
  project: (id: string) => get<ProjectDetail>(`/projects/${id}`),
  createProject: (p: ProjectInput) => post<Project>('/projects', p),
  updateProject: (id: string, p: Partial<ProjectInput>) => call<Project>('PATCH', `/projects/${id}`, p),
  deleteProject: (id: string, returnParts: boolean) => call<void>('DELETE', `/projects/${id}${returnParts ? '?returnParts=true' : ''}`),
  lookup: (id: string) => get<LookupResult>(`/lookup?id=${encodeURIComponent(id)}`),
  lookupSearch: async (q: string) => {
    const r = await get<{ results: CatalogPart[] } | CatalogPart[]>(`/lookup/search?q=${encodeURIComponent(q)}`);
    return Array.isArray(r) ? r : r.results;
  },
  lookupAdd: (b: { part: CatalogPart; quantity: number; shelf?: string; bucket?: string; lowAt?: number; withModel?: boolean }) => post<PartView>('/lookup/add', b),
  setup: () => get<SetupInfo>('/setup'),
  saveSetup: (p: SetupPatch) => call<SetupInfo>('PUT', '/setup', p),
  testAdapter: (b: { kind: 'store' | 'files' | 'connection' | 'catalog' | 'importer'; adapter: string; options: Options; id?: string }) => post<{ ok: boolean; message: string }>('/setup/test', b),
  connectCloud: (b: { url: string; token: string }) => post<unknown>('/setup/cloud', b),
  disconnectCloud: () => call<unknown>('DELETE', '/setup/cloud'),
  previewMove: (b: { url?: string; token?: string } = {}) => post<{ here: MoveCounts | null; there: MoveCounts }>('/setup/cloud/preview', b),
  moveToCloud: (b: { url: string; token: string }) => post<{ moved: Moved }>('/setup/cloud/move', b),
  bringHome: () => post<{ moved: Moved }>('/setup/cloud/home'),
  switchStorage: (b: { adapter: string; options: Options; copy: boolean; overwrite?: boolean }) => post<unknown>('/setup/storage', b),
  switchFiles: (b: { adapter: string; options: Options; copy: boolean }) => post<unknown>('/setup/files', b),
  library: () => get<LibraryInfo>('/library'),
  installLibrary: (source: string) => post<unknown>('/library/install', { source }),
  removeLibrary: () => call<unknown>('DELETE', '/library'),
  restore: (s: Snapshot) => post<unknown>('/restore', s),
  restoreZip: (file: Blob) => call<{ missing: number }>('POST', '/restore', new Blob([file], { type: 'application/zip' })),
  receive: (lines: ShipmentLine[]) => post<Receipt>('/shipments', { lines }),
  undoReceive: (received: Received[]) => post<{ undone: number; kept: Receipt['skipped'] }>('/shipments/undo', { received }),
  importPreview: (b: { adapter: string; options?: Options; text?: string }) => post<{ rows: ImportRow[] }>('/import/preview', b),
  importRows: (rows: ImportRow[], existing?: Existing) => post<{ created: number; restocked: number; skipped: Receipt['skipped'] }>('/import', { rows, existing }),
  sample: () => post<unknown>('/sample'),
};

export const fileUrl = (key: string) => `/api/v1/files/${key}`;
export const message = (e: unknown) => (e instanceof Error ? e.message : 'That did not work. Try again.');
