/**
 * The web app, and the pages from billing/ that signing in and paying need. They share this address so that one
 * sign-in cookie covers them all.
 */
import type { Env } from './env';
import { fail } from './http';

/** Path here to path there. The account page is the app's own, so billing's is not listed. */
const BILLING: Record<string, string> = { '/signin': '/signin', '/signin/verify': '/signin/verify', '/welcome': '/welcome', '/portal': '/portal', '/checkout': '/checkout', '/plans': '/', '/account/email': '/account/email', '/account/delete': '/account/delete', '/account/confirm': '/account/confirm',
  // Agents such as claude.ai sign in here too (OAuth)
  '/.well-known/oauth-authorization-server': '/.well-known/oauth-authorization-server', '/oauth/authorize': '/oauth/authorize', '/oauth/register': '/oauth/register', '/oauth/token': '/oauth/token' };
export const isBillingPage = (path: string) => Object.hasOwn(BILLING, path);

export async function billingPage(req: Request, env: Env) {
  if (!env.BILLING) return fail(404, 'not_found', 'There is nothing here.');
  const url = new URL(req.url);
  const signingIn = url.pathname === '/signin/verify' && req.method === 'POST';
  url.pathname = BILLING[url.pathname]!;
  const r = await env.BILLING.fetch(new Request(url, req));
  // Signing in lands on the inventory rather than billing's account page
  if (!signingIn || r.headers.get('location') !== `${url.origin}/account`) return r;
  const res = new Response(r.body, r);
  res.headers.set('location', `${url.origin}/`);
  return res;
}

/** The addresses the app draws itself. Anything else must not answer with its page: an agent probing for one would be misled. */
const PAGE = /^\/(?:wall|find|projects(?:\/[\w-]+)?|account(?:\/\w+)?|setup(?:\/\w+)?)?\/?$/;
const FILE = /^\/(?:assets\/[\w.-]+|icon\.svg|manifest\.webmanifest)$/;
/** As the self-hosted server sends it, plus Stripe's billing portal, which "Manage billing" is sent on to. */
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self' https://billing.stripe.com; frame-ancestors 'self'";

/**
 * The workers.dev address keeps answering agents and programs, which have it saved. People who open it in a browser are
 * sent to the real address, where their sign-in cookie lives. Null when this request should be answered here.
 */
export function moved(req: Request, env: Env): Response | null {
  const url = new URL(req.url);
  if (!env.APP_URL || !url.hostname.endsWith('.workers.dev') || req.method !== 'GET' || !(PAGE.test(url.pathname) || url.pathname === '/signin' || url.pathname === '/plans')) return null;
  return Response.redirect(`${env.APP_URL}${url.pathname}${url.search}`, 302);
}

export async function webApp(req: Request, env: Env) {
  const url = new URL(req.url);
  const page = PAGE.test(url.pathname);
  if (!env.ASSETS || (req.method !== 'GET' && req.method !== 'HEAD') || !(page || FILE.test(url.pathname))) return fail(404, 'not_found', 'There is nothing here.');
  const r = await env.ASSETS.fetch(page ? new Request(`${url.origin}/`, req) : req);
  const res = new Response(r.body, r);
  res.headers.set('x-content-type-options', 'nosniff');
  res.headers.set('referrer-policy', 'same-origin');
  if (page) res.headers.set('content-security-policy', CSP);
  if (r.ok && url.pathname.startsWith('/assets/')) res.headers.set('cache-control', 'public, max-age=31536000, immutable');
  return res;
}
