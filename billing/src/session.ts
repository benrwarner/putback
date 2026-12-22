/** A signed cookie that names the billing account. It holds no personal data. */
const COOKIE = '__Host-pb';
const YEAR = 365 * 24 * 3600;
const enc = new TextEncoder();

const hmac = (secret: string) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function cookieFor(secret: string, account: string, now = Date.now()) {
  const body = `${account}.${Math.floor(now / 1000) + YEAR}`;
  const sig = b64(await crypto.subtle.sign('HMAC', await hmac(secret), enc.encode(body)));
  return `${COOKIE}=${body}.${sig}; Path=/; Max-Age=${YEAR}; HttpOnly; Secure; SameSite=Lax`;
}

export async function accountFrom(secret: string, req: Request, now = Date.now()): Promise<string | null> {
  const value = (req.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const [account, exp, sig] = (value ?? '').split('.');
  if (!account || !exp || !sig || Number(exp) * 1000 < now) return null;
  try {
    return (await crypto.subtle.verify('HMAC', await hmac(secret), unb64(sig), enc.encode(`${account}.${exp}`))) ? account : null;
  } catch {
    return null;
  }
}
