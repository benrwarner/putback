import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AdapterDef, Logger, OptionField, Options } from '../core/adapters.js';
import { FEATURE_IDS, PRESETS, type FeatureId, type Features, type PresetId } from '../core/features.js';
import { AppError } from '../core/types.js';

export interface ConnectionConfig { id: string; adapter: string; label: string; enabled: boolean; options: Options }
export interface Placement { adapter: string; options: Options }
export interface AppConfig {
  setupDone: boolean; name: string; features: Features;
  storage: Placement; files: Placement;
  catalogs: Record<string, { enabled: boolean; options: Options }>;
  connections: ConnectionConfig[];
  /** Set when the inventory lives in putback cloud. */
  cloud?: { url: string; token: string };
}
/** What is on disk: the config plus the hashed token. Values that come from env are never written here. */
export interface StoredConfig extends AppConfig { tokenHash?: string }

export type Env = Record<string, string | undefined>;
export interface EnvConfig {
  dataDir: string; port: number; host: string; publicUrl: string; token?: string; name?: string;
  preset: PresetId; features: Partial<Features>;
  storage?: { adapter?: string; options: Options }; files?: { adapter?: string; options: Options };
  databaseUrl?: string;
  cloud?: { url: string; token: string };
  catalogs: Record<string, { enabled?: boolean; options: Options }>;
  /** config path -> the variable that fixes it */
  locked: Map<string, string>;
}

const camel = (s: string) => s.toLowerCase().replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const truthy = (s: string) => /^(1|true|yes|on)$/i.test(s.trim());

export function readEnv(env: Env, log: Logger): EnvConfig {
  const fromFile = (name: string, path: string) => {
    try { return readFileSync(path, 'utf8').trim(); } catch (e) { throw new AppError('invalid', `${name} points to ${path}, which could not be read (${(e as NodeJS.ErrnoException).code}).`); }
  };
  const get = (name: string) => {
    if (env[name]) return env[name];
    const path = env[`${name}_FILE`];
    return path ? fromFile(`${name}_FILE`, path) : undefined;
  };
  const locked = new Map<string, string>();
  const lock = (path: string, name: string) => locked.set(path, name);
  /** PUTBACK_STORAGE_ACCESS_KEY_ID -> { accessKeyId } ; a _FILE suffix reads the value from that file */
  const group = (prefix: string, path: string) => {
    const options: Options = {};
    for (const [name, v] of Object.entries(env)) {
      if (!v || !name.startsWith(prefix)) continue;
      let rest = name.slice(prefix.length), value = v;
      if (rest.endsWith('_FILE')) { rest = rest.slice(0, -5); value = fromFile(name, v); }
      if (!rest) continue;
      options[camel(rest)] = value; lock(`${path}.options.${camel(rest)}`, name);
    }
    return options;
  };

  // Kubernetes sets PUTBACK_PORT=tcp://... by itself when a Service is called putback
  const port = Number(get('PUTBACK_PORT')?.replace(/^tcp:.*/, '') || 8480);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new AppError('invalid', 'PUTBACK_PORT must be a number between 1 and 65535.');
  const publicUrl = (get('PUTBACK_PUBLIC_URL') ?? '').replace(/\/+$/, '');
  if (publicUrl) { lock('publicUrl', 'PUTBACK_PUBLIC_URL'); if (!/^https?:\/\/./.test(publicUrl)) throw new AppError('invalid', 'PUTBACK_PUBLIC_URL must start with http:// or https://.'); }
  const token = get('PUTBACK_TOKEN'); if (token) lock('token', 'PUTBACK_TOKEN');
  const name = get('PUTBACK_NAME')?.slice(0, 60); if (name) lock('name', 'PUTBACK_NAME');

  const cloudUrl = get('PUTBACK_CLOUD_URL'), cloudToken = get('PUTBACK_CLOUD_TOKEN');
  if (!cloudUrl !== !cloudToken) throw new AppError('invalid', 'Set PUTBACK_CLOUD_URL and PUTBACK_CLOUD_TOKEN together.');
  if (cloudUrl) lock('cloud', 'PUTBACK_CLOUD_URL');

  const wanted = get('PUTBACK_PRESET') ?? 'balanced';
  if (!Object.hasOwn(PRESETS, wanted)) log.warn(`PUTBACK_PRESET "${wanted}" is not light, balanced or full. Using balanced.`);
  const preset = (Object.hasOwn(PRESETS, wanted) ? wanted : 'balanced') as PresetId;

  const features: Partial<Features> = {};
  for (const raw of (get('PUTBACK_FEATURES') ?? '').split(/[\s,]+/).filter(Boolean)) {
    const id = raw.replace(/^[+-]/, '') as FeatureId;
    if (!FEATURE_IDS.includes(id)) { log.warn(`PUTBACK_FEATURES: "${id}" is not a feature. Known: ${FEATURE_IDS.join(', ')}.`); continue; }
    features[id] = !raw.startsWith('-'); lock(`features.${id}`, 'PUTBACK_FEATURES');
  }

  const place = (v: string, path: string) => {
    const adapter = env[v] || undefined, options = group(`${v}_`, path);
    if (adapter) lock(`${path}.adapter`, v);
    return adapter || Object.keys(options).length ? { ...(adapter && { adapter }), options } : undefined;
  };
  let storage = place('PUTBACK_STORAGE', 'storage');
  const databaseUrl = get('PUTBACK_DATABASE_URL');
  if (databaseUrl && !storage?.adapter) {
    storage = { adapter: adapterForUrl(databaseUrl), options: storage?.options ?? {} };
    lock('storage.adapter', 'PUTBACK_DATABASE_URL'); lock('storage.options.url', 'PUTBACK_DATABASE_URL');
  }

  const catalogs: EnvConfig['catalogs'] = {};
  for (const n of Object.keys(env)) {
    const id = /^PUTBACK_CATALOG_([A-Z0-9]+)_./.exec(n)?.[1];
    if (!id || catalogs[id.toLowerCase()]) continue;
    const { enabled, ...options } = group(`PUTBACK_CATALOG_${id}_`, `catalogs.${id.toLowerCase()}`);
    const path = `catalogs.${id.toLowerCase()}`;
    if (enabled !== undefined) { locked.delete(`${path}.options.enabled`); lock(`${path}.enabled`, `PUTBACK_CATALOG_${id}_ENABLED`); }
    catalogs[id.toLowerCase()] = { ...(enabled !== undefined && { enabled: truthy(String(enabled)) }), options };
  }
  const files = place('PUTBACK_FILES', 'files');
  return { dataDir: resolve(get('PUTBACK_DATA_DIR') ?? './data'), port, host: get('PUTBACK_HOST') ?? '0.0.0.0', publicUrl, ...(token && { token }), ...(name && { name }), preset, features, ...(storage && { storage }), ...(files && { files }), ...(databaseUrl && { databaseUrl }), ...(cloudUrl && { cloud: { url: cloudUrl, token: cloudToken! } }), catalogs, locked };
}

export function adapterForUrl(url: string): string {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase();
  const id = ({ postgres: 'postgres', postgresql: 'postgres', mysql: 'mysql', mariadb: 'mysql', libsql: 'libsql', file: url.endsWith('.json') ? 'json' : 'sqlite' } as Record<string, string>)[scheme ?? ''];
  if (!id) throw new AppError('invalid', 'A database URL must start with postgres:, mysql:, libsql: or file:.');
  return id;
}
/** Puts a database URL into whichever option that adapter keeps its address in. */
export function optionsForUrl(def: AdapterDef<unknown>, url: string): Options {
  const keys = def.options.map((o) => o.key);
  if (/^file:/i.test(url)) {
    const key = ['path', 'file', 'filename', 'url'].find((k) => keys.includes(k));
    if (key) return { [key]: key === 'url' ? url : decodeURIComponent(url.replace(/^file:(\/\/)?/i, '')) };
  }
  const key = ['url', 'connectionString', 'uri', 'databaseUrl'].find((k) => keys.includes(k));
  if (!key) throw new AppError('invalid', `${def.label} cannot be set up from a URL.`);
  return { [key]: url };
}

/* ---------- the file ---------- */
const file = (dir: string) => join(dir, 'config.json');
export const freshConfig = (preset: PresetId): StoredConfig => ({
  setupDone: false, name: 'putback', features: { ...PRESETS[preset].features },
  storage: { adapter: 'sqlite', options: {} }, files: { adapter: 'disk', options: {} },
  catalogs: { lcsc: { enabled: true, options: {} } }, connections: [],
});
export function loadStored(dir: string, preset: PresetId): StoredConfig {
  const base = freshConfig(preset);
  if (!existsSync(file(dir))) return base;
  let raw: Partial<StoredConfig>;
  try { raw = JSON.parse(readFileSync(file(dir), 'utf8')) as Partial<StoredConfig>; if (!raw || typeof raw !== 'object') throw new Error(); } catch {
    // Starting with defaults here would look like every part had vanished.
    throw new AppError('invalid', `${file(dir)} is not readable JSON. Fix it, or move it away to set putback up again. Your parts are stored separately and are not affected.`);
  }
  return { ...base, ...raw, features: { ...base.features, ...raw.features } };
}
export function saveStored(dir: string, c: StoredConfig) {
  mkdirSync(dir, { recursive: true });
  const tmp = `${file(dir)}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(c, null, 2)}\n`, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file(dir));
}

export function overlay(c: StoredConfig, e: EnvConfig): AppConfig {
  const place = (s: Placement, v?: { adapter?: string; options: Options }): Placement =>
    !v ? s : v.adapter && v.adapter !== s.adapter ? { adapter: v.adapter, options: v.options } : { adapter: s.adapter, options: { ...s.options, ...v.options } };
  const catalogs = { ...c.catalogs };
  // A key given in the environment means it is wanted, unless it was switched off in settings
  for (const [id, v] of Object.entries(e.catalogs)) catalogs[id] = { enabled: v.enabled ?? catalogs[id]?.enabled ?? true, options: { ...catalogs[id]?.options, ...v.options } };
  return { setupDone: c.setupDone, name: e.name ?? c.name, features: { ...c.features, ...e.features }, storage: place(c.storage, e.storage), files: place(c.files, e.files), catalogs, connections: c.connections, ...((e.cloud ?? c.cloud) && { cloud: e.cloud ?? c.cloud }) };
}

/* ---------- options and secrets ---------- */
export const SET = '__set__';
const hidesPassword = (v: unknown) => typeof v === 'string' && /:\/\/[^/@\s]*:[^/@\s]+@|[?&](authToken|token|password|key)=/i.test(v);
const isSecret = (f: OptionField | undefined, v: unknown) => !f || f.type === 'secret' || hidesPassword(v);

/** Without a def (feature off, plugin gone) we cannot tell what is secret, so everything is masked. */
export function maskOptions(def: AdapterDef<unknown> | undefined, o: Options): Options {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v !== undefined && v !== '' && isSecret(def?.options.find((f) => f.key === k), v) ? SET : v]));
}
const WHERE = /^(url|host|port|endpoint|server|address)$/i;
/** "__set__" keeps a stored secret, but only for the address it was entered for: otherwise it could be sent anywhere. */
export function unmaskOptions(next: Options, stored: Options | undefined, def?: AdapterDef<unknown>): Options {
  const out: Options = {};
  const text = (o: Options | undefined, k: string) => { const v = o?.[k]; const s = String(v === undefined || v === '' ? def?.options.find((f) => f.key === k)?.default ?? '' : v); try { const u = new URL(s); return u.host ? `${u.protocol}//${u.host}` : s; } catch { return s; } };
  if (stored && Object.values(next).includes(SET)) {
    const keys = new Set([...Object.keys(next), ...Object.keys(stored)]);
    for (const k of keys) if (WHERE.test(k) && next[k] !== SET && text(next, k) !== text(stored, k)) throw new AppError('invalid', 'The address is different now, so enter the password or token again.', { field: k });
  }
  for (const [k, v] of Object.entries(next)) { const x = v === SET ? stored?.[k] : v; if (x !== undefined) out[k] = x; }
  return out;
}
/** Checks and fills in options against the adapter's own description. Unknown keys are dropped. */
export function resolveOptions(def: AdapterDef<unknown>, given: Options): Options {
  const byName = new Map(Object.entries(given).map(([k, v]) => [squash(k), v]));
  const out: Options = {};
  for (const f of def.options) {
    let v = given[f.key] ?? byName.get(squash(f.key));
    if (typeof v === 'string') v = v.trim();
    if (v === undefined || v === '') v = f.default;
    if (v === undefined || v === '') { if (f.required) throw new AppError('invalid', `${def.label} needs "${f.label}".`, { field: f.key }); continue; }
    if (f.type === 'number') { const n = Number(v); if (!Number.isFinite(n)) throw new AppError('invalid', `${def.label}: "${f.label}" must be a number.`, { field: f.key }); v = n; }
    else if (f.type === 'boolean') v = typeof v === 'boolean' ? v : truthy(String(v));
    else {
      v = String(v);
      if (f.type === 'select' && f.choices && !f.choices.some((c) => c.value === v)) throw new AppError('invalid', `${def.label}: "${f.label}" must be one of ${f.choices.map((c) => c.value).join(', ')}.`, { field: f.key });
    }
    out[f.key] = v;
  }
  return out;
}
/** Adapter errors can quote what they were given; never pass a secret on. */
export function redact(text: string, def: AdapterDef<unknown> | undefined, o: Options): string {
  let t = text.replace(/(:\/\/[^/@\s:]*):[^/@\s]+@/g, '$1:***@');
  for (const [k, v] of Object.entries(o)) if (typeof v === 'string' && v.length > 3 && isSecret(def?.options.find((f) => f.key === k), v)) t = t.split(v).join('***');
  return t;
}
