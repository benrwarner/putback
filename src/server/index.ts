import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import type { Logger } from '../core/adapters.js';
import { createApp } from './app.js';
import type { Env } from './config.js';
import { consoleLog, message } from './log.js';
import type { Loaders } from './modules.js';
import { Runtime } from './runtime.js';

/** Starts everything and stops it cleanly on SIGTERM / SIGINT. */
export async function startServer(o: { env?: Env; log?: Logger; modules?: Partial<Loaders>; webDir?: string } = {}): Promise<{ rt: Runtime; port: number; stop(): Promise<void> }> {
  const log = o.log ?? consoleLog, rt = new Runtime(o);
  await rt.start();
  const app = createApp(rt, o.webDir ? { webDir: o.webDir } : {});
  const { server, port } = await new Promise<{ server: Server; port: number }>((ok, no) => {
    const s = serve({ fetch: app.fetch, port: rt.env.port, hostname: rt.env.host }, (i) => ok({ server: s, port: i.port })) as Server;
    s.once('error', (e: NodeJS.ErrnoException) => no(e.code === 'EADDRINUSE' ? new Error(`Port ${rt.env.port} is already in use. Stop the other program or set PARTWALL_PORT.`) : e));
  }).catch(async (e: unknown) => { await rt.stop(); throw e; });
  log.info(`Partwall is ready at ${rt.env.publicUrl || `http://${rt.env.host === '0.0.0.0' ? 'localhost' : rt.env.host}:${port}`}`);
  if (!rt.auth.required) log.warn('No access token is set: anyone on your network can change this inventory. Set PARTWALL_TOKEN or add one in settings.');

  let stopping: Promise<void> | null = null;
  const stop = () => stopping ??= (async () => {
    rt.events.closeAll();
    const closed = new Promise<void>((r) => server.close(() => r()));
    server.closeIdleConnections();
    const t = setTimeout(() => server.closeAllConnections(), 3000);
    await closed; clearTimeout(t);
    await rt.stop();
  })();
  return { rt, port, stop };
}

export async function serveUntilStopped(): Promise<void> {
  // A broken socket somewhere in an optional connection must not take the inventory down with it
  process.on('unhandledRejection', (e) => consoleLog.error('Unhandled rejection', message(e)));
  process.on('uncaughtException', (e: NodeJS.ErrnoException) => {
    consoleLog.error('Uncaught error', message(e));
    if (!/^(E[A-Z]+|UND_ERR.*)$/.test(e.code ?? '') || !e.syscall) process.exit(1);
  });
  const { stop } = await startServer();
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => {
    consoleLog.info('Stopping');
    setTimeout(() => process.exit(1), 9000).unref(); // Docker kills at 10 s
    void stop().then(() => process.exit(0));
  });
}
