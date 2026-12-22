/** The phrases on the website. Scripted, but they go through the same inventory rules as a real agent's calls. */
import { go } from '../../web/src/lib/route';
import { service } from './server';

const who = { actor: 'Claude' };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const find = async (name: string) => (await service.listParts()).find((p) => p.name === name)!;
const place = (p: { shelf: string; bucket: string }) => `shelf ${p.shelf}, bucket ${p.bucket}`;
const project = async (name: string) => (await service.listProjects()).find((p) => p.name === name);

const SAY: Record<string, () => Promise<string>> = {
  async take() {
    go('/'); await wait(350);
    const p = await find('ESP32 dev board'), to = await project('Weather station');
    const { part } = await service.usePart(p.id, { quantity: 2, projectId: to!.id }, who);
    return `Took 2 x ${part.name} for Weather station. ${part.available} left in ${place(part)}.${part.status === 'low' ? ' Running low.' : ''}`;
  },
  async back() {
    go('/'); await wait(350);
    const p = await service.getPart((await find('MG996R servo')).id), out = p.usedIn[0];
    if (!out) return `No ${p.name} is out, so there is nothing to put back.`;
    const { part } = await service.returnPart(p.id, { quantity: out.quantity, projectId: out.projectId }, who);
    return `Put back ${out.quantity} x ${part.name} from ${out.projectName ?? 'the bench'}. They belong in ${place(part)}, which now has ${part.available}.`;
  },
  async where() {
    const p = await find('M3 x 10 mm screw');
    go('/find?q=M3');
    return `${p.name}: ${place(p)}. ${p.available} available, ${p.inUse} in projects.`;
  },
  async finish() {
    go('/projects');
    const it = await project('Weather station');
    if (!it) return 'There is no Weather station project any more.';
    const { parts } = await service.getProject(it.id);
    if (!parts.length) return 'The weather station holds no parts, so there is nothing to put back.';
    await wait(900);
    for (const x of parts) { await service.returnPart(x.part.id, { projectId: it.id, quantity: x.quantity }, who); await wait(130); }
    await service.updateProject(it.id, { status: 'done' });
    return `Put back ${parts.reduce((n, x) => n + x.quantity, 0)} units of ${parts.length} parts and marked Weather station done.`;
  },
};

export function listen() {
  let busy = false;
  addEventListener('message', async (e) => {
    const run = e.origin === location.origin && typeof e.data?.say === 'string' ? SAY[e.data.say] : undefined;
    if (!run || busy) return;
    busy = true;
    let text: string;
    try { text = await run(); } catch (err) { text = err instanceof Error ? err.message : 'That did not work.'; }
    busy = false;
    parent.postMessage({ said: e.data.say, text }, location.origin);
  });
  parent.postMessage({ ready: true }, location.origin);
}
