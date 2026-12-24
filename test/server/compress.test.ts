import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { boot } from './helpers.js';

describe('compression', () => {
  it('compresses a long parts list and leaves the live stream alone', async () => {
    const s = await boot();
    for (let i = 0; i < 10; i++) await s.part({ name: `Part ${i}`, quantity: 1 });
    const headers = { host: 'localhost', 'accept-encoding': 'gzip' };

    const list = await s.app.request('/api/v1/parts', { headers });
    expect(list.headers.get('content-encoding')).toBe('gzip');
    expect(JSON.parse(gunzipSync(Buffer.from(await list.arrayBuffer())).toString()).parts).toHaveLength(10);

    const events = await s.app.request('/api/v1/events', { headers });
    expect(events.headers.get('content-encoding')).toBeNull();
    await events.body!.cancel();
    await s.rt.stop();
  });
});
