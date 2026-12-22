export interface Env {
  DB: D1Database;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  SESSION_SECRET?: string;
  PRICE_STORAGE?: string;
  PRICE_MCP?: string;
  PORTAL_CONFIG_ID?: string;
  PORTAL_LOGIN_URL?: string;
  ALLOW_LIVE?: string;
}

export const PLANS = {
  storage: { name: 'Cloud storage', blurb: 'Keep your parts, photos and 3D files with us instead of on your own disk.', price: 'PRICE_STORAGE' },
  mcp: { name: 'Cloud MCP access', blurb: 'Give your agent one address that works from anywhere, with no tunnel to set up.', price: 'PRICE_MCP' },
} as const;

export type Plan = keyof typeof PLANS;
export const isPlan = (v: unknown): v is Plan => typeof v === 'string' && Object.hasOwn(PLANS, v);

/** Why checkout is closed, or null when it is open. A live key also needs ALLOW_LIVE, so it can't charge by accident. */
export function closed(env: Env): string | null {
  if (!env.STRIPE_SECRET_KEY || !env.SESSION_SECRET || !env.PRICE_STORAGE || !env.PRICE_MCP) return 'not set up';
  if (/^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY) && env.ALLOW_LIVE !== 'true') return 'live key without ALLOW_LIVE';
  return null;
}
