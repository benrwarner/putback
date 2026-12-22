/** Sign-in links, browser sessions and access tokens. Every secret is random and only its hash is saved. */
import { ENTITLED } from './store';

const COOKIE = '__Host-pb';
const SESSION_SECONDS = 30 * 24 * 3600;
export const LINK_MINUTES = 15;
/** Sign-in emails allowed: per address in a link's lifetime, per network in an hour, and in total in a day. */
export const LIMITS = { email: 3, ip: 10, day: 200 };
export const MAX_TOKENS = 20;

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const secret = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export const hash = async (s: string) => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

export interface Account { id: string; email: string; customer_id: string | null }
export interface Token { id: string; name: string; created_at: number; last_used_at: number | null; /** set for an app that signed in by itself */ client_id: string | null }

export function cleanEmail(v: unknown): string | null {
  const email = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/.test(email) ? email : null;
}

/** Saves a new sign-in link and returns its secret, or null when a limit is reached. */
export async function createLink(db: D1Database, email: string, ip: string, now = Date.now(), confirms?: Confirms): Promise<string | null> {
  const token = secret();
  const [, , saved] = await db.batch([
    db.prepare('DELETE FROM login_links WHERE created_at < ?').bind(now - 24 * 3600_000),
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    // Counted and inserted in one statement, so requests sent together can't all slip under the limit
    db.prepare(`INSERT INTO login_links (hash, email, ip_hash, created_at, expires_at, purpose, account_id) SELECT ?1, ?2, ?3, ?4, ?5, ?11, ?12
      WHERE (SELECT COUNT(*) FROM login_links WHERE email = ?2 AND purpose IS ?11 AND created_at > ?6) < ?7
        AND (SELECT COUNT(*) FROM login_links WHERE ip_hash = ?3 AND created_at > ?8) < ?9
        AND (SELECT COUNT(*) FROM login_links) < ?10`)
      .bind(await hash(token), email, await hash(ip), now, now + LINK_MINUTES * 60_000, now - LINK_MINUTES * 60_000, LIMITS.email, now - 3600_000, LIMITS.ip, LIMITS.day, confirms?.purpose ?? null, confirms?.account ?? null),
  ]);
  return saved!.meta.changes ? token : null;
}

export const dropLink = async (db: D1Database, token: string) => db.prepare('DELETE FROM login_links WHERE hash = ?').bind(await hash(token)).run();

/** The address a link would sign in, without using the link up. Mail scanners open links. */
export async function peekLink(db: D1Database, token: string, now = Date.now()) {
  const row = await db.prepare('SELECT email FROM login_links WHERE hash = ? AND purpose IS NULL AND used_at IS NULL AND expires_at > ?').bind(await hash(token), now).first<{ email: string }>();
  return row?.email ?? null;
}

/** Uses a link once: makes the account if it is new and returns the session cookie. */
export async function useLink(db: D1Database, token: string, now = Date.now()): Promise<string | null> {
  const row = await db.prepare('UPDATE login_links SET used_at = ?1 WHERE hash = ?2 AND purpose IS NULL AND used_at IS NULL AND expires_at > ?1 RETURNING email').bind(now, await hash(token)).first<{ email: string }>();
  if (!row) return null;
  const session = secret();
  await db.batch([
    db.prepare('INSERT INTO accounts (id, email, created_at) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING').bind(crypto.randomUUID(), row.email, now),
    db.prepare('INSERT INTO sessions (hash, account_id, created_at, expires_at) SELECT ?, id, ?, ? FROM accounts WHERE email = ?').bind(await hash(session), now, now + SESSION_SECONDS * 1000, row.email),
  ]);
  return cookie(session, SESSION_SECONDS);
}

export interface Confirms { purpose: 'email' | 'delete'; account: string }

/** What a confirmation link would do, for the account it was made for only. */
export async function peekConfirmation(db: D1Database, token: string, account: string, now = Date.now()) {
  return db.prepare('SELECT email, purpose FROM login_links WHERE hash = ? AND account_id = ? AND used_at IS NULL AND expires_at > ?')
    .bind(await hash(token), account, now).first<{ email: string; purpose: Confirms['purpose'] }>();
}

/** Uses a confirmation link once. */
export async function useConfirmation(db: D1Database, token: string, account: string, now = Date.now()) {
  return db.prepare('UPDATE login_links SET used_at = ?1 WHERE hash = ?2 AND account_id = ?3 AND used_at IS NULL AND expires_at > ?1 RETURNING email, purpose')
    .bind(now, await hash(token), account).first<{ email: string; purpose: Confirms['purpose'] }>();
}

const cookie = (value: string, age: number) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
export const noCookie = () => cookie('', 0);

const sessionOf = (req: Request) => (req.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';

export async function accountFrom(db: D1Database, req: Request, now = Date.now()): Promise<Account | null> {
  const session = sessionOf(req);
  if (!session) return null;
  return db.prepare('SELECT a.id, a.email, a.customer_id FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.hash = ? AND s.expires_at > ?')
    .bind(await hash(session), now).first<Account>();
}

/** How this browser's session is saved, to keep it while ending the others. */
export const sessionHash = (req: Request) => hash(sessionOf(req));
export const signOut = async (db: D1Database, req: Request) => db.prepare('DELETE FROM sessions WHERE hash = ?').bind(await hash(sessionOf(req))).run();
export const signOutEverywhere = (db: D1Database, account: string) => db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(account).run();

export const tokens = async (db: D1Database, account: string) =>
  (await db.prepare('SELECT id, name, created_at, last_used_at, client_id FROM tokens WHERE account_id = ? ORDER BY created_at').bind(account).all<Token>()).results;

/** Returns the new token, which can't be read again, or null when the account has too many. */
export async function createToken(db: D1Database, account: string, name: string, now = Date.now()): Promise<string | null> {
  const token = `pbk_${secret()}`;
  const { meta } = await db.prepare('INSERT INTO tokens (id, account_id, name, hash, created_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM tokens WHERE account_id = ?2 AND client_id IS NULL) < ?6')
    .bind(crypto.randomUUID(), account, name, await hash(token), now, MAX_TOKENS).run();
  return meta.changes ? token : null;
}

export const revokeToken = (db: D1Database, account: string, id: string) => db.prepare('DELETE FROM tokens WHERE id = ? AND account_id = ?').bind(id, account).run();

/** Who a request's bearer token belongs to. The hosted storage and MCP services start here. */
export async function authenticate(db: D1Database, req: Request, now = Date.now()) {
  const token = /^Bearer (pbk_[\w-]{43})$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return null;
  const row = await db.prepare('UPDATE tokens SET last_used_at = ?1 WHERE hash = ?2 AND (expires_at IS NULL OR expires_at > ?1) RETURNING account_id').bind(now, await hash(token)).first<{ account_id: string }>();
  if (!row) return null;
  return { account: row.account_id, entitled: await entitled(db, row.account_id) };
}

/** Whether this account's plan lets it change things. */
export const entitled = async (db: D1Database, account: string) =>
  !!(await db.prepare(`SELECT 1 FROM subscriptions WHERE account_id = ? AND status IN (${ENTITLED.map(() => '?').join(',')})`).bind(account, ...ENTITLED).first());
