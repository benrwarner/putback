#!/usr/bin/env node
import { parseArgs } from 'node:util';

const HELP = `Partwall keeps track of your parts.

  partwall [serve]                 Start the server (this is the default)
  partwall mcp --url <address>     Connect a desktop agent to a running Partwall over stdio
                 --token <token>   Needed when Partwall is protected (or set PARTWALL_TOKEN)
  partwall export <file>           Save a backup (.json) or a table (.csv)
  partwall restore <file> --yes    Replace the whole inventory with a backup
  partwall migrate --to <url>      Copy everything to another database and switch to it
                 --overwrite       Replace what is already in that database
  partwall hash-token [token]      Turn a token into a hash you can use as PARTWALL_TOKEN
  partwall healthcheck             Exit 0 when the server answers and its storage works

Settings come from the environment; see PARTWALL_DATA_DIR, PARTWALL_PORT and PARTWALL_DATABASE_URL.
`;
const say = (s: string) => process.stdout.write(`${s}\n`);
class Stop extends Error {}

/** Opens the configured storage without starting a server. */
async function withRuntime<T>(fn: (rt: import('./server/runtime.js').Runtime) => Promise<T>): Promise<T> {
  const { Runtime } = await import('./server/runtime.js');
  const { silentLog } = await import('./server/log.js');
  const rt = new Runtime({ log: { ...silentLog, error: (m) => process.stderr.write(`${m}\n`) } });
  try {
    await rt.open();
    return await fn(rt);
  } finally { await rt.stop(); }
}
async function health(): Promise<{ up: boolean; ok: boolean }> {
  const { readEnv } = await import('./server/config.js');
  const { silentLog } = await import('./server/log.js');
  const { host, port } = readEnv(process.env, silentLog);
  const at = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  try { return { up: true, ok: (await fetch(`http://${at.includes(':') ? `[${at}]` : at}:${port}/healthz`, { signal: AbortSignal.timeout(4000) })).ok }; } catch { return { up: false, ok: false }; }
}
/** A running server would keep writing to the old place, or overwrite ours. */
async function mustBeStopped(instead: string) {
  if ((await health()).up) throw new Stop(`Partwall is running. Stop it first, or ${instead}.`);
}

async function main() {
  const { values: o, positionals: [cmd = 'serve', arg] } = parseArgs({
    allowPositionals: true,
    options: { url: { type: 'string' }, token: { type: 'string' }, to: { type: 'string' }, overwrite: { type: 'boolean' }, yes: { type: 'boolean', short: 'y' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } },
  });
  if (o.help || cmd === 'help') return say(HELP);
  if (o.version) return say((await import('./server/web.js')).VERSION);

  switch (cmd) {
    case 'serve': return (await import('./server/index.js')).serveUntilStopped();

    case 'mcp': {
      const url = o.url ?? process.env.PARTWALL_URL ?? 'http://localhost:8480', token = o.token ?? process.env.PARTWALL_TOKEN;
      return (await import('./mcp/index.js')).runStdioBridge({ url, ...(token && { token }) });
    }

    case 'healthcheck': {
      const h = await health();
      if (!h.ok) throw new Stop(h.up ? 'Partwall is running but cannot reach its storage.' : 'Partwall is not answering.');
      return;
    }

    case 'hash-token': {
      const { hashToken } = await import('./server/auth.js');
      let token = arg;
      if (!token && !process.stdin.isTTY) { token = ''; for await (const c of process.stdin) token += String(c); token = token.trim(); }
      if (!token) { token = (await import('node:crypto')).randomBytes(24).toString('base64url'); say(`Token (give this to your agent and use it to log in): ${token}`); }
      if (token.length < 8) throw new Stop('Use a token of at least 8 characters.');
      return say(await hashToken(token));
    }

    case 'export': {
      if (!arg) throw new Stop('Say where to save it: partwall export backup.json');
      const { writeFile } = await import('node:fs/promises');
      return withRuntime(async (rt) => {
        const s = await rt.service.exportAll();
        const body = arg.toLowerCase().endsWith('.csv') ? (await rt.load('importers')).toCsv(await rt.service.listParts({ sort: 'location' })) : `${JSON.stringify(s, null, 2)}\n`;
        await writeFile(arg, body);
        say(`Saved ${s.parts.length} parts and ${s.projects.length} projects to ${arg}. Photos and 3D files are not included.`);
      });
    }

    case 'restore': {
      if (!arg) throw new Stop('Say which backup to use: partwall restore backup.json --yes');
      const { readFile } = await import('node:fs/promises');
      const { checkSnapshot, parse, snapshot } = await import('./server/schemas.js');
      let raw: unknown;
      try { raw = JSON.parse(await readFile(arg, 'utf8')); } catch (e) { throw new Stop(`${arg} could not be read as a backup: ${(e as Error).message}`); }
      const s = checkSnapshot(parse(snapshot, raw));
      await mustBeStopped('use Restore in its settings');
      return withRuntime(async (rt) => {
        const { partTypes, projects } = await rt.service.summary();
        if ((partTypes || projects) && !o.yes) throw new Stop(`This replaces the ${partTypes} parts and ${projects} projects you have now. Add --yes to go ahead.`);
        await rt.service.restore(s);
        say(`Restored ${s.parts.length} parts and ${s.projects.length} projects.`);
      });
    }

    case 'migrate': {
      const to = o.to;
      if (!to) throw new Stop('Say where to move to: partwall migrate --to postgres://user:password@host/partwall');
      await mustBeStopped('switch storage in its settings');
      return withRuntime(async (rt) => {
        const { adapterForUrl, optionsForUrl } = await import('./server/config.js');
        const id = adapterForUrl(to), def = await rt.def('store', id);
        const r = await rt.switchStorage({ adapter: id, options: optionsForUrl(def, to), copy: true, overwrite: o.overwrite ?? false });
        say(`Copied ${r?.parts ?? 0} parts and ${r?.projects ?? 0} projects to ${def.label}, and checked them. Partwall uses it from the next start. The old storage was left as it was.`);
      });
    }

    default: throw new Stop(`There is no "${cmd}" command.\n\n${HELP}`);
  }
}

main().catch((e: Error & { code?: string }) => {
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
  // A half-started server may still hold timers or sockets
  setTimeout(() => process.exit(1), 500).unref();
});
