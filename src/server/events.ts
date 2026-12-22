import type { InventoryService } from '../core/service.js';

const KEEP_ALIVE = 25_000;
/** Server-sent events. Nothing runs until someone is listening. */
export class EventHub {
  private clients = new Set<() => void>();
  constructor(private service: InventoryService) {}
  get size() { return this.clients.size; }

  open(): Response {
    const enc = new TextEncoder();
    let close = () => {};
    const body = new ReadableStream<Uint8Array>({
      start: (ctl) => {
        const send = (s: string) => {
          // A phone that went to sleep stops reading; let it reconnect rather than buffer for it
          if ((ctl.desiredSize ?? 0) < -500) { close(); return; }
          try { ctl.enqueue(enc.encode(s)); } catch { close(); }
        };
        const off = this.service.on((e) => send(`event: change\ndata: ${JSON.stringify(e)}\n\n`));
        const timer = setInterval(() => send(': keep-alive\n\n'), KEEP_ALIVE);
        close = () => { off(); clearInterval(timer); if (this.clients.delete(close)) try { ctl.close(); } catch { /* already gone */ } };
        this.clients.add(close);
        send('retry: 3000\n: connected\n\n');
      },
      cancel: () => close(),
    });
    return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' } });
  }
  closeAll() { for (const c of [...this.clients]) c(); }
}
