import { describe, expect, it } from 'vitest';
import { cellName, column, findSpot, gridOf, spotWords } from '../../src/core/map.js';
import { InventoryService } from '../../src/core/service.js';
import type { MapSpot, MapUnit } from '../../src/core/types.js';
import { checkSnapshot, parse, snapshot } from '../../src/server/schemas.js';
import { MemoryStore } from '../../src/storage/memory.js';
import { PNG, boot, fakes } from './helpers.js';

const box = (shelf: string, x: number, y: number, bucket = '') => ({ shelf, bucket, x, y, w: 0.3, h: 0.1 });
const unit = (spots: Omit<MapSpot, 'id'>[]): MapUnit => ({ id: 'u', name: 'Garage rack', imageKey: null, aspect: 1, spots: spots.map((s, i) => ({ ...s, id: `s${i}` })), createdAt: '', updatedAt: '' });

describe('finding a part on the map', () => {
  const rack = unit([box('1', 0.1, 0.1), box('2', 0.1, 0.5), box('2', 0.6, 0.5, '14'), box('Top bin', 0.1, 0.8)]);
  it('prefers the box for the bucket, then the whole shelf', () => {
    expect(findSpot([rack], { shelf: '2', bucket: '14' })?.spot.id).toBe('s2');
    expect(findSpot([rack], { shelf: '2', bucket: '15' })?.spot.id).toBe('s1');
    expect(findSpot([rack], { shelf: 'top BIN', bucket: '' })?.spot.id).toBe('s3');
    expect(findSpot([rack], { shelf: '9', bucket: '14' })).toBeNull();
    expect(findSpot([rack], { shelf: '', bucket: '' })).toBeNull();
  });
  it('says where the box is', () => {
    expect(spotWords(findSpot([rack], { shelf: '1', bucket: '' })!)).toBe('Garage rack, at the top');
    expect(spotWords(findSpot([rack], { shelf: '2', bucket: '14' })!)).toBe('Garage rack, second from the top, second from the left');
    expect(spotWords({ unit: unit([box('1', 0, 0)]), spot: unit([box('1', 0, 0)]).spots[0]! })).toBe('Garage rack');
  });
});

describe('a unit laid out as a table', () => {
  const cell = (col: number, row: number) => box(String(row + 1), 0.05 + col * 0.45, 0.05 + row * 0.12, String(col + 1));
  const cabinet = unit(Array.from({ length: 14 }, (_, i) => cell(i % 2, Math.floor(i / 2))));
  it('letters the columns and numbers the rows', () => {
    const table = gridOf(cabinet.spots)!;
    expect([table.cols.length, table.rows.length]).toEqual([2, 7]);
    expect(cellName(table, 's0')).toBe('A1');
    expect(cellName(table, 's13')).toBe('B7');
    expect(spotWords(findSpot([cabinet], { shelf: '7', bucket: '2' })!)).toBe('Garage rack, B7 (seventh from the top, second from the left)');
    expect([column(25), column(26)]).toEqual(['Z', 'AA']);
  });
  it('allows a few empty cells, but leaves a rack of shelves or a scatter of boxes alone', () => {
    expect(gridOf(cabinet.spots.slice(0, 13))).not.toBeNull();
    expect(gridOf(unit([box('1', 0.1, 0.1), box('2', 0.1, 0.4)]).spots)).toBeNull();
    expect(gridOf(unit([box('1', 0.1, 0.1), box('2', 0.1, 0.5), box('2', 0.6, 0.5, '14'), box('3', 0.1, 0.8)]).spots)).toBeNull();
    expect(gridOf([...cabinet.spots.slice(0, 13), { ...cabinet.spots[13]!, w: 0.6 }])).toBeNull();
    expect(gridOf([])).toBeNull();
  });
});

describe('the map over HTTP', () => {
  const add = async (call: Awaited<ReturnType<typeof boot>>['call'], spots = [box('2', 0.9, 0.2)]) => (await call('POST', '/map/units', { name: ' Rack ', spots })).json as MapUnit;

  it('keeps units, holds boxes inside the picture and refuses a nameless one', async () => {
    const { call } = await boot();
    const u = await add(call);
    expect(u).toMatchObject({ name: 'Rack', spots: [{ shelf: '2', x: 0.7 }] });
    expect((await call('PATCH', `/map/units/${u.id}`, { name: 'Bench' })).json).toMatchObject({ name: 'Bench', spots: u.spots });
    expect((await call('POST', '/map/units', { name: ' ' })).status).toBe(400);
    expect((await call('PATCH', `/map/units/${u.id}`, { spots: [box('', 0, 0)] })).status).toBe(400);
    expect((await call('PATCH', '/map/units/nope', { name: 'x' })).status).toBe(404);
    expect((await call('DELETE', `/map/units/${u.id}`)).status).toBe(204);
    expect((await call('GET', '/map')).json).toEqual({ units: [] });
  });

  it('carries the map and its photo through a zip backup, and deletes the photo with the unit', async () => {
    const f = fakes(), a = await boot({}, f);
    const u = await add(a.call);
    const withPhoto = (await a.raw('PUT', `/api/v1/map/units/${u.id}/image`, new Uint8Array(PNG), { 'content-type': 'image/png' }));
    expect(withPhoto.status).toBe(200);
    const key = ((await withPhoto.json()) as MapUnit).imageKey!;
    const zip = new Uint8Array(await (await a.raw('GET', '/api/v1/export.zip')).arrayBuffer());

    expect((await a.call('DELETE', `/map/units/${u.id}`)).status).toBe(204);
    expect((await a.raw('GET', `/api/v1/files/${key}`)).status).toBe(404);

    expect((await a.raw('POST', '/api/v1/restore', zip, { 'content-type': 'application/zip' })).status).toBe(200);
    expect((await a.call('GET', '/map')).json.units).toMatchObject([{ name: 'Rack', imageKey: key }]);
    expect((await a.raw('GET', `/api/v1/files/${key}`)).status).toBe(200);
  });
});

describe('backups', () => {
  it('leave the map out when there is none, and older ones still restore', async () => {
    const s = new InventoryService(new MemoryStore());
    expect(await s.exportAll()).not.toHaveProperty('mapUnits');
    await s.createMapUnit({ name: 'Rack', spots: [box('1', 0, 0)] });
    const copy = JSON.parse(JSON.stringify(await s.exportAll()));
    const to = new InventoryService(new MemoryStore());
    await to.restore(checkSnapshot(parse(snapshot, copy)));
    expect(await to.mapUnits()).toEqual(await s.mapUnits());
    delete copy.mapUnits;
    await to.restore(checkSnapshot(parse(snapshot, copy)));
    expect(await to.mapUnits()).toEqual([]);
  });
});
