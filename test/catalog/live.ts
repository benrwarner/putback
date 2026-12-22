/**
 * Runs the real services, by hand: npx tsx test/catalog/live.ts C25804 [more ids]
 * Mouser and DigiKey join in when MOUSER_API_KEY, or DIGIKEY_CLIENT_ID and DIGIKEY_CLIENT_SECRET, are set.
 * Add --library to download the offline library into a temporary folder and look there too. Behind a proxy, set NODE_USE_ENV_PROXY=1.
 * --package=SOIC-8 --category=ic tries only the 3D model of a package.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CATALOGS, Lookup } from '../../src/catalog/index.js';
import type { Category } from '../../src/core/types.js';
import { findModel, MODEL_PROVIDERS } from '../../src/models/index.js';

const args = process.argv.slice(2), ids = args.filter((a) => !a.startsWith('--')), flag = (n: string) => args.find((a) => a.startsWith(`--${n}=`))?.split('=')[1];
const dataDir = await mkdtemp(join(tmpdir(), 'partwall-live-')), ctx = { dataDir, log: console };
const env = process.env, options: Record<string, Record<string, string>> = { lcsc: {} };
if (env['MOUSER_API_KEY']) options['mouser'] = { apiKey: env['MOUSER_API_KEY'] };
if (env['DIGIKEY_CLIENT_ID'] && env['DIGIKEY_CLIENT_SECRET']) options['digikey'] = { clientId: env['DIGIKEY_CLIENT_ID'], clientSecret: env['DIGIKEY_CLIENT_SECRET'] };

try {
  if (args.includes('--library')) {
    const { installLibrary, LIBRARY_SOURCES } = await import('../../src/catalog/library.js');
    const s = await installLibrary(LIBRARY_SOURCES[0]!.id, dataDir);
    console.log(`Library: ${s.parts} parts`);
    options['library'] = {};
  }
  const providers = await Promise.all(CATALOGS.filter((d) => options[d.id]).map(async (def) => ({ def, provider: await def.create(options[def.id]!, ctx) })));
  const models = await Promise.all(MODEL_PROVIDERS.map((d) => d.create({}, ctx)));
  const model = async (p: Parameters<typeof findModel>[1]) => {
    try { const m = await findModel(models, p); console.log('3D model:', m ? `${m.match}, ${m.format}, ${(await m.fetch()).length} bytes, ${m.sourceUrl}\n  ${m.license}` : 'none'); }
    catch (e) { console.log('3D model failed:', (e as Error).message); process.exitCode = 1; }
  };
  if (flag('package')) await model({ partNumber: '', package: flag('package')!, category: (flag('category') ?? 'other') as Category });
  const lookup = new Lookup(providers);
  for (const id of ids) {
    const r = await lookup.lookup(id);
    console.log(`\n${r.query}: ${r.results.length} found`);
    for (const f of r.failures) { console.log(`  ${f.provider} failed: ${f.message}`); process.exitCode = 1; }
    for (const p of r.results) console.dir(p, { depth: 4 });
    if (r.results[0]) await model(r.results[0]);
  }
} finally { await rm(dataDir, { recursive: true, force: true }); }
