import type { InventoryService } from '../core/service.js';
import type { PartView, ProjectView } from '../core/types.js';
import { findOne, type Searchable } from './match.js';
import { line, list } from './shapes.js';

/** The agent has to ask or choose. The message says what the options are. */
export class NeedsAnswer extends Error {}

const SHOWN = 8;

export const searchablePart = (p: PartView): Searchable<PartView> => ({
  item: p, id: p.id, name: p.name, codes: [p.partNumber, p.catalog?.id ?? ''],
  more: [p.category, p.manufacturer, p.package, p.description, ...p.specs.map((s) => s.value)],
});

/** `prefer` settles a tie when only one of the candidates makes sense, e.g. only one of three servos is out. */
export async function resolvePart(service: InventoryService, ref: string, prefer?: (p: PartView) => boolean): Promise<PartView> {
  const all = (await service.listParts()).map(searchablePart);
  const m = findOne(ref, all);
  if (m.kind === 'one') return m.item;
  if (m.kind === 'many') {
    const likely = prefer ? m.items.filter(prefer) : [];
    if (likely.length === 1) return likely[0]!;
    const items = likely.length ? likely : m.items;
    const more = items.length > SHOWN ? `\n${items.length - SHOWN} more match. A more exact name narrows it down.` : '';
    throw new NeedsAnswer(`"${ref}" matches ${items.length} parts, so nothing was changed. Ask which one, then call again with its id:\n${items.slice(0, SHOWN).map((p) => line(p, true)).join('\n')}${more}`);
  }
  if (!all.length) throw new NeedsAnswer('The inventory is empty. Add the first part with add_part.');
  throw new NeedsAnswer(m.near.length
    ? `No part matches "${ref}". The closest are:\n${m.near.map((p) => line(p, true)).join('\n')}`
    : `No part matches "${ref}". Try fewer words with find_parts, or add it with add_part.`);
}

export async function resolveProject(service: InventoryService, ref: string, thenCall?: string): Promise<ProjectView> {
  const all = await service.listProjects();
  const m = findOne(ref, all.map((p) => ({ item: p, id: p.id, name: p.name, codes: [], more: [] })));
  if (m.kind === 'one') return m.item;
  const rows = (ps: ProjectView[]) => ps.slice(0, SHOWN).map((p) => `- ${p.name} (${p.status}), id ${p.id}`).join('\n');
  if (m.kind === 'many') throw new NeedsAnswer(`"${ref}" matches ${m.items.length} projects, so nothing was changed. Ask which one, then call again with its id:\n${rows(m.items)}`);
  const create = `If it is a new project, make it with create_project${thenCall ? `, then call ${thenCall} again` : ''}.`;
  if (m.near.length) throw new NeedsAnswer(`There is no project called "${ref}", so nothing was changed. The closest are:\n${rows(m.near)}\n${create}`);
  const names = all.filter((p) => p.status !== 'done').slice(0, SHOWN).map((p) => p.name);
  throw new NeedsAnswer(`There is no project called "${ref}", so nothing was changed. ${names.length ? `Open projects: ${list(names)}. ` : ''}${create}`);
}
