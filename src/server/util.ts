import { AppError } from '../core/types.js';

export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new AppError('unavailable', `${what} did not answer within ${Math.round(ms / 1000)} seconds.`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e: unknown) => { clearTimeout(t); reject(e as Error); });
  });
}

/** Many `shared` at once, or one `exclusive` alone. Used so nothing is written while data is being moved. */
export class Gate {
  private active = 0;
  private closed: Promise<void> | null = null;
  private waiting: (() => void)[] = [];

  async shared<T>(fn: () => Promise<T>): Promise<T> {
    while (this.closed) await this.closed;
    this.active++;
    try { return await fn(); } finally { if (--this.active === 0) for (const w of this.waiting.splice(0)) w(); }
  }
  async exclusive<T>(fn: () => Promise<T>, waitMs = 15_000): Promise<T> {
    while (this.closed) await this.closed;
    let open!: () => void;
    this.closed = new Promise((r) => { open = r; });
    try {
      if (this.active) await withTimeout(new Promise<void>((r) => { this.waiting.push(r); }), waitMs, 'A change that is still being saved');
      return await fn();
    } finally { this.closed = null; open(); }
  }
}
