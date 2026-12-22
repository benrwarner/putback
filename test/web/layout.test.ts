import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { problems, SIZES, start } from './browser';

let app: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { app = await start(); }, 120_000);
afterAll(() => app?.stop());

const SETS = [{ label: 'no parts', parts: 0 }, { label: '3 parts', parts: 3 }, { label: '45 parts', parts: 45 }, { label: '400 parts', parts: 400 }, { label: '45 long names', parts: 45, long: true }, { label: '400 long names', parts: 400, long: true }];

describe.each(SETS)('$label', ({ parts, long }) => {
  it.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('fits %s without scrolling, clipping or overlap', async (size) => {
    const mock = await app.mock({ parts, long });
    const { page, errors } = await app.page(size);
    try {
      const project = (await mock.service.listProjects())[0]?.id;
      const part = (await mock.service.listParts())[0]?.id;
      const bad: Record<string, string[]> = {};
      const look = async (label: string, root?: string) => { await page.waitForTimeout(150); const p = await problems(page, root); if (p.length) bad[label] = p.slice(0, 6); };
      const views = ['/', '/find', '/find?q=zzz&status=low', '/projects', ...(project ? [`/projects/${project}`] : []), '/setup', '/setup/features', '/setup/storage', '/setup/catalogs', '/setup/apps', '/setup/data'];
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

it.each(Object.keys(SIZES) as (keyof typeof SIZES)[])('first run fits %s', async (size) => {
  const mock = await app.mock({ setupDone: false });
  const { page } = await app.page(size);
  await page.goto(mock.url);
  await page.getByRole('button', { name: 'Next' }).waitFor();
  expect(await problems(page)).toEqual([]);
  await page.getByRole('button', { name: 'Next' }).click();
  expect(await problems(page)).toEqual([]);
  await page.close(); await mock.stop();
}, 60_000);
