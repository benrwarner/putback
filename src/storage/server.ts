import type { OptionField, Options } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { str } from './util.js';

/** Settings shared by the databases that run as a server */
export const serverFields = (name: string, scheme: string, port: number, urlHelp: string): OptionField[] => [
  { key: 'url', label: 'Connection address', type: 'secret', placeholder: `${scheme}://user:password@host:${port}/partwall`, help: `${urlHelp} Or leave it empty and fill in the fields below.` },
  { key: 'host', label: 'Server', type: 'text', placeholder: '192.168.1.5', help: `Name or IP address of the machine running ${name}.` },
  { key: 'port', label: 'Port', type: 'number', default: port },
  { key: 'database', label: 'Database name', type: 'text', default: 'partwall', help: 'It must already exist. Partwall creates its own tables in it, all starting with pw_.' },
  { key: 'user', label: 'User name', type: 'text', default: 'partwall' },
  { key: 'password', label: 'Password', type: 'secret' },
  { key: 'ssl', label: 'Encryption (SSL)', type: 'select', default: 'auto', choices: [
    { value: 'auto', label: 'Follow the connection address' },
    { value: 'off', label: 'Off' },
    { value: 'require', label: 'On, any certificate' },
    { value: 'verify', label: 'On, trusted certificate only' },
  ], help: 'Off is fine inside your own network. Use one of the "On" choices over the internet.' },
];

export interface Server { host: string; port: number; database: string; user: string; password: string; ssl: false | { rejectUnauthorized: boolean }; at: string; params: URLSearchParams }

export function parseServer(o: Options, d: { port: number; schemes: RegExp; name: string }): Server {
  const raw = str(o, 'url');
  let u: URL | null = null;
  if (raw) {
    try { u = new URL(raw); } catch { /* handled below */ }
    if (!u || !d.schemes.test(u.protocol)) throw new AppError('invalid', `That is not a ${d.name} connection address. If the password has characters like # / ? or @ in it, leave it out of the address and put it in the Password field.`);
  }
  const dec = (s: string | undefined) => { try { return decodeURIComponent(s ?? ''); } catch { return s ?? ''; } };
  const params = u?.searchParams ?? new URLSearchParams();
  const host = params.get('host') || dec(u?.hostname).replace(/^\[|\]$/g, '') || str(o, 'host');
  if (!host) throw new AppError('invalid', `Say where ${d.name} is: paste a connection address, or fill in the server name.`);
  const port = Number((u ? u.port : str(o, 'port')) || d.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new AppError('invalid', 'The port must be a number from 1 to 65535.');
  // An address names its own user and database; the separate fields only fill what it leaves out
  return {
    host, port, params,
    database: dec(u?.pathname.slice(1)) || str(o, 'database', 'partwall'),
    user: dec(u?.username) || str(o, 'user', 'partwall'),
    password: dec(u?.password) || String(o.password ?? ''),
    ssl: sslMode(str(o, 'ssl', 'auto'), params, host),
    at: host.startsWith('/') ? host : `${host.includes(':') ? `[${host}]` : host}:${port}`,
  };
}

function sslMode(choice: string, params: URLSearchParams, host: string): Server['ssl'] {
  const on = { rejectUnauthorized: false }, verify = { rejectUnauthorized: true };
  if (choice === 'off') return false;
  if (choice === 'require') return on;
  if (choice === 'verify') return verify;
  const asked = (params.get('sslmode') ?? params.get('ssl-mode') ?? params.get('ssl') ?? '').toLowerCase().replaceAll('_', '-');
  if (asked.startsWith('verify')) return verify;
  if (['disable', 'disabled', 'false', '0'].includes(asked)) return false;
  if (/\.neon\.tech$/.test(host)) return verify;
  if (['require', 'required', 'no-verify', 'true', '1'].includes(asked) || /\.supabase\.(co|com)$/.test(host)) return on;
  return false;
}
