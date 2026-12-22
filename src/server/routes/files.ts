import type { Hono } from 'hono';
import { AppError } from '../../core/types.js';
import type { AppEnv } from '../app.js';
import { MAX_IMAGE, MAX_MODEL, checkImage, checkModel, modelFormat, readUpload, typeOf, validKey } from '../files.js';
import type { Runtime } from '../runtime.js';

export function fileRoutes(api: Hono<AppEnv>, rt: Pick<Runtime, 'service' | 'feature' | 'storeFile' | 'storeMapImage' | 'removeFiles' | 'findModel' | 'files'>) {
  api.put('/parts/:id/image', async (c) => {
    rt.feature('photos');
    const id = c.req.param('id');
    await rt.service.getPart(id);
    const f = await readUpload(c.req.raw, MAX_IMAGE);
    return c.json(await rt.storeFile('images', checkImage(f.data, f.type), f.data, id));
  });
  api.delete('/parts/:id/image', async (c) => {
    rt.feature('photos');
    const r = await rt.service.setFile(c.req.param('id'), { imageKey: null });
    await rt.removeFiles(r.orphan);
    return c.json(r.part);
  });
  // A photo of a unit on the shop map
  api.put('/map/units/:id/image', async (c) => {
    rt.feature('photos');
    const id = c.req.param('id');
    if (!(await rt.service.mapUnits()).some((u) => u.id === id)) throw new AppError('not_found', 'That part of the map is gone.');
    const f = await readUpload(c.req.raw, MAX_IMAGE);
    return c.json(await rt.storeMapImage(checkImage(f.data, f.type), f.data, id));
  });
  api.put('/parts/:id/model', async (c) => {
    rt.feature('models3d');
    const id = c.req.param('id'), asked = c.req.query('format');
    await rt.service.getPart(id);
    const f = await readUpload(c.req.raw, MAX_MODEL);
    const format = modelFormat(asked ?? f.name.slice(f.name.lastIndexOf('.') + 1));
    if (!format) throw new AppError('invalid', 'Say which kind of 3D file it is: obj, step, wrl, stl, glb or 3mf.');
    checkModel(f.data, format);
    return c.json(await rt.storeFile('models', format, f.data, id, { format, match: 'uploaded', source: 'Uploaded' }));
  });
  api.delete('/parts/:id/model', async (c) => {
    rt.feature('models3d');
    const r = await rt.service.setFile(c.req.param('id'), { model: null });
    await rt.removeFiles(r.orphan);
    return c.json(r.part);
  });
  api.post('/parts/:id/model/find', async (c) => { rt.feature('models3d'); return c.json(await rt.findModel(c.req.param('id'))); });

  api.get('/files/:key{.+}', async (c) => {
    const key = c.req.param('key');
    rt.feature(key.startsWith('models/') ? 'models3d' : 'photos');
    if (!validKey(key)) throw new AppError('invalid', 'That is not a file name putback uses.');
    const f = await (await rt.files()).get(key);
    if (!f) throw new AppError('not_found', 'That file does not exist any more.');
    return c.body(f.data as Uint8Array<ArrayBuffer>, 200, {
      'Content-Type': typeOf(key), 'Cache-Control': 'private, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'same-origin',
    });
  });
}
