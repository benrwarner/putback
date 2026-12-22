import { z } from 'zod';
import { findSpot, spotWords } from '../core/map.js';
import { CATEGORIES, type MapUnit, type Movement, type PartDetail, type PartView, type ProjectDetail } from '../core/types.js';

/* What tools return. Every result starts with `message`, the sentence an agent can pass on as it is:
   some clients show the model only the text, others only the structured content. */

export const message = z.string().describe('What happened, ready to tell the person');
export const partOut = z.object({
  id: z.string(), name: z.string(), category: z.string(), partNumber: z.string(),
  value: z.string().describe('Package and key values, e.g. "0603, 10k, 1%"'),
  shelf: z.string(), bucket: z.string(), location: z.string(),
  owned: z.number().describe('Everything owned, wherever it is'),
  available: z.number().describe('In the drawer now, free to take'),
  inUse: z.number().describe('Out of the drawer, in projects or on the bench'),
  reserved: z.number().describe('In the drawer but held for a project that is being planned or built'),
  status: z.enum(['ok', 'low', 'out']),
});
export const usedInOut = z.array(z.object({ place: z.string().describe('Project name, or "bench"'), projectId: z.string().nullable(), quantity: z.number() }));
export const moveOut = z.object({ at: z.string(), kind: z.string(), part: z.string(), quantity: z.number(), project: z.string().nullable(), actor: z.string(), note: z.string() });
export const projectOut = z.object({ id: z.string(), name: z.string(), description: z.string(), status: z.enum(['planned', 'active', 'done']) });

export function where(p: { shelf: string; bucket: string }): string {
  return [p.shelf && `shelf ${p.shelf}`, p.bucket && `bucket ${p.bucket}`].filter(Boolean).join(', ');
}
/** " (on the map: Garage rack, second from the top)", or "" when the shelf is not drawn */
export function onMap(units: MapUnit[], p: { shelf: string; bucket: string }): string {
  const f = findSpot(units, p);
  return f ? ` (on the map: ${spotWords(f)})` : '';
}
export function toPart(p: PartView): z.infer<typeof partOut> {
  return {
    id: p.id, name: p.name, category: p.category, partNumber: p.partNumber,
    value: [p.package, ...p.specs.slice(0, 3).map((s) => s.value)].filter(Boolean).join(', '),
    shelf: p.shelf, bucket: p.bucket, location: where(p) || 'no location set',
    owned: p.quantity, available: p.available, inUse: p.inUse, reserved: p.reserved, status: p.status,
  };
}
export const toUsedIn = (p: PartDetail): z.infer<typeof usedInOut> => p.usedIn.map((u) => ({ place: u.projectId ? u.projectName ?? 'a deleted project' : 'bench', projectId: u.projectId, quantity: u.quantity }));
export const toReservedFor = (p: PartDetail): z.infer<typeof usedInOut> => p.reservedFor.map((r) => ({ place: r.projectName ?? 'a deleted project', projectId: r.projectId, quantity: r.quantity }));
export const toMove = (m: Movement): z.infer<typeof moveOut> => ({ at: m.at, kind: m.kind, part: m.partName, quantity: m.quantity, project: m.projectName, actor: m.actor, note: m.note });

export const partDetailOut = partOut.extend({
  manufacturer: z.string(), description: z.string(), package: z.string(), specs: z.array(z.object({ label: z.string(), value: z.string() })),
  notes: z.string(), datasheetUrl: z.string(), lowAt: z.number(), catalogId: z.string().nullable(), usedIn: usedInOut, reservedFor: usedInOut.describe('Projects holding units that are still in the drawer'), recent: z.array(moveOut),
});
export const toPartDetail = (p: PartDetail): z.infer<typeof partDetailOut> => ({
  ...toPart(p), manufacturer: p.manufacturer, description: p.description, package: p.package, specs: p.specs, notes: p.notes,
  datasheetUrl: p.datasheetUrl, lowAt: p.lowAt, catalogId: p.catalog?.id ?? null, usedIn: toUsedIn(p), reservedFor: toReservedFor(p), recent: p.recent.map(toMove),
});
export const projectDetailOut = projectOut.extend({ unitCount: z.number(), parts: z.array(z.object({ part: partOut, quantity: z.number().describe('Units of it in this project') })), reserved: z.array(z.object({ part: partOut, quantity: z.number() })).describe('Held for this project but still in their drawers'), recent: z.array(moveOut) });
export const toProjectDetail = (p: ProjectDetail): z.infer<typeof projectDetailOut> => ({
  id: p.id, name: p.name, description: p.description, status: p.status, unitCount: p.unitCount,
  parts: p.parts.map((x) => ({ part: toPart(x.part), quantity: x.quantity })), reserved: p.reservedParts.map((x) => ({ part: toPart(x.part), quantity: x.quantity })), recent: p.recent.map(toMove),
});

/* ---- sentences ---- */
export const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
export const places = (u: z.infer<typeof usedInOut>) => list(u.map((x) => `${x.quantity} ${x.place === 'bench' && !x.projectId ? 'on the bench' : `in ${x.place}`}`));

/** "46 left in shelf 2, bucket 14." plus a warning when it matters */
export function stockLeft(p: PartView): string {
  const loc = where(p);
  const left = p.available > 0 ? `${p.available} left${loc ? ` in ${loc}` : ''}.` : `None left${loc ? ` in ${loc}` : ''}.`;
  const held = p.reserved ? ` ${p.reserved} more reserved.` : '';
  return `${left}${held}${p.status === 'low' ? ' Running low.' : ''}`;
}
/** One line per part, for lists and for "which one did you mean" */
export function line(p: PartView, withId = false): string {
  const { value } = toPart(p);
  return `- ${p.name}${value ? ` (${value})` : ''}: ${where(p) || 'no location set'}, ${p.available} available${p.reserved ? `, ${p.reserved} reserved` : ''}${p.inUse ? `, ${p.inUse} in use` : ''}${withId ? `, id ${p.id}` : ''}`;
}
function ago(at: string): string {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}
export function moveLine(m: Movement): string {
  const n = `${m.quantity} x ${m.partName}`;
  const did = {
    added: `added ${n}`, used: `took ${n} ${m.projectName ? `for ${m.projectName}` : 'onto the bench'}`,
    returned: `put back ${n}${m.projectName ? ` from ${m.projectName}` : ''}`, consumed: `used up ${n}${m.projectName ? ` from ${m.projectName}` : ''}`,
    counted: `counted ${m.partName}: ${m.quantity} owned`, moved: `moved ${m.partName}: ${m.note}`,
  }[m.kind];
  return `- ${ago(m.at)}, ${m.actor} ${did}${m.note && m.kind !== 'moved' ? ` (${m.note})` : ''}`;
}
export const categoryIn = z.enum(CATEGORIES);
