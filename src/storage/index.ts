import type { Store, StoreDef } from '../core/adapters.js';
import { AppError } from '../core/types.js';
import { json } from './json.js';
import { libsql } from './libsql.js';
import { mysql } from './mysql.js';
import { postgres } from './postgres.js';
import { sqlite } from './sqlite.js';

export const STORES: StoreDef[] = [sqlite, json, postgres, mysql, libsql];

/** Copies everything in one transaction, so the target ends up complete or unchanged. Prepares both stores if needed. */
export async function copyStore(from: Store, to: Store, opts: { overwrite?: boolean } = {}): Promise<{ parts: number; projects: number }> {
  await from.init();
  await to.init();
  const all = await from.tx(async (t) => ({ parts: await t.listParts(), projects: await t.listProjects(), allocations: await t.listAllocations(), reservations: await t.listReservations(), movements: await t.listMovements({ limit: Number.MAX_SAFE_INTEGER }), mapUnits: await t.listMapUnits() }), { readonly: true });
  await to.tx(async (t) => {
    if (!opts.overwrite && ((await t.listParts()).length || (await t.listProjects()).length || (await t.listMovements({ limit: 1 })).length || (await t.listMapUnits()).length)) {
      throw new AppError('conflict', 'The new storage already holds an inventory. Use it as it is, pick an empty one, or choose to overwrite it.');
    }
    await t.clear();
    for (const p of all.projects) await t.putProject(p);
    for (const p of all.parts) await t.putPart(p);
    for (const a of all.allocations) await t.putAllocation(a);
    for (const r of all.reservations) await t.putReservation(r);
    for (const u of all.mapUnits) await t.putMapUnit(u);
    // Oldest first: the order of writing breaks ties
    for (const m of all.movements.reverse()) await t.addMovement(m);
  });
  return { parts: all.parts.length, projects: all.projects.length };
}
