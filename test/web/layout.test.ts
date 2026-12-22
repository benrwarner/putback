import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problems, SIZES, start } from './browser';

let app: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { app = await start(); }, 120_000);
afterAll(() => app?.stop());

const SETS = [{ label: 'no parts', parts: 0 }, { label: '3 parts', parts: 3 }, { label: '45 parts', parts: 45 }, { label: '400 parts', parts: 400 }, { label: '45 long names', parts: 45, long: true }, { label: '400 long names', parts: 400, long: true }, { label: '45 parts, some reserved', parts: 45, reserve: true }, { label: '400 long names, some reserved', parts: 400, long: true, reserve: true }];

describe.each(SETS)('$label', ({ parts, long, reserve }) => {
  it.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('fits %s without scrolling, clipping or overlap', async (size) => {
    const mock = await app.mock({ parts, long });
    const { page, errors } = await app.page(size);
    try {
      // A plan holding parts adds a fourth block to the bar, rows to a project and lines to a part
      let planned: string | undefined;
      if (reserve) {
        const who = { actor: 'Claude' }, plan = await mock.service.createProject({ name: 'Night lamp with a motion sensor', status: 'planned' });
        for (const x of (await mock.service.listParts()).filter((p) => p.available > 2).slice(0, 6)) await mock.service.reserve(x.id, { projectId: plan.id, quantity: 2 }, who);
        planned = plan.id;
      }
      const project = planned ?? (await mock.service.listProjects())[0]?.id;
      const part = (await mock.service.listParts()).find((p) => !reserve || p.reserved > 0)?.id;
      const bad: Record<string, string[]> = {};
      const look = async (label: string, root?: string) => { await page.waitForTimeout(150); const p = await problems(page, root); if (p.length) bad[label] = p.slice(0, 6); };
      const views = ['/', '/map', '/find', '/find?q=zzz&status=low', '/projects', ...(project ? [`/projects/${project}`] : []), '/setup', '/setup/appearance', '/setup/features', '/setup/storage', '/setup/catalogs', '/setup/apps', '/setup/data'];
      for (const v of views) { await page.goto(mock.url + v); await page.locator('main > *').first().waitFor(); await look(v.replace(project ?? '-', ':id')); }
      await page.goto(mock.url);
      const next = page.getByRole('button', { name: 'Next page' });
      if (await next.isVisible()) { while (await next.isEnabled()) await next.click(); await look('last page of the wall'); }
      if (part) { await page.goto(`${mock.url}/?part=${part}`); await page.getByRole('dialog').getByText('available of').waitFor(); await look('part panel', '[role=dialog]'); await page.getByRole('button', { name: 'Restock' }).click(); await look('restock form', '[role=dialog]'); await page.getByRole('button', { name: 'Edit part' }).click(); await page.waitForTimeout(250); await look('edit form', '.wide-sheet'); }
      expect(bad).toEqual({});
      expect(errors).toEqual([]);
    } finally { await page.close(); await mock.stop(); }
  }, 90_000);
});

// the settings from Appearance that change how much room things need
const LOOKS = { 'larger text': { text: 'large' }, 'the largest text, round corners and big drawers': { text: 'xlarge', corners: 'round', drawers: 'big' }, 'small text and more drawers per page': { text: 'small', drawers: 'small' } };
const wear = (page: Page, { text, ...look }: Record<string, string>) => page.addInitScript(([t, l]) => { localStorage.setItem('putback-text', t!); localStorage.setItem('putback-look', l!); }, [text!, JSON.stringify(look)]);

describe.each(Object.entries(LOOKS))('with %s', (_, look) => {
  it.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('fits %s', async (size) => {
  const mock = await app.mock({ parts: 45, long: true });
  const { page, errors } = await app.page(size);
  try {
    await wear(page, look);
    const bad: Record<string, string[]> = {};
    for (const v of ['/', '/find', '/projects', '/setup', '/setup/appearance', '/setup/features', '/setup/storage', '/setup/data']) {
      await page.goto(mock.url + v); await page.locator('main > *').first().waitFor(); await page.waitForTimeout(150);
      const p = await problems(page); if (p.length) bad[v] = p.slice(0, 6);
    }
    await page.goto(`${mock.url}/?part=${(await mock.service.listParts())[0]!.id}`); await page.getByRole('dialog').getByText('available of').waitFor(); await page.waitForTimeout(250);
    const panel = await problems(page, '[role=dialog]'); if (panel.length) bad['part panel'] = panel.slice(0, 6);
    expect(bad).toEqual({});
    expect(errors).toEqual([]);
  } finally { await page.close(); await mock.stop(); }
}, 90_000);
});

it.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('first run fits %s', async (size) => {
  const mock = await app.mock({ setupDone: false });
  const { page } = await app.page(size);
  await page.goto(mock.url);
  await page.getByRole('button', { name: 'Open the wall' }).waitFor();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Larger' }).click();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Largest' }).click();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Choose features and storage' }).click();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Next' }).click();
  expect(await problems(page)).toEqual([]);
  await page.close(); await mock.stop();
}, 60_000);

it('shortens a long shelf name over a single drawer', async () => {
  const mock = await app.mock({ parts: 0 });
  const { page } = await app.page('390x844');
  try {
    for (const [name, shelf] of [['A', '1'], ['B', '1'], ['C', 'Garage cabinet by the back door']]) await mock.service.createPart({ name: name!, shelf: shelf!, bucket: '1', quantity: 1 }, { actor: 'You' });
    await page.goto(mock.url); await page.locator('.ledge').nth(1).waitFor();
    const r = await page.locator('.ledge span').last().evaluate((e) => { const b = e.getBoundingClientRect(), l = e.parentElement!.getBoundingClientRect(); return { right: b.right, ledge: l.right, screen: innerWidth, cut: e.scrollWidth > e.clientWidth, dots: getComputedStyle(e).textOverflow }; });
    expect(r.right).toBeLessThanOrEqual(r.ledge); expect(r.right).toBeLessThanOrEqual(r.screen); expect(r.dots).toBe('ellipsis');
  } finally { await page.close(); await mock.stop(); }
}, 30_000);

describe.each(['normal', 'xlarge'])('station mode with %s text', (text) => {
  it.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('fits %s', async (size) => {
    const mock = await app.mock({ parts: 45, long: true });
    const { page, errors } = await app.page(size);
    try {
      await wear(page, { text });
      const bad: Record<string, string[]> = {};
      for (const v of ['/?station', '/find', '/projects']) {
        await page.goto(mock.url + v);
        await page.locator('.station-clock').waitFor();
        await page.locator('main > *').first().waitFor();
        await page.waitForTimeout(300);
        const p = await problems(page);
        if (p.length) bad[v] = p.slice(0, 6);
      }
      expect(bad).toEqual({});
      expect(errors).toEqual([]);
    } finally { await page.close(); await mock.stop(); }
  }, 90_000);
});

describe('station mode', () => {
  it('starts from the header, shows who changed what, and can be left', async () => {
    const mock = await app.mock({ parts: 45 });
    const { page, errors } = await app.page('1920x1080');
    try {
      await page.goto(mock.url);
      await page.getByRole('button', { name: 'Station mode' }).click();
      await page.locator('.station-clock').waitFor();
      expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true);
      const part = (await mock.service.listParts()).find((p) => p.available > 2)!;
      await mock.service.usePart(part.id, { quantity: 1 }, { actor: 'Claude' });
      await page.locator('.station-news button').waitFor();
      expect(await page.locator('.station-news').textContent()).toContain(part.name);
      await page.getByRole('button', { name: 'Leave station mode' }).click();
      await page.locator('.station-clock').waitFor({ state: 'detached' });
      await page.reload();
      await page.getByRole('button', { name: 'Station mode' }).waitFor();
      expect(errors).toEqual([]);
    } finally { await page.close(); await mock.stop(); }
  }, 60_000);
});
