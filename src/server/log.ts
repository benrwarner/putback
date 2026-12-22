import type { Logger } from '../core/adapters.js';

const say = (level: 'info' | 'warn' | 'error') => (msg: string, extra?: unknown) => {
  const tail = extra === undefined ? '' : ` ${extra instanceof Error ? extra.message : typeof extra === 'string' ? extra : JSON.stringify(extra)}`;
  // stderr for everything: stdout belongs to the MCP stdio bridge and to `export`
  process.stderr.write(`${new Date().toISOString()} ${level} ${msg}${tail}\n`);
};
export const consoleLog: Logger = { info: say('info'), warn: say('warn'), error: say('error') };
export const silentLog: Logger = { info() {}, warn() {}, error() {} };
export const message = (e: unknown) => {
  if (e instanceof AggregateError && !e.message && e.errors.length) return String((e.errors[0] as Error).message);
  return e instanceof Error ? e.message || e.name : String(e);
};
