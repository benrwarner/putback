import { deflateSync } from 'node:zlib';
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MockOptions } from '../../web/dev/mock';
import { start } from './browser';

vi.setConfig({ testTimeout: 30_000 });
let app: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { app = await start(); }, 120_000);
afterAll(() => app?.stop());

type Mock = Awaited<ReturnType<typeof app.mock>>;
const run = (o: Omit<MockOptions, 'port' | 'webDir'>, fn: (p: Page, m: Mock) => Promise<void>, size: Parameters<typeof app.page>[0] = '1440x900') => async () => {
  const mock = await app.mock(o), { page, errors } = await app.page(size);
  page.setDefaultTimeout(6000);
  try { await fn(page, mock); expect(errors).toEqual([]); } finally { await page.close(); await mock.stop(); }
};
const drawer = (p: Page, name: string) => p.locator('.drawer', { hasText: name }).first();
const results = (p: Page) => p.locator('#results [role=option]');
const part = async (m: Mock, q: string) => (await m.service.listParts({ q }))[0]!;
/** A real PNG of any size, so the browser has something to shrink */
function png(w: number, h: number) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => { const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc((w * 3 + 1) * h))), chunk('IEND', Buffer.alloc(0))]);
}

describe('moving stock', () => {
  it('uses a part in a project, says so, and undoes it', run({ parts: 45 }, async (p, m) => {
    await p.goto(m.url);
    await drawer(p, 'NE555 timer').click();
    const panel = p.getByRole('dialog');
    await panel.getByRole('button', { name: 'Use', exact: true }).click();
    await panel.getByLabel('For').selectOption({ label: 'Greenhouse' });
    await panel.getByRole('button', { name: 'One more' }).click();
    await panel.getByRole('button', { name: 'Use 2', exact: true }).click();
    await panel.getByText('Used 2 NE555 timer in Greenhouse').waitFor();
    expect(await part(m, 'NE555')).toMatchObject({ available: 12, inUse: 2 });
    await p.locator('.drawer.is-moving .who', { hasText: 'You used 2' }).waitFor();
    await panel.getByRole('button', { name: 'Undo' }).click();
    await panel.getByText('Undone').waitFor();
    expect(await part(m, 'NE555')).toMatchObject({ available: 14, inUse: 0 });
  }));
  it('puts back from the right place when a part is out in several', run({ parts: 45 }, async (p, m) => {
    const id = (await part(m, 'ESP32-DEVKITC')).id;
    await p.goto(`${m.url}/?part=${id}`);
    const panel = p.getByRole('dialog');
    await panel.getByRole('button', { name: 'Put back', exact: true }).click();
    await panel.getByLabel('From').selectOption({ label: 'On the bench (3)' });
    await panel.getByRole('button', { name: 'Put back 3' }).click();
    await panel.getByText('Put back 3 ESP32 DevKit').waitFor();
    expect((await m.service.getPart(id)).usedIn).toHaveLength(2);
  }));
  it('restocks, counts and marks as used up', run({ parts: 45 }, async (p, m) => {
    await p.goto(`${m.url}/?part=${(await part(m, 'LM358')).id}`);
    const panel = p.getByRole('dialog'), num = (l: string) => panel.locator('.act-form').getByRole('textbox', { name: l });
    await panel.getByRole('button', { name: 'Restock' }).click(); await num('How many').fill('20'); await panel.getByRole('button', { name: 'Restock 20' }).click(); await panel.getByText('Restocked 20 LM358 op amp').waitFor();
    await panel.getByRole('button', { name: 'Used up' }).click(); await panel.getByRole('button', { name: 'Used up 1' }).click(); await panel.getByText('Used up 1 LM358 op amp').waitFor();
    await panel.getByRole('button', { name: 'Count' }).click(); await num('In the drawer').fill('0'); await panel.getByRole('button', { name: 'Set to 0' }).click(); await panel.getByText('Counted LM358 op amp: 0').waitFor();
    expect(await part(m, 'LM358')).toMatchObject({ quantity: 0, status: 'out' });
  }));
  it('slides the drawer when an agent moves something, and tells you when it is on another page', run({ parts: 400 }, async (p, m) => {
    await p.goto(m.url);
    await drawer(p, 'ATtiny85').waitFor();
    await m.service.usePart((await part(m, 'ATtiny85')).id, { quantity: 2 }, { actor: 'Claude' });
    await p.locator('.drawer.is-moving .who', { hasText: 'Claude used 2' }).waitFor();
    const all = await m.service.listParts({ sort: 'location' });
    await m.service.restock(all.at(-1)!.id, { quantity: 5 }, { actor: 'Claude' });
    await p.locator('.toast', { hasText: `Claude restocked 5: ${all.at(-1)!.name}` }).waitFor();
  }));
  it('refreshes on focus when live updates are off', run({ parts: 3, features: { live: false } }, async (p, m) => {
    await p.goto(m.url);
    await drawer(p, '10k resistor').waitFor();
    await m.service.restock((await part(m, '10k resistor')).id, { quantity: 20 }, { actor: 'Claude' });
    await p.evaluate(() => dispatchEvent(new Event('focus')));
    await p.locator('.drawer .count', { hasText: '500' }).waitFor();
  }));
  it('puts everything back from a project', run({ parts: 45 }, async (p, m) => {
    await p.goto(`${m.url}/projects`);
    await p.getByRole('link', { name: /^Telescope mount/ }).click();
    const row = p.locator('.held-row', { hasText: 'M3 nut' });
    await row.getByRole('button', { name: 'Put back' }).click();
    await row.waitFor({ state: 'detached' });
    expect((await part(m, 'M3 nut')).inUse).toBe(0);
    await p.getByRole('button', { name: 'Add a part' }).click();
    await p.getByLabel('Find a part').fill('ne555'); await p.keyboard.press('Enter');
    await p.getByRole('dialog').getByRole('button', { name: 'Use 1' }).click();
    await p.locator('.held-row', { hasText: 'NE555' }).waitFor();
  }));
});

describe('finding', () => {
  it('works from the keyboard and keeps filters in the address', run({ parts: 45 }, async (p, m) => {
    await p.goto(m.url);
    await drawer(p, '10k resistor').waitFor();
    await p.keyboard.press('/');
    await p.waitForURL('**/find');
    await p.keyboard.type('sensor');
    await expect.poll(() => results(p).count()).toBe(4);
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('Enter');
    await p.getByRole('dialog', { name: 'BME280 sensor' }).waitFor();
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    expect(new URL(p.url()).search).toBe('?q=sensor');
    await p.getByRole('button', { name: 'Low', exact: true }).click();
    expect(new URL(p.url()).searchParams.get('status')).toBe('low');
    await p.reload();
    await expect.poll(() => results(p).count()).toBe(2);
  }));
  it('opens Find with the filter from a metric', run({ parts: 45 }, async (p, m) => {
    await p.goto(m.url);
    await p.getByRole('link', { name: /running low/ }).click();
    await expect.poll(() => results(p).count()).toBe(6);
  }));
  it('takes a scanned bag label: opens a part you own, offers one you do not', run({ parts: 45 }, async (p, m) => {
    await m.service.createPart({ name: 'My 10k', partNumber: '0603WAF1002T5E', quantity: 5 }, { actor: 'You' });
    await p.goto(`${m.url}/find`);
    await results(p).first().waitFor();
    await p.keyboard.type('{pbn:PICK1,pc:C25804,qty:100}'); await p.keyboard.press('Enter');
    await p.getByRole('dialog', { name: 'My 10k' }).waitFor();
  }));
});

describe('adding', () => {
  it('finds the exact part from a bag label and fills in how many', run({ parts: 3 }, async (p, m) => {
    await p.goto(m.url);
    await p.getByRole('button', { name: 'Add part' }).click();
    await p.getByLabel('Part number, catalog number or name').fill('{pc:C25804,qty:100}'); await p.keyboard.press('Enter');
    const box = p.getByRole('dialog');
    await box.getByText('Is this the part?').waitFor();
    await box.getByLabel('Shelf').fill('7'); await box.getByLabel('Bucket').fill('3');
    await box.getByRole('button', { name: 'Add 100' }).click();
    await p.getByText('Added 10k 0603 resistor').waitFor();
    expect(await part(m, 'C25804')).toMatchObject({ quantity: 100, shelf: '7', bucket: '3' });
  }));
  it('goes straight to the form when lookup is off, guesses the kind, and shrinks the photo', run({ parts: 0, features: { lookup: false } }, async (p, m) => {
    await p.goto(m.url);
    await p.getByRole('button', { name: 'Add your first part' }).click();
    await p.getByLabel('Name').fill('NEMA 17 stepper');
    expect(await p.getByLabel('Kind').inputValue()).toBe('motor');
    await p.locator('input[type=file]').setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: png(3000, 2000) });
    await p.getByAltText('The photo for this part').waitFor();
    const sent = p.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/image'));
    await p.getByRole('dialog').getByRole('button', { name: 'Add part' }).click();
    expect((await sent).headers()['content-type']).toMatch(/image\/(webp|jpeg)/);
    const img = p.locator('.drawer img');
    await img.waitFor();
    expect(await img.evaluate((i: HTMLImageElement) => i.decode().then(() => [i.naturalWidth, i.naturalHeight]))).toEqual([1400, 933]);
  }));
  it('loads sample parts into an empty wall', run({ parts: 0 }, async (p, m) => {
    await p.goto(m.url);
    await p.getByRole('button', { name: 'Load sample parts' }).click();
    await expect.poll(() => p.locator('.drawer').count()).toBe(45);
  }));
});

describe('the panel for people without a mouse', () => {
  it('keeps focus inside, closes on Escape and gives focus back', run({ parts: 45 }, async (p, m) => {
    await p.goto(m.url);
    await drawer(p, '10k resistor').focus();
    await p.keyboard.press('ArrowRight');
    expect(await p.evaluate(() => document.activeElement?.getAttribute('title'))).toBe('4.7k resistor');
    await p.keyboard.press('Enter');
    await p.getByRole('dialog').getByRole('button', { name: 'Edit part' }).waitFor();
    for (let i = 0; i < 40; i++) { await p.keyboard.press(i % 3 ? 'Tab' : 'Shift+Tab'); expect(await p.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true); }
    await p.getByRole('button', { name: 'Edit part' }).click();
    await p.getByRole('dialog', { name: 'Edit part' }).waitFor();
    await p.keyboard.press('Escape');
    expect(await p.getByRole('dialog').count()).toBe(1);
    await p.keyboard.press('Escape');
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    expect(await p.evaluate(() => document.activeElement?.getAttribute('title'))).toBe('4.7k resistor');
  }));
  it('does not slide when motion is off or unwanted', run({ parts: 3, features: { motion: false } }, async (p, m) => {
    await p.goto(m.url);
    await drawer(p, '10k resistor').waitFor();
    await m.service.usePart((await part(m, '10k resistor')).id, { quantity: 1 }, { actor: 'Claude' });
    await p.locator('.is-moving').waitFor();
    expect(await p.locator('.is-moving').evaluate((e) => getComputedStyle(e).animationName)).toBe('none');
  }));
});

describe('setup', () => {
  it('finishes the first run in one click', run({ parts: 0, setupDone: false }, async (p, m) => {
    await p.goto(m.url);
    await p.getByRole('button', { name: 'Open the wall' }).click();
    await p.getByText('Your wall is empty').waitFor();
    expect(m.config.setupDone).toBe(true);
  }));
  it('still lets someone choose features and storage on the first run', run({ parts: 0, setupDone: false }, async (p, m) => {
    await p.goto(m.url);
    await p.getByRole('button', { name: 'Choose features and storage' }).click();
    await p.getByRole('button', { name: /^Light/ }).click();
    await p.getByRole('button', { name: 'Next' }).click();
    await p.getByRole('button', { name: 'Open the wall' }).click();
    await p.getByText('Your wall is empty').waitFor();
    expect(m.config.setupDone).toBe(true);
  }));
  it('keeps larger text after a reload', run({ parts: 3 }, async (p, m) => {
    await p.goto(`${m.url}/setup/appearance`);
    const size = () => p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    const before = await size();
    await p.getByRole('button', { name: 'Larger' }).click();
    await p.reload();
    await p.getByRole('button', { name: 'Larger' }).waitFor();
    expect(await size()).toBeGreaterThan(before * 1.15);
  }));
  it('keeps the colours, button colour and corners chosen for a screen, and can go back', run({ parts: 3 }, async (p, m) => {
    await p.goto(`${m.url}/setup/appearance`);
    const look = () => p.evaluate(() => { const r = document.documentElement, s = getComputedStyle(r); return [r.dataset.colours, r.dataset.corners, s.getPropertyValue('--accent').trim(), s.getPropertyValue('--radius').trim()]; });
    await p.getByRole('button', { name: 'Warm' }).click();
    await p.getByRole('button', { name: 'Purple' }).click();
    await p.getByRole('button', { name: 'Rounded' }).click();
    await p.reload();
    await p.getByRole('button', { name: 'Rounded' }).waitFor();
    expect(await look()).toEqual(['warm', 'round', '#6b4bb5', '14px']);
    await p.getByLabel('Pick your own').fill('#ffee00');
    expect(await p.locator('.look-sample .btn-main').evaluate((e) => getComputedStyle(e).color)).toBe('rgb(0, 0, 0)');
    await p.getByRole('button', { name: 'Back to the usual look' }).click();
    expect(await look()).toEqual(['putback', 'square', '#f4b811', '4px']);
  }));
  it('shows costs, and the total follows the switches and what they need', run({ parts: 0 }, async (p, m) => {
    await p.goto(`${m.url}/setup/features`);
    const total = p.locator('.total');
    await p.getByRole('button', { name: /^Light/ }).click();
    await expect.poll(() => total.innerText()).toContain('About 76 MB');
    await p.getByRole('switch', { name: 'Offline library' }).click();
    await expect.poll(() => total.innerText()).toContain('About 98 MB');
    await p.getByRole('button', { name: 'Save features' }).click();
    await p.getByText('Saved features').waitFor();
    expect(m.config.features).toMatchObject({ library: true, photos: false });
  }));
  it('never invents a cost', run({ parts: 0, costs: false }, async (p, m) => {
    await p.goto(`${m.url}/setup/features`);
    await p.locator('.features').waitFor();
    expect(await p.locator('.setup-body').innerText()).not.toMatch(/\d+ MB/);
    expect(await p.getByText('Not measured').count()).toBeGreaterThan(9);
  }));
  it('keeps a saved secret unless it is replaced, and leaves locked settings alone', run({ parts: 0 }, async (p, m) => {
    await p.goto(`${m.url}/setup/apps`);
    await p.getByRole('button', { name: 'Settings' }).click();
    expect(await p.getByLabel('Password (optional)').inputValue()).toBe('');
    await p.getByLabel('Name').fill('HA');
    await p.getByRole('button', { name: 'Save' }).click();
    await p.getByText('Saved HA').waitFor();
    expect(m.config.connections[0]).toMatchObject({ label: 'HA', options: { password: '__set__' } });
    await p.goto(`${m.url}/setup/storage`);
    expect(await p.getByRole('button', { name: /^S3 bucket/ }).isDisabled()).toBe(true);
  }));
});

it('asks for the token and says when it is wrong', run({ parts: 3, token: 'right' }, async (p, m) => {
  await p.goto(m.url);
  await p.getByLabel('Access token').fill('wrong'); await p.keyboard.press('Enter');
  await p.getByText('That token is not right').waitFor();
  await p.getByLabel('Access token').fill('right'); await p.keyboard.press('Enter');
  await drawer(p, '10k resistor').waitFor();
}));
it('keeps showing the wall when the server goes away, and recovers', run({ parts: 3 }, async (p, m) => {
  await p.goto(m.url);
  await drawer(p, '10k resistor').waitFor();
  await p.context().setOffline(true);
  await drawer(p, '10k resistor').click();
  await p.getByRole('alert').first().waitFor({ state: 'attached' });
  expect(await p.locator('.offline').innerText()).toContain('not answering');
  await p.context().setOffline(false);
  await p.locator('.offline').waitFor({ state: 'detached' });
}));
it('swipes between pages on a phone', run({ parts: 45 }, async (p, m) => {
  await p.goto(m.url);
  await p.getByText('Page 1 of 4').waitFor();
  await p.locator('.wall').evaluate((el) => {
    const t = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 400 });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(300)], changedTouches: [t(300)] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t(100)] }));
  });
  await p.getByText('Page 2 of 4').waitFor();
}, '390x844'));
