import { AppError } from '../core/types.js';

const TIMEOUT_MS = 10_000;

/** `status` is missing when the app could not be reached at all. */
export class HttpError extends AppError {
  constructor(message: string, public status?: number, public retryAfterMs?: number) { super('unavailable', message); }
}

export interface Reply { status: number; type: string; text: string }
export interface Ask { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal; maxBytes?: number }

/** One outbound request: time limit, size limit, no redirects (they could carry a token to another host), readable errors. */
export async function ask(app: string, url: URL, o: Ask = {}): Promise<Reply> {
  const limit = AbortSignal.timeout(TIMEOUT_MS);
  const headers: Record<string, string> = { ...o.headers };
  // fetch refuses http://user:password@host, which people do use for apps behind basic auth.
  if (url.username) {
    headers.authorization ??= `Basic ${Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString('base64')}`;
    url = new URL(url); url.username = ''; url.password = '';
  }
  try {
    const res = await fetch(url, { method: o.method ?? 'GET', headers, body: o.body, redirect: 'manual', signal: o.signal ? AbortSignal.any([limit, o.signal]) : limit });
    const text = await readCapped(app, res, o.maxBytes ?? 256 * 1024);
    if (res.status >= 300) throw refused(app, url, res, text);
    return { status: res.status, type: res.headers.get('content-type') ?? '', text };
  } catch (e) {
    if (e instanceof AppError) throw e;
    if (limit.aborted) throw new HttpError(`${app} at ${url.host} did not answer within ${TIMEOUT_MS / 1000} seconds.`);
    throw new HttpError(unreachable(app, url.host, e));
  }
}

async function readCapped(app: string, res: Response, max: number): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.byteLength;
    if (size > max) throw new HttpError(`${app} sent back more than ${Math.round(max / 1024 / 1024)} MB, so it was stopped.`, res.status);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Shared with MQTT, which fails with the same socket errors. Never includes the full address: it can hold a secret. */
export function unreachable(app: string, host: string, e: unknown): string {
  const err = e as { code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = err?.cause?.code ?? err?.code ?? '';
  if (code === 'ECONNREFUSED') return `Nothing is listening at ${host}. Check that ${app} is running and the port is right.`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `The name ${host.replace(/:\d+$/, '')} could not be found. Check the address, or use an IP address.`;
  if (code === 'ETIMEDOUT' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH' || code === 'UND_ERR_CONNECT_TIMEOUT') return `${app} at ${host} cannot be reached from this machine.`;
  if (/CERT|SELF_SIGNED|UNABLE_TO/.test(code)) return `The certificate at ${host} is not trusted. Point NODE_EXTRA_CA_CERTS at your own CA file, or use the plain address inside your network.`;
  return `Could not reach ${app} at ${host} (${code || err?.cause?.message || err?.message || 'unknown reason'}).`;
}

function refused(app: string, url: URL, res: Response, text: string): HttpError {
  const s = res.status;
  const wait = Number(res.headers.get('retry-after'));
  const retryAfterMs = Number.isFinite(wait) && wait > 0 ? wait * 1000 : undefined;
  if (s < 400) return new HttpError(`${app} at ${url.host} redirects somewhere else (${s}). Use the final address, usually the https one.`, s);
  if (s === 401 || s === 403) return new HttpError(`${app} refused the login (${s}). Check the token.`, s);
  if (s === 404) return new HttpError(`${app} at ${url.host} answered, but nothing is at that address (404).`, s);
  const why = reason(text);
  return new HttpError(`${app} at ${url.host} answered with an error (${s})${why ? `: ${why}` : ''}.`, s, retryAfterMs);
}

function reason(text: string): string {
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    const v = j.errorDescription ?? j.message ?? j.error ?? j.detail;
    return typeof v === 'string' ? v.slice(0, 200).replace(/[.\s]+$/, '') : '';
  } catch { return ''; }
}
