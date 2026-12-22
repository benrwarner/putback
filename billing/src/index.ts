import { handle } from './app';
import type { Env } from './config';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req, env);
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
      return new Response('something went wrong', { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
