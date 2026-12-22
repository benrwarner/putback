import type { ImportRow, ImporterDef, OptionField } from '../core/adapters.js';
import { AppError, type Spec } from '../core/types.js';
import { compact } from './csv.js';
import { guessCategory, shelfAndBucket } from './guess.js';
import { ask, HttpError } from './http.js';
import { httpUrl, settle, under } from './settings.js';

/*
 * Written against the OpenAPI files in github.com/sysadminsmedia/homebox, docs/public/api/openapi-3.0.json:
 *   v0.26 and newer: GET /api/v1/entities, /entities/{id}, /entities/tree?withItems=true (items and places are both "entities";
 *                    the list leaves places out by default), and API keys.
 *   v0.25 and older: GET /api/v1/items, /items/{id}, /locations/tree?withItems=true; sign-in only.
 * Lists are { items, total, page, pageSize } with page counted from 1. The list has no manufacturer, model or fields, so each item is read too.
 */
interface Item {
  id: string; name: string; assetId?: string; description?: string; quantity?: number; manufacturer?: string; modelNumber?: string; serialNumber?: string; notes?: string;
  tags?: { name: string }[]; location?: { id: string; name: string } | null; parent?: { id: string; name: string; entityType?: { isLocation?: boolean } | null } | null;
  fields?: { type?: string; name?: string; textValue?: string; numberValue?: number; booleanValue?: boolean }[];
}
interface TreeNode { id: string; name: string; type: string; children?: TreeNode[] | null }

const PAGE = 100;
const AT_ONCE = 4;

const options: OptionField[] = [
  { key: 'url', label: 'Homebox address', type: 'url', required: true, placeholder: 'http://homebox.local:7745' },
  { key: 'token', label: 'API key', type: 'secret', help: 'Homebox 0.26 and newer: create one in your profile. For older versions sign in with your email and password instead.' },
  { key: 'username', label: 'Email', type: 'text' },
  { key: 'password', label: 'Password', type: 'secret' },
];

export const homeboxImporter: ImporterDef = {
  id: 'homebox', label: 'Homebox', runs: 'self-hosted', options,
  description: 'Items and their locations. Nothing in Homebox changes.',
  async create(o) {
    const s = settle('Homebox', options, o);
    const typed = httpUrl('Homebox', s.text('url'));
    typed.pathname = typed.pathname.replace(/\/api(\/v1)?\/?$/, '/');
    if (!s.text('token') && !(s.text('username') && s.text('password'))) throw new AppError('invalid', 'Homebox needs an API key, or an email and password.');
    const at = (path: string, query: Record<string, string> = {}) => { const u = under(typed, `api/v1/${path}`); u.search = String(new URLSearchParams(query)); return u; };

    const preview = async (): Promise<ImportRow[]> => {
      let auth = `Bearer ${s.text('token').replace(/^Bearer\s+/i, '')}`;
      const signedIn = !s.text('token');
      if (signedIn) {
        const r = await ask('Homebox', at('users/login'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: s.text('username'), password: s.text('password'), stayLoggedIn: false }) })
          .catch((e) => { throw e instanceof HttpError && e.status && e.status >= 400 && e.status !== 404 ? new HttpError('Homebox refused the login. Check the email and password.', e.status) : e; });
        const token = json<{ token?: string }>(r)?.token;
        if (!token) throw new HttpError('Homebox did not answer like Homebox. Check the address.');
        auth = `Bearer ${token.replace(/^Bearer\s+/i, '')}`;
      }
      const get = async <T>(path: string, query?: Record<string, string>) => {
        const r = await ask('Homebox', at(path, query), { headers: { authorization: auth, accept: 'application/json' }, maxBytes: 32 * 1024 * 1024 });
        return json<T>(r);
      };
      try {
        const kind = await whichApi(get);
        const items = await listAll(kind, get);
        const places = placesById(await get<TreeNode[]>(kind === 'entities' ? 'entities/tree' : 'locations/tree', { withItems: 'true' }) ?? []);
        return await each(items, async (i) => {
          // Gone since the list was read: use what the list said.
          const full = await get<Item>(`${kind}/${encodeURIComponent(i.id)}`).catch((e) => { if (e instanceof HttpError && e.status === 404) return null; throw e; });
          return toRow({ ...i, ...full }, places);
        });
      } finally {
        if (signedIn) await ask('Homebox', at('users/logout'), { method: 'POST', headers: { authorization: auth } }).catch(() => {});
      }
    };
    return { preview };
  },
};

type Get = <T>(path: string, query?: Record<string, string>) => Promise<T | null>;

/** Older versions answer an unknown path with 404 or with their web page. */
async function whichApi(get: Get): Promise<'entities' | 'items'> {
  for (const kind of ['entities', 'items'] as const) {
    const first = await get<{ items?: unknown[] }>(kind, { page: '1', pageSize: '1' }).catch((e) => { if (e instanceof HttpError && e.status === 404) return null; throw e; });
    if (Array.isArray(first?.items)) return kind;
  }
  throw new HttpError('That address did not answer like Homebox. Check it, and leave out anything after the port.');
}

async function listAll(kind: string, get: Get): Promise<Item[]> {
  const byId = new Map<string, Item>();
  for (let page = 1; ; page++) {
    const r = await get<{ items: Item[]; total: number }>(kind, { page: String(page), pageSize: String(PAGE) });
    for (const i of r?.items ?? []) byId.set(i.id, i);
    if (!r?.items?.length || page * PAGE >= r.total) return [...byId.values()];
  }
}

/** Full path of names for every place, and for every item the place it is in. */
function placesById(tree: TreeNode[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const walk = (nodes: TreeNode[], above: string[]) => {
    for (const n of nodes) {
      const here = n.type === 'item' ? above : [...above, n.name];
      out.set(n.id, here);
      walk(n.children ?? [], here);
    }
  };
  walk(tree, []);
  return out;
}

function toRow(i: Item, places: Map<string, string[]>): ImportRow {
  // An item inside another item has no place of its own; the tree then knows where its parent is.
  const spot = i.location ?? (i.parent?.entityType?.isLocation ? i.parent : null);
  const path = (spot && places.get(spot.id)) ?? places.get(i.id) ?? (spot ? [spot.name] : []);
  const quantity = i.quantity ?? 0;
  const specs: Spec[] = (i.fields ?? []).map((f) => ({ label: f.name ?? '', value: f.type === 'boolean' ? (f.booleanValue ? 'Yes' : 'No') : f.type === 'number' ? String(f.numberValue ?? '') : f.textValue ?? '' })).filter((f) => f.label && f.value);
  if (i.serialNumber) specs.unshift({ label: 'Serial number', value: i.serialNumber });
  if (i.assetId && /[1-9]/.test(i.assetId)) specs.unshift({ label: 'Asset ID', value: i.assetId });
  const tags = (i.tags ?? []).map((t) => t.name);
  return compact({
    name: i.name, category: guessCategory(...tags, i.name, i.description), partNumber: i.modelNumber, manufacturer: i.manufacturer, description: i.description,
    notes: [i.notes, !Number.isInteger(quantity) && `Homebox had ${quantity} of these.`].filter(Boolean).join('\n'),
    quantity: Math.max(0, Math.floor(quantity)), specs: specs.slice(0, 8), ...shelfAndBucket(path), externalId: i.id,
  } as ImportRow);
}

function json<T>(r: { text: string }): T | null { try { return JSON.parse(r.text) as T; } catch { return null; } }

async function each<A, B>(list: A[], fn: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, async () => { while (next < list.length) { const n = next++; out[n] = await fn(list[n]!); } }));
  return out;
}
