import { createHash, createHmac } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BlobStore, Options } from '../../src/core/adapters.js';
import { BLOBS, copyBlobs } from '../../src/blobs/index.js';
import { log, tempDir } from './kinds.js';

let dir: string;
const open = (id: string, o: Options): Promise<BlobStore> => BLOBS.find((b) => b.id === id)!.create(o, { dataDir: dir, log });
const bytes = (n: number, seed = 7) => Uint8Array.from({ length: n }, (_, i) => (i * seed + (i >> 8)) & 255);

interface Req { method: string; path: string; headers: IncomingHttpHeaders; body: Buffer }
interface Res { status: number; headers?: Record<string, string>; body?: string | Buffer }
async function serve(handle: (r: Req) => Res) {
  const seen: Req[] = [];
  const server: Server = createServer((q, a) => {
    const chunks: Buffer[] = [];
    q.on('data', (c: Buffer) => chunks.push(c)).on('end', () => {
      const r = { method: q.method!, path: q.url!, headers: q.headers, body: Buffer.concat(chunks) };
      seen.push(r);
      const out = handle(r);
      a.writeHead(out.status, out.headers).end(out.body);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { seen, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, stop: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

/* ---- an S3 server that checks signatures the way the real ones do ---- */
const KEY = 'test-access', SECRET = 'test-secret/+x';
function signed(r: Req, host: string): boolean {
  const m = /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d+)\/([^/]+)\/s3\/aws4_request, ?SignedHeaders=([^,]+), ?Signature=([0-9a-f]+)$/.exec(r.headers.authorization ?? '');
  if (!m || m[1] !== KEY || r.headers.host !== host) return false;
  const [, , day, region, names, signature] = m as unknown as string[];
  const [path, query = ''] = r.path.split('?');
  const hash = String(r.headers['x-amz-content-sha256']);
  if (hash !== 'UNSIGNED-PAYLOAD' && hash !== createHash('sha256').update(r.body).digest('hex')) return false;
  const canonical = [r.method, path, query.split('&').sort().map((p) => (p && !p.includes('=') ? `${p}=` : p)).join('&'), ...names!.split(';').map((h) => `${h}:${String(r.headers[h]).trim()}`), '', names, hash].join('\n');
  const mac = (k: string | Buffer, s: string) => createHmac('sha256', k).update(s).digest();
  const key = mac(mac(mac(mac(`AWS4${SECRET}`, day!), region!), 's3'), 'aws4_request');
  return mac(key, ['AWS4-HMAC-SHA256', r.headers['x-amz-date'], `${day}/${region}/s3/aws4_request`, createHash('sha256').update(canonical).digest('hex')].join('\n')).toString('hex') === signature;
}
function fakeS3() {
  const files = new Map<string, { body: Buffer; type: string }>();
  let host = '';
  const err = (status: number, code: string): Res => ({ status, headers: { 'content-type': 'application/xml' }, body: `<?xml version="1.0"?><Error><Code>${code}</Code><Message>${code}</Message></Error>` });
  const handle = (r: Req): Res => {
    const m = /Credential=([^/]+)/.exec(r.headers.authorization ?? '');
    if (m?.[1] !== KEY) return err(403, 'InvalidAccessKeyId');
    if (!signed(r, host)) return err(403, 'SignatureDoesNotMatch');
    const [, bucket, ...rest] = r.path.split('?')[0]!.split('/');
    if (bucket !== 'parts') return err(404, 'NoSuchBucket');
    const key = decodeURIComponent(rest.join('/'));
    if (r.method === 'PUT') { files.set(key, { body: r.body, type: String(r.headers['content-type']) }); return { status: 200, headers: { etag: '"x"' } }; }
    if (r.method === 'DELETE') { files.delete(key); return { status: 204 }; }
    const f = files.get(key);
    return f ? { status: 200, headers: { 'content-type': f.type }, body: f.body } : err(404, 'NoSuchKey');
  };
  return { files, handle, setHost: (h: string) => { host = h; } };
}

/* ---- a WebDAV server with Nextcloud's habits: strict about folders, picks its own content types ---- */
function fakeDav() {
  const base = '/remote.php/dav/files/ben%40home';
  const files = new Map<string, Buffer>();
  const dirs = new Set([base]);
  const handle = (r: Req): Res => {
    if (r.headers.authorization !== `Basic ${Buffer.from('ben@home:app pass:é').toString('base64')}`) return { status: 401 };
    const path = r.path.replace(/\/$/, ''), up = path.slice(0, path.lastIndexOf('/'));
    if (!path.startsWith(base)) return { status: 404 };
    if (r.method === 'MKCOL') { if (dirs.has(path)) return { status: 405 }; if (!dirs.has(up)) return { status: 409 }; dirs.add(path); return { status: 201 }; }
    if (r.method === 'PUT') { if (!dirs.has(up)) return { status: 409 }; const had = files.has(path); files.set(path, r.body); return { status: had ? 204 : 201 }; }
    if (r.method === 'DELETE') return { status: files.delete(path) ? 204 : 404 };
    const f = files.get(path);
    return f ? { status: 200, headers: { 'content-type': 'application/octet-stream' }, body: f } : { status: 404, body: 'gone' };
  };
  return { base, files, dirs, handle };
}

const s3 = fakeS3(), dav = fakeDav();
let s3Server: Awaited<ReturnType<typeof serve>>, davServer: typeof s3Server;
beforeAll(async () => {
  s3Server = await serve(s3.handle); s3.setHost(s3Server.url.slice(7));
  davServer = await serve(dav.handle);
});
afterAll(async () => { await s3Server.stop(); await davServer.stop(); });
beforeEach(() => { dir = tempDir(); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const s3Options = (): Options => ({ endpoint: s3Server.url, bucket: 'parts', accessKeyId: KEY, secretAccessKey: SECRET, prefix: '/my parts/' });
const davOptions = (): Options => ({ url: `${davServer.url}${dav.base}/`, folder: 'Partwall/My files', username: 'ben@home', password: 'app pass:é' });

/* Real servers, when there are any: JSON options such as {"endpoint":"http://127.0.0.1:9000","bucket":"test",...} */
const real = (['s3', 'webdav'] as const).flatMap((id) => { const v = process.env[`PARTWALL_TEST_${id.toUpperCase()}`]; return v ? [[`${id} (real server)`, id, () => JSON.parse(v) as Options] as const] : []; });
const all = [['disk', 'disk', (): Options => ({})], ['s3', 's3', s3Options], ['webdav', 'webdav', davOptions], ...real] as const;

it('offers every adapter in the contract', () => { expect(BLOBS.map((b) => b.id)).toEqual(['disk', 's3', 'webdav']); });

describe.each(all)('%s', (_name, id, options) => {
  it('stores, reads back, replaces and deletes with the right type', async () => {
    const b = await open(id, options());
    await b.ping();
    const big = bytes(3_000_000);
    await b.put('images/ab/photo.jpg', bytes(300), 'image/jpeg');
    await b.put('models/x.step', big, 'application/x-made-up');
    expect(await b.get('images/ab/photo.jpg')).toEqual({ data: bytes(300), contentType: 'image/jpeg' });
    const got = await b.get('models/x.step');
    expect(got!.contentType).toBe('application/x-made-up');
    expect(got!.data).toBeInstanceOf(Uint8Array);
    expect(Buffer.compare(got!.data, big)).toBe(0);
    await b.put('models/x.step', bytes(5), 'model/step');
    expect(await b.get('models/x.step')).toEqual({ data: bytes(5), contentType: 'model/step' });
    await b.put('empty.png', new Uint8Array(), 'image/png');
    expect((await b.get('empty.png'))!.data.length).toBe(0);
    expect(await b.get('images/none.jpg')).toBeNull();
    for (const k of ['images/ab/photo.jpg', 'models/x.step', 'empty.png', 'never.png']) await b.delete(k);
    expect(await b.get('images/ab/photo.jpg')).toBeNull();
    await b.close?.();
  });
  it.each(['../secret', 'a/../../secret', '/etc/passwd', '', 'a//b', 'a/./b', 'a/', 'A.png', 'a\\b', 'a\0b', 'a~type', '%2e%2e/x', '.hidden', `a${'b'.repeat(300)}`])('refuses the key %j', async (key) => {
    const b = await open(id, options());
    await expect(b.put(key, bytes(1), 'image/png')).rejects.toMatchObject({ code: 'invalid' });
    await expect(b.get(key)).rejects.toMatchObject({ code: 'invalid' });
    await expect(b.delete(key)).rejects.toMatchObject({ code: 'invalid' });
  });
});

it('copies between places and reports what was missing', async () => {
  const [a, b, c] = [await open('disk', {}), await open('s3', s3Options()), await open('webdav', davOptions())];
  await a.put('images/1.png', bytes(10), 'image/png');
  await a.put('models/1.bin', bytes(20), 'model/stl');
  const keys = ['images/1.png', 'models/1.bin', 'images/lost.png', 'images/1.png'];
  expect(await copyBlobs(a, b, keys)).toEqual({ copied: 2, missing: ['images/lost.png'] });
  expect(await copyBlobs(b, c, keys)).toEqual({ copied: 2, missing: ['images/lost.png'] });
  expect(await c.get('models/1.bin')).toEqual({ data: bytes(20), contentType: 'model/stl' });
});

describe('disk details', () => {
  it('leaves no temporary files behind and stays in its folder', async () => {
    const b = await open('disk', { path: 'photos' });
    await b.ping();
    await b.put('a/b.png', bytes(3), 'image/png');
    expect(readdirSync(join(dir, 'photos'), { recursive: true }).sort()).toEqual(['a', 'a/b.png']);
    expect(new Uint8Array(readFileSync(join(dir, 'photos/a/b.png')))).toEqual(bytes(3));
    expect(existsSync(join(dir, 'a'))).toBe(false);
  });
  it('says so when the folder cannot be used', async () => {
    writeFileSync(join(dir, 'taken'), 'x');
    await expect((await open('disk', { path: 'taken' })).ping()).rejects.toThrow(/is a file, not a folder/);
  });
});

describe('what the S3 server sees', () => {
  it('gets the key under the prefix, path style, with the type', async () => {
    s3Server.seen.length = 0;
    await (await open('s3', s3Options())).put('images/1.webp', bytes(9), 'image/webp');
    expect(s3Server.seen.map((r) => [r.method, r.path.split('?')[0], r.headers['content-type'], r.headers['content-length']])).toEqual([['PUT', '/parts/my%20parts/images/1.webp', 'image/webp', '9']]);
    expect(s3.files.get('my parts/images/1.webp')?.body).toEqual(Buffer.from(bytes(9)));
  });
  it.each([
    [{ bucket: 'nope' }, /no bucket called "nope"/], [{ accessKeyId: 'bad' }, /does not know that access key/], [{ secretAccessKey: 'bad' }, /did not accept the secret key/],
    [{ endpoint: 'http://127.0.0.1:8501' }, /Could not reach http:\/\/127\.0\.0\.1:8501: connection refused/], [{ endpoint: 'minio:9000' }, /must start with http/], [{ secretAccessKey: '' }, /both the access key/], [{ bucket: ' ' }, /Fill in "Bucket"/],
  ])('explains %j', async (o, message) => { await expect((async () => (await open('s3', { ...s3Options(), ...o })).ping())()).rejects.toThrow(message); });
});

describe('what the WebDAV server sees', () => {
  it('gets its folders created, and again after someone removes them', async () => {
    dav.dirs.clear(); dav.dirs.add(dav.base);
    const b = await open('webdav', davOptions());
    await b.put('images/1.png', bytes(4), 'image/png');
    expect([...dav.dirs]).toEqual([dav.base, `${dav.base}/Partwall`, `${dav.base}/Partwall/My%20files`, `${dav.base}/Partwall/My%20files/images`]);
    expect(davServer.seen.findLast((r) => r.method === 'PUT')).toMatchObject({ path: `${dav.base}/Partwall/My%20files/images/1.png`, headers: { 'content-type': 'image/png' } });
    dav.dirs.clear(); dav.dirs.add(dav.base);
    await b.put('images/2.png', bytes(4), 'image/png');
    expect((await b.get('images/2.png'))?.data).toEqual(bytes(4));
  });
  it('explains a wrong password, address and redirect', async () => {
    const say = async (o: Options) => (await open('webdav', { ...davOptions(), ...o })).ping();
    await expect(say({ password: 'x' })).rejects.toThrow(/app password/);
    await expect(say({ url: `${davServer.url}/nowhere/deep` })).rejects.toThrow(/Could not create the folder/);
    await expect(say({ url: 'http://127.0.0.1:8501/dav' })).rejects.toThrow(/connection refused/);
    await expect(say({ url: 'cloud.example.com' })).rejects.toThrow(/must start with http/);
    const moved = await serve(() => ({ status: 301, headers: { location: 'https://cloud.example.com/dav?x=1' } }));
    await expect(say({ url: moved.url })).rejects.toThrow(/sends us on to https:\/\/cloud\.example\.com\/dav\. Use the final address/);
    await moved.stop();
  });
  it('accepts a login written into the address, and keeps it out of messages', async () => {
    const u = new URL(davServer.url); u.username = 'someone'; u.password = 'hunter2';
    const e = await (await open('webdav', { url: u.href })).ping().catch((x) => x as Error);
    expect(e?.message).toMatch(/did not accept/);
    expect(e?.message).not.toMatch(/hunter2/);
  });
});
