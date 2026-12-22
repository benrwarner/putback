import type { ServerResponse } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import type { AdapterContext } from '../../src/core/adapters.js';
import { homeboxImporter } from '../../src/integrations/homebox.js';
import { inventreeImporter } from '../../src/integrations/inventree.js';
import { csvImporter } from '../../src/integrations/csv.js';
import { context, FakeApp, reply, you, type Hit } from './helpers.js';

const ctx: AdapterContext = context().ctx;
const cleanup: (() => unknown)[] = [];
afterEach(async () => { for (const f of cleanup.splice(0)) await f(); });
async function serve(answer: (h: Hit, res: ServerResponse) => void) { const a = await new FakeApp(answer).up(); cleanup.push(() => a.down()); return a; }

/* Shapes follow docs/public/api/openapi-3.0.json of Homebox v0.25.0 and v0.26.0. */
const loc = (id: string, name: string) => ({ id, name, description: '', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' });
function homebox(version: 'old' | 'new') {
  const kind = version === 'new' ? 'entities' : 'items';
  const isLocation = { id: 't1', name: 'Location', isLocation: true };
  const where = (id: string, name: string) => (version === 'new' ? { parent: { ...loc(id, name), entityType: isLocation } } : { location: loc(id, name) });
  const items: any[] = Array.from({ length: 230 }, (_, i) => ({ id: `i${i}`, assetId: '0', name: `M3x${i} screw`, description: '', quantity: i, archived: false, tags: [], ...where('bin', 'Bin 14') }));
  items[0] = { ...items[0], assetId: '000-007', name: 'ESP32 dev board', quantity: 2.5, tags: [{ id: 't', name: 'Microcontrollers' }], ...(version === 'new' ? { parent: { ...loc('box', 'Toolbox'), entityType: { id: 't2', name: 'Item', isLocation: false } } } : { location: null, parent: loc('box', 'Toolbox') }) };
  const details: any = { i0: { manufacturer: 'Espressif', modelNumber: 'ESP32-WROOM-32', serialNumber: 'SN1', notes: 'From the old robot', fields: [{ id: 'f', type: 'text', name: 'Voltage', textValue: '3.3 V' }, { id: 'g', type: 'number', name: 'Pins', numberValue: 38 }, { id: 'h', type: 'boolean', name: 'Tested', booleanValue: true }] } };
  const tree = [{ id: 'gar', name: 'Garage', type: 'location', children: [
    { id: 'sh', name: 'Shelf 2', type: 'location', children: [{ id: 'bin', name: 'Bin 14', type: 'location', children: items.slice(1).map((i) => ({ id: i.id, name: i.name, type: 'item', children: [] })) }, { id: 'box', name: 'Toolbox', type: 'item', children: [{ id: 'i0', name: 'ESP32 dev board', type: 'item', children: null }] }] },
  ] }];
  return (h: Hit, res: ServerResponse) => {
    const path = h.url.pathname.replace('/api/v1/', '');
    if (path === 'users/login') return h.json.password === 'pw' ? reply(res, 200, { token: 'Bearer session1', attachmentToken: 'x', expiresAt: '' }) : reply(res, 500, { error: 'authentication failed' });
    if (!['Bearer hb_key', 'Bearer session1'].includes(h.headers.authorization ?? '')) return reply(res, 401, { error: 'valid authorization token is required' });
    if (path === 'users/logout') return reply(res, 204, '');
    if (path === kind) {
      const page = Number(h.url.searchParams.get('page')), size = Number(h.url.searchParams.get('pageSize'));
      return reply(res, 200, { page, pageSize: size, total: items.length, items: items.slice((page - 1) * size, page * size) });
    }
    if (path === (version === 'new' ? 'entities/tree' : 'locations/tree')) return reply(res, 200, h.url.searchParams.get('withItems') === 'true' ? tree : []);
    const id = path.startsWith(`${kind}/`) ? path.split('/')[1]! : '';
    const item = items.find((i) => i.id === id);
    if (item) return reply(res, 200, { ...item, fields: [], attachments: [], notes: '', manufacturer: '', modelNumber: '', serialNumber: '', ...details[id] });
    // Homebox serves its web page for addresses it does not know.
    res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!DOCTYPE html><html></html>');
  };
}

describe('Homebox', () => {
  it.each([['new', { token: 'hb_key' }], ['old', { username: 'me@example.com', password: 'pw' }]] as const)('reads every page and the full place, %s API', async (version, login) => {
    const app = await serve(homebox(version));
    const rows = await (await homeboxImporter.create({ url: `${app.url}/`, ...login }, ctx)).preview();
    expect(rows).toHaveLength(230);
    expect(new Set(rows.map((r) => r.externalId)).size).toBe(230);
    expect(rows[0]).toEqual({
      name: 'ESP32 dev board', category: 'microcontroller', partNumber: 'ESP32-WROOM-32', manufacturer: 'Espressif', quantity: 2,
      notes: 'From the old robot\nHomebox had 2.5 of these.', shelf: 'Garage / Shelf 2', externalId: 'i0',
      specs: [{ label: 'Asset ID', value: '000-007' }, { label: 'Serial number', value: 'SN1' }, { label: 'Voltage', value: '3.3 V' }, { label: 'Pins', value: '38' }, { label: 'Tested', value: 'Yes' }],
    });
    expect(rows[229]).toEqual({ name: 'M3x229 screw', category: 'fastener', quantity: 229, shelf: 'Garage / Shelf 2', bucket: '14', externalId: 'i229' });
    if (version === 'old') expect(app.hits.at(-1)!.url.pathname).toBe('/api/v1/users/logout');
    expect(app.hits.every((h) => h.method === 'GET' || h.url.pathname.startsWith('/api/v1/users/'))).toBe(true);
    // Every row is something the inventory accepts.
    const { service } = context();
    for (const { externalId: _, imageUrl: __, ...r } of rows.slice(0, 5)) await service.createPart(r, you);
  });

  it('explains a wrong key, password or address', async () => {
    const app = await serve(homebox('new'));
    const preview = async (o: object) => (await homeboxImporter.create({ url: app.url, ...o }, ctx)).preview();
    await expect(preview({ token: 'wrong' })).rejects.toThrow(/refused the login \(401\)/);
    await expect(preview({ username: 'me', password: 'no' })).rejects.toThrow(/Check the email and password/);
    await expect(preview({})).rejects.toThrow(/API key, or an email and password/);
    app.answer = (_h, res) => { res.end('<html>router</html>'); };
    await expect(preview({ token: 'hb_key' })).rejects.toThrow(/did not answer like Homebox/);
  });
});

/* Shapes follow InvenTree's export/310/api.yaml and the serializers of API v605. */
function inventree(h: Hit, res: ServerResponse) {
  if (h.headers.authorization !== 'Token inv-abc') return reply(res, 401, { detail: 'Invalid token.' });
  const part = (pk: number, more: object = {}) => ({ pk, name: `Part ${pk}`, IPN: '', description: '', category: 1, category_name: 'Passives', default_location: null, minimum_stock: 0, revision: '', units: '', link: '', active: true, virtual: false, is_template: false, ...more });
  const data: Record<string, any[]> = {
    '/api/part/': [
      part(1, { name: 'R_10K_0603', IPN: 'RES-1', description: '10k resistor', minimum_stock: 20.0, revision: 'B', link: 'https://example.com/r' }),
      part(2, { name: 'Silicone wire', category_name: 'Cables', units: 'm', default_location: 11 }),
      part(3, { name: 'Firmware', virtual: true }), part(4, { name: 'Screw template', is_template: true }), part(5, { name: 'Empty', default_location: 11 }),
      ...Array.from({ length: 600 }, (_, i) => part(100 + i)),
    ],
    '/api/stock/': [
      { pk: 1, part: 1, quantity: 30.0, location: 11, MPN: null }, { pk: 2, part: 1, quantity: 70.0, location: 12, MPN: 'RC0603FR-0710KL' }, { pk: 3, part: 1, quantity: 5.0, location: null, MPN: null },
      { pk: 4, part: 2, quantity: 2.5, location: null, MPN: null },
    ],
    '/api/stock/location/': [{ pk: 10, name: 'Lab', pathstring: 'Lab' }, { pk: 11, name: 'Shelf 1', pathstring: 'Lab/Shelf 1' }, { pk: 12, name: 'Bin 7', pathstring: 'Lab/Shelf 1/Bin 7' }],
  };
  const list = data[h.url.pathname];
  if (!list) return reply(res, 404, { detail: 'API endpoint not found' });
  const limit = Number(h.url.searchParams.get('limit')), offset = Number(h.url.searchParams.get('offset'));
  return reply(res, 200, { count: list.length, next: null, previous: null, results: list.slice(offset, offset + limit) });
}

describe('InvenTree', () => {
  it('adds up stock, picks the fullest place and pages through everything', async () => {
    const app = await serve(inventree);
    const rows = await (await inventreeImporter.create({ url: app.url, token: 'inv-abc' }, ctx)).preview();
    expect(rows).toHaveLength(603);
    expect(app.hits.filter((h) => h.url.pathname === '/api/part/').map((h) => h.url.searchParams.get('offset'))).toEqual(['0', '250', '500']);
    expect(app.hits.every((h) => h.method === 'GET')).toBe(true);
    expect(app.hits.find((h) => h.url.pathname === '/api/stock/')!.url.searchParams.get('in_stock')).toBe('true');
    expect(rows[0]).toEqual({
      name: 'R_10K_0603', category: 'resistor', partNumber: 'RC0603FR-0710KL', description: '10k resistor', quantity: 105, lowAt: 20, shelf: 'Lab / Shelf 1', bucket: '7',
      specs: [{ label: 'Internal number', value: 'RES-1' }, { label: 'Revision', value: 'B' }], notes: 'Also in: Lab/Shelf 1 (30).\nhttps://example.com/r', externalId: '1',
    });
    expect(rows[1]).toEqual({ name: 'Silicone wire', category: 'cable', quantity: 2, shelf: 'Lab / Shelf 1', specs: [{ label: 'Counted in', value: 'm' }], notes: 'InvenTree had 2.5 m.', externalId: '2' });
    expect(rows.map((r) => r.name)).not.toContain('Firmware');
    expect(rows.map((r) => r.name)).not.toContain('Screw template');
    expect(rows[2]).toEqual({ name: 'Empty', quantity: 0, shelf: 'Lab / Shelf 1', externalId: '5' });
  });
  it('explains a wrong token or address', async () => {
    const app = await serve(inventree);
    await expect((await inventreeImporter.create({ url: `${app.url}/api/`, token: 'no' }, ctx)).preview()).rejects.toThrow(/InvenTree refused the login/);
    await expect((await inventreeImporter.create({ url: `${app.url}/nowhere`, token: 'inv-abc' }, ctx)).preview()).rejects.toThrow(/nothing is at that address/);
    await expect(inventreeImporter.create({ url: app.url }, ctx)).rejects.toThrow(/needs "API token"/);
  });
});

it('the CSV importer takes the file as text', async () => {
  expect(await (await csvImporter.create({ text: 'Name,Quantity\nServo,3\n' }, ctx)).preview()).toEqual([{ name: 'Servo', category: 'motor', quantity: 3 }]);
});
