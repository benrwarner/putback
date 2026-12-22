import type { BlobDef, BlobStore, Options } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { explainNetwork, need, str } from '../storage/util.js';
import { checkKey, PROBE, typeFor, TYPE_SUFFIX } from './common.js';

class WebdavBlobs implements BlobStore {
  private made = new Set<string>();
  private headers: Record<string, string>;
  /** `base` exists already; `folder` is ours and is created when missing */
  constructor(private base: string, private folder: string[], user: string, password: string) {
    this.headers = user ? { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` } : {};
  }
  private url(parts: string[]) { return [this.base, ...parts.map(encodeURIComponent)].join('/'); }
  private parts(key: string) { return [...this.folder, ...checkKey(key).split('/')]; }

  private async request(method: string, url: string, body?: Uint8Array | string, type?: string): Promise<Response> {
    let r: Response;
    try {
      r = await fetch(url, { method, body: body as BodyInit, headers: { ...this.headers, ...(type && { 'content-type': type }) }, redirect: 'manual', signal: AbortSignal.timeout(method === 'GET' || method === 'PUT' ? 120_000 : 20_000) });
    } catch (e) { throw explainNetwork(e, { name: 'the WebDAV server', at: this.base }) ?? e; }
    if (r.ok || [404, 405, 409].includes(r.status)) return r;
    await r.body?.cancel();
    const say = (m: string) => new AppError('unavailable', m);
    if (r.status === 401) throw say(`${this.base} did not accept the user name and password. For Nextcloud, make an app password under Settings, Security.`);
    if (r.status === 403) throw say(`This user may not write to ${this.base}. Check the address and the user's rights.`);
    if (r.status === 423) throw say('The file is locked on the WebDAV server. Try again in a moment.');
    if (r.status === 507) throw say('The WebDAV server is out of space.');
    if (r.status >= 300 && r.status < 400) throw say(`${this.base} sends us on to ${r.headers.get('location')?.replace(/\?.*$/, '') ?? 'another address'}. Use the final address instead (often https:// instead of http://).`);
    throw say(`${this.base} answered with HTTP ${r.status}. Check that it is a WebDAV address.`);
  }

  private async mkdirs(dirs: string[]) {
    for (let n = 1; n <= dirs.length; n++) {
      const url = this.url(dirs.slice(0, n));
      if (this.made.has(url)) continue;
      const r = await this.request('MKCOL', `${url}/`);
      await r.body?.cancel();
      // 405: it exists already
      if (!r.ok && r.status !== 405) throw new AppError('unavailable', `Could not create the folder "${dirs.slice(0, n).join('/')}" at ${this.base}. Check that the address exists. For Nextcloud it looks like https://cloud.example.com/remote.php/dav/files/your-name.`);
      this.made.add(url);
    }
  }
  private async save(parts: string[], data: Uint8Array | string, type: string) {
    await this.mkdirs(parts.slice(0, -1));
    let r = await this.request('PUT', this.url(parts), data, type);
    if (r.status === 404 || r.status === 409) {
      // Someone removed a folder we made earlier
      await r.body?.cancel();
      this.made.clear();
      await this.mkdirs(parts.slice(0, -1));
      r = await this.request('PUT', this.url(parts), data, type);
    }
    await r.body?.cancel();
    if (!r.ok) throw new AppError('unavailable', `${this.base} does not accept files (HTTP ${r.status}). Check that it is a WebDAV address.`);
  }
  private async read(parts: string[]) {
    const r = await this.request('GET', this.url(parts));
    if (r.ok) return new Uint8Array(await r.arrayBuffer());
    await r.body?.cancel();
    return null;
  }
  private side(parts: string[]) { return [...parts.slice(0, -1), parts.at(-1)! + TYPE_SUFFIX]; }

  async put(key: string, data: Uint8Array, contentType: string) {
    const parts = this.parts(key);
    if (contentType !== typeFor(key)) await this.save(this.side(parts), contentType, 'text/plain');
    await this.save(parts, data, contentType);
    if (contentType === typeFor(key)) await this.remove(this.side(parts));
  }
  async get(key: string) {
    const parts = this.parts(key);
    // Servers answer with a type of their own choosing, so theirs is not used
    const [data, type] = await Promise.all([this.read(parts), this.read(this.side(parts))]);
    return data && { data, contentType: type ? new TextDecoder().decode(type) : typeFor(key) };
  }
  private async remove(parts: string[]) { await (await this.request('DELETE', this.url(parts))).body?.cancel(); }
  async delete(key: string) { const parts = this.parts(key); await this.remove(parts); await this.remove(this.side(parts)); }
  async ping() { await this.put(PROBE, new Uint8Array([111, 107]), 'text/plain'); await this.delete(PROBE); }
}

async function create(o: Options): Promise<BlobStore> {
  const raw = need(o, 'url', 'Address');
  let u: URL;
  try { u = new URL(raw); } catch { throw new AppError('invalid', 'The WebDAV address must start with http:// or https://.'); }
  if (!/^https?:$/.test(u.protocol)) throw new AppError('invalid', 'The WebDAV address must start with http:// or https://.');
  // fetch refuses addresses with a login in them, and they would end up in error messages
  const user = str(o, 'username') || decodeURIComponent(u.username), password = String(o.password ?? '') || decodeURIComponent(u.password);
  const folder = str(o, 'folder', 'Partwall').split('/').filter(Boolean);
  if (folder.some((s) => s === '..' || s === '.')) throw new AppError('invalid', 'The folder name may not contain "..".');
  return new WebdavBlobs(`${u.origin}${u.pathname.replace(/\/+$/, '')}`, folder, user, password);
}

export const webdav: BlobDef = {
  id: 'webdav', label: 'Nextcloud or WebDAV', runs: 'self-hosted',
  description: 'A folder in Nextcloud, ownCloud, a NAS or any WebDAV server.',
  options: [
    { key: 'url', label: 'Address', type: 'url', required: true, placeholder: 'https://cloud.example.com/remote.php/dav/files/your-name', help: 'In Nextcloud: Files, Files settings, WebDAV.' },
    { key: 'folder', label: 'Folder', type: 'text', default: 'Partwall', help: 'Created if it does not exist.' },
    { key: 'username', label: 'User name', type: 'text' },
    { key: 'password', label: 'Password', type: 'secret', help: 'For Nextcloud use an app password (Settings, Security).' },
  ],
  create,
};
