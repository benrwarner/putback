import { it, expect } from 'vitest';
import { problems, start, SIZES } from './browser';
it('draws the shop from shelf names and from a photo, and lights a part\'s shelf, without scrolling', async () => {
  const app = await start();
  const bad: Record<string, string[]> = {};
  try {
    for (const size of ['1440x900', '390x844', '1024x768'] as const) {
      const mock = await app.mock({ parts: 45 });
      const { page, errors } = await app.page(size);
      const look = async (label: string, root?: string) => { await page.waitForTimeout(400); const p = await problems(page, root); if (p.length) bad[`${size} ${label}`] = p.slice(0, 6); };
      await page.goto(mock.url + '/map'); await page.getByText('Draw your shop').waitFor(); await look('empty');
      await page.getByRole('button', { name: 'Start from my shelf names' }).click(); await page.locator('.spot').first().waitFor(); await look('map');
      const part = (await mock.service.listParts()).find((p) => p.shelf === '2')!;
      await page.goto(`${mock.url}/?part=${part.id}`); await page.getByRole('button', { name: 'Show on map' }).click(); await page.locator('.spot.is-lit').waitFor(); await look('found');
      await page.getByRole('button', { name: 'Edit' }).click(); await page.locator('.map-stage.is-editing').waitFor(); await page.locator('.spot').nth(1).click(); await look('edit');
      // a photo unit: draw a plain shop rack and use it
      const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 900; c.height = 1100; const g = c.getContext('2d')!; g.fillStyle = '#8a7f72'; g.fillRect(0, 0, 900, 1100); g.fillStyle = '#4a3f33'; for (const x of [70, 800]) g.fillRect(x, 40, 30, 1040); for (const y of [260, 520, 780, 1040]) { g.fillStyle = '#c9a66b'; g.fillRect(70, y, 760, 30); for (let i = 0; i < 4; i++) { g.fillStyle = ['#b3452f', '#2f6db3', '#4d8a4a', '#d9d4ca'][(i + y) % 4]!; g.fillRect(130 + i * 170, y - 150, 130, 150); } } return c.toDataURL('image/png').split(',')[1]!; });
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page.getByRole('button', { name: 'New unit' }).click(); await page.getByLabel('Name').fill('Garage rack'); await page.getByLabel('Photo', { exact: true }).setInputFiles({ name: 'rack.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }); await look('add', '[role=dialog]');
      await page.getByRole('button', { name: 'Add it' }).click(); await page.locator('.map-stage.is-editing img').waitFor(); await page.waitForTimeout(400);
      const stage = (await page.locator('.map-stage').boundingBox())!;
      await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height * 0.19);
      await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height * 0.05); // lets go of the first
      await page.mouse.move(stage.x + stage.width * 0.12, stage.y + stage.height * 0.33); await page.mouse.down(); await page.mouse.move(stage.x + stage.width * 0.88, stage.y + stage.height * 0.46, { steps: 8 }); await page.mouse.up();
      expect(await page.locator('.spot').count()).toBe(2);
      await look('photo-edit');
      await page.getByRole('button', { name: 'Save' }).click(); await page.getByRole('button', { name: 'Edit' }).waitFor(); await look('photo-map');
      const saved = await mock.service.mapUnits();
      expect(saved.map((u) => [u.name, u.spots.length, !!u.imageKey])).toEqual([['My shelves', 5, false], ['Garage rack', 2, true]]);
      expect(errors).toEqual([]);
      await page.close(); await mock.stop();
    }
  } finally { await app.stop(); }
  expect(bad).toEqual({});
}, 200_000);
