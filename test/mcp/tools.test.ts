import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { InventoryService } from '../../src/core/service.js';
import { call, connect, seed, setup, you } from './helpers.js';

let env: Awaited<ReturnType<typeof setup>>;
let s: Awaited<ReturnType<typeof seed>>;
let service: InventoryService;
let client: Client;
const run = (name: string, args?: Record<string, unknown>) => call(client, name, args);
const total = async () => (await service.summary()).units;

beforeEach(async () => {
  env = await setup();
  service = env.service;
  s = await seed(service);
  client = await connect(env.deps);
});

describe('tool list', () => {
  const core = ['find_parts', 'get_part', 'use_part', 'return_part', 'restock_part', 'consume_part', 'count_part', 'move_part', 'add_part', 'update_part', 'list_projects', 'get_project', 'create_project', 'update_project', 'inventory_summary', 'recent_activity', 'receive_shipment', 'reserve_parts', 'release_parts', 'start_build'];
  it('has every tool in the contract, described and annotated, and no way to delete', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...core, 'lookup_component', 'add_component'].sort());
    for (const t of tools) {
      expect(t.description!.length, t.name).toBeGreaterThan(30);
      expect(t.outputSchema, t.name).toBeTruthy();
      expect(t.annotations?.readOnlyHint, t.name).toBeTypeOf('boolean');
      expect(t.inputSchema.additionalProperties, t.name).toBe(false);
    }
    expect(tools.find((t) => t.name === 'consume_part')!.annotations!.destructiveHint).toBe(true);
    expect(client.getInstructions()).toContain('owned');
  });
  it('leaves the catalog tools out when lookup is off', async () => {
    const off = await setup({ features: { lookup: false } });
    const c = await connect(off.deps);
    expect((await c.listTools()).tools.map((t) => t.name).sort()).toEqual([...core].sort());
  });
  it('says so when lookup is switched off after the list was read', async () => {
    env.features.lookup = false;
    const r = await run('lookup_component', { query: 'C25804' });
    expect(r).toMatchObject({ isError: true });
    expect(r.text).toContain('switched off');
  });
  it('rejects a misspelled argument instead of quietly using 1', async () => {
    const r = await run('use_part', { part: 'SG90', qty: 3 });
    expect(r.isError).toBe(true);
    expect((await service.getPart(s.parts.sg90.id)).available).toBe(4);
  });
});

describe('use_part', () => {
  it('takes two ESP32s for the weather station', async () => {
    const r = await run('use_part', { part: 'ESP32s', quantity: 2, project: 'weather station' });
    expect(r.text).toBe('Took 2 x ESP32-WROOM-32 dev board for Weather station. 3 left in shelf 1, bucket 3.');
    expect(r.data).toMatchObject({ part: { available: 3, inUse: 2, owned: 5, location: 'shelf 1, bucket 3' }, movement: { kind: 'used', project: 'Weather station', actor: 'Claude' } });
  });
  it('goes on the bench without a project, and for "bench"', async () => {
    expect((await run('use_part', { part: 'SG90' })).text).toBe('Took 1 x SG90 servo onto the bench. 3 left in shelf 1, bucket 7.');
    expect((await run('use_part', { part: 'SG90', project: 'the bench' })).data.movement.project).toBeNull();
  });
  it('asks when the name fits several, and changes nothing', async () => {
    const r = await run('use_part', { part: 'M3 screws', quantity: 4 });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('matches 2 parts');
    expect(r.text).toContain(`shelf 3, bucket 2, 60 available, id ${s.parts.m3x16.id}`);
    expect((await service.summary()).available).toBe(await total());
    expect((await run('use_part', { part: s.parts.m3x16.id, quantity: 4 })).isError).toBe(false);
  });
  it('refuses more than there is and says where the rest went', async () => {
    await service.usePart(s.parts.esp.id, { quantity: 3, projectId: s.robot.id }, you);
    const r = await run('use_part', { part: 'ESP32s', quantity: 4 });
    expect(r).toMatchObject({ isError: true, text: 'Only 2 of ESP32-WROOM-32 dev board are available, not 4. Nothing was taken. Already out: 3 in Robot arm.' });
  });
  it('does not create a project', async () => {
    const r = await run('use_part', { part: 'SG90', project: 'Greenhouse' });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('create_project');
    expect(r.text).toContain('Weather station');
    expect(await service.listProjects()).toHaveLength(2);
    expect((await service.getPart(s.parts.sg90.id)).available).toBe(4);
  });
  it('warns when it runs low', async () => expect((await run('use_part', { part: '10k resistor', quantity: 44 })).text).toContain('4 left in shelf 2, bucket 14. Running low.'));
});

describe('return_part', () => {
  it('knows which servo from the one that is out', async () => {
    await service.usePart(s.parts.sg90.id, { quantity: 1, projectId: s.robot.id }, you);
    expect((await run('return_part', { part: 'the servo' })).text).toBe('Put back 1 x SG90 servo from Robot arm. It belongs in shelf 1, bucket 7, which now has 4.');
  });
  it('lists the places when it is out in several', async () => {
    await service.usePart(s.parts.sg90.id, { quantity: 1, projectId: s.robot.id }, you);
    await service.usePart(s.parts.sg90.id, { quantity: 2 }, you);
    const r = await run('return_part', { part: 'SG90', quantity: 1 });
    expect(r).toMatchObject({ isError: true });
    expect(r.text).toContain('1 in Robot arm and 2 on the bench');
    expect((await run('return_part', { part: 'SG90', from: 'robot' })).data.movement.project).toBe('Robot arm');
    expect((await run('return_part', { part: 'SG90', quantity: 2, from: 'bench' })).data.part.available).toBe(4);
  });
  it('asks how many when several are out and no number was given', async () => {
    await service.usePart(s.parts.sg90.id, { quantity: 3 }, you);
    const r = await run('return_part', { part: 'SG90' });
    expect(r).toMatchObject({ isError: true });
    expect(r.text).toContain('3 x SG90 servo are out on the bench');
  });
  it('explains when there is nothing, too few, or a wrong place', async () => {
    expect((await run('return_part', { part: 'SG90' })).text).toContain('restock_part');
    await service.usePart(s.parts.sg90.id, { quantity: 1, projectId: s.robot.id }, you);
    expect((await run('return_part', { part: 'SG90', quantity: 2 })).text).toContain('Only 1 x SG90 servo is out in Robot arm, not 2');
    expect((await run('return_part', { part: 'SG90', from: 'weather' })).text).toBe('No SG90 servo is out in Weather station, so nothing was changed. It is out here: 1 in Robot arm.');
  });
});

describe('other stock tools', () => {
  it('restocks', async () => expect((await run('restock_part', { part: '10k resistor', quantity: 50 })).text).toBe('Added 50 x 10k resistor. 98 available in shelf 2, bucket 14.'));
  it('consumes from the drawer when nothing is out', async () => {
    const r = await run('consume_part', { part: 'SG90', note: 'burnt out' });
    expect(r.text).toBe('Marked 1 x SG90 servo as used up. 3 still owned. 3 left in shelf 1, bucket 7.');
    expect(r.data.movement).toMatchObject({ kind: 'consumed', note: 'burnt out' });
  });
  it('asks where from when that is unclear, then takes it from there', async () => {
    await service.usePart(s.parts.sg90.id, { quantity: 2, projectId: s.robot.id }, you);
    expect((await run('consume_part', { part: 'SG90' })).text).toContain('2 in the drawer, 2 in Robot arm');
    expect((await run('consume_part', { part: 'SG90', from: 'Robot arm' })).data.part).toMatchObject({ owned: 3, available: 2, inUse: 1 });
    expect((await run('consume_part', { part: 'SG90', from: 'drawer' })).data.part).toMatchObject({ owned: 2, available: 1, inUse: 1 });
  });
  it('refuses to consume more than there is', async () => {
    expect(await run('consume_part', { part: 'SG90', quantity: 9 })).toMatchObject({ isError: true });
    expect((await service.getPart(s.parts.sg90.id)).quantity).toBe(4);
  });
  it('counts the drawer and leaves units in use alone', async () => {
    await service.usePart(s.parts.sg90.id, { quantity: 1 }, you);
    const r = await run('count_part', { part: 'SG90', inDrawer: 2 });
    expect(r.text).toBe('SG90 servo: 2 in the drawer. It was recorded as 3. Another 1 in use, 3 owned in all.');
  });
  it('moves, keeping what was not given', async () => {
    expect((await run('move_part', { part: 'SG90', bucket: 'bucket 9' })).text).toBe('SG90 servo is now in shelf 1, bucket 9. It was in shelf 1, bucket 7.');
    expect((await run('move_part', { part: 'SG90', shelf: '', bucket: '' })).data.part.location).toBe('no location set');
    expect(await run('move_part', { part: 'SG90' })).toMatchObject({ isError: true });
  });
});

describe('finding', () => {
  it('says where the screws are', async () => {
    const r = await run('find_parts', { query: 'M3 screws' });
    expect(r.data.total).toBe(2);
    expect(r.text).toContain('M3x10 screw: shelf 3, bucket 1, 100 available');
  });
  it('says which project holds units in use', async () => {
    await service.usePart(s.parts.sg90.id, { quantity: 4, projectId: s.robot.id }, you);
    const r = await run('find_parts', { query: 'sg90' });
    expect(r.data.parts[0].usedIn).toEqual([{ place: 'Robot arm', projectId: s.robot.id, quantity: 4 }]);
    expect((await run('find_parts', { status: 'low_or_out' })).data.parts.map((p: { name: string }) => p.name)).toEqual(['SG90 servo']);
    expect((await run('find_parts', { project: 'robot' })).data.total).toBe(1);
  });
  it('filters by place and category, and limits', async () => {
    expect((await run('find_parts', { shelf: 'Shelf 2' })).data.total).toBe(2);
    expect((await run('find_parts', { category: 'fastener', limit: 1 })).data).toMatchObject({ total: 2, parts: [{ name: 'M3x10 screw' }] });
  });
  it('finds nothing without calling it an error', async () => {
    const r = await run('find_parts', { query: 'resister' });
    expect(r).toMatchObject({ isError: false, data: { total: 0 } });
    expect(r.text).toContain('10k resistor');
  });
  it('shows one part in full', async () => {
    await run('use_part', { part: 'SG90', project: 'Robot arm' });
    const r = await run('get_part', { part: 'SG90' });
    expect(r.data.part).toMatchObject({ usedIn: [{ place: 'Robot arm', quantity: 1 }], recent: [{ actor: 'Claude', kind: 'used' }, { actor: 'You', kind: 'added' }] });
    expect(await run('get_part', { part: 'flux capacitor xyz' })).toMatchObject({ isError: true });
  });
  it('sums up', async () => {
    await run('use_part', { part: 'MG996R', quantity: 2, project: 'Robot arm' });
    const r = await run('inventory_summary');
    expect(r.data).toMatchObject({ partTypes: 7, inProjects: 2, onBench: 0, out: 1, toBuy: [{ name: 'MG996R servo' }] });
  });
  it('lists recent activity, also for one part or project', async () => {
    await run('use_part', { part: 'SG90', project: 'Robot arm' });
    expect((await run('recent_activity', { project: 'Robot arm' })).text).toBe('- just now, Claude took 1 x SG90 servo for Robot arm');
    expect((await run('recent_activity', { part: 'SG90' })).data.movements).toHaveLength(2);
    expect((await run('recent_activity', { limit: 3 })).data.movements).toHaveLength(3);
  });
});

describe('adding and editing', () => {
  it('adds a new part', async () => {
    const r = await run('add_part', { name: 'BME280 sensor', quantity: 3, category: 'sensor', shelf: 'shelf 4', specs: [{ label: 'Voltage', value: '3.3V' }] });
    expect(r.text).toBe('Added BME280 sensor. 3 available in shelf 4.');
    expect(r.data.part).toMatchObject({ shelf: '4', value: '3.3V' });
  });
  it('points to restock_part when it is already there', async () => {
    const r = await run('add_part', { name: 'sg90 servos', quantity: 3 });
    expect(r).toMatchObject({ isError: true });
    expect(r.text).toContain('restock_part');
    expect((await run('add_part', { name: 'SG90 servo', quantity: 3, allowDuplicate: true })).isError).toBe(false);
  });
  it('edits only what was given and refuses stock changes', async () => {
    const r = await run('update_part', { part: 'SG90', lowAt: 2, notes: 'metal horn' });
    expect(r.text).toBe('Updated SG90 servo: notes and low-stock level.');
    expect(await service.getPart(s.parts.sg90.id)).toMatchObject({ lowAt: 2, notes: 'metal horn', shelf: '1', quantity: 4 });
    expect(await run('update_part', { part: 'SG90', quantity: 9 })).toMatchObject({ isError: true });
    expect(await run('update_part', { part: 'SG90' })).toMatchObject({ isError: true });
  });
  it('passes on the service\'s own explanation', async () => expect((await run('update_part', { part: 'SG90', datasheetUrl: 'ftp://x' })).text).toContain('http://'));
});

describe('projects', () => {
  it('creates, lists, shows and updates', async () => {
    expect((await run('create_project', { name: 'Greenhouse', status: 'planned' })).data.project).toMatchObject({ name: 'Greenhouse', status: 'planned' });
    expect(await run('create_project', { name: 'greenhouse' })).toMatchObject({ isError: true });
    await run('use_part', { part: 'SG90', quantity: 2, project: 'greenhouse' });
    expect((await run('list_projects', { status: 'planned' })).text).toBe('- Greenhouse (planned): 2 units of 1 part');
    expect((await run('get_project', { project: 'greenhouse' })).data.project).toMatchObject({ unitCount: 2, parts: [{ quantity: 2, part: { name: 'SG90 servo' } }] });
    expect((await run('update_project', { project: 'greenhouse', status: 'done' })).text).toContain('still holds 2 units');
  });
  it('asks when a project name fits several', async () => {
    await service.createProject({ name: 'Weather balloon' });
    const r = await run('use_part', { part: 'SG90', project: 'weather' });
    expect(r).toMatchObject({ isError: true });
    expect(r.text).toContain('matches 2 projects');
  });
});

describe('catalog', () => {
  it('looks up by id, scan and words', async () => {
    expect((await run('lookup_component', { query: 'C25804' })).data.components[0]).toMatchObject({ id: 'C25804', provider: 'lcsc' });
    expect((await run('lookup_component', { query: 'scan:C8734' })).data.scannedQuantity).toBe(5);
    expect((await run('lookup_component', { query: 'thick film resistor' })).data.components).toHaveLength(1);
    expect((await run('lookup_component', { query: 'DOWN' })).text).toContain('mouser: timed out');
  });
  it('adds from the catalog once', async () => {
    expect((await run('add_component', { id: 'C25804' })).text).toContain('how many');
    const r = await run('add_component', { id: 'C25804', quantity: 100, shelf: '2' });
    expect(r.text).toBe('Added 10k resistor 0603 from lcsc. 100 available in shelf 2.');
    expect((await run('add_component', { id: 'C25804', quantity: 100 })).text).toContain('restock_part');
  });
  it('uses the quantity on a scanned label, and does not guess between components', async () => {
    expect((await run('add_component', { id: 'scan:C8734' })).data.part.owned).toBe(5);
    expect(await run('add_component', { id: 'BOTH', quantity: 1 })).toMatchObject({ isError: true });
    expect((await run('add_component', { id: 'BOTH', provider: 'mouser', quantity: 1 })).data.part.name).toBe('Chip B');
    expect(await run('add_component', { id: 'C0', quantity: 1 })).toMatchObject({ isError: true });
  });
});

describe('resources', () => {
  const read = async (uri: string) => JSON.parse(((await client.readResource({ uri })).contents[0] as { text: string }).text);
  it('has the summary, parts and projects', async () => {
    expect((await client.listResources()).resources.map((r) => r.uri)).toEqual(['putback://summary']);
    expect((await client.listResourceTemplates()).resourceTemplates.map((r) => r.uriTemplate).sort()).toEqual(['putback://part/{id}', 'putback://project/{id}']);
    expect(await read('putback://summary')).toMatchObject({ partTypes: 7 });
    expect(await read(`putback://part/${s.parts.sg90.id}`)).toMatchObject({ name: 'SG90 servo' });
    expect(await read(`putback://project/${s.robot.id}`)).toMatchObject({ name: 'Robot arm' });
    await expect(read('putback://part/nope')).rejects.toThrow('does not exist');
  });
});

describe('unexpected failures', () => {
  it('does not leak internals', async () => {
    env.service.getStore().tx = async () => { throw new Error('connect postgres://user:hunter2@db'); };
    const r = await run('inventory_summary');
    expect(r.isError).toBe(true);
    expect(r.text).not.toContain('hunter2');
  });
});

describe('receive_shipment', () => {
  it('shows the plan first, then adds to what is here and makes the rest new', async () => {
    const env = await setup();
    await seed(env.service);
    const c = await connect(env.deps);
    const items = [{ part: 'ESP32-DEVKITC-32E', quantity: 3 }, { part: 'C25804', quantity: 100, shelf: '4' }, { part: 'Kapton tape', quantity: 1 }];
    const ask = async (confirm: boolean) => (await c.callTool({ name: 'receive_shipment', arguments: { items, confirm } })).structuredContent as { message: string; added: boolean; parts: { name: string; owned: number }[] };
    const before = (await env.service.listParts()).length;
    const plan = await ask(false);
    expect(plan).toMatchObject({ added: false, parts: [] });
    expect(plan.message).toContain('Add 3 to ESP32-WROOM-32 dev board');
    expect(plan.message).toContain('New part: 1 x Kapton tape');
    expect(await env.service.listParts()).toHaveLength(before);
    const done = await ask(true);
    expect(done.added).toBe(true);
    expect(done.parts.map((p) => p.owned)).toEqual([8, 100, 1]);
    expect(await env.service.listParts()).toHaveLength(before + 2);
    await c.close();
  });
});

describe('planning a build', () => {
  it('holds what it can, says what is short, then takes it when building starts', async () => {
    await run('create_project', { name: 'Plant waterer', status: 'planned' });
    const r = await run('reserve_parts', { project: 'plant waterer', items: [{ part: 'ESP32s', quantity: 1 }, { part: 'SG90', quantity: 40 }] });
    expect(r.data).toMatchObject({ reserved: [{ quantity: 1, part: { reserved: 1, available: 4 } }], short: [{ part: 'SG90 servo', wanted: 40 }] });
    expect((await run('get_project', { project: 'plant waterer' })).text).toContain('Reserved, still in the drawers');
    expect((await run('use_part', { part: 'ESP32s', quantity: 5, project: 'weather station' })).text).toContain('Reserved: 1 in Plant waterer');
    const go = await run('start_build', { project: 'plant waterer' });
    expect(go.text).toContain('Plant waterer is now active');
    expect((await service.getPart(s.parts.esp.id))).toMatchObject({ reserved: 0, inUse: 1, available: 4 });
    expect((await run('release_parts', { project: 'plant waterer' })).text).toContain('Nothing is reserved');
  });
});

describe('the shop map', () => {
  it('says where a shelf is, when it has been drawn', async () => {
    const before = await run('get_part', { part: 'SG90' });
    expect(before.text).not.toContain('map');
    await service.createMapUnit({ name: 'Garage rack', spots: [{ shelf: '2', bucket: '', x: 0, y: 0, w: 1, h: 0.2 }, { shelf: '1', bucket: '', x: 0, y: 0.5, w: 1, h: 0.2 }] });
    expect((await run('get_part', { part: 'SG90' })).text).toContain('On the shop map: Garage rack, second from the top.');
    expect((await run('find_parts', { query: 'SG90' })).text).toContain('(on the map: Garage rack, second from the top)');
  });
});
