export interface Env {
  DB: D1Database;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  EMAIL?: SendEmail;
  EMAIL_FROM?: string;
  PRICE_CLOUD?: string;
  PORTAL_CONFIG_ID?: string;
  PORTAL_LOGIN_URL?: string;
  ALLOW_LIVE?: string;
  /** The cloud addresses apps may ask to use. */
  CLOUD_URLS?: string;
  /** The address people use, served by cloud/, which passes these pages through. */
  APP_URL?: string;
  /** The hosted storage Worker's Purge entrypoint. Accounts can only be deleted when it is bound. */
  CLOUD?: { purge(account: string): Promise<void> };
}

export const PLANS = {
  cloud: { name: 'putback Cloud', blurb: 'Cloud storage for your parts, photos and 3D files, and cloud MCP access so your agent can reach them from anywhere.', price: 'PRICE_CLOUD' },
} as const;

export type Plan = keyof typeof PLANS;
export const isPlan = (v: unknown): v is Plan => typeof v === 'string' && Object.hasOwn(PLANS, v);

/** Sign-in needs somewhere to send the link from. */
export const canSignIn = (env: Env) => !!(env.EMAIL && env.EMAIL_FROM);

/** Why checkout is closed, or null when it is open. A live key also needs ALLOW_LIVE, so it can't charge by accident. */
export function closed(env: Env): string | null {
  if (!env.STRIPE_SECRET_KEY || !env.PRICE_CLOUD) return 'not set up';
  if (/^(sk|rk)_live_/.test(env.STRIPE_SECRET_KEY) && env.ALLOW_LIVE !== 'true') return 'live key without ALLOW_LIVE';
  return null;
}

/** A first payment is refunded in full when the account is deleted this soon after it, as the refund terms say. */
export const REFUND_DAYS = 14;
