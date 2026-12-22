import { z } from 'zod';
import { NeedsAnswer, resolveProject } from './resolve.js';
import type { Tools } from './server.js';
import { count, message, projectDetailOut, projectOut, toProjectDetail } from './shapes.js';

const projectRef = z.string().min(1).max(200).describe('The project, as the person said it, or its id');
const status = z.enum(['planned', 'active', 'done']);
const trim = (p: { id: string; name: string; description: string; status: 'planned' | 'active' | 'done' }) => ({ id: p.id, name: p.name, description: p.description, status: p.status });

export function projectTools(t: Tools) {
  const { server, service } = t;

  server.registerTool('list_projects', {
    title: 'List projects',
    description: 'All projects with their status and how many parts each holds.',
    inputSchema: z.strictObject({ status: status.optional().describe('Only projects with this status') }),
    outputSchema: z.object({ message, projects: z.array(projectOut.extend({ partCount: z.number().describe('Different parts in it'), unitCount: z.number().describe('Units in it') })) }),
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, (a) => t.run(async () => {
    const all = (await service.listProjects()).filter((p) => !a.status || p.status === a.status);
    return {
      message: all.length ? all.map((p) => `- ${p.name} (${p.status}): ${p.unitCount ? `${count(p.unitCount, 'unit')} of ${count(p.partCount, 'part')}` : 'no parts'}`).join('\n') : `No ${a.status ? `${a.status} ` : ''}projects${a.status ? '' : ' yet. create_project makes one'}.`,
      projects: all.map((p) => ({ ...trim(p), partCount: p.partCount, unitCount: p.unitCount })),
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
    const parts = p.parts.length ? `\n${p.parts.map((x) => `- ${x.quantity} x ${x.part.name}`).join('\n')}` : ' No parts in it.';
    return { message: `${p.name} (${p.status}).${p.description ? ` ${p.description}` : ''}${parts}`, project: toProjectDetail(p) };
  }));

  server.registerTool('create_project', {
    title: 'Create a project',
    description: 'Make a new project that parts can be put in. Only when the person wants a new one: if use_part did not find the project, check that it is not just spelled differently.',
    inputSchema: z.strictObject({ name: z.string().min(1).max(80), description: z.string().max(2000).optional(), status: status.default('active') }),
    outputSchema: z.object({ message, project: projectOut }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a) => t.run(async () => {
    const p = await service.createProject(a);
    return { message: `Created the project ${p.name}. Put parts in it with use_part.`, project: trim(p) };
  }));

  server.registerTool('update_project', {
    title: 'Edit a project',
    description: 'Rename a project, change its description, or set its status, e.g. to done when it is finished. Parts in it stay in it.',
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
}
