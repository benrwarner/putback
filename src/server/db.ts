import type { Store, StoreTx } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { Gate } from './util.js';

/**
 * The store the service talks to. The real one behind it can be missing (database not up yet) or
 * swapped while running. Writes wait during a swap; reads carry on.
 */
export class SwitchableStore implements Store {
  readonly writes = new Gate();
  private current: Store | null = null;
  private busy = new Map<Store, number>();
  offline = 'Storage is starting. Try again in a moment.';

  get(): Store | null { return this.current; }
  set(s: Store | null) { this.current = s; }
  private must(): Store {
    if (!this.current) throw new AppError('unavailable', this.offline);
    return this.current;
  }
  async init() {}
  async ping() { await this.must().ping(); }
  async close() { const s = this.current; this.current = null; if (s) await this.retire(s); }

  async tx<T>(fn: (t: StoreTx) => Promise<T>, opts?: { readonly?: boolean }): Promise<T> {
    const run = async () => {
      const s = this.must();
      this.busy.set(s, (this.busy.get(s) ?? 0) + 1);
      try { return await s.tx(fn, opts); } finally {
        const n = this.busy.get(s)! - 1;
        if (n) this.busy.set(s, n); else this.busy.delete(s);
      }
    };
    return opts?.readonly ? run() : this.writes.shared(run);
  }
  /** Close a store that is no longer current once its last readers are done. */
  async retire(s: Store) {
    for (let i = 0; i < 100 && this.busy.has(s); i++) await new Promise((r) => setTimeout(r, 50));
    await s.close();
  }
}
