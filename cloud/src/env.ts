export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  INVENTORY: DurableObjectNamespace;
  LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** Where people sign in: the billing Worker, which also hands out tokens to apps. */
  AUTH_URL?: string;
  /** The address people use. A browser arriving at the workers.dev one is sent there. */
  APP_URL?: string;
  /** The built web app, for people who sign in from a browser. */
  ASSETS?: Fetcher;
  /** The billing Worker, which serves the sign-in, plan and checkout pages under this address. */
  BILLING?: Fetcher;
  /**
   * "on" lets the hosted service ask EasyEDA for photos, maker names and exact 3D models. Off by default: EasyEDA's
   * terms are for personal use. A self-hosted putback is not affected by this.
   */
  EASYEDA?: string;
  /** Photos and 3D files each account may keep. */
  FILE_LIMIT_MB?: string;
}
/** Set by the front Worker after it has checked the token. A customer cannot send their own. */
export const ACCOUNT = 'x-pb-account', ENTITLED = 'x-pb-entitled';
