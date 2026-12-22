import type { Hono } from 'hono';
import type { ImportRow } from '../../core/adapters.js';
import type { Who } from '../../core/service.js';
import { AppError, type PartInput } from '../../core/types.js';
import type { AppEnv } from '../app.js';
import { resolveOptions } from '../config.js';
import { message } from '../log.js';
import type { Runtime } from '../runtime.js';
import { loadSample } from '../sample.js';
import { BIG, checkSnapshot, importPreview, importRows, readJson, snapshot, tidy } from '../schemas.js';
import { withTimeout } from '../util.js';

const download = (ext: string) => ({ 'Content-Disposition': `attachment; filename="partwall-${new Date().toISOString().slice(0, 10)}.${ext}"` });

export function dataRoutes(api: Hono<AppEnv>, rt: Runtime) {
  api.get('/export.json', async (c) => c.json(await rt.service.exportAll(), 200, download('json')));
  api.get('/export.csv', async (c) => {
    const { toCsv } = await rt.load('importers');
    return c.body(toCsv(await rt.service.listParts({ sort: 'location' })), 200, { 'Content-Type': 'text/csv; charset=utf-8', ...download('csv') });
  });
  api.post('/restore', async (c) => {
    const s = checkSnapshot(await readJson(c.req.raw, snapshot, BIG));
    await rt.service.restore(s);
    return c.json({ parts: s.parts.length, projects: s.projects.length });
  });

  api.post('/import/preview', async (c) => {
    const b = await readJson(c.req.raw, importPreview, BIG);
    if (b.text !== undefined) return c.json({ rows: (await rt.load('importers')).parseCsv(b.text) });
    const def = await rt.def('importer', b.adapter);
    const importer = await def.create(resolveOptions(def, b.options ?? {}), rt.adapterContext());
    return c.json({ rows: await withTimeout(importer.preview(), 120_000, def.label) });
  });
  api.post('/import', async (c) => c.json(await importAll(rt, (await readJson(c.req.raw, importRows, BIG)).rows.map((r) => tidy(r)), c.get('who')), 201));

  api.post('/sample', async (c) => c.json(await loadSample(rt), 201));
}

/** One bad row does not stop the rest; it is reported back with the reason. */
async function importAll(rt: Runtime, rows: ImportRow[], who: Who) {
  const skipped: { name: string; reason: string }[] = [], pictures: [string, string][] = [];
  let created = 0;
  for (const { imageUrl, externalId: _e, ...row } of rows) {
    try {
      const p = await rt.service.createPart({ ...row, ...(row.specs && { specs: row.specs.slice(0, 8) }) } as PartInput, who);
      created++;
      if (imageUrl && rt.config.features.photos) pictures.push([p.id, imageUrl]);
    } catch (e) {
      if (e instanceof AppError && e.code === 'unavailable') throw new AppError('unavailable', `${message(e)} ${created} of ${rows.length} parts were added before that.`);
      skipped.push({ name: row.name, reason: message(e) });
    }
  }
  if (pictures.length) rt.inBackground('Imported pictures', (async () => {
    // The app being imported from is usually on the home network, so private addresses are fine here
    for (const [id, url] of pictures) { if (rt.stopping) return; await rt.saveImageFrom(id, url, { allowPrivate: true }).catch((e: unknown) => rt.log.warn(`No picture: ${message(e)}`)); }
  })());
  return { created, skipped };
}
