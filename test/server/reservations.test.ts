import { beforeEach, describe, expect, it } from 'vitest';
import { InventoryService } from '../../src/core/service.js';
import { checkSnapshot, parse, snapshot } from '../../src/server/schemas.js';
import { MemoryStore } from '../../src/storage/memory.js';

const who = { actor: 'Claude' };
let s: InventoryService, part: string, weather: string, arm: string;

beforeEach(async () => {
  s = new InventoryService(new MemoryStore());
  part = (await s.createPart({ name: 'ESP32', quantity: 5 }, who)).id;
  weather = (await s.createProject({ name: 'Weather station', status: 'planned' })).id;
  arm = (await s.createProject({ name: 'Robot arm' })).id;
});
const hold = (quantity: number, projectId = weather) => s.reserve(part, { projectId, quantity }, who);
const now = async () => { const p = await s.getPart(part); return [p.quantity, p.available, p.reserved, p.inUse]; };

describe('reservations', () => {
  it('holds units in the drawer, and asking twice changes nothing', async () => {
    await hold(3); await hold(3);
    expect(await now()).toEqual([5, 2, 3, 0]);
    expect((await s.summary()).reserved).toBe(3);
    expect((await s.getProject(weather)).reservedParts).toMatchObject([{ quantity: 3, actor: 'Claude' }]);
    await hold(0);
    expect(await now()).toEqual([5, 5, 0, 0]);
  });
  it('will not promise the same unit twice', async () => {
    await hold(3);
    await expect(hold(3, arm)).rejects.toThrow('Only 2 of ESP32 are free to reserve, not 3.');
    await expect(s.usePart(part, { quantity: 3, projectId: arm }, who)).rejects.toThrow(/3 more are reserved/);
    await expect(s.usePart(part, { quantity: 3 }, who)).rejects.toThrow(/reserved/);
    await expect(s.deletePart(part)).rejects.toThrow(/reserved for a project/);
  });
  it('lets the project that reserved them take them', async () => {
    await hold(4);
    await s.usePart(part, { quantity: 3, projectId: weather }, who);
    expect(await now()).toEqual([5, 1, 1, 3]);
  });
  it('turns every hold into a take when the build starts', async () => {
    await hold(3);
    const r = await s.startBuild(weather, who);
    expect(r.project.status).toBe('active');
    expect(r.taken.map((x) => x.quantity)).toEqual([3]);
    expect(await now()).toEqual([5, 2, 0, 3]);
    expect((await s.movements({ projectId: weather }))[0]).toMatchObject({ kind: 'used', quantity: 3 });
    await expect(s.startBuild(weather, who)).rejects.toThrow('Nothing is reserved');
  });
  it('lets go when a project is finished or deleted', async () => {
    await hold(2); await hold(1, arm);
    await s.updateProject(weather, { status: 'done' });
    await s.deleteProject(arm, {}, who);
    expect(await now()).toEqual([5, 5, 0, 0]);
    await expect(hold(1)).rejects.toThrow(/finished/);
  });
  it('never reserves more than the drawer holds; the newest claim gives way', async () => {
    await hold(3); await new Promise((r) => setTimeout(r, 2)); await hold(2, arm);
    await s.count(part, { inDrawer: 4 }, who);
    expect((await s.getPart(part)).reservedFor.map((r) => [r.projectId, r.quantity])).toEqual([[weather, 3], [arm, 1]]);
    await s.consume(part, { quantity: 4 }, who);
    expect(await now()).toEqual([0, 0, 0, 0]);
  });
  it('travels with a backup, and an older backup still restores', async () => {
    await hold(2);
    const copy = JSON.parse(JSON.stringify(await s.exportAll()));
    const to = new InventoryService(new MemoryStore());
    await to.restore(checkSnapshot(parse(snapshot, copy)));
    expect((await to.getPart(part)).reserved).toBe(2);
    delete copy.reservations;
    await to.restore(checkSnapshot(parse(snapshot, copy)));
    expect((await to.getPart(part)).reserved).toBe(0);
    expect(() => checkSnapshot(parse(snapshot, { ...copy, reservations: [{ id: 'r', partId: part, projectId: weather, quantity: 6, actor: 'x', updatedAt: copy.exportedAt }] }))).toThrow(/out and reserved/);
  });
});
