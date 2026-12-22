import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { ConnectionManager } from '../../src/integrations/index.js';
import { context, FakeApp, reply, until, you } from './helpers.js';

it('the plugin in docs/CONNECTIONS.md works as written', async () => {
  const doc = await readFile(new URL('../../docs/CONNECTIONS.md', import.meta.url), 'utf8');
  const code = /<!-- test\/integrations\/docs\.test\.ts[^\n]*-->\n```js\n([\s\S]*?)```/.exec(doc)![1]!;
  const dir = await mkdtemp(join(tmpdir(), 'partwall-plugin-'));
  const app = await new FakeApp().up();
  const { ctx, service } = context();
  try {
    await writeFile(join(dir, 'mattermost.mjs'), code);
    const plugin = (await import(/* @vite-ignore */ pathToFileURL(join(dir, 'mattermost.mjs')).href)).default;
    expect(plugin.kind).toBe('connection');
    const m = new ConnectionManager([plugin.def], ctx);
    await m.apply([{ id: 'x', adapter: 'mattermost', label: 'Mattermost', enabled: true, options: { url: `${app.url}/hooks/abc` } }]);
    expect(m.status()).toEqual({ x: { state: 'ok' } });
    expect(await m.test('x')).toBe('Sent a message to Mattermost.');
    const p = await service.createPart({ name: 'Relay', quantity: 5, lowAt: 2 }, you);
    await service.usePart(p.id, { quantity: 4 }, you);
    await until(() => app.hits.length === 2);
    expect(app.hits.map((h) => h.json.text)).toEqual(['Partwall is connected', 'Relay: 1 left']);
    app.answer = (_h, res) => reply(res, 404, {});
    await expect(m.test('x')).rejects.toThrow(/answered 404/);
    expect(m.status().x!.state).toBe('error');
    await m.stop();
  } finally { await app.down(); await rm(dir, { recursive: true, force: true }); }
});
