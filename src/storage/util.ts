import { isAbsolute, resolve } from 'node:path';
import type { Options } from '../core/adapters.js';
import { AppError } from '../core/types.js';

/* Options can come from a form, config.json or env vars, so every value may be a string. */
export const str = (o: Options, key: string, fallback = ''): string => { const v = o[key]; return v === undefined || v === null || String(v).trim() === '' ? fallback : String(v).trim(); };
export const bool = (o: Options, key: string, fallback: boolean): boolean => { const v = str(o, key).toLowerCase(); return v === '' ? fallback : ['true', '1', 'yes', 'on'].includes(v); };
export function need(o: Options, key: string, label: string): string {
  const v = str(o, key);
  if (!v) throw new AppError('invalid', `Fill in "${label}".`);
  return v;
}
/** Relative paths are relative to the data folder. `file:` URLs are accepted too. */
export function dataPath(value: string, dataDir: string): string {
  const p = value.replace(/^file:(\/\/(?=\/))?/, '');
  return isAbsolute(p) ? p : resolve(dataDir, p);
}

/** Runs async jobs one at a time, in the order they were asked for. */
export function serial() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const p = tail.then(job);
    tail = p.catch(() => {});
    return p;
  };
}

/* ---------- plain-word errors ---------- */
interface Coded { code?: unknown; message?: unknown; cause?: unknown; errors?: unknown }
/** All error codes and messages along the cause chain (fetch, AggregateError and drivers nest them differently). */
function trail(e: unknown, depth = 0): { codes: string[]; text: string } {
  if (!e || typeof e !== 'object' || depth > 5) return { codes: [], text: String(e ?? '') };
  const { code, message, cause, errors, name } = e as Coded & { name?: string };
  const kids = [cause, ...(Array.isArray(errors) ? errors : [])].filter(Boolean).map((x) => trail(x, depth + 1));
  return { codes: [code, name].filter((c): c is string => typeof c === 'string').concat(kids.flatMap((k) => k.codes)), text: [message, ...kids.map((k) => k.text)].join(' ') };
}

const LOST = ['ECONNRESET', 'EPIPE', 'PROTOCOL_CONNECTION_LOST', 'ECONNABORTED', 'UND_ERR_SOCKET', '57P01', '57P02'];
const DOWN = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', ...LOST];
/** The connection itself is broken, as opposed to the server answering with an error. */
export function isConnectionError(e: unknown): boolean {
  const { codes, text } = trail(e);
  return codes.some((c) => DOWN.includes(c)) || /Connection terminated|connection is closed|Query read timeout|connection timeout/i.test(text);
}

export interface Target { /** product name, e.g. "Postgres" */ name: string; /** host:port or URL without secrets */ at: string; hint?: string }

/** Turns network and TLS failures into something a person can act on. Returns null when it is some other kind of error. */
export function explainNetwork(e: unknown, t: Target): AppError | null {
  if (e instanceof AppError) return e;
  const { codes, text } = trail(e);
  const has = (...c: string[]) => c.some((x) => codes.includes(x));
  const fail = (m: string) => new AppError('unavailable', t.hint ? `${m} ${t.hint}` : m);
  const host = t.at.replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '');
  const local = /^(localhost|127\.|\[?::1)/.test(host) ? ' Inside a container, localhost is the container itself: use the machine\'s address or the service name.' : '';
  if (has('ECONNREFUSED')) return fail(`Could not reach ${t.at}: connection refused. Is ${t.name} running and listening on that address?${local}`);
  if (has('ENOTFOUND', 'EAI_AGAIN')) return fail(`Could not find a machine called "${host.replace(/:\d+$/, '')}". Check the spelling, or use its IP address.`);
  if (has('EHOSTUNREACH', 'ENETUNREACH')) return fail(`There is no network route to ${t.at}. Check the address and that both machines are on the same network or VPN.`);
  if (/self.signed|unable to verify|unable to get (local )?issuer|certificate|altname/i.test(text) || codes.some((c) => /CERT/.test(c))) return fail(`${t.name} at ${t.at} uses a security certificate this machine does not trust. Add your own certificate authority with NODE_EXTRA_CA_CERTS, or use an address the certificate covers.`);
  if (has('EPROTO') || codes.some((c) => c.startsWith('ERR_SSL')) || /does not support (SSL|secure)|wrong version number/i.test(text)) return fail(`${t.name} at ${t.at} does not speak SSL there. Turn SSL off, or check the port.`);
  if (has('ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'TimeoutError') || /timed? ?out|timeout/i.test(text)) return fail(`No answer from ${t.at}. Check the address and port, that ${t.name} is running, and that no firewall is in the way.`);
  if (has(...LOST) || /Connection terminated|socket hang up|other side closed/i.test(text)) return fail(`${t.at} closed the connection. Check that this port really is ${t.name}, and whether it needs SSL.`);
  return null;
}

/** Turns file-system failures into something a person can act on. Returns the original error when it is something else. */
export function explainFile(e: unknown, path: string): unknown {
  if (e instanceof AppError) return e;
  const code = (e as { code?: string })?.code ?? '';
  const who = process.getuid ? ` (Partwall runs as user id ${process.getuid()})` : '';
  const m: Record<string, string> = {
    EACCES: `Partwall is not allowed to write to ${path}. Give its user access to that folder${who}.`,
    EPERM: `Partwall is not allowed to write to ${path}. Give its user access to that folder${who}.`,
    EROFS: `${path} is on a read-only disk. Mount it with write access.`,
    ENOSPC: `The disk holding ${path} is full. Free some space and try again.`,
    ENOTDIR: `Part of ${path} is a file, not a folder. Pick another path.`,
    EEXIST: `Part of ${path} is a file, not a folder. Pick another path.`,
    EISDIR: `${path} is a folder. Give the name of a file.`,
    EBUSY: `${path} cannot be replaced. If it is mounted into a container, mount its folder instead of the file.`,
    ENOENT: `${path} does not exist and could not be created.`,
  };
  return m[code] ? new AppError('unavailable', m[code]) : e;
}
