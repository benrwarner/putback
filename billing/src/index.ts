import { handle } from './app';
import type { Env } from './config';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      // Someone who saved this Worker's own address is sent to the one people use. Webhooks and /api/me stay.
      const { hostname, pathname } = new URL(req.url);
      const there = { '/': '/plans', '/signin': '/signin', '/account': '/account' }[pathname];
      if (env.APP_URL && there && req.method === 'GET' && hostname.endsWith('.workers.dev')) return Response.redirect(env.APP_URL + there, 302);
      return await handle(req, env);
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
      return new Response('something went wrong', { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
