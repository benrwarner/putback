import type { Hono } from 'hono';
import type { ImportRow } from '../../core/adapters.js';
import type { Who } from '../../core/service.js';
import { AppError } from '../../core/types.js';
import type { Existing, ShipmentLine } from '../../core/shipments.js';
import type { AppEnv } from '../app.js';
import { MAX_ZIP, exportZip, isZip, openZip, restoreZip } from '../backup.js';
import { resolveOptions } from '../config.js';
import { readCapped } from '../files.js';
import { message } from '../log.js';
import type { Runtime } from '../runtime.js';
import { loadSample } from '../sample.js';
import { restoreToCloud } from '../transfer.js';
import { BIG, checkSnapshot, importPreview, importRows, readJson, snapshot, tidy } from '../schemas.js';
import { withTimeout } from '../util.js';

const download = (ext: string) => ({ 'Content-Disposition': `attachment; filename="putback-${new Date().toISOString().slice(0, 10)}.${ext}"` });

export function dataRoutes(api: Hono<AppEnv>, rt: Runtime) {
  api.get('/export.json', async (c) => c.json(await rt.service.exportAll(), 200, download('json')));
  api.get('/export.csv', async (c) => {
    const { toCsv } = await rt.load('importers');
    return c.body(toCsv(await rt.service.listParts({ sort: 'location' })), 200, { 'Content-Type': 'text/csv; charset=utf-8', ...download('csv') });
  });
  api.get('/export.zip', async (c) => c.body(await exportZip(rt), 200, { 'Content-Type': 'application/zip', ...download('zip') }));
  api.post('/restore', async (c) => {
    if (c.req.header('content-type')?.split(';')[0]!.trim().toLowerCase() === 'application/zip') {
      const data = await readCapped(c.req.raw, MAX_ZIP);
      if (!isZip(data)) throw new AppError('invalid', 'That file is not a putback backup.');
      return c.json(rt.cloud ? await restoreToCloud(rt, await openZip(data)) : await restoreZip(rt, data));
    }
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
  api.post('/import', async (c) => {
    const b = await readJson(c.req.raw, importRows, BIG);
    return c.json(await importAll(rt, b.rows.map((r) => tidy(r)), c.get('who'), b.existing), 201);
  });

  api.post('/sample', async (c) => c.json(await loadSample(rt), 201));
}

/** One bad row does not stop the rest; it is reported back with the reason. */
async function importAll(rt: Runtime, rows: ImportRow[], who: Who, existing?: Existing) {
  const lines = rows.map(({ imageUrl: _u, externalId: _e, ...row }) => ({ ...row, ...(row.specs && { specs: row.specs.slice(0, 8) }) }) as ShipmentLine);
  const { received, skipped } = await rt.service.receive(lines, who, existing);
  if (rt.config.features.photos) {
    const wanted = new Map(rows.flatMap((r) => (r.imageUrl ? [[r.name.trim().slice(0, 120), r.imageUrl] as const] : [])));
    const pictures = received.flatMap((p) => (p.created && wanted.has(p.name) ? [[p.partId, wanted.get(p.name)!] as const] : []));
    // The app being imported from is usually on the home network, so private addresses are fine here
    if (pictures.length) rt.inBackground('Imported pictures', (async () => {
      for (const [id, url] of pictures) { if (rt.stopping) return; await rt.saveImageFrom(id, url, { allowPrivate: true }).catch((e: unknown) => rt.log.warn(`No picture: ${message(e)}`)); }
    })());
  }
  const created = received.filter((p) => p.created).length;
  return { created, restocked: received.length - created, skipped };
}
