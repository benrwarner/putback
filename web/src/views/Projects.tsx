import { IconArrowLeft } from '@tabler/icons-react';
import { useState, type CSSProperties } from 'react';
import type { PartView, ProjectDetail, ProjectPart, ProjectStatus, ProjectView } from '../../../src/core/types';
import { Busy, Choice, Empty, Field, Link, Pager, Stepper, Text, useNarrow, useSwipe } from '../components/Bits';
import { Pic } from '../components/Pic';
import { Sheet } from '../components/Sheet';
import { api, message } from '../lib/api';
import { useData, useLoad } from '../lib/data';
import { fitRows, useBox, textScale } from '../lib/fit';
import { place, plural, PROJECT_STATUS, short } from '../lib/labels';
import { go, openPart } from '../lib/route';
import { filterParts } from '../lib/search';

const STATUS_OPTIONS = (Object.keys(PROJECT_STATUS) as ProjectStatus[]).map((value) => ({ value, label: PROJECT_STATUS[value] }));
const GAP = 12;

export function Projects() {
  const { projects } = useData();
  const small = useNarrow();
  const [ref, box] = useBox<HTMLDivElement>();
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const count = projects.length;

  // Bigger trays when there are few projects
  let cols = 1, per = 1, h = 0;
  if (box) {
    const maxCols = small ? 1 : Math.max(1, Math.floor((box.w + GAP) / (420 + GAP)));
    const min = small ? 150 : 172;
    const fit = (height: number) => Math.max(1, Math.floor((height + GAP) / (min + GAP)));
    cols = Math.min(maxCols, Math.max(1, count <= 2 ? count : Math.ceil(count / Math.max(1, Math.min(fit(box.h), Math.ceil(count / maxCols))))));
    let rows = Math.ceil(count / cols), room = box.h;
    if (rows > fit(room)) { room -= 56; rows = fit(room); }
    per = rows * cols;
    h = Math.min(small ? 230 : 460, Math.floor((room - (rows - 1) * GAP) / rows));
  }
  const pages = Math.ceil(count / per), at = Math.min(page, Math.max(0, pages - 1));
  const swipe = useSwipe(at, pages, setPage);
  const w = box ? (box.w - (cols - 1) * GAP) / cols : 0;
  return (
    <div className="projects">
      <header className="view-head"><h1>Projects</h1><button type="button" className="btn" onClick={() => setAdding(true)}>New project</button></header>
      <div className="fill-box" ref={ref} {...swipe}>
        {box && count === 0 && <Empty title="No projects yet" actions={<button type="button" className="btn btn-main" onClick={() => setAdding(true)}>Start a project</button>}>When you use a part in a project, it shows up here until you put it back.</Empty>}
        {box && count > 0 && <div className="trays" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridAutoRows: h }}>{projects.slice(at * per, at * per + per).map((p) => <Tray key={p.id} p={p} w={w} h={h} />)}</div>}
        <Pager page={at} pages={pages} onPage={setPage} />
      </div>
      {adding && <ProjectForm onClose={() => setAdding(false)} />}
    </div>
  );
}

function Tray({ p, w, h }: { p: ProjectView; w: number; h: number }) {
  const all = useData().parts;
  const parts = [...p.holds.map((x) => ({ ...x, reserved: false })), ...p.reserved.map((x) => ({ ...x, reserved: true }))]
    .flatMap((x) => { const part = all.find((y) => y.id === x.partId); return part ? [{ part, quantity: x.quantity, reserved: x.reserved }] : []; }).sort((a, b) => a.part.name.localeCompare(b.part.name));
  // The biggest tiles that still show every part
  const fits = (c: number) => Math.max(1, Math.floor((w - 24) / (c + 6))) * Math.max(1, Math.floor((h - 62) / (c + 6)));
  let cell = 150;
  while (cell > 56 && (fits(cell) < parts.length || cell > h - 74)) cell -= 2;
  const room = fits(cell);
  const shown = parts.length > room ? parts.slice(0, room - 1) : parts;
  return (
    <Link to={`/projects/${p.id}`} className={`tray is-${p.status}`} aria-label={`${p.name}, ${PROJECT_STATUS[p.status]}, holds ${plural(p.unitCount, 'part')}${p.reservedCount ? `, ${p.reservedCount} reserved` : ''}`}>
      <span className="tray-head"><strong data-clamp>{p.name}</strong><span className={`pstate is-${p.status}`}>{PROJECT_STATUS[p.status]}</span></span>
      <span className="tray-parts" style={{ '--chip': `${cell}px` } as CSSProperties}>
        {shown.map((x) => <span className={`chip ${x.reserved ? 'chip-held' : ''}`} key={`${x.part.id}${x.reserved}`} title={`${x.quantity} ${x.part.name}${x.reserved ? ', reserved' : ''}`}><Pic part={x.part} /><b>{short(x.quantity)}</b></span>)}
        {parts.length > shown.length && <span className="chip chip-more"><b>{parts.length - shown.length}</b>more</span>}
        {!p.partCount && !p.reservedCount && <span className="quiet">{p.status === 'done' ? 'Finished, holds no parts' : 'Holds no parts yet'}</span>}
      </span>
    </Link>
  );
}

function ProjectForm({ project, onClose }: { project?: ProjectDetail; onClose(): void }) {
  const { reload, toast } = useData();
  const [name, setName] = useState(project?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const [status, setStatus] = useState<ProjectStatus>(project?.status ?? 'active');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sure, setSure] = useState(false);
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(message(e)); } setBusy(false); };
  const save = () => act(async () => {
    const body = { name, description, status };
    const p = project ? await api.updateProject(project.id, body) : await api.createProject(body);
    await reload(); onClose();
    toast(project ? `Saved ${p.name}` : `Started ${p.name}`);
    if (!project) go(`/projects/${p.id}`);
  });
  const remove = () => act(async () => { await api.deleteProject(project!.id, true); onClose(); go('/projects', { replace: true }); await reload(); toast(`Deleted ${project!.name}`); });
  return (
    <Sheet title={project ? 'Edit project' : 'New project'} onClose={onClose} footer={<>
      {project && !sure && <button type="button" className="btn btn-quiet push" onClick={() => setSure(true)}>Delete</button>}
      {sure && <Busy on={busy} className="btn btn-danger push" onClick={remove}>{project!.unitCount ? `Delete and put back ${plural(project!.unitCount, 'part')}` : 'Delete this project'}</Busy>}
      <Busy on={busy} className="btn btn-main" disabled={!name.trim()} onClick={save}>{project ? 'Save' : 'Start project'}</Busy>
    </>}>
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save(); }}>
        <Text label="Name" value={name} onChange={setName} maxLength={80} autoFocus wide />
        <div className="field wide"><span className="as-label">Status</span><Choice<ProjectStatus> label="Status" value={status} options={STATUS_OPTIONS} onChange={setStatus} /></div>
        <Field label="Notes (optional)" wide>{(id) => <textarea id={id} rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </Sheet>
  );
}

export function Project({ id }: { id: string }) {
  const { reload, toast } = useData();
  const { data: p, error } = useLoad(() => api.project(id), id);
  const small = useNarrow();
  const [ref, box] = useBox<HTMLDivElement>();
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const rows = p ? [...p.reservedParts.map((x) => ({ ...x, reserved: true })), ...p.parts.map((x) => ({ ...x, reserved: false }))] : [];
  const count = rows.length;
  const [busy, setBusy] = useState(false);
  const { per, rowH } = fitRows(box?.h ?? 0, (small ? 124 : 76) * textScale(), (small ? 132 : 96) * textScale(), count);
  const pages = Math.ceil(count / per), at = Math.min(page, Math.max(0, pages - 1));
  const swipe = useSwipe(at, pages, setPage);
  if (error) return <Empty title="Can’t show this project" actions={<Link className="btn btn-main" to="/projects">All projects</Link>}>{error}</Empty>;
  if (!p) return null;
  const planned = p.status === 'planned';
  const start = async () => {
    setBusy(true);
    try { const r = await api.startBuild(p.id); await reload(); toast(`Took ${plural(r.taken.reduce((n, x) => n + x.quantity, 0), 'part')} for ${p.name}`); } catch (e) { toast(message(e), { tone: 'error' }); }
    setBusy(false);
  };
  return (
    <div className="project">
      <header className="view-head">
        <Link to="/projects" className="icon-btn" aria-label="All projects"><IconArrowLeft aria-hidden /></Link>
        <h1 data-clamp title={p.name}>{p.name}</h1>
        <Choice label="Status" value={p.status} options={STATUS_OPTIONS} onChange={(status) => { api.updateProject(p.id, { status }).then(reload, (e) => toast(message(e), { tone: 'error' })); }} />
        <span className="view-actions"><button type="button" className="btn" onClick={() => setEditing(true)}>Edit</button><button type="button" className={`btn ${p.reservedCount ? '' : 'btn-main'}`} onClick={() => setAdding(true)}>{planned ? 'Reserve a part' : 'Add a part'}</button>{p.reservedCount > 0 && <Busy on={busy} className="btn btn-main" onClick={start}>Take {short(p.reservedCount)} reserved</Busy>}</span>
      </header>
      {p.description && <p className="project-note" data-clamp>{p.description}</p>}
      <div className="fill-box" ref={ref} {...swipe}>
        {count === 0 && <Empty title="No parts here yet" actions={<button type="button" className="btn btn-main" onClick={() => setAdding(true)}>{planned ? 'Reserve a part' : 'Add a part'}</button>}>{planned ? `Reserve parts for ${p.name} while you plan it. They stay in their drawers until you start building.` : `Take parts from your drawers for ${p.name}. They stay listed here until you put them back or use them up.`}</Empty>}
        <ul className="held">{rows.slice(at * per, at * per + per).map((x) => x.reserved ? <ReservedRow key={`r${x.part.id}`} x={x} projectId={p.id} h={rowH} /> : <Held key={x.part.id} x={x} projectId={p.id} h={rowH} />)}</ul>
      </div>
      <Pager page={at} pages={pages} onPage={setPage} />
      {editing && <ProjectForm project={p} onClose={() => setEditing(false)} />}
      {adding && <Picker project={p} onClose={() => setAdding(false)} />}
    </div>
  );
}

function Held({ x, projectId, h }: { x: ProjectPart; projectId: string; h: number }) {
  const { move } = useData();
  const [n, setN] = useState(x.quantity);
  const [busy, setBusy] = useState(false);
  const q = Math.min(n, x.quantity);
  const act = async (kind: 'return' | 'consume') => { setBusy(true); await move(kind, x.part, { quantity: q, projectId }); setBusy(false); setN(x.quantity); };
  return (
    <li className="held-row" style={{ height: h }}>
      <button type="button" className="held-part" onClick={() => openPart(x.part.id)}>
        <Pic part={x.part} /><b className="held-n">{short(x.quantity)}</b>
        <span><strong data-clamp>{x.part.name}</strong><small data-clamp>{place(x.part)}</small></span>
      </button>
      <span className="held-act">
        {x.quantity > 1 && <Stepper label={`How many ${x.part.name}`} value={q} max={x.quantity} onChange={setN} />}
        <Busy on={busy} className="btn" onClick={() => act('return')}>Put back</Busy>
        <Busy on={busy} className="btn btn-quiet" onClick={() => act('consume')}>Used up</Busy>
      </span>
    </li>
  );
}

function ReservedRow({ x, projectId, h }: { x: ProjectPart; projectId: string; h: number }) {
  const { reload, toast } = useData();
  const [busy, setBusy] = useState(false);
  const release = async () => {
    setBusy(true);
    try { await api.reserve(x.part.id, projectId, 0); await reload(); toast(`Released ${x.quantity} ${x.part.name}`); } catch (e) { toast(message(e), { tone: 'error' }); }
    setBusy(false);
  };
  return (
    <li className="held-row is-reserved" style={{ height: h }}>
      <button type="button" className="held-part" onClick={() => openPart(x.part.id)}>
        <Pic part={x.part} /><b className="held-n">{short(x.quantity)}</b>
        <span><strong data-clamp>{x.part.name}</strong><small data-clamp>Reserved, {place(x.part)}</small></span>
      </button>
      <span className="held-act"><Busy on={busy} className="btn btn-quiet" onClick={release}>Release</Busy></span>
    </li>
  );
}

function Picker({ project, onClose }: { project: ProjectDetail; onClose(): void }) {
  const { parts, move, reload, toast } = useData();
  const planned = project.status === 'planned';
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<PartView | null>(null);
  const [n, setN] = useState(1);
  const [busy, setBusy] = useState(false);
  const hits = filterParts(parts, { q, status: 'available' }).slice(0, 40);
  const picked = sel && (parts.find((p) => p.id === sel.id) ?? sel);
  // Planning holds the parts where they are; otherwise they come out of the drawer
  const hold = async () => {
    try { await api.reserve(picked!.id, project.id, n + (project.reserved.find((r) => r.partId === picked!.id)?.quantity ?? 0)); await reload(); toast(`Reserved ${n} ${picked!.name}`); return true; }
    catch (e) { toast(message(e), { tone: 'error' }); return false; }
  };
  const use = async () => { setBusy(true); const ok = planned ? await hold() : await move('use', picked!, { quantity: n, projectId: project.id }); setBusy(false); if (ok) { setSel(null); setN(1); setQ(''); } };
  return (
    <Sheet title={planned ? `Reserve for ${project.name}` : `Add to ${project.name}`} className="picker" onClose={onClose} footer={picked && <><Stepper label="How many" value={n} max={picked.available} onChange={setN} /><Busy on={busy} className="btn btn-main" onClick={use}>{planned ? 'Reserve' : 'Use'} {n}</Busy></>}>
      <Text label="Find a part" value={q} onChange={(v) => { setQ(v); setSel(null); }} autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) { setSel(hits[0]); setN(1); } }} />
      <ul className="pick-list">
        {hits.map((p) => <li key={p.id}><button type="button" aria-pressed={sel?.id === p.id} onClick={() => { setSel(p); setN(1); }}><Pic part={p} /><span><strong data-clamp>{p.name}</strong><small data-clamp>{place(p)}</small></span><b>{short(p.available)}</b></button></li>)}
        {!hits.length && <li className="quiet">No available part matches.</li>}
      </ul>
    </Sheet>
  );
}
