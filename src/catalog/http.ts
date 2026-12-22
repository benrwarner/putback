import { AppError } from '../core/types.js';

export interface FetchOptions { label: string; method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number; maxBytes?: number }
export interface Fetched { status: number; data: Uint8Array; contentType: string }

const drain = (r: Response) => { r.body?.cancel().catch(() => {}); };

/** Only 2xx and 404 come back; anything else is an AppError. Errors never contain the URL, because it can hold a key. */
export async function fetchBytes(url: string, o: FetchOptions): Promise<Fetched> {
  const max = o.maxBytes ?? 4_000_000;
  const tooBig = () => new AppError('unavailable', `${o.label} sent more than ${Math.round(max / 1_000_000)} MB, so the answer was ignored.`);
  if (!/^https?:\/\//i.test(url)) throw new AppError('invalid', `${o.label} needs a web address that starts with http:// or https://.`);
  try {
    const res = await fetch(url, {
      method: o.method ?? 'GET', headers: { 'user-agent': 'Partwall', accept: '*/*', ...o.headers },
      ...(o.body !== undefined && { body: o.body }), signal: AbortSignal.timeout(o.timeoutMs ?? 10_000),
    });
    if (!res.ok && res.status !== 404) {
      drain(res);
      const wait = Number(res.headers.get('retry-after'));
      if (res.status === 429) throw new AppError('unavailable', `${o.label} is limiting requests. Try again ${wait > 0 ? `in ${wait > 120 ? `${Math.ceil(wait / 60)} minutes` : `${wait} seconds`}` : 'in a minute'}.`, { status: 429 });
      throw new AppError('unavailable', res.status >= 500 ? `${o.label} is having trouble (error ${res.status}). Try again later.` : `${o.label} refused the request (error ${res.status}).`, { status: res.status });
    }
    if (Number(res.headers.get('content-length')) > max) { drain(res); throw tooBig(); }
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (res.body) for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += c.byteLength;
      if (size > max) throw tooBig();
      chunks.push(c);
    }
    return { status: res.status, data: new Uint8Array(Buffer.concat(chunks)), contentType: res.headers.get('content-type') ?? '' };
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError('unavailable', `${o.label} did not answer. Check the internet connection and try again.`);
  }
}

/** null on 404 */
export async function fetchJson(url: string, o: FetchOptions): Promise<unknown> {
  const r = await fetchBytes(url, { ...o, headers: { accept: 'application/json', ...o.headers } });
  if (r.status === 404) return null;
  try { return JSON.parse(new TextDecoder().decode(r.data)); }
  catch { throw new AppError('unavailable', `${o.label} sent an answer that could not be read. It may have changed or be down.`); }
}

/** Stays inside a service's published limits instead of getting the person's key blocked. */
export class RateLimit {
  private used: number[] = [];
  constructor(private label: string, private perMinute: number, private perDay = Infinity) {}
  take(now = Date.now()) {
    this.used = this.used.filter((t) => now - t < 86_400_000);
    if (this.used.length >= this.perDay) throw new AppError('unavailable', `${this.label} allows ${this.perDay} lookups a day and they are used up. Try again tomorrow.`);
    const recent = this.used.filter((t) => now - t < 60_000);
    if (recent.length >= this.perMinute) throw new AppError('unavailable', `${this.label} allows ${this.perMinute} lookups a minute. Try again in ${Math.ceil((60_000 - (now - recent[0]!)) / 1000)} seconds.`);
    this.used.push(now);
  }
}

/* Outside data is never trusted to have the shape we expect. */
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
export const link = (v: unknown): string => { const s = str(v); return s.startsWith('//') ? `https:${s}` : /^https?:\/\//i.test(s) ? s : ''; };
