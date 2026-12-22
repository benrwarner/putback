import type { Hono } from 'hono';
import { AppError, type PartInput } from '../../core/types.js';
import type { AppEnv } from '../app.js';
import type { Runtime } from '../runtime.js';
import { libraryInstall, lookupAdd, readJson, tidy } from '../schemas.js';

export function lookupRoutes(api: Hono<AppEnv>, rt: Runtime) {
  const lookup = () => {
    rt.feature('lookup');
    if (!rt.lookup) throw new AppError('unavailable', 'Part lookup could not start. The server log says why.');
    return rt.lookup;
  };
  const asked = (v: string | undefined, what: string) => {
    if (!v?.trim()) throw new AppError('invalid', what);
    return v.slice(0, 2000);
  };
  api.get('/lookup', async (c) => c.json(await lookup().lookup(asked(c.req.query('id'), 'Type or scan a catalog number, for example C25804.'))));
  api.get('/lookup/search', async (c) => {
    const r = await lookup().search(asked(c.req.query('q'), 'Type something to search for.'), 20);
    return c.json(Array.isArray(r) ? { results: r } : r);
  });
  api.post('/lookup/add', async (c) => {
    rt.feature('lookup');
    const { part, withModel, ...extra } = await readJson(c.req.raw, lookupAdd);
    return c.json(await rt.addFromCatalog(tidy(part), tidy(extra) as Partial<PartInput>, c.get('who'), { withModel: withModel ?? false, wait: true }), 201);
  });

  api.get('/library', async (c) => { rt.feature('library'); return c.json(await (await rt.load('library')).libraryStatus(rt.env.dataDir)); });
  api.post('/library/install', async (c) => {
    rt.feature('library');
    const { source } = await readJson(c.req.raw, libraryInstall);
    return c.json(await (await rt.load('library')).installLibrary(source, rt.env.dataDir));
  });
  api.delete('/library', async (c) => { rt.feature('library'); return c.json(await (await rt.load('library')).removeLibrary(rt.env.dataDir)); });
}
