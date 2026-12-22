import type { ConnectionDef, OptionField } from '../core/adapters.js';
import { ask } from './http.js';
import { agentMoves, link, notifier } from './notify.js';
import { httpUrl, settle, under } from './settings.js';

const options: OptionField[] = [
  { key: 'url', label: 'Server', type: 'url', required: true, placeholder: 'http://gotify.local:8080' },
  { key: 'token', label: 'App token', type: 'secret', required: true, help: 'In Gotify, open Apps, create one, and copy its token. A client token will not work.' },
  agentMoves,
];

/** POST /message, see docs/spec.json in github.com/gotify/server */
export const gotify: ConnectionDef = {
  id: 'gotify', label: 'Gotify', runs: 'self-hosted', options,
  description: 'A message from your Gotify server when a part runs low or out.',
  async create(o, ctx) {
    const s = settle('Gotify', options, o);
    const url = under(httpUrl('Gotify', s.text('url')), 'message');
    const token = s.text('token');
    return notifier('Gotify', o, s.on('agentMoves'), ctx, (n, signal) => ask('Gotify', url, {
      method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-gotify-key': token },
      body: JSON.stringify({ title: n.title, message: n.message, priority: { out: 8, low: 5, info: 2 }[n.urgency], ...(link(ctx) && { extras: { 'client::notification': { click: { url: link(ctx) } } } }) }),
    }));
  },
};
