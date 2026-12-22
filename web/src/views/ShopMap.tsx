/** The room as you see it: a photo or a plain drawing of each unit, with a box on every shelf. Asking for a part lights its box. */
import { IconPencil, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cellName, column, findSpot, gridOf, spotWords } from '../../../src/core/map';
import type { Grid } from '../../../src/core/map';
import type { MapSpot, MapUnit, PartView } from '../../../src/core/types';
import { Busy, Choice, Empty, Field, Stepper, Text } from '../components/Bits';
import { Sheet } from '../components/Sheet';
import { api, fileUrl, message } from '../lib/api';
import { useData, useLoad } from '../lib/data';
import { textScale, useBox } from '../lib/fit';
import { shrink } from '../lib/image';
import { place, plural, shelfName } from '../lib/labels';
import { go, href, openPart, setParams, useRoute } from '../lib/route';
import '../styles/map.css';

/** A box while it is being edited; new ones have a stand-in id until saved. */
type Box = MapSpot;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const byNumber = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const shelvesOf = (parts: PartView[]) => [...new Set(parts.map((p) => p.shelf).filter(Boolean))].sort(byNumber);
const bucketsOf = (parts: PartView[], shelf: string) => [...new Set(parts.filter((p) => same(p.shelf, shelf)).map((p) => p.bucket).filter(Boolean))].sort(byNumber);
const spotName = (s: { shelf: string; bucket: string }) => place(s);
const inSpot = (parts: PartView[], s: MapSpot) => parts.filter((p) => same(p.shelf, s.shelf) && (!s.bucket || same(p.bucket, s.bucket)));

/** A plain drawing: rows are shelves, and with more than one column each box is one bucket. */
function grid(parts: PartView[], rows: number, cols: number, taken: string[] = []) {
  const free = shelvesOf(parts).filter((s) => !taken.some((t) => same(t, s)));
  let next = 1;
  const names = Array.from({ length: rows }, (_, r) => {
    if (free[r]) return free[r]!;
    while ([...free, ...taken].some((x) => same(x, String(next)))) next++;
    return String(next++);
  });
  const gap = 0.02, w = (1 - gap * (cols + 1)) / cols, h = (1 - gap * (rows + 1)) / rows;
  return names.flatMap((shelf, r) => {
    const buckets = bucketsOf(parts, shelf);
    return Array.from({ length: cols }, (_, c) => ({ shelf, bucket: cols > 1 ? buckets[c] ?? String(c + 1) : '', x: gap + c * (w + gap), y: gap + r * (h + gap), w, h }));
  });
}
const shapeOf = (rows: number, cols: number) => Math.min(2, Math.max(0.6, (cols * 1.6) / rows));

export function ShopMap() {
  const { app, parts, reload, toast } = useData();
  // A lapsed cloud plan may look at the map, not change it
  const locked = app.writable === false;
  const { params } = useRoute();
  const { data: units, error } = useLoad(api.map, 'map');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const shown = parts.find((p) => p.id === params.get('show'));
  const found = units && shown ? findSpot(units, shown) : null;
  const unit = units?.find((u) => u.id === (editing ?? params.get('unit') ?? found?.unit.id)) ?? units?.[0];
  // A unit just added is edited as soon as it arrives, never another one in the meantime
  const waiting = !!editing && unit?.id !== editing;
  const missing = useMemo(() => (units ? shelvesOf(parts).filter((s) => !units.some((u) => u.spots.some((b) => same(b.shelf, s)))) : []), [units, parts]);
  const pick = (id: string) => setParams({ unit: id, show: null }, { replace: true });
  const open = async (id: string, edit: boolean) => { await reload(); pick(id); if (edit) setEditing(id); };

  const fromShelves = async () => {
    setBusy(true);
    try {
      const n = Math.min(8, Math.max(1, shelvesOf(parts).length || 4));
      const u = await api.createUnit({ name: 'My shelves', aspect: shapeOf(n, 1), spots: grid(parts, n, 1) });
      await open(u.id, false);
    } catch (e) { toast(message(e), { tone: 'error' }); }
    setBusy(false);
  };

  const table = unit ? gridOf(unit.spots) : null;

  if (!units) return error ? <Empty title="The map can’t be opened">{error}</Empty> : null;
  if (!unit) return (
    <div className="map-view">
      <Empty title="Draw your shop" actions={!locked && <>
        {shelvesOf(parts).length > 0 && <Busy on={busy} className="btn btn-main btn-big" onClick={fromShelves}>Start from my shelf names</Busy>}
        <button type="button" className={`btn btn-big ${shelvesOf(parts).length ? '' : 'btn-main'}`} onClick={() => setAdding(true)}>Add a photo or a shape</button>
      </>}>Take a photo of a rack or cabinet and tap each shelf, or use a plain drawing. When you look for a part, its shelf lights up.</Empty>
      {adding && <AddUnit onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); void open(id, true); }} />}
    </div>
  );
  if (waiting) return null;
  if (editing) return <Editor key={unit.id} unit={unit} onDone={async () => { setEditing(null); await reload(); }} />;

  return (
    <div className="map-view">
      <div className="map-head">
        {units.length === 1 ? <h1 data-clamp>{unit.name}</h1>
          : units.length <= 4 ? <Choice label="Unit" value={unit.id} options={units.map((u) => ({ value: u.id, label: u.name }))} onChange={pick} />
          : <select aria-label="Unit" value={unit.id} onChange={(e) => pick(e.target.value)}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>}
        {!locked && <div className="map-actions">
          <button type="button" className="btn" onClick={() => setEditing(unit.id)}><IconPencil aria-hidden />Edit</button>
          <button type="button" className="btn" onClick={() => setAdding(true)}><IconPlus aria-hidden />New unit</button>
        </div>}
      </div>
      {shown && (
        <div className="map-found" role="status">
          <span>{found ? <><b>{shown.name}</b> is here: {spotWords(found)}</> : <><b>{shown.name}</b>: {place(shown)}. That shelf is not on the map yet.</>}</span>
          <button type="button" className="btn" onClick={() => openPart(shown.id)}>Open part</button>
          <button type="button" className="icon-btn" aria-label="Stop showing this part" onClick={() => setParams({ show: null, unit: unit.id }, { replace: true })}><IconX aria-hidden /></button>
        </div>
      )}
      <Stage unit={unit} table={table}>
        {unit.spots.map((s) => {
          const here = inSpot(parts, s), lit = found?.spot.id === s.id;
          return (
            <button key={s.id} type="button" className={`spot ${lit ? 'is-lit' : ''}`} style={at(s)} aria-label={`${table ? `${cellName(table, s.id)}, ` : ''}${spotName(s)}, ${plural(here.length, 'part')}${lit ? `, ${shown!.name} is here` : ''}`}
              onClick={() => go(href('/find', { shelf: s.shelf, bucket: s.bucket }))}>
              <span className="spot-tag">{table && <b className="spot-cell">{cellName(table, s.id)}</b>}<b className={table ? 'spot-long' : ''} data-clamp>{spotName(s)}</b><small data-clamp>{lit ? shown!.name : plural(here.length, 'part')}</small></span>
            </button>
          );
        })}
      </Stage>
      {!shown && missing.length > 0 && <p className="map-note" data-clamp>Not on the map yet: {missing.map(shelfName).join(', ')}</p>}
      {adding && <AddUnit onClose={() => setAdding(false)} onAdded={(id) => { setAdding(false); void open(id, true); }} />}
    </div>
  );
}

const at = (s: MapSpot) => ({ left: `${s.x * 100}%`, top: `${s.y * 100}%`, width: `${s.w * 100}%`, height: `${s.h * 100}%` });

/** The unit's picture as large as it fits, with whatever is laid over it. */
function Stage({ unit, table, children, ...p }: { unit: MapUnit; table: Grid | null; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const [ref, box] = useBox<HTMLDivElement>();
  const [natural, setNatural] = useState<{ key: string; aspect: number } | null>(null);
  const aspect = unit.imageKey && natural?.key === unit.imageKey ? natural.aspect : unit.aspect;
  // 4 px of each side of the area belong to the border
  // A table has its column letters above and its row numbers to the left
  const edge = table ? Math.round(28 * textScale()) : 0;
  const w = box ? Math.max(0, Math.floor(Math.min(box.w - 4 - edge, (box.h - 4 - edge) * aspect))) : 0;
  return (
    <div className="map-area" ref={ref}>
      <div {...p} className={`map-stage ${unit.imageKey ? 'has-photo' : ''} ${p.className ?? ''}`} style={{ width: w, height: Math.floor(w / aspect), marginLeft: edge, marginTop: edge }}>
        {unit.imageKey && <img src={fileUrl(unit.imageKey)} alt={`Photo of ${unit.name}`} draggable={false} onLoad={(e) => setNatural({ key: unit.imageKey!, aspect: e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 1 })} />}
        {children}
        {table?.cols.map((x, i) => <span key={`col${i}`} className="map-col" aria-hidden="true" style={{ left: `${x * 100}%`, height: edge }}>{column(i)}</span>)}
        {table?.rows.map((y, i) => <span key={`row${i}`} className="map-row" aria-hidden="true" style={{ top: `${y * 100}%`, width: edge }}>{i + 1}</span>)}
      </div>
    </div>
  );
}

const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));

function Editor({ unit, onDone }: { unit: MapUnit; onDone(): Promise<void> }) {
  const { app, parts, toast, reload } = useData();
  const [boxes, setBoxes] = useState<Box[]>(unit.spots);
  const [name, setName] = useState(unit.name);
  const [picked, setPicked] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const drag = useRef<{ id: string; how: 'move' | 'size' | 'draw'; x: number; y: number; from: Box; moved: boolean } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const fresh = useRef(0);
  const shelves = shelvesOf(parts);
  const box = boxes.find((b) => b.id === picked);
  const change = (id: string, patch: Partial<Box>) => setBoxes((all) => all.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  const remove = (id: string) => { setBoxes((all) => all.filter((b) => b.id !== id)); setPicked(null); };

  /** The next shelf name in use that has no box, or the next free number. */
  const nextShelf = () => {
    const used = boxes.map((b) => b.shelf);
    const free = shelves.find((s) => !used.some((u) => same(u, s)));
    if (free) return free;
    let n = 1;
    while (used.some((u) => u === String(n))) n++;
    return String(n);
  };

  const point = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const down = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-spot]'), p = point(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    if (el) {
      const from = boxes.find((b) => b.id === el.dataset.spot)!;
      drag.current = { id: from.id, how: (e.target as HTMLElement).dataset.size ? 'size' : 'move', ...p, from, moved: false };
      setPicked(from.id);
      el.focus({ preventScroll: true });
    } else drag.current = { id: `new-${++fresh.current}`, how: 'draw', ...p, from: { id: '', shelf: '', bucket: '', ...p, w: 0, h: 0 }, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = point(e), dx = p.x - d.x, dy = p.y - d.y;
    // A shaky finger is still a tap
    if (!d.moved && Math.abs(dx) < 0.015 && Math.abs(dy) < 0.015) return;
    if (d.how === 'draw') {
      const shape = { x: Math.min(d.x, p.x), y: Math.min(d.y, p.y), w: Math.max(0.04, Math.abs(dx)), h: Math.max(0.04, Math.abs(dy)) };
      if (!d.moved) { const shelf = nextShelf(); setBoxes((all) => [...all, { id: d.id, shelf, bucket: '', ...shape }]); setPicked(d.id); } else change(d.id, shape);
    } else if (d.how === 'move') change(d.id, { x: clamp(d.from.x + dx, 0, 1 - d.from.w), y: clamp(d.from.y + dy, 0, 1 - d.from.h) });
    else change(d.id, { w: clamp(d.from.w + dx, 0.04, 1 - d.from.x), h: clamp(d.from.h + dy, 0.04, 1 - d.from.y) });
    d.moved = true;
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.how !== 'draw' || d.moved) return;
    // A tap places a shelf-shaped box there; a tap beside a picked box only lets go of it
    if (picked) return setPicked(null);
    const w = 0.7, h = 0.12;
    add({ id: d.id, shelf: nextShelf(), bucket: '', w, h, x: clamp(d.x - w / 2, 0, 1 - w), y: clamp(d.y - h / 2, 0, 1 - h) });
  };
  const add = (b: Box) => { setBoxes((all) => [...all, b]); setPicked(b.id); };
  const key = (e: React.KeyboardEvent, b: Box) => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return remove(b.id); }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const [x, y] = [step[0]! * 0.01, step[1]! * 0.01];
    change(b.id, e.shiftKey ? { w: clamp(b.w + x, 0.04, 1 - b.x), h: clamp(b.h + y, 0.04, 1 - b.y) } : { x: clamp(b.x + x, 0, 1 - b.w), y: clamp(b.y + y, 0, 1 - b.h) });
  };

  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { toast(message(e), { tone: 'error' }); } setBusy(false); };
  const save = () => run(async () => {
    const spots = boxes.map(({ id, ...s }) => ({ ...s, ...(!id.startsWith('new-') && { id }) }));
    await api.updateUnit(unit.id, { name, spots });
    await onDone();
  });
  const photo = (f: File | undefined) => f && run(async () => { await api.putUnitImage(unit.id, await shrink(f)); await reload(); });

  return (
    <div className="map-view">
      <div className="map-head">
        <input className="map-name" aria-label="Name of this unit" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        <div className="map-actions">
          <button type="button" className="btn" onClick={onDone}>Cancel</button>
          <Busy on={busy} className="btn btn-main" disabled={!name.trim() || boxes.some((b) => !b.shelf.trim() && !b.bucket.trim())} onClick={save}>Save</Busy>
        </div>
      </div>
      <p className="map-note">Tap a shelf to add a box, or drag to draw one. Drag a box to move it.</p>
      <Stage unit={unit} table={gridOf(boxes)} className="is-editing" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}>
        {boxes.map((b) => (
          <button key={b.id} type="button" data-spot={b.id} className={`spot ${b.id === picked ? 'is-picked' : ''}`} style={at(b)} aria-label={spotName(b)} aria-pressed={b.id === picked}
            onFocus={() => setPicked(b.id)} onKeyDown={(e) => key(e, b)}>
            <span className="spot-tag"><b data-clamp>{spotName(b)}</b></span>
            {b.id === picked && <i className="spot-size" data-size="1" aria-hidden="true" />}
          </button>
        ))}
      </Stage>
      {box ? (
        <div className="map-form">
          <Field label="Shelf">{(id) => <input id={id} list="map-shelves" value={box.shelf} maxLength={80} autoComplete="off" onChange={(e) => change(box.id, { shelf: e.target.value })} />}</Field>
          <Field label="Bucket, if one">{(id) => <input id={id} list="map-buckets" value={box.bucket} maxLength={80} autoComplete="off" onChange={(e) => change(box.id, { bucket: e.target.value })} />}</Field>
          <datalist id="map-shelves">{shelves.map((s) => <option key={s} value={s} />)}</datalist>
          <datalist id="map-buckets">{bucketsOf(parts, box.shelf).map((s) => <option key={s} value={s} />)}</datalist>
          <button type="button" className="btn" onClick={() => remove(box.id)}><IconTrash aria-hidden />Remove box</button>
        </div>
      ) : (
        <div className="map-form">
          <button type="button" className="btn" onClick={() => add({ id: `new-${++fresh.current}`, shelf: nextShelf(), bucket: '', x: 0.15, y: 0.44, w: 0.7, h: 0.12 })}><IconPlus aria-hidden />Add a box</button>
          {app.features.photos && <Busy on={busy} className="btn" onClick={() => file.current!.click()}>{unit.imageKey ? 'Change photo' : 'Use a photo'}</Busy>}
          <Busy on={busy} className={`btn ${sure ? 'btn-danger' : 'btn-quiet'}`} onClick={() => (sure ? run(async () => { await api.deleteUnit(unit.id); setParams({ unit: null }, { replace: true }); await onDone(); }) : setSure(true))}>{sure ? 'Yes, delete it' : 'Delete unit'}</Busy>
          <input ref={file} type="file" hidden accept="image/*" aria-label="Photo of this unit" onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      )}
    </div>
  );
}

function AddUnit({ onClose, onAdded }: { onClose(): void; onAdded(id: string): void }) {
  const { app, parts, toast } = useData();
  const { data: units } = useLoad(api.map, 'map');
  const [name, setName] = useState('');
  const [rows, setRows] = useState(4);
  const [cols, setCols] = useState(1);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!photo) return setPreview('');
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const make = async () => {
    setBusy(true);
    try {
      const taken = (units ?? []).flatMap((u) => u.spots.map((s) => s.shelf));
      const small = photo ? await shrink(photo) : null;
      const u = await api.createUnit({ name: name.trim(), ...(small ? { aspect: 1 } : { aspect: shapeOf(rows, cols), spots: grid(parts, rows, cols, taken) }) });
      // A photo that will not upload leaves an empty unit, which can be given one again from Edit
      if (small) await api.putUnitImage(u.id, small).catch((e: unknown) => toast(message(e), { tone: 'error' }));
      onAdded(u.id);
    } catch (e) { toast(message(e), { tone: 'error' }); setBusy(false); }
  };
  return (
    <Sheet title="New unit" onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><Busy on={busy} className="btn btn-main" disabled={!name.trim() || !units} onClick={make}>Add it</Busy></>}>
      <Text label="Name" value={name} onChange={setName} maxLength={80} placeholder="Garage rack" autoFocus />
      {app.features.photos && (
        <div className="map-photo">
          <button type="button" className="btn btn-big" onClick={() => file.current!.click()}>{photo ? 'Choose another photo' : 'Take or choose a photo'}</button>
          {photo && <button type="button" className="btn btn-quiet" onClick={() => setPhoto(null)}>No photo</button>}
          <input ref={file} type="file" hidden accept="image/*" aria-label="Photo" onChange={(e) => { setPhoto(e.target.files?.[0] ?? null); e.target.value = ''; }} />
          {preview && <img src={preview} alt="The photo you chose" />}
        </div>
      )}
      {!photo && (
        <div className="map-shape">
          <p>Or use a plain drawing.</p>
          <div><span className="as-label">Shelves or rows</span><Stepper label="Shelves or rows" value={rows} max={12} onChange={setRows} /></div>
          <div><span className="as-label">Buckets across</span><Stepper label="Buckets across" value={cols} max={10} onChange={setCols} /></div>
        </div>
      )}
    </Sheet>
  );
}
