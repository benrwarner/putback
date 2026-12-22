import type { Hono } from 'hono';
import type { AppEnv } from '../app.js';
import type { Runtime } from '../runtime.js';
import { count, mapUnitInput, mapUnitPatch, move, movementQuery, parse, partInput, partPatch, partQuery, projectInput, projectPatch, readJson, reservation, shipment, shipmentUndo, tidy } from '../schemas.js';

export function inventoryRoutes(api: Hono<AppEnv>, rt: Pick<Runtime, 'service' | 'removeFiles'>) {
  const s = rt.service;
  api.get('/summary', async (c) => c.json(await s.summary()));
  api.get('/facets', async (c) => c.json(await s.facets()));
  api.get('/movements', async (c) => c.json({ movements: await s.movements(tidy(parse(movementQuery, c.req.query()))) }));

  api.get('/parts', async (c) => {
    // An empty filter in the address means "no filter", except shelf= and bucket= which mean "has none"
    const q = Object.fromEntries(Object.entries(c.req.query()).filter(([k, v]) => v !== '' || k === 'shelf' || k === 'bucket'));
    return c.json({ parts: await s.listParts(tidy(parse(partQuery, q))) });
  });
  api.post('/parts', async (c) => c.json(await s.createPart(tidy(await readJson(c.req.raw, partInput)), c.get('who')), 201));
  api.get('/parts/:id', async (c) => c.json(await s.getPart(c.req.param('id'))));
  api.patch('/parts/:id', async (c) => c.json(await s.updatePart(c.req.param('id'), tidy(await readJson(c.req.raw, partPatch)), c.get('who'))));
  api.delete('/parts/:id', async (c) => { await rt.removeFiles(await s.deletePart(c.req.param('id'))); return c.body(null, 204); });

  const moves = { use: s.usePart, return: s.returnPart, restock: s.restock, consume: s.consume };
  for (const [name, fn] of Object.entries(moves)) api.post(`/parts/:id/${name}`, async (c) => c.json(await fn.call(s, c.req.param('id')!, tidy(await readJson(c.req.raw, move)), c.get('who'))));
  api.post('/parts/:id/count', async (c) => c.json(await s.count(c.req.param('id'), tidy(await readJson(c.req.raw, count)), c.get('who'))));

  // quantity is the new total held for that project; 0 releases it
  api.post('/parts/:id/reserve', async (c) => { const b = await readJson(c.req.raw, reservation); return c.json(await s.reserve(c.req.param('id'), b, c.get('who'))); });
  api.post('/projects/:id/start', async (c) => c.json(await s.startBuild(c.req.param('id'), c.get('who'))));

  api.post('/shipments', async (c) => {
    const b = await readJson(c.req.raw, shipment);
    return c.json(await s.receive(b.lines.map((l) => tidy(l)), c.get('who'), b.existing), 201);
  });
  api.post('/shipments/undo', async (c) => {
    const { orphans, ...r } = await s.undoReceive((await readJson(c.req.raw, shipmentUndo)).received, c.get('who'));
    await rt.removeFiles(orphans);
    return c.json(r);
  });

  api.get('/map', async (c) => c.json({ units: await s.mapUnits() }));
  api.post('/map/units', async (c) => c.json(await s.createMapUnit(await readJson(c.req.raw, mapUnitInput)), 201));
  api.patch('/map/units/:id', async (c) => c.json(await s.updateMapUnit(c.req.param('id'), await readJson(c.req.raw, mapUnitPatch))));
  api.delete('/map/units/:id', async (c) => { await rt.removeFiles(await s.deleteMapUnit(c.req.param('id'))); return c.body(null, 204); });

  api.get('/projects', async (c) => c.json({ projects: await s.listProjects() }));
  api.post('/projects', async (c) => c.json(await s.createProject(tidy(await readJson(c.req.raw, projectInput))), 201));
  api.get('/projects/:id', async (c) => c.json(await s.getProject(c.req.param('id'))));
  api.patch('/projects/:id', async (c) => c.json(await s.updateProject(c.req.param('id'), tidy(await readJson(c.req.raw, projectPatch)))));
  api.delete('/projects/:id', async (c) => {
    const id = c.req.param('id'), { imageKey } = await s.getProject(id);
    await s.deleteProject(id, { returnParts: c.req.query('returnParts') === 'true' }, c.get('who'));
    if (imageKey) await rt.removeFiles([imageKey]);
    return c.body(null, 204);
  });
}
