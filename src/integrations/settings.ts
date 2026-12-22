import type { OptionField, Options } from '../core/adapters.js';
import { AppError } from '../core/types.js';

type Settled = { text(key: string): string; on(key: string): boolean };

/** Fills in defaults, trims, and checks what is required. Env vars arrive as text, so "true" counts as on. */
export function settle(app: string, fields: OptionField[], options: Options): Settled {
  const values = new Map<string, string>();
  for (const f of fields) {
    const raw = options[f.key];
    const value = String(raw === undefined || raw === '' ? f.default ?? '' : raw).trim();
    if (f.required && !value) throw new AppError('invalid', `${app} needs "${f.label}". Fill it in and try again.`);
    values.set(f.key, value);
  }
  return {
    text: (key) => values.get(key) ?? '',
    on: (key) => /^(true|1|yes|on)$/i.test(values.get(key) ?? ''),
  };
}

export function httpUrl(app: string, value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new AppError('invalid', `The ${app} address is not a full address. It should look like http://192.168.1.20:8080.`); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new AppError('invalid', `The ${app} address must start with http:// or https://.`);
  return url;
}

/** Adds a path below whatever the person typed, so apps behind a reverse proxy subfolder work. */
export function under(base: URL, path: string): URL {
  const url = new URL(base);
  url.search = ''; url.hash = '';
  url.pathname = `${base.pathname.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
  return url;
}
