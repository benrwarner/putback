import type { Connection, ConnectionContext, OptionField, Options } from '../core/adapters.js';
import type { AppEvent, Movement, PartView } from '../core/types.js';
import { Outbox } from './outbox.js';
import { byAgent, left, sentence } from './words.js';

export interface Notice { title: string; message: string; urgency: 'out' | 'low' | 'info' }

export const agentMoves: OptionField = { key: 'agentMoves', label: 'Also tell me when an agent moves parts', type: 'boolean', default: false };

const LINES = 10;

/** Turns a burst of events into one message: waits for a quiet moment, but never longer than `longest`. */
export function notifier(name: string, o: Options, tellMoves: boolean, ctx: ConnectionContext, post: (n: Notice, signal?: AbortSignal) => Promise<unknown>): Connection {
  // These two are not in the settings form; the defaults suit people, and tests need them short.
  const quiet = Number(o.quietMs) || 5_000;
  const longest = quiet * 12;
  const outbox = new Outbox(post, { name, log: ctx.log, max: 20, firstRetryMs: Number(o.firstRetryMs) || undefined });
  const stock = new Map<string, PartView>();
  let moves: Movement[] = [];
  let timer: NodeJS.Timeout | undefined;
  let since = 0;

  const flush = () => {
    clearTimeout(timer); timer = undefined; since = 0;
    const notice = compose([...stock.values()], moves);
    stock.clear(); moves = [];
    if (notice) outbox.push(notice);
  };
  const soon = () => {
    since ||= Date.now();
    clearTimeout(timer);
    timer = setTimeout(flush, Math.max(0, Math.min(quiet, since + longest - Date.now())));
  };
  /** A part that was refilled before the message went out is no longer news. */
  const refresh = (p: PartView) => { if (stock.has(p.id)) { if (p.status === 'ok') stock.delete(p.id); else stock.set(p.id, p); } };

  return {
    async start() {},
    async stop() { if (timer) flush(); await outbox.stop(); },
    async handle(e: AppEvent) {
      if (e.type === 'stock.low' || e.type === 'stock.out') { stock.set(e.part.id, e.part); soon(); }
      else if (e.type === 'part.updated') refresh(e.part);
      else if (e.type === 'part.deleted') stock.delete(e.partId);
      else if (e.type === 'reset') stock.clear();
      else if (e.type === 'movement') {
        refresh(e.part);
        if (tellMoves && byAgent(e.movement)) { moves.push(e.movement); soon(); }
      }
    },
    async test() {
      await post({ title: `${ctx.appName} is connected`, message: 'You will hear from it when a part runs low or runs out.', urgency: 'info' });
      return `Sent a test message through ${name}. Check that it arrived.`;
    },
    status: () => outbox.status(),
  };
}

export function compose(stock: PartView[], moves: Movement[]): Notice | null {
  const out = stock.filter((p) => p.status === 'out');
  const low = stock.filter((p) => p.status === 'low');
  const only = stock.length === 1 && !moves.length ? stock[0]! : null;
  if (only) return { title: `${only.name} is ${only.status === 'out' ? 'out' : 'running low'}`, message: `${left(only)}.`, urgency: only.status === 'out' ? 'out' : 'low' };

  const lines = [...out, ...low].map((p) => `${p.name}: ${p.status === 'out' ? 'out' : 'running low'}, ${left(p).replace(/^None/, 'none')}`).concat(moves.map(sentence));
  if (!lines.length) return null;
  const parts = (n: number) => `${n} part${n === 1 ? '' : 's'}`;
  const title = out.length && low.length ? `${parts(out.length)} out, ${low.length} running low`
    : out.length ? `${parts(out.length)} out`
    : low.length ? `${parts(low.length)} running low`
    : `Parts moved by ${[...new Set(moves.map((m) => m.actor))].slice(0, 3).join(', ')}`;
  const message = lines.length > LINES ? [...lines.slice(0, LINES), `and ${lines.length - LINES} more`].join('\n') : lines.join('\n');
  return { title, message, urgency: out.length ? 'out' : low.length ? 'low' : 'info' };
}

/** Links in notifications must be absolute; publicUrl can be empty before setup is finished. */
export const link = (ctx: ConnectionContext) => (/^https?:\/\//i.test(ctx.publicUrl) ? ctx.publicUrl : undefined);
