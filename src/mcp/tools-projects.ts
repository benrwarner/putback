import { z } from 'zod';
import { AppError } from '../core/types.js';
import { NeedsAnswer, resolvePart, resolveProject } from './resolve.js';
import type { Tools } from './server.js';
import { count, list, message, partOut, projectDetailOut, projectOut, toPart, toProjectDetail, where } from './shapes.js';
import { partRef } from './tools-stock.js';

const projectRef = z.string().min(1).max(200).describe('The project, as the person said it, or its id');
const status = z.enum(['planned', 'active', 'done']);
const trim = (p: { id: string; name: string; description: string; status: 'planned' | 'active' | 'done' }) => ({ id: p.id, name: p.name, description: p.description, status: p.status });

export function projectTools(t: Tools) {
  const { server, service } = t;

  server.registerTool('list_projects', {
    title: 'List projects',
    description: 'All projects with their status and how many parts each holds.',
    inputSchema: z.strictObject({ status: status.optional().describe('Only projects with this status') }),
    outputSchema: z.object({ message, projects: z.array(projectOut.extend({ partCount: z.number().describe('Different parts in it'), unitCount: z.number().describe('Units in it'), reservedCount: z.number().describe('Units reserved for it, still in drawers') })) }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => t.run(async () => {
    const all = (await service.listProjects()).filter((p) => !a.status || p.status === a.status);
    return {
      message: all.length ? all.map((p) => `- ${p.name} (${p.status}): ${p.unitCount ? `${count(p.unitCount, 'unit')} of ${count(p.partCount, 'part')}` : 'no parts'}${p.reservedCount ? `, ${count(p.reservedCount, 'unit')} reserved` : ''}`).join('\n') : `No ${a.status ? `${a.status} ` : ''}projects${a.status ? '' : ' yet. create_project makes one'}.`,
      projects: all.map((p) => ({ ...trim(p), partCount: p.partCount, unitCount: p.unitCount, reservedCount: p.reservedCount })),
    };
  }));

  server.registerTool('get_project', {
    title: 'Look at one project',
    description: 'One project with every part in it and how many: "what is in the weather station?".',
    inputSchema: z.strictObject({ project: projectRef }),
    outputSchema: z.object({ message, project: projectDetailOut }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => t.run(async () => {
    const p = await service.getProject((await resolveProject(service, a.project)).id);
    const held = p.reservedParts.length ? `\nReserved, still in the drawers:\n${p.reservedParts.map((x) => `- ${x.quantity} x ${x.part.name}${where(x.part) ? `, ${where(x.part)}` : ''}`).join('\n')}` : '';
    const parts = (p.parts.length ? `\n${p.parts.map((x) => `- ${x.quantity} x ${x.part.name}`).join('\n')}` : ' No parts in it.') + held;
    return { message: `${p.name} (${p.status}).${p.description ? ` ${p.description}` : ''}${parts}`, project: toProjectDetail(p) };
  }));

  server.registerTool('create_project', {
    title: 'Create a project',
    description: 'Make a new project that parts can be put in. For something still being planned, give status planned, then hold its parts with reserve_parts. Only when the person wants a new one: if use_part did not find the project, check that it is not just spelled differently.',
    inputSchema: z.strictObject({ name: z.string().min(1).max(80), description: z.string().max(2000).optional(), status: status.default('active') }),
    outputSchema: z.object({ message, project: projectOut }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a) => t.run(async () => {
    const p = await service.createProject(a);
    return { message: `Created the project ${p.name}. ${p.status === 'planned' ? 'Hold parts for it with reserve_parts.' : 'Put parts in it with use_part.'}`, project: trim(p) };
  }));

  server.registerTool('update_project', {
    title: 'Edit a project',
    description: 'Rename a project, change its description, or set its status, e.g. to done when it is finished. Parts in it stay in it. Setting it to done releases anything still reserved for it.',
    inputSchema: z.strictObject({ project: projectRef, name: z.string().min(1).max(80).optional().describe('New name'), description: z.string().max(2000).optional().describe('Replaces the old description'), status: status.optional() }),
    outputSchema: z.object({ message, project: projectOut }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, ({ project, ...patch }) => t.run(async () => {
    if (Object.values(patch).every((v) => v === undefined)) throw new NeedsAnswer('Nothing to change. Give a name, a description or a status.');
    const old = await resolveProject(service, project);
    const p = await service.updateProject(old.id, patch);
    const renamed = p.name !== old.name ? `${old.name} is now called ${p.name}. ` : '';
    const held = p.status === 'done' && old.unitCount ? ` It still holds ${count(old.unitCount, 'unit')}. If they came out, use return_part; if they are gone for good, consume_part.` : '';
    return { message: `${renamed}${p.name}: ${p.status}.${held}`, project: trim(p) };
  }));

  const held = z.array(z.object({ part: partOut, quantity: z.number().describe('Now reserved for this project') }));

  server.registerTool('reserve_parts', {
    title: 'Reserve parts for a plan',
    description: 'Hold parts for a project while you plan it, so they are not promised twice: use this as you settle on each part of a build. Nothing leaves the drawer. The quantity is the total to hold for this project, so repeating a call is safe and a lower number releases the difference. The project must exist; create_project with status planned makes one. When the person starts building, call start_build.',
    inputSchema: z.strictObject({ project: projectRef, items: z.array(z.strictObject({ part: partRef, quantity: z.int().min(1).max(1_000_000).describe('Total to hold for this project') })).min(1).max(100) }),
    outputSchema: z.object({ message, reserved: held, short: z.array(z.object({ part: z.string(), wanted: z.number(), why: z.string() })).describe('Lines that could not be held: nothing was reserved for these') }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a, extra) => t.run(async () => {
    const project = await resolveProject(service, a.project);
    // Every name is settled before anything changes, so an unclear one never leaves half a plan
    const lines: { id: string; name: string; quantity: number }[] = [];
    for (const item of a.items) {
      const part = await resolvePart(service, item.part);
      const seen = lines.find((l) => l.id === part.id);
      if (seen) seen.quantity += item.quantity; else lines.push({ id: part.id, name: part.name, quantity: item.quantity });
    }
    const reserved: z.infer<typeof held> = [], short: { part: string; wanted: number; why: string }[] = [], said: string[] = [];
    for (const l of lines) {
      try {
        const r = await service.reserve(l.id, { projectId: project.id, quantity: l.quantity }, t.who(extra));
        reserved.push({ part: toPart(r.part), quantity: r.quantity });
        said.push(`- ${r.quantity} x ${r.part.name}${where(r.part) ? `, ${where(r.part)}` : ''}`);
      } catch (e) {
        if (!(e instanceof AppError) || !['not_enough', 'conflict'].includes(e.code)) throw e;
        short.push({ part: l.name, wanted: l.quantity, why: e.message });
      }
    }
    const missed = short.map((s) => `- ${s.why}`);
    return { message: `${said.length ? `Reserved for ${project.name}:\n${said.join('\n')}` : `Nothing was reserved for ${project.name}.`}${missed.length ? `\nNot reserved:\n${missed.join('\n')}` : ''}`, reserved, short };
  }));

  server.registerTool('release_parts', {
    title: 'Release reserved parts',
    description: 'Give up reservations, when a plan changes or is dropped. Without "parts", releases everything reserved for the project. It does not touch parts already taken out (that is return_part).',
    inputSchema: z.strictObject({ project: projectRef, parts: z.array(partRef).min(1).max(100).optional().describe('Only these parts') }),
    outputSchema: z.object({ message }),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, (a, extra) => t.run(async () => {
    const p = await service.getProject((await resolveProject(service, a.project)).id);
    let mine = p.reservedParts;
    if (a.parts) {
      const ids = new Set<string>();
      for (const ref of a.parts) ids.add((await resolvePart(service, ref, (x) => mine.some((m) => m.part.id === x.id))).id);
      mine = mine.filter((m) => ids.has(m.part.id));
    }
    if (!mine.length) return { message: `Nothing${a.parts ? ' of that' : ''} is reserved for ${p.name}, so nothing changed.` };
    for (const m of mine) await service.reserve(m.part.id, { projectId: p.id, quantity: 0 }, t.who(extra));
    return { message: `Released ${list(mine.map((m) => `${m.quantity} x ${m.part.name}`))} from ${p.name}.` };
  }));

  server.registerTool('start_build', {
    title: 'Start building',
    description: 'The person is starting to build: takes everything reserved for the project out of the drawers and marks the project active. The reply says where each part is, so they can go and collect them.',
    inputSchema: z.strictObject({ project: projectRef }),
    outputSchema: z.object({ message, taken: z.array(z.object({ part: partOut, quantity: z.number() })) }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a, extra) => t.run(async () => {
    const r = await service.startBuild((await resolveProject(service, a.project)).id, t.who(extra));
    const lines = r.taken.map((x) => `- ${x.quantity} x ${x.part.name}: ${where(x.part) || 'no location set'}`);
    return { message: `${r.project.name} is now active. Take these out:\n${lines.join('\n')}`, taken: r.taken.map((x) => ({ part: toPart(x.part), quantity: x.quantity })) };
  }));
}
