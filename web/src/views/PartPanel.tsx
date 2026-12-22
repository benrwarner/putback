import { IconExternalLink, IconMap2, IconPencil } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { findSpot } from '../../../src/core/map';
import type { ModelRef, PartDetail } from '../../../src/core/types';
import { Busy, Choice, Empty, Field, Stepper } from '../components/Bits';
import { Model, Pic } from '../components/Pic';
import { Sheet } from '../components/Sheet';
import { api, message } from '../lib/api';
import { useData, useLoad } from '../lib/data';
import { ago, movementText, num, place, statusWord } from '../lib/labels';
import { at, closeSheet, go } from '../lib/route';
import { PartForm } from './PartForm';

const BENCH = '';
type Mode = 'use' | 'return' | 'restock' | 'consume' | 'count' | null;

export function PartPanel({ id }: { id: string }) {
  const { data: p, error } = useLoad(() => api.part(id), id);
  const [editing, setEditing] = useState(false);
  const close = () => closeSheet('part');
  if (error && !p) return <Sheet side title="Part not found" onClose={close}><Empty title="This part can’t be opened" actions={<button type="button" className="btn btn-main" onClick={close}>Back to the wall</button>}>{error}</Empty></Sheet>;
  if (!p) return <Sheet side title="Opening the drawer" onClose={close}>{null}</Sheet>;
  return (
    <Sheet side className={`is-${p.status}`} title={<span title={p.name}>{p.name}</span>} onClose={close}>
      <Look p={p} />
      <div className="have">
        <span className="have-n"><b>{num(p.available)}</b> <span>available of {num(p.quantity)}{p.reserved > 0 && `, ${num(p.reserved)} reserved`}{statusWord(p) && <i className={`state is-${p.status}`}>{p.status === 'low' ? 'running low' : 'out'}</i>}</span></span>
        <span className="have-place">{place(p)}</span>
        <OnMap p={p} />
      </div>
      <Actions key={p.id} p={p} />
      <Reserved p={p} />
      {p.usedIn.length > 0 && <section className="block"><h3>Where it is in use</h3><ul className="uses">{p.usedIn.map((u) => (
        <li key={u.projectId ?? 'bench'}>{u.projectId ? <a href={at(`/projects/${u.projectId}`)} onClick={(e) => { e.preventDefault(); go(`/projects/${u.projectId}`); }}>{u.projectName ?? 'A deleted project'}</a> : <span>On the bench</span>}<b>{num(u.quantity)}</b></li>
      ))}</ul></section>}
      <Facts p={p} />
      {p.recent.length > 0 && <section className="block"><h3>History</h3><ul className="history">{p.recent.map((m) => (
        <li key={m.id}><span>{movementText(m)}{m.note && m.kind !== 'moved' && <small>{m.note}</small>}</span><span className="by">{m.actor}<small>{ago(m.at)}</small></span></li>
      ))}</ul></section>}
      <div className="row"><button type="button" className="btn" onClick={() => setEditing(true)}><IconPencil aria-hidden />Edit part</button></div>
      {editing && <PartForm part={p} onClose={() => setEditing(false)} onDeleted={close} />}
    </Sheet>
  );
}

function OnMap({ p }: { p: PartDetail }) {
  const { data } = useLoad(api.map, 'map');
  if (!data || !findSpot(data, p)) return null;
  return <button type="button" className="btn" onClick={() => go(`/map?show=${p.id}`)}><IconMap2 aria-hidden />Show on map</button>;
}

const FORMATS: Record<string, ModelRef['format']> = { stl: 'stl', obj: 'obj', step: 'step', stp: 'step', wrl: 'wrl', glb: 'glb', '3mf': '3mf' };

function Look({ p }: { p: PartDetail }) {
  const { app, toast, upsert } = useData();
  const views = [p.imageKey ? ('photo' as const) : ('icon' as const), ...(app.features.models3d ? ['3d' as const] : [])];
  const [view, setView] = useState<'photo' | 'icon' | '3d'>(views[0]!);
  const at = views.includes(view as never) ? view : views[0]!;
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { toast(message(e), { tone: 'error' }); } setBusy(false); };
  const upload = (f: File | undefined) => f && run(async () => {
    const format = FORMATS[f.name.split('.').at(-1)!.toLowerCase()];
    if (!format) throw new Error('Use an STL, STEP, OBJ, WRL, GLB or 3MF file.');
    upsert(await api.putModel(p.id, format, f)); toast(`Added a 3D model to ${p.name}`);
  });
  const match = p.model && { exact: 'Model of this exact part', package: `Shows the ${p.package || 'package'} shape, not this exact part`, uploaded: 'Your own model' }[p.model.match];
  return (
    <div className={`look look-${at}`}>
      {at === '3d' ? <div className="look-model"><Model key={p.model?.key ?? 'typical'} model={p.model} category={p.category} pkg={p.package} name={p.name} /></div> : <Pic part={p} />}
      {views.length > 1 && <Choice<'photo' | 'icon' | '3d'> label="View" value={at} options={views.map((v) => ({ value: v, label: v === '3d' ? '3D' : v === 'photo' ? 'Photo' : 'Icon' }))} onChange={setView} />}
      {at === '3d' && <>
        {p.model && <p className="look-note">{match}{p.model.match !== 'uploaded' && <>, from {p.model.sourceUrl ? <a href={p.model.sourceUrl} target="_blank" rel="noreferrer">{p.model.source}</a> : p.model.source}</>}{p.model.license && ` (${p.model.license})`}</p>}
        <div className="row">
          {!p.model && <Busy on={busy} className="btn" onClick={() => run(async () => { const r = await api.findModel(p.id); upsert(r.part); toast(r.message, { tone: r.found ? 'done' : 'error' }); })}>{busy ? 'Looking for a 3D model' : 'Get 3D model'}</Busy>}
          <Busy on={busy} className="btn btn-quiet" onClick={() => file.current!.click()}>Use my own file</Busy>
          {p.model && <Busy on={busy} className="btn btn-quiet" onClick={() => run(async () => { await api.deleteModel(p.id); upsert({ ...p, model: null }); toast('Removed the 3D model'); })}>Remove model</Busy>}
          <input ref={file} type="file" hidden accept=".stl,.step,.stp,.obj,.wrl,.glb,.3mf" aria-label="3D model file" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </>}
    </div>
  );
}

function Actions({ p }: { p: PartDetail }) {
  const { projects, move, count, toast, reload } = useData();
  const [mode, setMode] = useState<Mode>(null);
  const [n, setN] = useState(1);
  const [where, setWhere] = useState<string>(() => { try { return localStorage.getItem('putback-project') ?? BENCH; } catch { return BENCH; } });
  const [from, setFrom] = useState<string | null>(null);
  const [fresh, setFresh] = useState('');
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLDivElement>(null);
  useEffect(() => { if (mode) first.current?.querySelector<HTMLElement>('input,select')?.focus(); }, [mode]);

  const open = projects.filter((x) => x.status !== 'done');
  const target = where === 'new' || where === BENCH || projects.some((x) => x.id === where) ? where : BENCH;
  const outAt = p.usedIn.find((u) => (u.projectId ?? BENCH) === from) ?? p.usedIn[0];
  const start = (m: Mode) => { setMode(mode === m ? null : m); setN(m === 'count' ? p.available + p.reserved : m === 'return' ? p.usedIn[0]?.quantity ?? 1 : 1); setFrom(p.usedIn[0] ? p.usedIn[0].projectId ?? BENCH : null); };
  // A project may take what is reserved for it on top of what is free; what is gone can have been anything in the drawer
  const own = p.reservedFor.find((r) => r.projectId === target)?.quantity ?? 0;
  const drawer = p.available + p.reserved;
  const max = mode === 'use' ? p.available + own : mode === 'consume' ? drawer : mode === 'return' ? outAt?.quantity ?? 1 : undefined;

  const go = async () => {
    setBusy(true);
    let ok = false;
    if (mode === 'use') {
      let projectId: string | null = target || null;
      try {
        if (target === 'new') { projectId = (await api.createProject({ name: fresh })).id; await reload(); }
        ok = await move('use', p, { quantity: n, projectId });
        if (ok) { setWhere(projectId ?? BENCH); setFresh(''); try { localStorage.setItem('putback-project', projectId ?? BENCH); } catch { /* only a convenience */ } }
      } catch (e) { toast(message(e), { tone: 'error' }); }
    } else if (mode === 'return') ok = await move('return', p, { quantity: Math.min(n, max!), projectId: outAt!.projectId });
    else if (mode === 'count') ok = await count(p, n);
    else if (mode) ok = await move(mode, p, { quantity: n });
    setBusy(false);
    if (ok) setMode(null);
  };
  const word = { use: `Use ${num(n)}`, return: `Put back ${num(Math.min(n, max ?? n))}`, restock: `Restock ${num(n)}`, consume: `Used up ${num(n)}`, count: `Set to ${num(n)}` };
  const tab = (m: NonNullable<Mode>, label: string, cls = '', off = false) => <button type="button" className={`btn ${cls}`} aria-expanded={mode === m} disabled={off} onClick={() => start(m)}>{label}</button>;
  return (
    <div className="actions">
      <div className="acts-main">{tab('use', 'Use', 'btn-main btn-big', p.available + p.reserved < 1)}{tab('return', 'Put back', 'btn-big', p.inUse < 1)}</div>
      {(mode === 'use' || mode === 'return') && form()}
      <div className="acts-more">{tab('restock', 'Restock')}{tab('consume', 'Used up', '', p.available + p.reserved < 1)}{tab('count', 'Count')}</div>
      {mode && mode !== 'use' && mode !== 'return' && form()}
    </div>
  );
  function form() {
    return (
      <div className="act-form" ref={first}>
        {mode === 'use' && <Field label="For">{(id) => <select id={id} value={target} onChange={(e) => setWhere(e.target.value)}><option value={BENCH}>On the bench</option>{open.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="new">New project</option></select>}</Field>}
        {mode === 'use' && target === 'new' && <Field label="Project name">{(id) => <input id={id} value={fresh} maxLength={80} onChange={(e) => setFresh(e.target.value)} />}</Field>}
        {mode === 'return' && p.usedIn.length > 1 && <Field label="From">{(id) => <select id={id} value={outAt?.projectId ?? BENCH} onChange={(e) => { setFrom(e.target.value); setN(p.usedIn.find((u) => (u.projectId ?? BENCH) === e.target.value)?.quantity ?? 1); }}>{p.usedIn.map((u) => <option key={u.projectId ?? BENCH} value={u.projectId ?? BENCH}>{u.projectId ? u.projectName : 'On the bench'} ({u.quantity})</option>)}</select>}</Field>}
        {mode === 'return' && p.usedIn.length === 1 && <p className="act-note">From {outAt?.projectId ? outAt.projectName : 'the bench'}</p>}
        {mode === 'consume' && <p className="act-note">Gone from the drawer for good: soldered in, broken or lost.</p>}
        {mode === 'count' && <p className="act-note">How many are really in the drawer?</p>}
        {mode === 'use' && max === 0 && <p className="act-note">All {num(p.reserved)} in the drawer are reserved. Pick that project, or release them below.</p>}
        <div className="act-go">
          <Stepper label={mode === 'count' ? 'In the drawer' : 'How many'} value={max ? Math.min(n, max) : n} min={mode === 'count' ? 0 : 1} {...(max && { max })} onChange={setN} />
          <Busy on={busy} className="btn btn-main" disabled={(mode === 'use' && target === 'new' && !fresh.trim()) || max === 0} onClick={go}>{word[mode!]}</Busy>
        </div>
      </div>
    );
  }
}

function Reserved({ p }: { p: PartDetail }) {
  const { toast, reload, upsert } = useData();
  const [busy, setBusy] = useState('');
  if (!p.reservedFor.length) return null;
  const release = async (projectId: string, n: number, name: string) => {
    setBusy(projectId);
    try { upsert((await api.reserve(p.id, projectId, 0)).part); await reload(); toast(`Released ${num(n)} ${p.name} from ${name}`); } catch (e) { toast(message(e), { tone: 'error' }); }
    setBusy('');
  };
  return (
    <section className="block"><h3>Reserved, still in the drawer</h3><ul className="uses">{p.reservedFor.map((r) => (
      <li key={r.projectId} className="held-for">
        <a href={at(`/projects/${r.projectId}`)} onClick={(e) => { e.preventDefault(); go(`/projects/${r.projectId}`); }}>{r.projectName ?? 'A deleted project'}<small>by {r.actor}</small></a>
        <b>{num(r.quantity)}</b>
        <Busy on={busy === r.projectId} className="btn btn-quiet" onClick={() => release(r.projectId, r.quantity, r.projectName ?? 'the project')}>Release</Busy>
      </li>
    ))}</ul></section>
  );
}

function Facts({ p }: { p: PartDetail }) {
  const rows = [['Part number', p.partNumber], ['Made by', p.manufacturer], ['Package', p.package], ...p.specs.map((s) => [s.label, s.value]), ['Warn at', p.lowAt ? `${num(p.lowAt)} or fewer` : '']].filter((r) => r[1]);
  if (!rows.length && !p.description && !p.notes && !p.datasheetUrl) return null;
  return (
    <section className="block">
      <h3>Details</h3>
      {p.description && <p>{p.description}</p>}
      {rows.length > 0 && <dl>{rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {p.notes && <p className="notes">{p.notes}</p>}
      <div className="row links">
        {p.datasheetUrl && <a href={p.datasheetUrl} target="_blank" rel="noreferrer">Datasheet<IconExternalLink aria-hidden /></a>}
        {p.catalog?.url && <a href={p.catalog.url} target="_blank" rel="noreferrer">Catalog page<IconExternalLink aria-hidden /></a>}
      </div>
    </section>
  );
}
