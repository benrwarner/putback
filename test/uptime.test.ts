import { describe, expect, it } from 'vitest';
// @ts-expect-error plain script without types
import { checks, probe, report } from '../.github/scripts/uptime.mjs';

const down = [{ name: 'Website', url: 'https://putback.space/', problem: 'answered 500, expected 200' }];
const repo = (open: unknown[]) => {
  const calls: string[] = [];
  const api = async (method: string, path: string) => { calls.push(`${method} ${path.split('?')[0]}`); return method === 'GET' ? open : {}; };
  return { calls, run: (d: unknown[]) => report(d, { api, owner: 'me' }) };
};

describe('uptime check', () => {
  it('only reads storage when it has a token', () => {
    expect(checks({}).map((c: { name: string }) => c.name)).not.toContain('Cloud storage');
    expect(checks({ MONITOR_TOKEN: 'pbk_x' }).map((c: { name: string }) => c.name)).toContain('Cloud storage');
  });

  it('tries again before calling something down', async () => {
    const answers = [500, 200, 500, 500, 500];
    const fetch = async () => new Response('', { status: answers.shift() });
    expect(await probe({ url: 'x', status: 200 }, { fetch, wait: 0 })).toBeNull();
    expect(await probe({ url: 'x', status: 200 }, { fetch, wait: 0 })).toBe('answered 500, expected 200');
  });

  it('opens one issue, stays quiet while nothing changes, and closes it', async () => {
    const none = repo([]);
    expect(await none.run(down)).toBe('opened');
    expect(await none.run([])).toBe('fine');
    const open = repo([{ number: 7, body: '<!-- down: Website -->' }]);
    expect(await open.run(down)).toBe('unchanged');
    expect(await open.run([...down, { ...down[0], name: 'Cloud MCP' }])).toBe('updated');
    expect(await open.run([])).toBe('closed');
    expect(open.calls).toContain('PATCH /issues/7');
  });
});
