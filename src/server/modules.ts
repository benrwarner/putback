import type { BlobDef, BlobStore, CatalogDef, CatalogPart, CatalogProvider, ConnectionContext, ConnectionDef, FoundModel, ImportRow, ImporterDef, ModelDef, ModelProvider, Store, StoreDef } from '../core/adapters.js';
import type { Features } from '../core/features.js';
import type { InventoryService, Who } from '../core/service.js';
import type { Category, PartInput, PartView, Summary } from '../core/types.js';
import type { ConnectionConfig } from './config.js';

/** What the server needs from the other modules. Each is imported only when something first needs it. */
export interface LookupResult { query: string; scanned?: { quantity?: number }; results: CatalogPart[]; failures: { provider: string; message: string }[] }
export interface Lookup { lookup(id: string): Promise<LookupResult>; search(q: string, limit?: number): Promise<unknown> }
export interface LibraryStatus { installed: boolean; parts: number; updatedAt: string | null; sources: { id: string; label: string; description: string; sizeNote: string }[] }
export interface ConnectionManager {
  apply(list: ConnectionConfig[]): Promise<void>;
  status(): Record<string, { state: string; detail?: string }>;
  test(id: string): Promise<string>;
  stop(): Promise<void>;
}
export interface McpDeps {
  service: InventoryService; features: () => Features; lookup?: () => Lookup | null;
  addFromCatalog?: (p: CatalogPart, extra: Partial<PartInput>, who: Who) => Promise<PartView>;
  publicUrl: () => string; appName: () => string;
}
export interface Modules {
  storage: { STORES: StoreDef[]; copyStore(from: Store, to: Store, o?: { overwrite?: boolean }): Promise<{ parts: number; projects: number }> };
  blobs: { BLOBS: BlobDef[]; copyBlobs(from: BlobStore, to: BlobStore, keys: string[]): Promise<{ copied: number; missing: string[] }> };
  catalog: { CATALOGS: CatalogDef[]; Lookup: new (p: { def: CatalogDef; provider: CatalogProvider }[]) => Lookup };
  library: { libraryStatus(dataDir: string): Promise<LibraryStatus>; installLibrary(source: string, dataDir: string): Promise<LibraryStatus>; removeLibrary(dataDir: string): Promise<LibraryStatus> };
  models: { MODEL_PROVIDERS: ModelDef[]; findModel(p: ModelProvider[], part: { lcscId?: string; partNumber: string; package: string; category: Category }): Promise<FoundModel | null> };
  /** One package, three doors, so importing a CSV or serving metrics does not pull in the connected apps. */
  integrations: { CONNECTIONS: ConnectionDef[]; ConnectionManager: new (defs: ConnectionDef[], ctx: ConnectionContext) => ConnectionManager };
  importers: { IMPORTERS: ImporterDef[]; toCsv(parts: PartView[]): string; parseCsv(text: string): ImportRow[] };
  metrics: { renderMetrics(s: Summary, parts: PartView[]): string };
  mcp: { mcpHandler(d: McpDeps): (req: Request, actorHint?: string) => Promise<Response> };
  cloud: typeof import('./cloud.js');
}
export type ModuleName = keyof Modules;
export type Loaders = { [K in ModuleName]: () => Promise<Modules[K]> };
