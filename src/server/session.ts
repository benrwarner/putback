import type { Context } from 'hono';
import { setCookie } from 'hono/cookie';
import type { Runtime } from './runtime.js';

export const COOKIE = 'partwall_session';
export function startSession(c: Context, rt: Runtime) {
  const s = rt.auth.session();
  const https = new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto')?.split(',')[0]?.trim() === 'https';
  setCookie(c, COOKIE, s.value, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: s.maxAge, secure: https });
}
