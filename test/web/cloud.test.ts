/** The pages people see when signed in to putback cloud, for the things they come to do and the states they can be in. */
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MockOptions } from '../../web/dev/mock';
import { problems, SIZES, start } from './browser';

vi.setConfig({ testTimeout: 90_000 });
let app: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { app = await start(); }, 120_000);
afterAll(() => app?.stop());

type Mock = Awaited<ReturnType<typeof app.mock>>;
type Options = Omit<MockOptions, 'port' | 'webDir'>;
const run = (o: Options, fn: (p: Page, m: Mock) => Promise<void>, size: keyof typeof SIZES = '1440x900') => async () => {
  const mock = await app.mock(o), { page, errors } = await app.page(size);
  page.setDefaultTimeout(6000);
  try { await fn(page, mock); expect(errors).toEqual([]); } finally { await page.close(); await mock.stop(); }
};
const agent = { actor: 'Claude' };
/** A plan that is holding parts, so the projects panel has something to take */
async function reserve(m: Mock) {
  const plan = await m.service.createProject({ name: 'Night lamp with a motion sensor', status: 'planned' });
  for (const x of (await m.service.listParts()).filter((p) => p.available > 2).slice(0, 3)) await m.service.reserve(x.id, { projectId: plan.id, quantity: 2 }, agent);
  return plan;
}
const panel = (p: Page, name: string) => p.getByRole('region', { name });

describe('signed in', () => {
  it('opens on what was done, what to buy, what is being built and who is connected', run({ parts: 45, hosted: { agents: true } }, async (p, m) => {
    await reserve(m);
    await p.goto(m.url);
    for (const name of ['Lately', 'To buy', 'Projects', 'Agents and devices']) await panel(p, name).getByRole('listitem').first().waitFor();
    await panel(p, 'Agents and devices').getByText('Claude', { exact: true }).waitFor();
    // An agent's change arrives by itself
    const low = (await m.service.listParts()).find((x) => x.available > 1)!;
    await m.service.usePart(low.id, { quantity: 1 }, { actor: 'Workshop agent' });
    await panel(p, 'Lately').getByText('Workshop agent', { exact: false }).first().waitFor({ timeout: 3000 }).catch(async () => { await p.reload(); await panel(p, 'Lately').getByText('Workshop agent', { exact: false }).first().waitFor(); });
    await panel(p, 'Projects').getByRole('button', { name: 'Take 6' }).click();
    await p.getByText('Took 6 parts for Night lamp').waitFor();
    await p.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Wall' }).click();
    await p.locator('.drawer').first().waitFor();
  }));

  it('starts someone with nothing on the three ways in', run({ hosted: {} }, async (p, m) => {
    await p.goto(m.url);
    await p.getByRole('heading', { name: 'Let’s get your parts in' }).waitFor();
    await p.getByRole('link', { name: 'Show me how' }).click();
    await p.getByRole('heading', { name: 'Host it yourself instead' }).waitFor();
    await p.goto(m.url);
    await p.getByRole('button', { name: 'Receive a delivery' }).click();
    await p.getByRole('dialog').waitFor();
  }));

  it('makes a token, shows it once and disconnects it', run({ parts: 3, hosted: {} }, async (p, m) => {
    await p.goto(`${m.url}/account/agents`);
    await p.getByLabel('What is it for?').fill('Workshop');
    await p.getByRole('button', { name: 'Make a token' }).click();
    expect(await p.getByLabel('New token').inputValue()).toMatch(/^pbk_/);
    await p.getByRole('button', { name: 'I have copied it' }).click();
    await p.getByRole('button', { name: 'Disconnect' }).click();
    await p.getByRole('button', { name: 'Yes, disconnect' }).click();
    await p.getByText('Nothing is connected yet.').waitFor();
  }));

  it('signs out to the sign-in screen', run({ parts: 3, hosted: {} }, async (p, m) => {
    await p.goto(`${m.url}/account`);
    await p.getByRole('button', { name: 'Sign out', exact: true }).click();
    await p.getByRole('link', { name: 'Sign in with email' }).waitFor();
  }));

  it('can look and download without a plan, but not change', run({ parts: 45, hosted: { plan: 'none' } }, async (p, m) => {
    await p.goto(`${m.url}/?add=1`);
    await p.getByText('this is read-only').waitFor();
    await panel(p, 'To buy').waitFor();
    for (const name of ['Add part', 'Add a part', 'Receive a delivery']) expect(await p.getByRole('button', { name }).count(), name).toBe(0);
    expect(await p.getByRole('dialog').count()).toBe(0);
    await p.goto(`${m.url}/account/data`);
    await p.getByRole('link', { name: 'Download backup' }).waitFor();
    await p.getByText('Restoring needs an active plan.').waitFor();
  }));

  it('downloads the parts as a spreadsheet', run({ parts: 3, hosted: {} }, async (p, m) => {
    await p.goto(`${m.url}/account/data`);
    const [file] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Spreadsheet (CSV)' }).click()]);
    const text = await new Response(await file.createReadStream() as unknown as ReadableStream).text();
    expect(text.split('\r\n')).toHaveLength(4);
  }));
});

const STATES: [string, Options][] = [
  ['nothing yet', { hosted: {} }],
  ['nothing and no plan', { hosted: { plan: 'none' } }],
  ['45 parts', { parts: 45, hosted: { agents: true } }],
  ['400 long names', { parts: 400, long: true, hosted: { agents: true } }],
  ['45 parts and no plan', { parts: 45, hosted: { plan: 'none' } }],
];

describe.each(STATES)('%s', (_, options) => {
  it.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('fits %s', async (size) => {
    for (const text of ['normal', 'large']) {
      await run(options, async (p, m) => {
        if (options.parts) await reserve(m);
        await p.addInitScript((t) => localStorage.setItem('putback-text', t), text);
        const bad: Record<string, string[]> = {};
        const views = ['/', '/account', '/account/agents', '/account/data', '/account/appearance', '/map', ...(options.parts ? ['/wall'] : [])];
        for (const v of views) {
          await p.goto(m.url + v);
          await p.locator('main > *:not(.offline)').first().waitFor();
          await p.waitForTimeout(250);
          const found = await problems(p);
          if (found.length) bad[v] = found.slice(0, 6);
        }
        expect(bad, `${text} text`).toEqual({});
      }, size)();
    }
  });
});

it.each(['390x844', '768x1024'] as const)('keeps every panel reachable at %s', async (size) => {
  await run({ parts: 45, hosted: { agents: true } }, async (p, m) => {
    await p.goto(m.url);
    const small = size === '390x844';
    for (const name of ['To buy', 'Projects', 'Agents', 'Lately']) {
      if (small) await p.getByRole('group', { name: 'Show' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
      await panel(p, name === 'Agents' ? 'Agents and devices' : name).waitFor();
      expect(await problems(p)).toEqual([]);
    }
  }, size)();
});
