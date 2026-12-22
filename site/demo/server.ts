/** The app's own inventory rules and sample parts, answering in the page instead of over the network. A reload starts again. */
import costs from '../../src/core/costs.json';
import { FEATURES, PRESETS } from '../../src/core/features';
import { InventoryService } from '../../src/core/service';
import { AppError, type AppEvent, type PartInput, type PartPatch, type PartQuery, type ProjectInput } from '../../src/core/types';
import { sampleSnapshot } from '../../src/server/sample';
import { MemoryStore } from '../../src/storage/memory';

export const service = new InventoryService(new MemoryStore());
const who = { actor: 'You' };
const STATUS = { not_found: 404, invalid: 400, conflict: 409, not_enough: 409, unavailable: 503, feature_off: 403, unauthorized: 401 } as const;
const notHere = (what: string): never => { throw new AppError('unavailable', `${what} is not part of the demo. Run putback yourself to use it.`); };

const adapter = (id: string, label: string, description: string, runs: string) => ({ id, label, description, runs, options: [] });
let config = {
  setupDone: true, name: 'putback', features: { ...PRESETS.full.features, photos: false }, storage: { adapter: 'sqlite', options: {} }, files: { adapter: 'disk', options: {} },
  catalogs: { lcsc: { enabled: true, options: {} } }, connections: [],
};
const setup = () => ({
  config, presets: PRESETS, features: FEATURES, costs, locked: [], status: { storage: { state: 'ok' }, files: { state: 'ok' }, connections: {} },
  stores: [adapter('sqlite', 'SQLite', 'One file in the data folder. Nothing else to run.', 'local'), adapter('json', 'Plain file', 'One readable JSON file, easy to keep in Git or Syncthing.', 'local'), adapter('postgres', 'Postgres', 'Your own server, or a hosted one such as Supabase or Neon.', 'self-hosted'), adapter('mysql', 'MySQL or MariaDB', 'A server you already run.', 'self-hosted'), adapter('libsql', 'libSQL / Turso', 'SQLite over the network.', 'cloud')],
  files: [adapter('disk', 'This machine', 'A folder next to the inventory.', 'local'), adapter('s3', 'S3 bucket', 'MinIO, Garage, Cloudflare R2, Backblaze B2 and others.', 'cloud'), adapter('webdav', 'Nextcloud or WebDAV', 'A folder in Nextcloud or on a NAS.', 'self-hosted')],
  catalogs: [adapter('lcsc', 'LCSC', 'C-numbers from LCSC and JLCPCB. No account needed.', 'cloud'), adapter('mouser', 'Mouser', 'Needs a free API key.', 'cloud'), adapter('digikey', 'DigiKey', 'Needs a free client id and secret.', 'cloud')],
  connections: [adapter('mqtt', 'Home Assistant', 'Your parts show up as sensors, over MQTT.', 'self-hosted'), adapter('webhook', 'Webhook', 'n8n, Node-RED and anything else with an address.', 'self-hosted'), adapter('ntfy', 'ntfy', 'A notification when something runs low.', 'self-hosted'), adapter('gotify', 'Gotify', 'A notification when something runs low.', 'self-hosted'), adapter('discord', 'Discord', 'Posts in a channel when something runs low.', 'cloud')],
  importers: [],
});

const KNOWN = [
  { provider: 'lcsc', id: 'C25804', lcscId: 'C25804', name: '10 kΩ resistor, 0603', partNumber: '0603WAF1002T5E', manufacturer: 'UNI-ROYAL', description: 'Chip resistor', category: 'resistor', package: '0603', specs: [{ label: 'Resistance', value: '10 kΩ' }, { label: 'Tolerance', value: '1%' }], datasheetUrl: '' },
  { provider: 'library', id: 'NE555P', name: 'NE555 timer', partNumber: 'NE555P', manufacturer: 'Texas Instruments', description: 'Precision timer', category: 'ic', package: 'DIP-8', specs: [{ label: 'Supply', value: '4.5 to 16 V' }], datasheetUrl: '' },
];
const lookup = (q: string) => {
  const results = KNOWN.filter((k) => q.toUpperCase().includes(k.id));
  return { query: q, results, failures: results.length ? [] : [{ provider: 'demo', message: 'The demo only knows C25804 and NE555P.' }] };
};

async function answer(method: string, url: URL, body: any): Promise<unknown> {
  const [, , , root, id, act, more] = url.pathname.split('/'), q = Object.fromEntries(url.searchParams);
  if (root === 'app') return { name: config.name, version: '0.1.0', setupDone: true, authRequired: false, authed: true, features: config.features, publicUrl: 'http://putback.local:8480' };
  if (root === 'summary') return service.summary();
  if (root === 'facets') return service.facets();
  if (root === 'movements') return { movements: await service.movements(q) };
  if (root === 'setup') {
    if (method === 'GET') return setup();
    if (method === 'PUT') { if (body.token || body.connections?.length) notHere('That'); config = { ...config, ...(body.name && { name: body.name }), ...(body.features && { features: { ...body.features, photos: false } }) }; return setup(); }
    return notHere('Moving your data');
  }
  if (root === 'library') return { installed: false, parts: 0, updatedAt: null, sources: [] };
  if (root === 'lookup') {
    if (id === 'add') { const { part, ...own } = body; return service.createPart({ ...part, catalog: { provider: part.provider, id: part.id }, ...own }, who); }
    if (id === 'search') return { results: KNOWN.filter((k) => `${k.name} ${k.partNumber}`.toLowerCase().includes((q.q ?? '').toLowerCase())) };
    return lookup(q.id ?? '');
  }
  if (root === 'parts') {
    if (!id) return method === 'POST' ? service.createPart(body as PartInput, who) : { parts: await service.listParts(q as PartQuery) };
    if (!act) return method === 'PATCH' ? service.updatePart(id, body as PartPatch, who) : method === 'DELETE' ? void await service.deletePart(id) : service.getPart(id);
    if (act === 'use') return service.usePart(id, body, who);
    if (act === 'return') return service.returnPart(id, body, who);
    if (act === 'restock') return service.restock(id, body, who);
    if (act === 'consume') return service.consume(id, body, who);
    if (act === 'count') return service.count(id, body, who);
    if (act === 'model' && more === 'find') return { part: await service.getPart(id), found: false, message: 'The demo does not download models, so this is the typical shape.' };
    return notHere('Adding files');
  }
  if (root === 'map') {
    if (!id) return { units: await service.mapUnits() };
    if (more) return notHere('Adding files');
    if (!act) return service.createMapUnit(body);
    return method === 'PATCH' ? service.updateMapUnit(act, body) : void await service.deleteMapUnit(act);
  }
  if (root === 'shipments') {
    if (id !== 'undo') return service.receive(body.lines, who, body.existing);
    const { orphans: _o, ...r } = await service.undoReceive(body.received, who);
    return r;
  }
  if (root === 'projects') {
    if (!id) return method === 'POST' ? service.createProject(body as ProjectInput) : { projects: await service.listProjects() };
    return method === 'PATCH' ? service.updateProject(id, body) : method === 'DELETE' ? void await service.deleteProject(id, { returnParts: q.returnParts === 'true' }, who) : service.getProject(id);
  }
  return notHere('That');
}

class Live extends EventTarget {
  onopen: (() => void) | null = null; onerror: (() => void) | null = null;
  private off = service.on((e: AppEvent) => this.dispatchEvent(new MessageEvent('change', { data: JSON.stringify(e) })));
  close() { this.off(); }
}

export async function start() {
  await service.restore(sampleSnapshot());
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
    if (!url.pathname.startsWith('/api/v1/')) return real(input, init);
    try {
      const out = await answer(init?.method ?? 'GET', url, typeof init?.body === 'string' ? JSON.parse(init.body) : undefined);
      return out === undefined ? new Response(null, { status: 204 }) : Response.json(out);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      return Response.json({ error: { code: e.code, message: e.message, details: e.details } }, { status: STATUS[e.code] });
    }
  };
  (window as { EventSource: unknown }).EventSource = Live;
}
