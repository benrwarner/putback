export interface Env {
  DB: D1Database;
  FILES: R2Bucket;
  INVENTORY: DurableObjectNamespace;
  LIMITER?: { limit(o: { key: string }): Promise<{ success: boolean }> };
  /** Photos and 3D files each account may keep. */
  FILE_LIMIT_MB?: string;
}
/** Set by the front Worker after it has checked the token. A customer cannot send their own. */
export const ACCOUNT = 'x-pb-account', ENTITLED = 'x-pb-entitled';
