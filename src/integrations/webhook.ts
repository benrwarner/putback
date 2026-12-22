import { createHmac, randomUUID } from 'node:crypto';
import type { ConnectionDef, OptionField } from '../core/adapters.js';
import { AppError, type AppEvent } from '../core/types.js';
import { ask } from './http.js';
import { Outbox } from './outbox.js';
import { httpUrl, settle } from './settings.js';

const EVENTS: AppEvent['type'][] = ['movement', 'part.created', 'part.updated', 'part.deleted', 'project.created', 'project.updated', 'project.deleted', 'stock.low', 'stock.out', 'reset'];

const options: OptionField[] = [
  { key: 'url', label: 'Webhook address', type: 'url', required: true, placeholder: 'http://n8n.local:5678/webhook/partwall' },
  { key: 'secret', label: 'Signing secret', type: 'secret', help: 'Optional. Each request is signed with it, so the other side can check it came from here.' },
  { key: 'events', label: 'Only these events', type: 'text', placeholder: 'movement, stock.low, stock.out', help: `Leave empty for all. Choose from ${EVENTS.join(', ')}. "stock.*" also works.` },
];

/** Timestamp is part of what is signed, so an old request cannot be sent again later. */
export function sign(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

function pick(list: string): Set<string> {
  const wanted = list.split(/[\s,]+/).filter(Boolean);
  if (!wanted.length) return new Set(EVENTS);
  return new Set(wanted.flatMap((w) => {
    const hit = EVENTS.filter((e) => e === w || (w.endsWith('.*') && e.startsWith(w.slice(0, -1))));
    if (!hit.length) throw new AppError('invalid', `There is no event called "${w}". Choose from ${EVENTS.join(', ')}.`);
    return hit;
  }));
}

export const webhook: ConnectionDef = {
  id: 'webhook', label: 'Webhook', runs: 'self-hosted', options,
  description: 'Sends every change to n8n, Node-RED or your own script.',
  async create(o, ctx) {
    const s = settle('The webhook', options, o);
    const url = httpUrl('webhook', s.text('url'));
    const secret = s.text('secret');
    const wanted = pick(s.text('events'));

    const envelope = (type: string, data: object) => {
      const id = randomUUID();
      return { id, type, body: JSON.stringify({ id, type, at: new Date().toISOString(), app: { name: ctx.appName, url: ctx.publicUrl }, data }) };
    };
    // Signed per attempt: a delivery that waited out an outage must still carry a fresh timestamp.
    const post = (d: ReturnType<typeof envelope>, signal?: AbortSignal) => {
      const timestamp = String(Math.floor(Date.now() / 1000));
      return ask('The webhook', url, {
        method: 'POST', body: d.body, signal,
        headers: {
          'content-type': 'application/json', 'user-agent': 'Partwall', 'x-partwall-event': d.type, 'x-partwall-delivery': d.id, 'x-partwall-timestamp': timestamp,
          ...(secret && { 'x-partwall-signature': sign(secret, timestamp, d.body) }),
        },
      });
    };
    const outbox = new Outbox(post, { name: 'Webhook', log: ctx.log, firstRetryMs: Number(o.firstRetryMs) || undefined });
    return {
      async start() {},
      stop: () => outbox.stop(),
      async handle(e) {
        if (!wanted.has(e.type)) return;
        const { type, ...data } = e;
        outbox.push(envelope(type, data));
      },
      async test() { await post(envelope('test', { message: `Hello from ${ctx.appName}` })); return `Sent a test event to ${url.host}.`; },
      status: () => outbox.status(),
    };
  },
};
