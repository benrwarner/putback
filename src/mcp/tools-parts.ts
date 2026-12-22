import { z } from 'zod';
import { findSpot, spotWords } from '../core/map.js';
import type { PartPatch, PartView } from '../core/types.js';
import { matchesWords, nearest, tokens } from './match.js';
import { NeedsAnswer, resolvePart, resolveProject, searchablePart } from './resolve.js';
import type { Tools } from './server.js';
import { categoryIn, count, line, list, message, moveLine, moveOut, onMap, partDetailOut, partOut, places, toMove, toPart, toPartDetail, toReservedFor, toUsedIn, usedInOut, where } from './shapes.js';
import { inDrawer, partRef } from './tools-stock.js';

/** People and agents write "shelf 2" where the field wants "2". */
const label = (kind: 'shelf' | 'bucket') => z.string().max(80).transform((s) => s.trim().replace(new RegExp(`^${kind}\\s+`, 'i'), ''));
export const shelfIn = label('shelf').optional().describe('Shelf number or name, e.g. "2"');
export const bucketIn = label('bucket').optional().describe('Bucket or drawer number or name, e.g. "14"');
export const lowAtIn = z.int().min(0).max(1_000_000).optional().describe('Warn when this many or fewer are available. 0 = never warn');
const facts = {
  category: categoryIn.optional().describe('Best fitting kind; also picks the icon'),
  partNumber: z.string().max(80).optional().describe('Manufacturer part number or the person\'s own number. Only if known; never make one up'),
  manufacturer: z.string().max(80).optional(),
  package: z.string().max(80).optional().describe('Physical size or package: "0603", "SOIC-8", "M3x10"'),
  description: z.string().max(500).optional(),
  specs: z.array(z.strictObject({ label: z.string().max(40), value: z.string().max(120) })).max(8).optional().describe('Up to 8 key values, e.g. {"label":"Resistance","value":"10k"}'),
  notes: z.string().max(4000).optional().describe('The person\'s own remarks'),
  datasheetUrl: z.string().max(1000).optional().describe('http or https link'),
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A second record of the same part splits its stock in two, which is hard to notice and tedious to undo. */
export async function refuseTwin(t: Tools, p: { name: string; partNumber?: string; catalogId?: string }): Promise<void> {
  const key = (s: string) => tokens(s).sort().join(' ');
  const twin = (await t.service.listParts()).find((x) => (p.partNumber && same(x.partNumber, p.partNumber)) || (p.catalogId && x.catalog && same(x.catalog.id, p.catalogId)) || key(x.name) === key(p.name));
  if (twin) throw new NeedsAnswer(`This is already in the inventory, so nothing was added:\n${line(twin, true)}\nTo add units to it use restock_part. If it really is a different part, or the person wants a second drawer of it, call again with allowDuplicate set to true.`);
}
export const allowDuplicateIn = z.boolean().default(false).describe('Only after being told the part exists and the person still wants a separate one');

export function partTools(t: Tools) {
  const { server, service } = t;

  server.registerTool('find_parts', {
    title: 'Find parts',
    description: 'Look for parts and see where they are and how many are free: "where are my M3 screws?", "do I have any 10k resistors?", "what is on shelf 2?", "what am I running low on?". Filters combine. Without any, lists everything. You do not need this before the other tools: they take names too.',
    inputSchema: z.strictObject({
      query: z.string().max(200).optional().describe('Words to look for in name, part number, value, package, description and notes. All must match, so keep it short'),
      category: categoryIn.optional(),
      shelf: shelfIn, bucket: bucketIn,
      project: z.string().max(200).optional().describe('Only parts that are in this project (name or id)'),
      status: z.enum(['available', 'low', 'out', 'low_or_out', 'in_use']).optional().describe('available: at least one free. low: running low. out: none free. low_or_out: what to buy. in_use: some are in a project or on the bench'),
      limit: z.int().min(1).max(50).default(20),
    }),
    outputSchema: z.object({ message, total: z.number().describe('How many match, also beyond the limit'), parts: z.array(partOut.extend({ usedIn: usedInOut.describe('Where the units in use are') })) }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => t.run(async () => {
    const project = a.project?.trim() ? await resolveProject(service, a.project) : null;
    const everything = await service.listParts({ category: a.category, projectId: project?.id, sort: a.shelf || a.bucket ? 'location' : 'name' });
    let rows = everything;
    if (a.shelf) rows = rows.filter((p) => same(p.shelf, a.shelf!));
    if (a.bucket) rows = rows.filter((p) => same(p.bucket, a.bucket!));
    if (a.status) rows = rows.filter((p) => ({ available: p.available > 0, low: p.status === 'low', out: p.status === 'out', low_or_out: p.status !== 'ok', in_use: p.inUse > 0 })[a.status!]);
    const q = a.query?.trim();
    if (q) {
      const s = (p: PartView) => { const x = searchablePart(p); return [x.name, ...x.codes, ...x.more, p.notes]; };
      const inName = (p: PartView) => (matchesWords(q, [p.name, p.partNumber]) ? 0 : 1);
      const near = nearest(q, rows.map(searchablePart));
      rows = rows.filter((p) => matchesWords(q, s(p))).sort((x, y) => inName(x) - inName(y));
      if (!rows.length) return { message: `Nothing matches "${q}".${near.length ? ` The closest are:\n${near.map((p) => line(p)).join('\n')}` : ''}`, total: 0, parts: [] };
    }
    if (!rows.length) return { message: a.status === 'low_or_out' || a.status === 'low' ? 'Nothing is running low.' : a.status === 'out' ? 'Nothing is out of stock.' : 'No parts there.', total: 0, parts: [] };
    const shown = rows.slice(0, a.limit);
    const usedIn = new Map(await Promise.all(shown.filter((p) => p.inUse > 0).map(async (p) => [p.id, toUsedIn(await service.getPart(p.id))] as const)));
    const units = await service.mapUnits();
    const text = shown.map((p) => line(p) + onMap(units, p) + (usedIn.has(p.id) ? ` (${places(usedIn.get(p.id)!)})` : '')).join('\n');
    const head = rows.length === 1 ? '1 part:' : `${rows.length} parts${rows.length > shown.length ? `, first ${shown.length}` : ''}:`;
    return { message: `${head}\n${text}`, total: rows.length, parts: shown.map((p) => ({ ...toPart(p), usedIn: usedIn.get(p.id) ?? [] })) };
  }));

  server.registerTool('get_part', {
    title: 'Look at one part',
    description: 'Everything about one part: stock, place, which projects hold it, details, notes, datasheet link and recent history. For "which project has my servo?" or "what is the pinout link for this chip?".',
    inputSchema: z.strictObject({ part: partRef }),
    outputSchema: z.object({ message, part: partDetailOut }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => t.run(async () => {
    const p = await service.getPart((await resolvePart(service, a.part)).id);
    const d = toPartDetail(p), map = findSpot(await service.mapUnits(), p);
    const rows = [
      `${p.name}: ${p.quantity} owned, ${p.available} available${where(p) ? ` in ${where(p)}` : ', no location set'}.${p.status === 'low' ? ' Running low.' : ''}`,
      map && `On the shop map: ${spotWords(map)}.`,
      d.usedIn.length && `In use: ${places(d.usedIn)}.`,
      p.reserved > 0 && `Reserved, still in the drawer: ${places(toReservedFor(p))}.`,
      [d.value, p.manufacturer, p.partNumber].filter(Boolean).join(', '),
      p.description, p.notes && `Notes: ${p.notes}`, p.datasheetUrl && `Datasheet: ${p.datasheetUrl}`,
      p.recent.length > 0 && `Recent:\n${p.recent.slice(0, 5).map(moveLine).join('\n')}`,
    ];
    return { message: rows.filter(Boolean).join('\n'), part: d };
  }));

  server.registerTool('add_part', {
    title: 'Add a new part',
    description: 'Start keeping a part that is not in the inventory yet: "I bought a bag of 100 M3x10 screws, put them on shelf 3". If it is already there you are told, so more units can be added with restock_part. Ask for the quantity if the person did not say.',
    inputSchema: z.strictObject({ name: z.string().min(1).max(120).describe('Short and recognisable, e.g. "10k resistor", "SG90 servo"'), quantity: z.int().min(0).max(1_000_000).describe('How many are going in the drawer'), ...facts, shelf: shelfIn, bucket: bucketIn, lowAt: lowAtIn, allowDuplicate: allowDuplicateIn }),
    outputSchema: z.object({ message, part: partOut }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, ({ allowDuplicate, ...input }, extra) => t.run(async () => {
    if (!allowDuplicate) await refuseTwin(t, input);
    const p = await service.createPart(input, t.who(extra));
    return { message: `Added ${p.name}. ${inDrawer(p)}`, part: toPart(p) };
  }));

  server.registerTool('update_part', {
    title: 'Edit part details',
    description: 'Change what is written about a part: name, category, part number, values, notes, datasheet, low-stock level. Only the fields you give change; an empty text clears a field. It cannot change stock (use restock_part, consume_part or count_part) or the place (use move_part).',
    inputSchema: z.strictObject({ part: partRef, name: z.string().min(1).max(120).optional().describe('New name'), ...facts, specs: facts.specs.describe('Replaces the whole list of key values, so include the ones to keep'), lowAt: lowAtIn }),
    outputSchema: z.object({ message, part: partOut }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, ({ part, ...patch }, extra) => t.run(async () => {
    const changed = Object.entries(patch).filter(([, v]) => v !== undefined).map(([k]) => k);
    if (!changed.length) throw new NeedsAnswer('Nothing to change. Give at least one field besides "part".');
    const old = await resolvePart(service, part);
    const p = await service.updatePart(old.id, patch as PartPatch, t.who(extra));
    const words: Record<string, string> = { partNumber: 'part number', datasheetUrl: 'datasheet link', lowAt: 'low-stock level', specs: 'key values' };
    return { message: `Updated ${old.name}${old.name !== p.name ? `, now called ${p.name}` : ''}: ${list(changed.map((k) => words[k] ?? k))}.`, part: toPart(p) };
  }));

  server.registerTool('move_part', {
    title: 'Move a part to another place',
    description: 'Record that a part now lives on another shelf or in another bucket: "the servos are in bucket 9 now". Moves the drawer, not stock. A shelf or bucket you leave out stays as it was; an empty text clears it.',
    inputSchema: z.strictObject({ part: partRef, shelf: shelfIn, bucket: bucketIn }),
    outputSchema: z.object({ message, part: partOut }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a, extra) => t.run(async () => {
    if (a.shelf === undefined && a.bucket === undefined) throw new NeedsAnswer('Say where it goes: give a shelf, a bucket or both.');
    const old = await resolvePart(service, a.part);
    const p = await service.updatePart(old.id, { shelf: a.shelf, bucket: a.bucket }, t.who(extra));
    const now = where(p) || 'no location';
    return { message: where(old) === where(p) ? `${p.name} was already in ${now}.` : `${p.name} is now in ${now}. It was in ${where(old) || 'no set location'}.`, part: toPart(p) };
  }));

  server.registerTool('inventory_summary', {
    title: 'Inventory summary',
    description: 'The big picture: how many parts are owned, available, in projects and on the bench, what is reserved for plans, and what is running low or out. For "how is my stock?" or "what should I order?".',
    inputSchema: z.strictObject({}),
    outputSchema: z.object({
      message, partTypes: z.number().describe('Different parts'), units: z.number().describe('Units owned'), available: z.number().describe('In drawers and not reserved'), inProjects: z.number(), onBench: z.number(), reserved: z.number(),
      low: z.number(), out: z.number(), activeProjects: z.number(),
      byCategory: z.array(z.object({ category: z.string(), types: z.number(), units: z.number(), available: z.number() })),
      toBuy: z.array(partOut).describe('Parts that are out or running low, at most 10'),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, () => t.run(async () => {
    const { projects: _, ...s } = await service.summary();
    const short = (await service.listParts({ sort: 'available' })).filter((p) => p.status !== 'ok').slice(0, 10);
    const n = (v: number) => v.toLocaleString('en');
    const stock = s.low || s.out ? `${[s.out && `${s.out} out`, s.low && `${s.low} running low`].filter(Boolean).join(', ')}:\n${short.map((p) => line(p)).join('\n')}` : 'Nothing is running low.';
    return { message: `${count(s.partTypes, 'kind')} of part, ${count(s.units, 'unit')} owned: ${n(s.available)} available, ${n(s.inProjects)} in projects, ${n(s.onBench)} on the bench${s.reserved ? `, ${n(s.reserved)} reserved` : ''}. ${count(s.activeProjects, 'active project')}.\n${stock}`, ...s, toBuy: short.map(toPart) };
  }));

  server.registerTool('recent_activity', {
    title: 'Recent activity',
    description: 'What moved lately, newest first, and who did it: "what did I take yesterday?", "who used the last relay?". Can be narrowed to one part or one project.',
    inputSchema: z.strictObject({ part: partRef.optional(), project: z.string().max(200).optional().describe('Project name or id'), limit: z.int().min(1).max(100).default(15) }),
    outputSchema: z.object({ message, movements: z.array(moveOut) }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => t.run(async () => {
    const partId = a.part ? (await resolvePart(service, a.part)).id : undefined;
    const projectId = a.project?.trim() ? (await resolveProject(service, a.project)).id : undefined;
    const ms = await service.movements({ partId, projectId, limit: a.limit });
    return { message: ms.length ? ms.map(moveLine).join('\n') : 'Nothing has moved yet.', movements: ms.map(toMove) };
  }));
}
