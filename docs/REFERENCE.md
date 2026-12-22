# How putback is built

putback is a self-hosted parts inventory: a glanceable "wall of drawers" web UI plus an MCP server so an AI agent can use a part, put it back, and know where everything is. One Node 22 process, one port (8480), one data folder. Runs on a Raspberry Pi 4 (arm64), a Mac mini, k3s, CasaOS.

Start with `src/core/types.ts`, `adapters.ts`, `service.ts` and `features.ts`: everything else is a thin layer over them. Heavy dependencies are imported inside an adapter's `create`, so anything switched off costs nothing.

## Modules
- `src/storage/index.ts`: `export const STORES: StoreDef[]`; ids `sqlite` (default), `json`, `postgres`, `mysql`, `libsql`. `export async function copyStore(from: Store, to: Store): Promise<{parts:number;projects:number}>` (refuses a non-empty target unless `{overwrite:true}`).
- `src/blobs/index.ts`: `export const BLOBS: BlobDef[]`; ids `disk` (default), `s3` (AWS, MinIO, R2, Garage, B2), `webdav` (Nextcloud). `copyBlobs(from,to,keys)`.
- `src/catalog/index.ts`: `export const CATALOGS: CatalogDef[]`; ids `library` (offline), `lcsc`, `mouser`, `digikey`. `export class Lookup { constructor(providers: {def: CatalogDef, provider: CatalogProvider}[]); lookup(idOrScan: string): Promise<{ query: string; scanned?: { quantity?: number }; results: CatalogPart[]; failures: {provider: string; message: string}[] }>; search(q, limit?) }`.
- `src/models/index.ts`: `export const MODEL_PROVIDERS: ModelDef[]`; ids `easyeda` (exact, by LCSC id), `kicad` (by package). `export async function findModel(providers, part): Promise<FoundModel|null>` exact first.
- `src/integrations/index.ts`: `export const CONNECTIONS: ConnectionDef[]`; ids `mqtt`, `webhook`, `ntfy`, `gotify`, `discord`. `export const IMPORTERS: ImporterDef[]`; ids `csv`, `homebox`, `inventree`. `export function renderMetrics(s: Summary, parts: PartView[]): string`. `export function toCsv(parts: PartView[]): string`, `export function parseCsv(text: string): ImportRow[]`. `export class ConnectionManager { constructor(defs, ctx); apply(list: ConnectionConfig[]): Promise<void>; status(); test(id); stop() }`.
- `src/mcp/index.ts`: `export function createMcpServer(deps: McpDeps): McpServer`, `export function mcpHandler(deps): (req: Request, actorHint?: string) => Promise<Response>` (streamable HTTP over web-standard Request/Response), `export async function runStdioBridge({url, token}): Promise<void>`. `McpDeps = { service: InventoryService; features: () => Features; lookup?: () => Lookup | null; addFromCatalog?: (p: CatalogPart, extra: PartInput partial, who: Who) => Promise<PartView>; publicUrl: () => string; appName: () => string }`.
- `src/server/runtime.ts`: `Runtime` owns config, store, blobs, service, lookup, model providers, connections; `reconfigure()` applies a changed config live, loading and unloading only what changed.
- `web/src/icons/index.tsx`: `<PartIcon category icon size className/>`, `ICON_CHOICES: {id,label,category}[]`.
- `web/src/three/index.ts`: `export const ModelView = React.lazy(...)`: props `{ src?: string; format?: ModelRef['format']; package?: string; category: Category; autoRotate?: boolean }`. three and occt must be in lazily loaded chunks only.

## Config
`$PUTBACK_DATA_DIR/config.json` (default ./data; mode 0600), written by the setup screen, env wins:
`PUTBACK_DATA_DIR, PUTBACK_PORT (8480), PUTBACK_HOST (0.0.0.0), PUTBACK_TOKEN, PUTBACK_PUBLIC_URL, PUTBACK_NAME, PUTBACK_PRESET (light|balanced|full), PUTBACK_FEATURES (e.g. "+models3d,-photos"), PUTBACK_STORAGE + PUTBACK_STORAGE_<OPTION_KEY upper snake>, PUTBACK_DATABASE_URL (shorthand; picks adapter from scheme postgres:, mysql:, libsql:, file:), PUTBACK_FILES + PUTBACK_FILES_<KEY>, PUTBACK_CATALOG_<ID>_<KEY>`. Any var also accepts a `_FILE` suffix (Docker/K8s secrets).

**Cloud mode** (`PUTBACK_CLOUD_URL` + `PUTBACK_CLOUD_TOKEN`, or connect in setup): the inventory lives in putback cloud ([cloud/](../cloud)). Changes, lookups that add parts and `/mcp` are forwarded there. A full copy in `cloud-copy.db` is refreshed when the cloud says something changed, and serves reads, connected apps and backups, read-only, when the link is down. The configured storage is not touched. Import and sample data are not available yet.

**First run and text size**: the first run is one screen (name and text size); features and storage are two further screens for those who want them. "Larger text" (first run, or Settings, General) is kept per browser, so a wall and a phone can differ.

**Moving between home and cloud** (Settings, Storage): "Move what is here to the cloud" replaces the cloud inventory with this one, photos and 3D files included, then connects. "Bring it home" copies the cloud inventory into local storage, then disconnects; the cloud keeps its copy. Before either replaces anything, what is replaced is saved as `backups/before-move-<time>.zip` in the data folder. Restoring a zip while connected restores into the cloud. A move to the cloud is limited by what the cloud accepts: 16 MB of inventory and history, plus its photo and 3D file allowance.
```ts
interface AppConfig { setupDone: boolean; name: string; features: Features;
  storage: {adapter: string; options: Options}; files: {adapter: string; options: Options};
  catalogs: Record<string,{enabled: boolean; options: Options}>; connections: ConnectionConfig[] }
interface ConnectionConfig { id: string; adapter: string; label: string; enabled: boolean; options: Options }
```
Custom adapters: any `*.mjs` in `$DATA_DIR/plugins/` default-exporting `{ kind: 'store'|'files'|'connection'|'catalog'|'model'|'importer', def }` is registered at boot.

## Auth and safety
No token: open on the LAN (setup screen says so plainly). With PUTBACK_TOKEN (or one set in setup, stored hashed): `Authorization: Bearer` for API and /mcp, or an HttpOnly SameSite=Strict cookie from `POST /api/v1/login {token}`. `/healthz` is always open. Reject state-changing requests whose Origin does not match the Host (or publicUrl). Secret options are never sent to the browser: they come back as `"__set__"`, and sending `"__set__"` keeps the stored value. Uploads: 8 MB images (jpeg/png/webp/gif, checked by magic bytes, never svg), 40 MB models; served with nosniff and a restrictive CSP. File keys are server-generated and validated against `^[a-z0-9][a-z0-9/._-]*$` without `..`. Outbound fetches: timeout 10 s, size cap, http/https only.

## HTTP API (/api/v1, JSON; errors `{error:{code,message,details?}}` with 400 invalid, 401, 404, 409 conflict/not_enough, 403 feature_off, 503 unavailable)
Actor: header `X-putback-Actor`, default "You".
```
GET  /app                         -> { name, version, setupDone, authRequired, authed, features, publicUrl }   (open)
POST /login {token}  /logout
GET  /setup                       -> { config (secrets masked), presets, features: FeatureInfo[], costs: CostReport|null, stores, files, catalogs, connections, importers: {id,label,description,runs,options}[], locked: string[] (config paths fixed by env), status: { storage, files, connections: Record<id,{state,detail}> } }
PUT  /setup {name?, features?, catalogs?, connections?, token?, setupDone?}   -> same as GET, applied live
POST /setup/test  {kind:'store'|'files'|'connection'|'catalog'|'importer', adapter, options, id?} -> { ok, message }
POST /setup/storage {adapter, options, copy: boolean, overwrite?: boolean}    -> tests, optionally copies, then switches
POST /setup/files   {adapter, options, copy: boolean}
GET  /summary -> Summary          GET /facets -> Facets
GET  /parts?q&category&shelf&bucket&projectId&status&sort -> { parts: PartView[] }
POST /parts (PartInput) 201 -> PartView      GET /parts/:id -> PartDetail   PATCH /parts/:id   DELETE /parts/:id 204
POST /parts/:id/use|return|restock|consume {quantity, projectId?, note?} -> { part, movement }   (projectId null = bench)
POST /parts/:id/count {inDrawer, note?}
POST /parts/:id/reserve {projectId, quantity} -> { part, project, quantity, previous }   (quantity is the new total held for that project; 0 releases)
POST /projects/:id/start          -> { project, taken }   (takes everything reserved for the project out of the drawers)
PUT  /parts/:id/image (raw body or multipart "file") -> PartView    DELETE /parts/:id/image
PUT  /parts/:id/model?format=stl  -> PartView   DELETE /parts/:id/model
POST /parts/:id/model/find -> { part, found: boolean, message }      (fetches from model providers, stores the file)
GET  /files/<key>                 (immutable cache)
GET  /map -> { units: MapUnit[] }    (boxes are fractions of the unit's picture, each tied to a shelf and maybe a bucket)
POST /map/units {name, aspect?, spots?} 201   PATCH /map/units/:id   DELETE /map/units/:id 204
PUT  /map/units/:id/image (a photo, when photos are on) -> MapUnit
GET  /projects -> { projects: ProjectView[] }  POST /projects  GET /projects/:id -> ProjectDetail  PATCH  DELETE ?returnParts=true
GET  /movements?partId&projectId&limit -> { movements }
GET  /lookup?id=C25804            -> Lookup result (also accepts the text of a scanned LCSC/DigiKey/Mouser bag label)
GET  /lookup/search?q=
POST /lookup/add { part: CatalogPart, quantity, shelf?, bucket?, lowAt?, withModel?: boolean } -> PartView
GET  /library -> { installed: boolean, parts: number, updatedAt, sources: {id,label,description,sizeNote}[] }   POST /library/install {source}   DELETE /library
GET  /events                      (SSE, event name "change", data AppEvent; 25 s keep-alive; feature "live")
GET  /export.json  /export.csv  /export.zip (inventory, CSV, photos and 3D files)
POST /restore (Snapshot, or the zip as application/zip)
POST /setup/cloud/preview {url?, token?}  /setup/cloud/move {url, token}  /setup/cloud/home
POST /import/preview {adapter, options|text}  POST /import {rows, existing?: restock|skip|separate}
POST /shipments {lines: (PartInput & {quantity, partId?})[], existing?} 201 -> { received, skipped }
POST /shipments/undo {received}   -> { undone, kept }   (a part whose stock changed since is kept)
POST /sample                      -> loads sample data into an EMPTY inventory
```
Outside /api/v1: `/healthz`, `/metrics` (feature; bearer or `?token=`), `/mcp` (feature), and the web app for everything else (`dist/web`, SPA fallback, hashed assets immutable).

## MCP tools (names fixed)
find_parts, get_part, use_part, return_part, restock_part, consume_part, count_part, move_part, add_part, update_part, lookup_component, add_component, list_projects, get_project, create_project, update_project, inventory_summary, recent_activity, receive_shipment, reserve_parts, release_parts, start_build. Parts and projects are accepted by id OR by name/part number; ambiguity returns the candidates instead of guessing. Answers are short text an agent can relay ("Took 2 x 10k resistor for Weather station. 46 left in shelf 2, bucket 14.") plus structuredContent.

## Look and feel
Subject: the steel-framed wall cabinet of small clear-front drawers that every maker has. The wall IS the interface. Used at a glance from across a room, on a wall tablet or TV, and on a phone at the bench.
- **The page never scrolls** (100dvh, overflow hidden) at 1280x720, 1440x900, 1920x1080, 1024x768 and 390x844. Lists fit the space and page (arrows, swipe, keys), never cut a row in half. Only the open part panel and long forms may scroll inside themselves.
- Nothing on screen that isn't needed. When in doubt leave it out. Big numbers, big drawers, short words.
- Palette (light): cabinet `#DCE4E8`, drawer front `#F6FAFB`, ink `#10262F`, quiet ink `#4C626C`, steel line `#B4C3CA`, in-use blue `#1D6FA5`, label-tape yellow `#F4B811` (primary action and "running low", ink text on it), out red `#B3261E`. Dark is chosen, not inverted: cabinet `#12222A`, drawer `#1C313B`, ink `#E9F1F4`, quiet `#9DB2BC`, line `#33505D`, blue `#5AA9DC`, tape `#F4B811`, red `#FF8A7A`. Follow the system, with a switch in settings. Color is only ever state, never category, and never the only signal.
- Type: Archivo variable with its width axis (`@fontsource-variable/archivo/standard.css` or wdth) is the one family. Wide and heavy for the numerals, condensed for drawer labels, normal for reading. Tabular figures. No all-caps labels, no eyebrow labels, no middle-dot joined metadata, no arrows in button text, no gradients, no monospace.
- Signature: a drawer front is see-through and its contents show as a fill level (available / owned) behind the icon. When stock moves (you or an agent), that drawer slides forward and its number changes, with a small tag naming who did it. That is the only unprompted motion; respect prefers-reduced-motion and the `motion` feature.
- Corners tight (4px on drawers, 2px on fills). No drop-shadow cards.
- Words: "Use", "Put back", "Restock", "Used up", "Count". Same verb on the button and in the confirmation. Shelf and bucket are shown as "Shelf 2, bucket 14".
