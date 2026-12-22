import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** scrypt:<salt>:<hash>, no "$" so it survives compose files */
export function hashToken(token: string, salt = randomBytes(16)): Promise<string> {
  return new Promise((ok, no) => scrypt(token.normalize(), salt, 32, (e, key) => (e ? no(e) : ok(`scrypt:${salt.toString('base64url')}:${key.toString('base64url')}`))));
}
const sha = (s: string) => createHash('sha256').update(s).digest();
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
const YEAR = 365 * 24 * 3600;
const WINDOW = 60_000, MAX_WRONG = 20;

/** `secret` is the plain token (from env) or its scrypt hash. No secret means open. */
export class Auth {
  private good: Buffer | null = null;
  private wrong = new Map<string, { n: number; since: number; last: number }>();
  constructor(private secret: string | undefined) {}
  get required() { return !!this.secret; }

  /** "wait" = too many wrong tokens from this address in the last minute */
  async check(token: string, from = ''): Promise<'ok' | 'no' | 'wait'> {
    if (!this.secret) return 'ok';
    const digest = sha(token);
    if (this.good && same(this.good, digest)) return 'ok';
    const now = Date.now(), seen = this.wrong.get(from);
    const w = seen && now - seen.since < WINDOW ? seen : { n: 0, since: now, last: 0 };
    // Everyone behind a proxy shares one address, so slow guessing down to one a second instead of shutting the owner out
    if (w.n >= MAX_WRONG) { if (now - w.last < 1000) return 'wait'; w.last = now; }
    const [kind, salt] = this.secret.split(':');
    const ok = kind === 'scrypt' && salt
      ? same(sha(await hashToken(token, Buffer.from(salt, 'base64url'))), sha(this.secret))
      : same(sha(this.secret), digest);
    if (ok) { this.good = digest; return 'ok'; }
    w.n++; w.last = now;
    if (this.wrong.size > 1000) this.wrong.clear();
    this.wrong.set(from, w);
    return 'no';
  }

  /** Signed with the token itself, so sessions survive a restart and end when the token changes. */
  private sign(exp: string) { return createHmac('sha256', `partwall-session:${this.secret}`).update(exp).digest('base64url'); }
  session() { const exp = String(Math.floor(Date.now() / 1000) + YEAR); return { value: `${exp}.${this.sign(exp)}`, maxAge: YEAR }; }
  validSession(cookie: string | undefined): boolean {
    if (!this.secret) return true;
    const [exp, sig] = (cookie ?? '').split('.');
    return !!exp && !!sig && Number(exp) > Date.now() / 1000 && same(sha(sig), sha(this.sign(exp)));
  }
}
