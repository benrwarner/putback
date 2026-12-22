export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  INVENTORY: DurableObjectNamespace;
  LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** Where people sign in: the billing Worker, which also hands out tokens to apps. */
  AUTH_URL?: string;
  /** Photos and 3D files each account may keep. */
  FILE_LIMIT_MB?: string;
}
/** Set by the front Worker after it has checked the token. A customer cannot send their own. */
export const ACCOUNT = 'x-pb-account', ENTITLED = 'x-pb-entitled';
