/**
 * Measures what each feature really costs on this machine and writes src/core/costs.json.
 *   npm run build && npx tsx scripts/measure-costs.ts
 * Each configuration is a fresh server that is used the way a person would, then left to settle.
 */
import { spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, arch } from 'node:os';
import { join } from 'node:path';
import { FEATURE_IDS, PRESETS, type CostReport, type FeatureCost, type FeatureId } from '../src/core/features.js';

const PORT = 8590, RUNS = Number(process.env.RUNS ?? 3), SETTLE = Number(process.env.SETTLE ?? 4000);
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const median = (n: number[]) => n.sort((a, b) => a - b)[Math.floor(n.length / 2)]!;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function exercise(on: FeatureId[]) {
  const j = async (path: string, init?: RequestInit) => { const r = await fetch(base + path, init); return r.headers.get('content-type')?.includes('json') ? r.json() : r.arrayBuffer(); };
  const post = (path: string, body: unknown) => j(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await post('/api/v1/sample', {});
  const { parts } = (await j('/api/v1/parts')) as { parts: { id: string; available: number }[] };
  for (let i = 0; i < 40; i++) {
    await j('/api/v1/summary'); await j('/api/v1/parts?q=m3');
    const p = parts[i % parts.length]!;
    if (p.available > 0) { await post(`/api/v1/parts/${p.id}/use`, { quantity: 1, projectId: null }); await post(`/api/v1/parts/${p.id}/return`, { quantity: 1, projectId: null }); }
  }
  const id = parts[0]!.id;
  if (on.includes('photos')) for (let i = 0; i < 5; i++) await j(`/api/v1/parts/${id}/image`, { method: 'PUT', headers: { 'content-type': 'image/png' }, body: PNG });
  if (on.includes('mcp')) for (let i = 0; i < 20; i++) await j('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'measure', version: '1' } } }) });
  if (on.includes('lookup')) await j('/api/v1/lookup?id=C25804');
  if (on.includes('library')) await j('/api/v1/library');
  if (on.includes('models3d')) await j(`/api/v1/parts/${id}/model?format=step`, { method: 'PUT', body: readFileSync('test/fixtures/models/SOIC-8_3.9x4.9mm_P1.27mm.step') });
  // Nothing listens on these ports: what is measured is the loaded client and its retry timer
  if (on.includes('connections')) await j('/api/v1/setup', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ connections: [{ id: 'a', adapter: 'mqtt', label: 'mqtt', enabled: true, options: { url: 'mqtt://127.0.0.1:1' } }, { id: 'b', adapter: 'webhook', label: 'hook', enabled: true, options: { url: 'http://127.0.0.1:9/x' } }] }) });
  if (on.includes('metrics')) for (let i = 0; i < 10; i++) await j('/metrics');
  if (on.includes('live')) { const a = [1, 2, 3].map(() => new AbortController()); for (const c of a) void fetch(`${base}/api/v1/events`, { signal: c.signal }).catch(() => {}); await sleep(500); await post(`/api/v1/parts/${id}/restock`, { quantity: 1 }); }
}

async function rss(on: FeatureId[]): Promise<number> {
  const dir = mkdtempSync(join(tmpdir(), 'pw-cost-'));
  const features = FEATURE_IDS.map((f) => (on.includes(f) ? `+${f}` : `-${f}`)).join(',');
  const p = spawn('node', ['--max-semi-space-size=1', 'dist/server/cli.js', 'serve'], { env: { ...process.env, PARTWALL_DATA_DIR: dir, PARTWALL_PORT: String(PORT), PARTWALL_HOST: '127.0.0.1', PARTWALL_FEATURES: features }, stdio: 'ignore' });
  try {
    for (let i = 0; ; i++) { try { if ((await fetch(`${base}/healthz`)).ok) break; } catch { /* starting */ } if (i > 100) throw new Error('server did not start'); await sleep(100); }
    await exercise(on);
    await sleep(SETTLE);
    return Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${p.pid}/status`, 'utf8'))![1]) / 1024;
  } finally { p.kill('SIGTERM'); await new Promise((r) => p.once('exit', r)); rmSync(dir, { recursive: true, force: true }); }
}
const many = async (on: FeatureId[]) => { const n: number[] = []; for (let i = 0; i < RUNS; i++) n.push(await rss(on)); return median(n); };

const baseMb = await many([]);
console.log('base', baseMb.toFixed(1));
const extra = {} as Record<FeatureId, number>;
for (const f of FEATURE_IDS) { extra[f] = f === 'motion' ? 0 : Math.max(0, (await many([f])) - baseMb); console.log(f, '+' + extra[f].toFixed(1)); }
const presets: Record<string, number> = {};
for (const [k, v] of Object.entries(PRESETS)) { presets[k] = Math.round(await many(FEATURE_IDS.filter((f) => v.features[f]))); console.log('preset', k, presets[k]); }

const assets = 'dist/web/assets';
const sizes = readdirSync(assets).map((f) => ({ f, raw: statSync(join(assets, f)).size, gz: gzipSync(readFileSync(join(assets, f))).length }));
console.table(sizes);
const kb = (name: RegExp) => Math.round(sizes.filter((x) => name.test(x.f) && !x.f.endsWith('.gz')).reduce((n, x) => n + x.gz, 0) / 1024);
const mb = (n: number) => Math.round(n * 10) / 10;
const viewer = kb(/^(viewer|three|load|ModelView|typical)/) , wrl = kb(/^VRMLLoader/), stepMb = mb(kb(/^(occt|step)/) / 1024);
const about: Record<FeatureId, Omit<FeatureCost, 'serverMemoryMb'>> = {
  mcp: { level: 'low', summary: 'Loads the first time an agent connects.' },
  live: { level: 'none', summary: 'One open connection for each screen showing the wall.' },
  photos: { level: 'low', summary: 'Your browser shrinks each photo before sending it.' },
  lookup: { level: 'low', summary: 'Works only while you look something up.', networkNote: 'Needs internet.' },
  library: { level: 'low', summary: 'Kept on disk, read only when you look something up.', networkNote: 'The JLCPCB list is a download of about 3 MB.' },
  models3d: { level: 'high', summary: 'The server only stores files, about 15 KB to 1.5 MB a part.', networkNote: 'Needs internet to find them.', browserNote: `The device you view on does the drawing. It downloads ${viewer + wrl} KB once, and ${stepMb} MB more for STEP files.` },
  connections: { level: 'low', summary: 'Loads with the first app you connect. Home Assistant is the biggest.' },
  metrics: { level: 'none', summary: 'Works only when Grafana or Prometheus asks.' },
  motion: { level: 'low', summary: 'Nothing on the server.', browserNote: 'A short animation when stock changes.' },
};
const report: CostReport & { presets: Record<string, number> } = {
  measuredOn: `Node ${process.versions.node} on Linux ${arch()}`, baseMemoryMb: Math.round(baseMb), presets,
  features: Object.fromEntries(FEATURE_IDS.map((f) => [f, { ...about[f], serverMemoryMb: Math.round(extra[f]) }])) as Record<FeatureId, FeatureCost>,
};
writeFileSync('src/core/costs.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
