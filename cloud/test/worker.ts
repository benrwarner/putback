/** The real Worker, plus a way for the tests to reach the entrypoint that has no address. */
import worker, { Purge } from '../src/index';
import type { Env } from '../src/env';

export { Inventory } from '../src/index';

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const account = /^\/__purge\/(.*)$/.exec(new URL(req.url).pathname)?.[1];
    if (account === undefined) return worker.fetch(req, env);
    await new Purge(ctx, env).purge(decodeURIComponent(account));
    return new Response(null, { status: 204 });
  },
};
