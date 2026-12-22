/**
 * OAuth 2.1 for agents, following the MCP authorization spec: public clients only, PKCE always, one-hour access tokens
 * and refresh tokens that change on every use. A client is either registered here or described at its own https address.
 */
import type { Account } from './auth';
import { hash, secret } from './auth';
import type { Env } from './config';
import { consentBody, page } from './pages';

export const ACCESS_SECONDS = 3600;
const CODE_MS = 5 * 60_000;
/** Registering needs no sign-in, so there is a ceiling, and registrations that never led to a connection are cleared. */
const CLIENTS_A_DAY = 2000;
const CONNECTIONS = 20;
const NEXT = '__Host-pb-next';

export interface Client { id: string; name: string; redirects: string[] }
const open = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: open });
const refuse = (error: string, description: string, status = 400) => json({ error, error_description: description }, status);

export const metadata = (origin: string) => json({
  issuer: origin,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/oauth/token`,
  registration_endpoint: `${origin}/oauth/register`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true,
});

const loopback = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
const address = (v: unknown): URL | null => { try { const u = new URL(String(v)); return (u.protocol === 'https:' || loopback(u)) && !u.hash && !u.username ? u : null; } catch { return null; } };
/** Exactly as registered, except that a program on the person's own machine picks a new port each time. */
function allowed(client: Client, asked: string) {
  const a = address(asked);
  return !!a && client.redirects.some((r) => {
    if (r === asked) return true;
    const b = new URL(r);
    return loopback(a) && loopback(b) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
  });
}

function described(id: string, v: unknown): Client | null {
  const d = (v && typeof v === 'object' ? v : {}) as { client_id?: unknown; client_name?: unknown; redirect_uris?: unknown };
  const uris = Array.isArray(d.redirect_uris) ? d.redirect_uris : [];
  if (!uris.length || uris.length > 10 || !uris.every((r) => typeof r === 'string' && r.length <= 500 && address(r))) return null;
  return { id, name: (typeof d.client_name === 'string' && d.client_name.trim().slice(0, 60)) || 'An app', redirects: uris as string[] };
}

/** The body, or '' once it passes the limit: the rest is never read. */
async function upTo(r: Response, max: number) {
  const reader = r.body?.getReader(), decode = new TextDecoder();
  let text = '', size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) return text + decode.decode();
    if ((size += value.length) > max) { await reader.cancel(); return ''; }
    text += decode.decode(value, { stream: true });
  }
  return '';
}

async function clientOf(env: Env, id: string, get: typeof fetch): Promise<Client | null> {
  if (id.startsWith('https://')) {
    if (id.length > 500 || !address(id)) return null;
    try {
      const r = await get(id, { redirect: 'manual', signal: AbortSignal.timeout(5000), headers: { accept: 'application/json' } });
      const text = r.ok ? await upTo(r, 20_000) : '';
      if (!text) return null;
      const doc = JSON.parse(text) as { client_id?: unknown };
      return doc.client_id === id ? described(id, doc) : null;
    } catch { return null; }
  }
  const row = await env.DB.prepare('SELECT name, redirect_uris FROM oauth_clients WHERE id = ?').bind(id).first<{ name: string; redirect_uris: string }>();
  return row ? { id, name: row.name, redirects: JSON.parse(row.redirect_uris) as string[] } : null;
}

export async function register(env: Env, req: Request, now = Date.now()) {
  const text = await req.text();
  let body: unknown;
  try { body = text.length <= 10_000 ? JSON.parse(text) : null; } catch { body = null; }
  const client = described(crypto.randomUUID(), body);
  if (!client) return refuse('invalid_client_metadata', 'Send redirect_uris: https addresses, or http on localhost.');
  await env.DB.prepare('DELETE FROM oauth_clients WHERE created_at < ? AND id NOT IN (SELECT client_id FROM tokens WHERE client_id IS NOT NULL)').bind(now - 24 * 3600_000).run();
  const { meta } = await env.DB.prepare('INSERT INTO oauth_clients (id, name, redirect_uris, created_at) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM oauth_clients WHERE created_at > ?5) < ?6')
    .bind(client.id, client.name, JSON.stringify(client.redirects), now, now - 24 * 3600_000, CLIENTS_A_DAY).run();
  if (!meta.changes) return refuse('temporarily_unavailable', 'Too many apps registered today. Try again tomorrow.', 429);
  return json({ client_id: client.id, client_name: client.name, redirect_uris: client.redirects, grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }, 201);
}

const FIELDS = ['response_type', 'client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'resource', 'scope'] as const;
const back = (to: string, params: Record<string, string>) => {
  const u = new URL(to);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  return new Response(null, { status: 303, headers: { location: u.href, 'cache-control': 'no-store' } });
};

/** GET asks the signed-in person; POST is their answer. `account` is null when nobody is signed in. */
export async function authorize(env: Env, req: Request, account: Account | null, get: typeof fetch = fetch, now = Date.now()) {
  const url = new URL(req.url);
  const form = req.method === 'POST' ? await req.formData().catch(() => new FormData()) : null;
  const q = Object.fromEntries(FIELDS.map((k) => [k, String((form ? form.get(k) : url.searchParams.get(k)) ?? '')])) as Record<(typeof FIELDS)[number], string>;

  // Until the app and its address are known to belong together, errors are shown here and never sent anywhere
  const client = await clientOf(env, q.client_id, get);
  if (!client || !allowed(client, q.redirect_uri)) return page('Cannot connect', '<p>This request did not come from an app putback knows, or its return address does not match. Start again from the app.</p>', 400);
  const state = { state: q.state, iss: url.origin };
  if (q.response_type !== 'code') return back(q.redirect_uri, { error: 'unsupported_response_type', ...state });
  if (q.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(q.code_challenge)) return back(q.redirect_uri, { error: 'invalid_request', error_description: 'PKCE with S256 is required', ...state });
  const clouds = (env.CLOUD_URLS ?? '').split(/[\s,]+/).filter(Boolean);
  if (q.resource && clouds.length && !clouds.some((c) => q.resource === c || q.resource === `${c}/mcp`)) return back(q.redirect_uri, { error: 'invalid_target', ...state });

  if (!account) {
    if (form) return page('Sign in', '<p>You were signed out. Start again from the app.</p>', 401);
    // The emailed link brings them back here, if it is opened in this browser
    return new Response(null, { status: 303, headers: { location: `${url.origin}/signin`, 'set-cookie': `${NEXT}=${encodeURIComponent(url.pathname + url.search)}; Path=/; Max-Age=900; HttpOnly; Secure; SameSite=Lax` } });
  }
  const to = new URL(q.redirect_uri);
  if (!form) return page('Connect an app', consentBody(client.name, account.email, to.host, loopback(to), q));
  if (form.get('allow') !== 'yes') return back(q.redirect_uri, { error: 'access_denied', ...state });

  const code = secret();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM oauth_codes WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT INTO oauth_codes (hash, account_id, client_id, name, redirect_uri, challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(await hash(code), account.id, client.id, client.name, q.redirect_uri, q.code_challenge, now + CODE_MS),
  ]);
  return back(q.redirect_uri, { code, ...state });
}

/** Where to go after signing in: back to the app's request if that is what brought them, else nowhere. */
export function returnTo(req: Request): { path: string; clear: string } | null {
  const raw = (req.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${NEXT}=`))?.slice(NEXT.length + 1);
  if (!raw) return null;
  let path = '';
  try { path = decodeURIComponent(raw); } catch { /* not ours */ }
  return path.startsWith('/oauth/authorize?') ? { path, clear: `${NEXT}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } : null;
}

export async function token(env: Env, req: Request, now = Date.now()) {
  const form = await req.formData().catch(() => new FormData());
  const field = (k: string) => String(form.get(k) ?? '');
  const access = `pbk_${secret()}`, refresh = `pbr_${secret()}`, expires = now + ACCESS_SECONDS * 1000;
  const answer = () => json({ access_token: access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, refresh_token: refresh });

  if (field('grant_type') === 'refresh_token') {
    // One statement, so a refresh token works once however many arrive together
    const { meta } = await env.DB.prepare('UPDATE tokens SET hash = ?, refresh_hash = ?, expires_at = ? WHERE refresh_hash = ? AND client_id = ?')
      .bind(await hash(access), await hash(refresh), expires, await hash(field('refresh_token')), field('client_id')).run();
    return meta.changes ? answer() : refuse('invalid_grant', 'That refresh token is no longer good. Connect again.');
  }
  if (field('grant_type') !== 'authorization_code') return refuse('unsupported_grant_type', 'Use authorization_code or refresh_token.');

  // Taken out as it is read: a code works once
  const c = await env.DB.prepare('DELETE FROM oauth_codes WHERE hash = ? RETURNING *').bind(await hash(field('code')))
    .first<{ account_id: string; client_id: string; name: string; redirect_uri: string; challenge: string; expires_at: number }>();
  if (!c || c.expires_at <= now || c.client_id !== field('client_id') || c.redirect_uri !== field('redirect_uri') || (await hash(field('code_verifier'))) !== c.challenge) {
    return refuse('invalid_grant', 'That code is not good. Start again from the app.');
  }
  await env.DB.batch([
    env.DB.prepare('INSERT INTO tokens (id, account_id, name, hash, created_at, client_id, refresh_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), c.account_id, c.name, await hash(access), now, c.client_id, await hash(refresh), expires),
    // Apps connect afresh more often than people tidy up, so only the most recently used are kept
    env.DB.prepare(`DELETE FROM tokens WHERE account_id = ?1 AND client_id IS NOT NULL AND id NOT IN
      (SELECT id FROM tokens WHERE account_id = ?1 AND client_id IS NOT NULL ORDER BY COALESCE(last_used_at, created_at) DESC LIMIT ?2)`).bind(c.account_id, CONNECTIONS),
  ]);
  return answer();
}
