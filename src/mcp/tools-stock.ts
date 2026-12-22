import { z } from 'zod';
import type { PartDetail, PartView } from '../core/types.js';
import { NeedsAnswer, resolvePart, resolveProject } from './resolve.js';
import type { Tools } from './server.js';
import { matchesWords } from './match.js';
import { message, moveOut, onMap, partOut, places, stockLeft, toMove, toPart, toReservedFor, toUsedIn, where } from './shapes.js';

export const partRef = z.string().min(1).max(200).describe('The part, as the person said it ("M3 screws", "SG90"), or its part number or id');
const amount = (what: string) => z.int().min(1).max(1_000_000).describe(what);
const note = z.string().max(500).optional().describe('Only if the person gave a reason or detail worth keeping');
const output = z.object({ message, part: partOut, movement: moveOut });

const BENCH = /^((on|from) )?(the |my )?(work)?bench$|^no project$/i;
const DRAWER = /^((in|from) )?(the |its )?(drawer|bucket|shelf|stock)$/i;

/** Which of the places a part is out in did they mean? */
async function placeOut(t: Tools, part: PartDetail, from: string): Promise<PartDetail['usedIn'][number]> {
  const named = part.usedIn.filter((u) => u.projectId === from || u.projectName?.toLowerCase() === from.trim().toLowerCase());
  if (named.length === 1) return named[0]!;
  const loose = BENCH.test(from.trim()) ? part.usedIn.filter((u) => !u.projectId) : part.usedIn.filter((u) => u.projectName && matchesWords(from, [u.projectName]));
  if (loose.length === 1) return loose[0]!;
  const out = part.usedIn.length ? `It is out here: ${places(toUsedIn(part))}.` : 'None of it is out of the drawer.';
  if (loose.length > 1) throw new NeedsAnswer(`"${from}" matches more than one project, so nothing was changed. ${out} Ask which one.`);
  const place = BENCH.test(from.trim()) ? 'on the bench' : `in ${(await resolveProject(t.service, from)).name}`;
  throw new NeedsAnswer(`No ${part.name} is out ${place}, so nothing was changed. ${out}`);
}

export function stockTools(t: Tools) {
  const { server, service } = t;

  server.registerTool('use_part', {
    title: 'Use a part',
    description: 'Record that units are being taken out of the drawer to use: "I\'m grabbing two ESP32s for the weather station". They stay owned and can come back later with return_part. With a project they are listed in that project; without one they count as on the bench. Also use this for parts built into a project that still exists. Parts reserved for the named project are taken from its reservation. For units that are gone for good use consume_part instead. While a build is only being planned, use reserve_parts instead: nothing has left the drawer yet.',
    inputSchema: z.strictObject({
      part: partRef,
      quantity: amount('How many are being taken').default(1),
      project: z.string().max(200).optional().describe('Name or id of an existing project. Leave out if the person named none: the units then go on the bench'),
      note,
    }),
    outputSchema: output,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a, extra) => t.run(async () => {
    const part = await resolvePart(service, a.part);
    const project = a.project?.trim() ? await projectOrBench(t, a.project) : null;
    if (a.quantity > part.available) {
      const d = await service.getPart(part.id);
      const free = d.available + (d.reservedFor.find((r) => r.projectId === project?.id)?.quantity ?? 0);
      const others = toReservedFor(d).filter((r) => r.projectId !== project?.id);
      if (a.quantity > free) throw new NeedsAnswer(`${free ? `Only ${free} of ${d.name} ${free === 1 ? 'is' : 'are'} available, not ${a.quantity}` : `No ${d.name} available`}. Nothing was taken.${d.usedIn.length ? ` Already out: ${places(toUsedIn(d))}.` : ''}${others.length ? ` Reserved: ${places(others)}. release_parts frees them if the person agrees.` : ''}`);
    }
    const r = await service.usePart(part.id, { quantity: a.quantity, projectId: project?.id ?? null, note: a.note }, t.who(extra));
    return { message: `Took ${a.quantity} x ${part.name} ${project ? `for ${project.name}` : 'onto the bench'}. ${stockLeft(r.part)}`, part: toPart(r.part), movement: toMove(r.movement) };
  }));

  server.registerTool('return_part', {
    title: 'Put a part back',
    description: 'Record that units taken earlier are going back in the drawer: "I put the servo back". Only for units that are out (in a project or on the bench). The reply says which shelf and bucket they belong in. For newly bought stock use restock_part.',
    inputSchema: z.strictObject({
      part: partRef,
      quantity: amount('How many are going back. Leave out if the person did not say; if more than one is out, you will be asked').optional(),
      from: z.string().max(200).optional().describe('Where they were: a project name, or "bench". Leave out if the person did not say; it is only needed when the part is out in several places'),
      note,
    }),
    outputSchema: output,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a, extra) => t.run(async () => {
    const part = await service.getPart((await resolvePart(service, a.part, (p) => p.inUse > 0)).id);
    if (!part.usedIn.length) throw new NeedsAnswer(`No ${part.name} is out, so there is nothing to put back. All ${part.available + part.reserved} are in the drawer. If these are extra units, use restock_part.`);
    if (!a.from?.trim() && part.usedIn.length > 1) throw new NeedsAnswer(`${part.name} is out in ${part.usedIn.length} places: ${places(toUsedIn(part))}. Nothing was changed. Ask where these came from, then call again with "from".`);
    const spot = a.from?.trim() ? await placeOut(t, part, a.from) : part.usedIn[0]!;
    const at = spot.projectId ? `in ${spot.projectName}` : 'on the bench';
    if (a.quantity === undefined && spot.quantity > 1) throw new NeedsAnswer(`${spot.quantity} x ${part.name} are out ${at}. Nothing was changed. Ask how many are going back, then call again with "quantity".`);
    const quantity = a.quantity ?? 1;
    if (quantity > spot.quantity) throw new NeedsAnswer(`Only ${spot.quantity} x ${part.name} ${spot.quantity === 1 ? 'is' : 'are'} out ${at}, not ${quantity}. Nothing was changed.${part.usedIn.length > 1 ? ` In total: ${places(toUsedIn(part))}.` : ''}`);
    const r = await service.returnPart(part.id, { quantity, projectId: spot.projectId, note: a.note }, t.who(extra));
    const loc = where(r.part);
    const home = loc ? `${quantity === 1 ? 'It belongs' : 'They belong'} in ${loc}${onMap(await service.mapUnits(), r.part)}, which now has ${r.part.available}.` : `${r.part.available} available now. No shelf or bucket is set for it.`;
    return { message: `Put back ${quantity} x ${part.name} ${spot.projectId ? `from ${spot.projectName}` : 'from the bench'}. ${home}`, part: toPart(r.part), movement: toMove(r.movement) };
  }));

  server.registerTool('restock_part', {
    title: 'Add stock',
    description: 'Record newly bought, received or found units of a part that is already in the inventory: "my 50 resistors arrived". Raises the number owned. Not for units that were taken out earlier (return_part), and not for a part that is new to the inventory (add_part).',
    inputSchema: z.strictObject({ part: partRef, quantity: amount('How many new units'), note }),
    outputSchema: output,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a, extra) => t.run(async () => {
    const part = await resolvePart(service, a.part);
    const r = await service.restock(part.id, { quantity: a.quantity, note: a.note }, t.who(extra));
    return { message: `Added ${a.quantity} x ${part.name}. ${inDrawer(r.part)}`, part: toPart(r.part), movement: toMove(r.movement) };
  }));

  server.registerTool('consume_part', {
    title: 'Mark as used up',
    description: 'Record that units are gone for good and will never go back in the drawer: used up, broken, burnt out, lost, thrown away or given away. Lowers the number owned; there is no undo except restock_part. If the person is only taking parts to use in a project, use use_part.',
    inputSchema: z.strictObject({
      part: partRef,
      quantity: amount('How many are gone').default(1),
      from: z.string().max(200).optional().describe('Where the units were: "drawer", "bench", or a project name. Leave out if the person did not say; you will be asked if it matters'),
      note,
    }),
    outputSchema: output,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, (a, extra) => t.run(async () => {
    const part = await service.getPart((await resolvePart(service, a.part)).id);
    const from = a.from?.trim();
    let projectId: string | null | undefined; // undefined = the drawer
    if (from && !DRAWER.test(from)) projectId = (await placeOut(t, part, from)).projectId;
    else if (!from && part.usedIn.length) {
      const inside = part.available + part.reserved;
      if (inside > 0 || part.usedIn.length > 1) throw new NeedsAnswer(`${part.name} is in more than one place: ${[inside ? `${inside} in the drawer` : '', places(toUsedIn(part))].filter(Boolean).join(', ')}. Nothing was changed. Ask where the ${a.quantity === 1 ? 'one that is gone was' : 'ones that are gone were'}, then call again with "from".`);
      projectId = part.usedIn[0]!.projectId;
    }
    const r = await service.consume(part.id, { quantity: a.quantity, projectId, note: a.note }, t.who(extra));
    const lost = part.reserved - r.part.reserved;
    const src = projectId === undefined ? '' : projectId === null ? ' from the bench' : ` from ${r.movement.projectName}`;
    return { message: `Marked ${a.quantity} x ${part.name}${src} as used up. ${r.part.quantity} still owned. ${stockLeft(r.part)}${lost > 0 ? ` ${lost} fewer ${lost === 1 ? 'is' : 'are'} reserved now, so a planned build is short.` : ''}`, part: toPart(r.part), movement: toMove(r.movement) };
  }));

  server.registerTool('count_part', {
    title: 'Correct the count',
    description: 'Set how many units are physically in the drawer right now, after someone counted them: "there are only 12 left in there". This replaces the number rather than adding to it. Units out in projects or on the bench are not part of the count and stay as they are.',
    inputSchema: z.strictObject({ part: partRef, inDrawer: z.int().min(0).max(1_000_000).describe('The number counted in the drawer. 0 is allowed'), note }),
    outputSchema: output,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, (a, extra) => t.run(async () => {
    const part = await resolvePart(service, a.part);
    const r = await service.count(part.id, { inDrawer: a.inDrawer, note: a.note }, t.who(extra));
    const was = part.available + part.reserved;
    const before = was === a.inDrawer ? 'That matches what was recorded.' : `It was recorded as ${was}.`;
    const lost = part.reserved - r.part.reserved;
    const short = lost > 0 ? ` ${lost} fewer ${lost === 1 ? 'is' : 'are'} reserved now, so a planned build is short.` : r.part.reserved ? ` ${r.part.reserved} of them ${r.part.reserved === 1 ? 'is' : 'are'} reserved.` : '';
    return { message: `${part.name}: ${a.inDrawer} in the drawer. ${before}${short}${r.part.inUse ? ` Another ${r.part.inUse} in use, ${r.part.quantity} owned in all.` : ''}`, part: toPart(r.part), movement: toMove(r.movement) };
  }));
}

/** "bench" as a project means no project, unless there really is a project with that exact name. */
async function projectOrBench(t: Tools, ref: string) {
  if (BENCH.test(ref.trim()) && !(await t.service.listProjects()).some((p) => p.name.toLowerCase() === ref.trim().toLowerCase())) return null;
  return resolveProject(t.service, ref, 'use_part');
}
export function inDrawer(p: PartView): string {
  const loc = where(p);
  return `${p.available} available${loc ? ` in ${loc}` : '. No shelf or bucket is set for it'}.`;
}
