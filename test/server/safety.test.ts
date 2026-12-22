import { mkdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hashToken } from '../../src/server/auth.js';
import { isPrivateIp, validKey } from '../../src/server/files.js';
import { GIF, PNG, STEP, boot, fakes, tempDir } from './helpers.js';

const TOKEN = 'correct-horse-battery';
const bearer = (t = TOKEN) => ({ authorization: `Bearer ${t}` });

describe('access token', () => {
  it('is open without one', async () => {
    const { call } = await boot();
    expect((await call('GET', '/app')).json).toMatchObject({ authRequired: false, authed: true, setupDone: false, name: 'Partwall' });
    expect((await call('GET', '/parts')).status).toBe(200);
  });

  it('protects everything but /app, /login and /healthz', async () => {
    const { call, raw } = await boot({ PARTWALL_TOKEN: TOKEN, PARTWALL_FEATURES: '+metrics,+library,+models3d' });
    for (const p of ['/parts', '/summary', '/setup', '/events', '/export.json', '/files/images/a.png', '/movements', '/lookup?id=C1', '/library', '/nothing']) expect((await call('GET', p)).status, p).toBe(401);
    for (const p of ['/parts', '/sample', '/restore', '/setup/test', '/setup/storage', '/import']) expect((await call('POST', p, {})).status, p).toBe(401);
    expect((await raw('GET', '/healthz')).status).toBe(200);
    expect((await raw('GET', '/metrics')).status).toBe(401);
    expect((await raw('GET', `/metrics?token=${TOKEN}`)).status).toBe(200);
    expect((await raw('GET', '/metrics', null, bearer())).status).toBe(200);
    expect((await raw('POST', '/mcp', {})).status).toBe(401);
    expect((await raw('POST', '/mcp', {}, bearer())).status).toBe(200);
    expect((await call('GET', '/app')).json).toMatchObject({ authRequired: true, authed: false });
    expect((await call('GET', '/parts', undefined, bearer())).status).toBe(200);
    expect((await call('GET', '/parts', undefined, bearer('wrong'))).json.error.code).toBe('unauthorized');
  });

  it('logs in with a cookie that scripts cannot read, and forgets it when the token changes', async () => {
    const dir = tempDir(), a = await boot({ PARTWALL_TOKEN: TOKEN, PARTWALL_DATA_DIR: dir });
    expect((await a.call('POST', '/login', { token: 'nope' })).status).toBe(401);
    const r = await a.call('POST', '/login', { token: TOKEN }), set = r.headers.get('set-cookie')!;
    expect(set).toMatch(/HttpOnly/i); expect(set).toMatch(/SameSite=Strict/i); expect(set).not.toContain(TOKEN); expect(set).not.toMatch(/Secure/i);
    expect((await a.call('POST', '/login', { token: TOKEN }, { 'x-forwarded-proto': 'https' })).headers.get('set-cookie')).toMatch(/Secure/i);
    const cookie = set.split(';')[0]!;
    expect((await a.call('GET', '/parts', undefined, { cookie })).status).toBe(200);
    expect((await a.call('GET', '/parts', undefined, { cookie: `${cookie}x` })).status).toBe(401);
    expect((await (await boot({ PARTWALL_TOKEN: TOKEN, PARTWALL_DATA_DIR: dir })).call('GET', '/parts', undefined, { cookie })).status).toBe(200);
    expect((await (await boot({ PARTWALL_TOKEN: 'another-one', PARTWALL_DATA_DIR: dir })).call('GET', '/parts', undefined, { cookie })).status).toBe(401);
  });

  it('accepts a hash or a file, and slows down guessing', async () => {
    const file = join(tempDir(), 'token'); writeFileSync(file, `${await hashToken(TOKEN)}\n`);
    const { call } = await boot({ PARTWALL_TOKEN_FILE: file });
    expect((await call('GET', '/parts', undefined, bearer())).status).toBe(200);
    for (let i = 0; i < 20; i++) await call('GET', '/parts', undefined, bearer(`guess-${i}`));
    expect((await call('GET', '/parts', undefined, bearer('guess-more'))).json.error.message).toContain('Too many');
    expect((await call('GET', '/parts', undefined, bearer())).status).toBe(200); // the owner is not locked out
  }, 20_000);

  it('can be set in setup: stored hashed, applied at once, and removable', async () => {
    const { call, dir } = await boot();
    expect((await call('PUT', '/setup', { token: 'short' })).status).toBe(400);
    const r = await call('PUT', '/setup', { token: TOKEN });
    expect(r.status).toBe(200); expect(r.json.config.token).toBe('__set__'); expect(r.text).not.toContain('scrypt'); expect(r.text).not.toContain(TOKEN);
    const cookie = r.headers.get('set-cookie')!.split(';')[0]!;
    expect((await call('GET', '/parts')).status).toBe(401);
    expect((await call('GET', '/parts', undefined, { cookie })).status).toBe(200);
    const file = readFileSync(join(dir, 'config.json'), 'utf8');
    expect(file).toContain('scrypt:'); expect(file).not.toContain(TOKEN);
    expect(statSync(join(dir, 'config.json')).mode & 0o777).toBe(0o600);
    expect((await call('PUT', '/setup', { token: '__set__', name: 'Bench' }, { cookie })).json.config.name).toBe('Bench');
    expect((await call('GET', '/parts')).status).toBe(401);
    await call('PUT', '/setup', { token: '' }, { cookie });
    expect((await call('GET', '/parts')).status).toBe(200);
  });
});

describe('requests from other websites', () => {
  it('are refused when they would change something', async () => {
    const { call, raw } = await boot({ PARTWALL_PUBLIC_URL: 'https://parts.example.com' });
    const post = (origin: string, more = {}) => call('POST', '/projects', { name: `P ${Math.random()}` }, { origin, ...more });
    expect((await post('https://evil.example')).status).toBe(403);
    expect((await post('null')).status).toBe(403);
    expect((await post('http://wall.local:9999')).status).toBe(403);
    expect((await call('GET', '/projects')).json.projects).toHaveLength(0);
    expect((await post('http://wall.local:8480')).status).toBe(201);
    expect((await post('https://parts.example.com')).status).toBe(201);
    expect((await post('https://other.example', { 'x-forwarded-host': 'other.example' })).status).toBe(201);
    expect((await raw('POST', '/mcp', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await call('POST', '/login', {}, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await call('GET', '/projects', undefined, { origin: 'https://evil.example' })).headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('uploads', () => {
  it('keeps a photo, serves it safely, and cleans up the one it replaces', async () => {
    const { call, raw, part, f } = await boot();
    const p = await part(), at = `/parts/${p.id}/image`;
    const one = await call('PUT', at, PNG, { 'content-type': 'image/png' });
    expect(one.status).toBe(200);
    const key1 = one.json.imageKey as string; expect(key1).toMatch(/^images\/[0-9a-f-]{36}\.png$/);
    const got = await raw('GET', `/api/v1/files/${key1}`);
    expect(Buffer.from(await got.arrayBuffer()).equals(PNG)).toBe(true);
    expect(got.headers.get('content-type')).toBe('image/png'); expect(got.headers.get('x-content-type-options')).toBe('nosniff');
    expect(got.headers.get('content-security-policy')).toContain("default-src 'none'"); expect(got.headers.get('cache-control')).toContain('immutable');

    const form = new FormData(); form.set('file', new Blob([GIF], { type: 'image/gif' }), 'x.gif');
    const key2 = (await call('PUT', at, form)).json.imageKey as string;
    expect(key2).toMatch(/\.gif$/);
    expect([...f.blobs.get('disk')!.files.keys()]).toEqual([key2]);
    expect((await raw('GET', `/api/v1/files/${key1}`)).status).toBe(404);
    expect((await call('DELETE', at)).json.imageKey).toBeNull();
    expect(f.blobs.get('disk')!.files.size).toBe(0);
    await call('PUT', at, PNG); await call('DELETE', `/parts/${p.id}`);
    expect(f.blobs.get('disk')!.files.size).toBe(0);
  });

  it('refuses svg, mismatched types, oversize files and unknown parts', async () => {
    const { call, part, f } = await boot({ PARTWALL_FEATURES: '+models3d' });
    const p = await part(), at = `/parts/${p.id}/image`;
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await call('PUT', at, svg, { 'content-type': 'image/svg+xml' })).status).toBe(400);
    expect((await call('PUT', at, svg, { 'content-type': 'image/png' })).status).toBe(400);
    expect((await call('PUT', at, PNG, { 'content-type': 'image/jpeg' })).json.error.message).toContain('really image/png');
    expect((await call('PUT', at, PNG, { 'content-type': 'image/svg+xml' })).status).toBe(400);
    const big = Buffer.concat([PNG, Buffer.alloc(8 * 1024 * 1024)]);
    expect((await call('PUT', at, big)).json.error.message).toContain('8 MB');
    const form = new FormData(); form.set('file', new Blob([big]), 'x.png');
    expect((await call('PUT', at, form)).json.error.message).toContain('8 MB');
    expect((await call('PUT', at, Buffer.alloc(0))).status).toBe(400);
    const wrong = new FormData(); wrong.set('photo', 'hello');
    expect((await call('PUT', at, wrong)).json.error.message).toContain('"file"');
    expect((await call('PUT', '/parts/nope/image', PNG)).status).toBe(404);

    const m = `/parts/${p.id}/model`;
    expect((await call('PUT', `${m}?format=step`, STEP)).json.model).toMatchObject({ format: 'step', match: 'uploaded' });
    expect((await call('PUT', `${m}?format=stl`, STEP)).status).toBe(400);
    expect((await call('PUT', `${m}?format=exe`, STEP)).status).toBe(400);
    expect((await call('PUT', m, STEP)).status).toBe(400);
    expect((await call('PUT', `${m}?format=obj`, Buffer.from('<html>\nv 1 2 3'))).status).toBe(400);
    expect((await call('PUT', `${m}?format=step`, Buffer.concat([STEP, Buffer.alloc(40 * 1024 * 1024)]))).json.error.message).toContain('40 MB');
    expect(f.blobs.get('disk')!.files.size).toBe(1);
    expect((await call('DELETE', m)).json.model).toBeNull();
    expect(f.blobs.get('disk')!.files.size).toBe(0);
  });

  it('never leaves the file folder', async () => {
    const f = fakes(), { raw } = await boot({}, f);
    for (const k of ['..%2fconfig.json', 'images%2f..%2f..%2fconfig.json', '%2fetc%2fpasswd', 'images/%2e%2e%2f%2e%2e%2fconfig.json', 'images/a%00.png', 'Images/A.png', '.hidden', 'images%2f%2fa', '..%5cconfig.json']) {
      const r = await raw('GET', `/api/v1/files/${k}`);
      expect([400, 404], k).toContain(r.status); expect(await r.text()).toContain('"error"');
    }
    expect(['images/a.png', 'a/b/c-1_2.step'].every(validKey)).toBe(true);
    expect(['', '/a', 'a/../b', 'a//b', 'A', 'a\\b', 'a b', '..'].some(validKey)).toBe(false);
  });

  it('knows addresses inside the home network', () => {
    expect(['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '::1', '::ffff:7f00:1', '::ffff:10.0.0.1', 'fd00::1', 'fe80::1', '0.0.0.0', '100.100.1.1'].filter((i) => !isPrivateIp(i))).toEqual([]);
    expect(['1.1.1.1', '8.8.8.8', '2606:4700::1111', '172.32.0.1'].filter(isPrivateIp)).toEqual([]);
  });
});

describe('the web page', () => {
  it('serves the app, hashed assets and nothing outside its folder', async () => {
    const dir = tempDir(), web = join(dir, 'web'); mkdirSync(join(web, 'assets'), { recursive: true });
    writeFileSync(join(web, 'index.html'), '<!doctype html><script>let theme=1</script><div id=root>'); writeFileSync(join(web, 'assets', 'app-1a2b.js'), 'ok()'); writeFileSync(join(dir, 'secret.txt'), 'secret');
    const { raw } = await boot({}, fakes(), { webDir: web });
    for (const p of ['/', '/projects/abc', '/part/2.5']) { const r = await raw('GET', p); expect(r.status, p).toBe(200); expect(r.headers.get('cache-control')).toBe('no-cache'); expect(await r.text()).toContain('id=root'); }
    expect((await raw('GET', '/')).headers.get('content-security-policy')).toMatch(/script-src 'self' 'wasm-unsafe-eval' 'sha256-/);
    const js = await raw('GET', '/assets/app-1a2b.js');
    expect(js.headers.get('content-type')).toContain('javascript'); expect(js.headers.get('cache-control')).toContain('immutable');
    expect((await raw('GET', '/assets/gone.js')).status).toBe(404);
    for (const p of ['/..%2fsecret.txt', '/%2e%2e%2fsecret.txt', '/assets/..%2f..%2fsecret.txt']) expect(await (await raw('GET', p)).text(), p).not.toContain('secret');
    expect((await raw('GET', '/api/v1/nope')).status).toBe(404);
  });
  it('says so when it was not built', async () => { const r = await (await boot()).raw('GET', '/'); expect(r.status).toBe(503); expect(await r.text()).toContain('build:web'); });
});
