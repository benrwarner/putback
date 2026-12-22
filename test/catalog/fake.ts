import { vi } from 'vitest';

export interface Call { url: string; method: string; headers: Record<string, string>; body: string }
/** Replaces fetch. The first route whose key is part of the URL answers; anything else is a failed connection. */
export function fakeWeb(routes: Record<string, unknown | ((c: Call) => Response | unknown)>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    const c: Call = { url: String(input), method: init.method ?? 'GET', headers: Object.fromEntries(new Headers(init.headers)), body: String(init.body ?? '') };
    calls.push(c);
    const key = Object.keys(routes).find((k) => c.url.includes(k));
    if (!key) throw new TypeError('fetch failed');
    const v = routes[key], r = typeof v === 'function' ? await v(c) : v;
    if (r instanceof Response) return r.clone();
    return typeof r === 'string' ? new Response(r) : Response.json(r);
  });
  return calls;
}
export const ctx = (dataDir = '/nonexistent') => ({ dataDir, log: { info() {}, warn() {}, error() {} } });
