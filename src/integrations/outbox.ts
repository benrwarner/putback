import type { Logger } from '../core/adapters.js';
import { HttpError } from './http.js';

export interface OutboxSettings { name: string; log: Logger; max?: number; firstRetryMs?: number; longestRetryMs?: number; graceMs?: number }

/**
 * Sends one thing at a time, in order. While the other app is down, the newest `max` items wait in memory.
 * An app that is up but keeps refusing one item loses that item after a few tries, so it cannot block the rest.
 */
export class Outbox<T> {
  private waiting: T[] = [];
  private running: Promise<void> | null = null;
  private abort = new AbortController();
  private closing = false;
  private wake: (() => void) | null = null;
  private problem = '';
  private dropped = 0;

  constructor(private send: (item: T, signal: AbortSignal) => Promise<unknown>, private o: OutboxSettings) {}

  push(item: T) {
    if (this.closing) return;
    if (this.waiting.length >= (this.o.max ?? 200)) { this.waiting.shift(); this.dropped++; }
    this.waiting.push(item);
    this.running ??= this.run().finally(() => { this.running = null; });
  }

  status(): { state: 'ok' | 'error'; detail?: string } {
    if (!this.problem) return { state: 'ok' };
    const extra = [this.waiting.length && `${this.waiting.length} waiting`, this.dropped && `${this.dropped} dropped`].filter(Boolean).join(', ');
    return { state: 'error', detail: extra ? `${this.problem} ${extra}.` : this.problem };
  }

  /** Gives what is already queued a moment to leave, then cancels everything. */
  async stop() {
    this.closing = true;
    this.wake?.();
    if (this.running) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([this.running, new Promise((r) => { timer = setTimeout(r, this.o.graceMs ?? 2000); })]);
      clearTimeout(timer);
    }
    this.abort.abort();
    this.waiting = [];
    await this.running;
  }

  private async run() {
    while (this.waiting.length && !this.abort.signal.aborted) {
      const item = this.waiting.shift()!;
      for (let tries = 1; ; tries++) {
        try {
          await this.send(item, this.abort.signal);
          if (this.problem) this.o.log.info(`${this.o.name} is working again`);
          this.problem = ''; this.dropped = 0;
          break;
        } catch (e) {
          if (this.abort.signal.aborted) return;
          const message = (e as Error).message;
          if (message !== this.problem) this.o.log.warn(`${this.o.name}: ${message}`);
          this.problem = message;
          if (this.givesUp(e, tries)) { this.dropped++; break; }
          if (this.closing) return;
          await this.pause(tries, e);
          if (this.closing) return;
        }
      }
    }
  }

  private givesUp(e: unknown, tries: number) {
    if (!(e instanceof HttpError)) return true;
    const s = e.status;
    if (s === undefined || s === 429 || s === 502 || s === 503 || s === 504) return false;
    // n8n answers 404 for the moment between booting and registering its webhooks.
    if (s >= 500 || s === 404 || s === 408 || s === 425) return tries >= 6;
    return true;
  }

  private pause(tries: number, e: unknown) {
    const longest = this.o.longestRetryMs ?? 60_000;
    const backoff = Math.min((this.o.firstRetryMs ?? 1000) * 2 ** Math.min(tries - 1, 20), longest);
    const ms = Math.max(backoff, Math.min((e as HttpError).retryAfterMs ?? 0, 600_000));
    return new Promise<void>((resolve) => {
      const timer = setTimeout(done, ms);
      const self = this;
      function done() { clearTimeout(timer); self.wake = null; resolve(); }
      this.wake = done;
    });
  }
}
