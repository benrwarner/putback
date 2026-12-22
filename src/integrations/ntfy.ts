import type { ConnectionDef, OptionField } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { ask } from './http.js';
import { agentMoves, link, notifier } from './notify.js';
import { httpUrl, settle } from './settings.js';

const options: OptionField[] = [
  { key: 'url', label: 'Server', type: 'url', default: 'https://ntfy.sh', help: 'Your own ntfy server, or leave it as is.' },
  { key: 'topic', label: 'Topic', type: 'text', required: true, placeholder: 'partwall-7f3k', help: 'On ntfy.sh anyone who knows the topic can read it, so pick something hard to guess.' },
  { key: 'token', label: 'Access token', type: 'secret', placeholder: 'tk_...', help: 'Only if your topic is protected.' },
  agentMoves,
];

/** Publish as JSON goes to the server root, not the topic: https://docs.ntfy.sh/publish/#publish-as-json */
export const ntfy: ConnectionDef = {
  id: 'ntfy', label: 'ntfy', runs: 'self-hosted', options,
  description: 'A message on your phone when a part runs low or out.',
  async create(o, ctx) {
    const s = settle('ntfy', options, o);
    const url = new URL('/', httpUrl('ntfy', s.text('url')));
    const topic = s.text('topic');
    if (!/^[-_A-Za-z0-9]{1,64}$/.test(topic)) throw new AppError('invalid', 'The ntfy topic can only have letters, numbers, - and _, up to 64 of them. Leave out the server address.');
    const token = s.text('token');
    return notifier('ntfy', o, s.on('agentMoves'), ctx, (n, signal) => ask('ntfy', url, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ topic, title: n.title, message: n.message, priority: { out: 4, low: 3, info: 2 }[n.urgency], tags: [{ out: 'rotating_light', low: 'warning', info: 'package' }[n.urgency]], click: link(ctx) }),
    }));
  },
};
