import type { ConnectionDef, OptionField } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { ask } from './http.js';
import { agentMoves, link, notifier } from './notify.js';
import { httpUrl, settle } from './settings.js';

const options: OptionField[] = [
  // The address itself is the password, so it is treated as one.
  { key: 'url', label: 'Webhook address', type: 'secret', required: true, placeholder: 'https://discord.com/api/webhooks/...', help: 'In Discord: channel settings, Integrations, Webhooks, Copy webhook URL.' },
  agentMoves,
];

const plain = (s: string) => s.replace(/[\\*_~`|>[\]#]/g, '\\$&');

export const discord: ConnectionDef = {
  id: 'discord', label: 'Discord', runs: 'cloud', options,
  description: 'A message in a channel when a part runs low or out.',
  async create(o, ctx) {
    const s = settle('Discord', options, o);
    const url = httpUrl('Discord', s.text('url'));
    if (!url.pathname.includes('/api/webhooks/')) throw new AppError('invalid', 'That is not a Discord webhook address. It should start with https://discord.com/api/webhooks/.');
    // Without wait=true Discord answers before checking the message.
    url.searchParams.set('wait', 'true');
    const home = link(ctx);
    // Discord turns down links to bare names such as http://localhost, and with them the whole message.
    const open = home && new URL(home).hostname.includes('.') ? home : undefined;
    return notifier('Discord', o, s.on('agentMoves'), ctx, (n, signal) => ask('Discord', url, {
      method: 'POST', signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ allowed_mentions: { parse: [] }, embeds: [{ title: plain(n.title).slice(0, 256), description: plain(n.message).slice(0, 4096), url: open, color: { out: 0xb3261e, low: 0xf4b811, info: 0x1d6fa5 }[n.urgency] }] }),
    }));
  },
};
