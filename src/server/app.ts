import { Hono, type Context } from 'hono';
import { compress } from 'hono/compress';
import { deleteCookie, getCookie } from 'hono/cookie';
import { homeHost } from './hosts.js';
import type { Who } from '../core/service.js';
import { AppError } from '../core/types.js';
import { dataRoutes } from './routes/data.js';
import { fileRoutes } from './routes/files.js';
import { inventoryRoutes } from './routes/inventory.js';
import { lookupRoutes } from './routes/lookup.js';
import { setupRoutes } from './routes/setup.js';
import type { Runtime } from './runtime.js';
import { login, readJson } from './schemas.js';
import { COOKIE, startSession } from './session.js';
import { VERSION, webFiles } from './web.js';

export type AppEnv = { Bindings: { incoming?: { socket?: { remoteAddress?: string } } }; Variables: { who: Who } };
export type Ctx = Context<AppEnv>;
const STATUS = { invalid: 400, unauthorized: 401, feature_off: 403, not_found: 404, conflict: 409, not_enough: 409, unavailable: 503 } as const;
const NETWORK = /^(ECONN|ENOTFOUND|EAI_AGAIN|EHOST|ENET|ETIMEDOUT|EPIPE|PROTOCOL_CONNECTION_LOST|UND_ERR)/;
const fail = (c: Context, status: number, code: string, msg: string, details?: unknown) => c.json({ error: { code, message: msg, ...(details !== undefined && { details }) } }, status as 400);

export { homeHost };

export function createApp(rt: Runtime, o: { webDir?: string } = {}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const from = (c: Ctx) => c.env?.incoming?.socket?.remoteAddress ?? '';
  const bearer = (c: Ctx) => /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
  const byToken = async (c: Ctx, token: string | undefined) => {
    if (!rt.auth.required) return true;
    if (token === undefined) return false;
    const r = await rt.auth.check(token, from(c));
    if (r === 'wait') throw new AppError('unauthorized', 'Too many wrong tokens. Wait a few seconds and try again.');
    return r === 'ok';
  };
  const authed = async (c: Ctx) => rt.auth.validSession(getCookie(c, COOKIE)) || byToken(c, bearer(c));
  const NEED = 'This putback is protected. Send its access token as "Authorization: Bearer <token>", or log in on the page.';

  app.onError((e, c) => {
    if (e instanceof AppError) {
      if (e.code === 'unauthorized') c.header('WWW-Authenticate', 'Bearer');
      return fail(c, STATUS[e.code], e.code, e.message, e.details);
    }
    rt.log.error(`${c.req.method} ${c.req.path} failed`, e);
    if (NETWORK.test(String((e as { code?: string }).code ?? ''))) return fail(c, 503, 'unavailable', 'Your inventory cannot be reached right now. Try again in a moment.');
    return fail(c, 500, 'internal', 'Something went wrong in putback. The server log has the details.');
  });

  app.use('*', async (c, next) => {
    await next();
    c.res.headers.set('X-Content-Type-Options', 'nosniff');
    c.res.headers.set('Referrer-Policy', 'same-origin');
  });

  // A long parts list shrinks to about a tenth. The live event stream is left alone.
  app.use('/api/v1/*', compress());

  // Without a token, a website could point its own domain at this address and read the inventory (DNS rebinding).
  // Home addresses always work; a public name has to be the one that was set up.
  app.use('*', async (c, next) => {
    if (!rt.auth.required && c.req.path !== '/healthz') {
      const host = c.req.header('host') ?? new URL(c.req.url).host;
      if (!homeHost(host) && host !== (rt.env.publicUrl && new URL(rt.env.publicUrl).host)) return fail(c, 403, 'forbidden', `putback does not know the address "${host}". Set PUTBACK_PUBLIC_URL to it, or set an access token (PUTBACK_TOKEN), then restart.`);
    }
    await next();
  });

  // Another website open in your browser must not be able to change your inventory
  app.use('*', async (c, next) => {
    const origin = c.req.header('origin');
    if (origin && !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      let host = '';
      try { host = new URL(origin).host; } catch { /* "null" */ }
      const ours = [c.req.header('host') ?? new URL(c.req.url).host, c.req.header('x-forwarded-host')?.split(',')[0]?.trim(), rt.env.publicUrl && new URL(rt.env.publicUrl).host];
      if (!host || !ours.includes(host)) return fail(c, 403, 'forbidden', 'This request came from another website and was refused. If you use a reverse proxy, set PUTBACK_PUBLIC_URL to the address you open.');
    }
    await next();
  });

  app.get('/healthz', async (c) => {
    const s = await rt.storageStatus();
    return s.state === 'ok' ? c.json({ ok: true, version: VERSION }) : c.json({ ok: false, version: VERSION, message: 'The inventory storage cannot be reached. putback keeps trying; open its settings for details.' }, 503);
  });

  app.get('/metrics', async (c) => {
    if (!rt.config.features.metrics) return fail(c, 404, 'not_found', 'Metrics are switched off.');
    if (!(await byToken(c, bearer(c) ?? c.req.query('token')))) throw new AppError('unauthorized', 'Metrics need the access token, as a bearer token or ?token=.');
    const [s, parts, { renderMetrics }] = await Promise.all([rt.service.summary(), rt.service.listParts(), rt.load('metrics')]);
    return c.body(renderMetrics(s, parts), 200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
  });

  let mcp: Promise<(req: Request, actorHint?: string) => Promise<Response>> | null = null;
  app.all('/mcp', async (c) => {
    if (!rt.config.features.mcp) return fail(c, 404, 'not_found', 'Agent access is switched off.');
    if (!(await byToken(c, bearer(c)))) throw new AppError('unauthorized', 'This putback needs its access token. Set it as a bearer token in your agent.');
    mcp ??= rt.load('mcp').then((m) => m.mcpHandler({ service: rt.service, features: () => rt.config.features, lookup: () => rt.lookup, addFromCatalog: (p, extra, who) => rt.addFromCatalog(p, extra, who, { withModel: true }), publicUrl: () => rt.publicUrl(), appName: () => rt.config.name }));
    if (rt.cloud) return rt.cloud.forward(c.req.raw);
    return (await mcp)(c.req.raw, c.req.header('x-putback-actor'));
  });

  const api = new Hono<AppEnv>();
  api.get('/app', async (c) => {
    const ok = await authed(c).catch(() => false);
    return c.json({ name: rt.config.name, version: VERSION, setupDone: rt.config.setupDone, authRequired: rt.auth.required, authed: ok, features: rt.config.features, ...(rt.cloud && { cloud: { online: rt.cloud.online } }), publicUrl: rt.publicUrl() || new URL(c.req.url).origin });
  });
  api.post('/login', async (c) => {
    if (!(await byToken(c, (await readJson(c.req.raw, login)).token))) throw new AppError('unauthorized', 'That token is not right.');
    if (rt.auth.required) startSession(c, rt);
    return c.json({ ok: true });
  });
  api.post('/logout', (c) => { deleteCookie(c, COOKIE, { path: '/' }); return c.json({ ok: true }); });
  api.use('*', async (c, next) => {
    if (!(await authed(c))) throw new AppError('unauthorized', NEED);
    const actor = c.req.header('x-putback-actor')?.replace(/\p{C}/gu, '').trim().slice(0, 60);
    c.set('who', { actor: actor || 'You' });
    c.header('Cache-Control', 'no-store');
    await next();
  });
  // In cloud mode everything is read from the copy here, and every change to the inventory is made in the cloud
  api.use('*', async (c, next) => {
    if (!rt.cloud || c.req.method === 'GET' || c.req.method === 'HEAD') return next();
    const path = c.req.path.slice('/api/v1'.length);
    if (/^\/(setup(\/cloud(\/preview|\/move|\/home)?|\/test)?|library(\/install)?|import\/preview)$/.test(path)) return next();
    // A zip backup is unpacked here and sent on piece by piece; the cloud only reads the plain kind
    if (path === '/restore' && c.req.header('content-type')?.split(';')[0]!.trim().toLowerCase() === 'application/zip') return next();
    if (path === '/import' || path === '/sample') throw new AppError('conflict', 'This is not available in putback cloud yet.');
    if (path.startsWith('/setup/')) throw new AppError('conflict', 'Disconnect from putback cloud before moving what is stored here.');
    return rt.cloud.forward(c.req.raw);
  });
  api.get('/events', () => { rt.feature('live'); return rt.events.open(); });
  inventoryRoutes(api, rt); fileRoutes(api, rt); lookupRoutes(api, rt); setupRoutes(api, rt); dataRoutes(api, rt);
  api.all('*', (c) => fail(c, 404, 'not_found', `There is no ${c.req.method} ${c.req.path}.`));
  app.route('/api/v1', api);

  app.get('*', webFiles(o.webDir));
  app.notFound((c) => fail(c, 404, 'not_found', 'There is nothing here.'));
  return app;
}
