import { IconAdjustmentsHorizontal, IconSearch, IconSortAscending, IconSortDescending, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PartView } from '../../../src/core/types';
import { Busy, Choice, Empty, Field, Pager, useNarrow, useSwipe } from '../components/Bits';
import { Pic } from '../components/Pic';
import { Sheet } from '../components/Sheet';
import { PartIcon } from '../icons/index';
import { api, message } from '../lib/api';
import { useData } from '../lib/data';
import { fitRows, useBox, textScale } from '../lib/fit';
import { CATEGORY_LABEL, place, plural, short, statusWord } from '../lib/labels';
import { go, openAdd, openPart, setParams, useRoute } from '../lib/route';
import { asCategory, distinct, filterParts, type Filters, type SortKey } from '../lib/search';

const STATES = [{ value: '', label: 'All' }, { value: 'available', label: 'Available' }, { value: 'low', label: 'Low' }, { value: 'out', label: 'Out' }, { value: 'in_use', label: 'In use' }] as const;
const KEYS = ['category', 'shelf', 'bucket', 'projectId', 'status'] as const;

export function Find() {
  const { parts, projects, app, toast } = useData();
  const { params } = useRoute();
  const small = useNarrow('(max-width: 899px)');
  const input = useRef<HTMLInputElement>(null);
  const [ref, box] = useBox<HTMLDivElement>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const get = (k: string) => params.get(k) || undefined;
  const f: Filters = { q: get('q'), category: asCategory(params.get('category')), shelf: get('shelf'), bucket: get('bucket'), projectId: get('projectId'), status: get('status') as Filters['status'] };
  const sort = (get('sort') ?? 'name') as SortKey, reverse = get('dir') === 'desc';
  const key = JSON.stringify([f, sort, reverse]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- key covers f, sort and reverse
  const rows = useMemo(() => filterParts(parts, f, sort, reverse), [parts, key]);
  const { per, rowH } = fitRows((box?.h ?? 0) - 1, (small ? 64 : 60) * textScale(), 84 * textScale(), rows.length);
  const [cursor, setCursor] = useState(0);
  useEffect(() => setCursor(0), [key]);
  const at = Math.min(cursor, Math.max(0, rows.length - 1));
  const page = Math.floor(at / per), pages = Math.ceil(rows.length / per);
  const turn = (n: number) => setCursor(n * per);
  const swipe = useSwipe(page, pages, turn);
  const active = KEYS.filter((k) => params.get(k)).length;
  const set = (patch: Record<string, string | null>) => setParams(patch, { replace: true });
  const clear = () => set(Object.fromEntries([...KEYS, 'q'].map((k) => [k, null])));

  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.getElementById('root')!.inert || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement, typing = el instanceof HTMLInputElement || el instanceof HTMLSelectElement;
      // A barcode scanner just types. Send stray typing to the search box so a scan is never lost.
      if (!typing && e.key.length === 1 && e.key !== ' ') { input.current?.focus(); if (e.key === '/') e.preventDefault(); return; }
      if (el instanceof HTMLSelectElement) return;
      const n = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + per, PageUp: at - per }[e.key];
      if (n === undefined) return;
      e.preventDefault();
      setCursor(Math.max(0, Math.min(rows.length - 1, n)));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  /** Enter opens the marked part. With no match it may be a bag label or a catalog number, so ask the catalogs which part it is. */
  async function enter() {
    const text = input.current?.value.trim() ?? '';
    const hits = filterParts(parts, { ...f, q: text }, sort, reverse);
    if (hits.length) return openPart((hits[at] ?? hits[0]!).id);
    if (!text) return;
    if (!app.features.lookup) return openAdd(text);
    setBusy(true);
    try {
      const { results } = await api.lookup(text);
      const mine = parts.find((p) => results.some((r) => (p.catalog && p.catalog.provider === r.provider && p.catalog.id === r.id) || (r.partNumber && p.partNumber.toLowerCase() === r.partNumber.toLowerCase())));
      if (mine) openPart(mine.id); else openAdd(text);
    } catch (e) { toast(message(e), { tone: 'error' }); }
    setBusy(false);
  }

  const filters = <FilterForm f={f} parts={parts} projects={projects} set={set} />;
  const head = (k: SortKey, label: string, cls: string) => (
    <button type="button" className={`th ${cls}`} aria-pressed={sort === k} aria-label={`Sort by ${label.toLowerCase()}${sort === k ? (reverse ? ', now descending' : ', now ascending') : ''}`}
      onClick={() => set({ sort: k === 'name' ? null : k, dir: sort === k && !reverse ? 'desc' : null })}>
      {label}{sort === k && (reverse ? <IconSortDescending aria-hidden /> : <IconSortAscending aria-hidden />)}
    </button>
  );
  return (
    <div className="find">
      <div className="search">
        <IconSearch aria-hidden />
        <input ref={input} type="search" aria-label="Find a part" placeholder={small ? 'Name, number or scan' : 'Name, part number, place, or scan a label'} value={params.get('q') ?? ''} autoComplete="off" spellCheck={false}
          onChange={(e) => set({ q: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') void enter(); if (e.key === 'Escape') set({ q: null }); }}
          role="combobox" aria-expanded="true" aria-controls="results" aria-activedescendant={rows.length ? `r-${rows[at]!.id}` : undefined} />
        <span className="hits" aria-live="polite">{plural(rows.length, 'part')}</span>
        {small && <button type="button" className={`icon-btn ${active ? 'has' : ''}`} aria-label={active ? `Filters, ${active} on` : 'Filters'} onClick={() => setOpen(true)}><IconAdjustmentsHorizontal aria-hidden />{active > 0 && <b>{active}</b>}</button>}
      </div>
      {!small && <div className="filters">{filters}{active > 0 && <button type="button" className="btn btn-quiet" onClick={clear}><IconX aria-hidden />Clear filters</button>}</div>}
      <div className="results">
        {!small && rows.length > 0 && <div className="tr thead">{head('name', 'Part', 'c-name')}<span className="th c-pn">Part number</span>{head('location', 'Place', 'c-place')}<span className="th c-use">In use</span>{head('available', 'Available', 'c-n')}</div>}
        <div className="rows" ref={ref} {...swipe}>
          {rows.length > 0 ? (
            <ul id="results" role="listbox" aria-label="Parts">
              {rows.slice(page * per, page * per + per).map((p, i) => <ResultRow key={p.id} p={p} h={rowH} on={page * per + i === at} projects={projects} />)}
            </ul>
          ) : (
            <Empty title={parts.length ? 'Nothing matches' : 'No parts yet'} actions={<>
              {(active > 0) && <button type="button" className="btn" onClick={clear}>Clear search and filters</button>}
              <Busy on={busy} className="btn btn-main" onClick={() => openAdd(f.q ?? '')}>{f.q ? 'Add this as a new part' : 'Add a part'}</Busy>
            </>}>{f.q ? `No part has “${f.q.slice(0, 60)}” in its name, number, place or fields.` : parts.length ? 'No part fits all of these filters.' : 'Add one and it will show up here.'}</Empty>
          )}
        </div>
        <Pager page={page} pages={pages} onPage={turn} />
      </div>
      {small && open && <Sheet title="Filters" onClose={() => setOpen(false)} footer={<>{active > 0 && <button type="button" className="btn" onClick={clear}>Clear</button>}<button type="button" className="btn btn-main" onClick={() => setOpen(false)}>Show {plural(rows.length, 'part')}</button></>}>{filters}</Sheet>}
    </div>
  );
}

function ResultRow({ p, h, on, projects }: { p: PartView; h: number; on: boolean; projects: { id: string; name: string }[] }) {
  const word = statusWord(p);
  const where = p.projectIds.map((id) => projects.find((x) => x.id === id)?.name).filter(Boolean);
  const out = p.inUse ? `${short(p.inUse)} ${where.length === 1 ? `in ${where[0]}` : where.length ? `in ${where.length} projects` : 'on the bench'}` : '';
  const use = [out, p.reserved ? `${short(p.reserved)} reserved` : ''].filter(Boolean).join(', ');
  return (
    <li id={`r-${p.id}`} role="option" aria-selected={on} className={`tr is-${p.status}`} style={{ height: h }} onClick={() => openPart(p.id)}>
      <span className="c-name"><Pic part={p} /><span><strong data-clamp>{p.name}</strong><small className="only-small" data-clamp>{place(p)}</small><small className="only-wide" data-clamp>{[p.package, p.manufacturer].filter(Boolean).join(', ')}</small></span></span>
      <span className="c-pn" data-clamp>{p.partNumber}</span>
      <span className="c-place" data-clamp>{place(p)}</span>
      <span className="c-use" data-clamp>{use}</span>
      <span className="c-n"><b>{short(p.available)}</b>{word ? <i className={`state is-${p.status}`}>{word}</i> : <small>of {short(p.quantity)}</small>}</span>
    </li>
  );
}

function FilterForm({ f, parts, projects, set }: { f: Filters; parts: PartView[]; projects: { id: string; name: string }[]; set(p: Record<string, string | null>): void }) {
  const cats = distinct(parts, 'category');
  const pick = (label: string, key: 'shelf' | 'bucket' | 'projectId', all: string, opts: { value: string; label: string }[]) => opts.length > 0 && (
    <Field label={label}>{(id) => <select id={id} value={f[key] ?? ''} onChange={(e) => { const v = e.target.value; set({ [key]: v, ...(key === 'shelf' && f.bucket && v && !parts.some((p) => p.shelf === v && p.bucket === f.bucket) && { bucket: null }) }); }}><option value="">{all}</option>{f[key] && !opts.some((o) => o.value === f[key]) && <option value={f[key]}>{key === 'projectId' ? 'Unknown project' : f[key]}</option>}{opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}</Field>
  );
  const shelves = f.shelf ? parts.filter((p) => p.shelf === f.shelf) : parts;
  return (
    <div className="filter-form">
      <Choice label="Stock" value={f.status ?? ''} options={[...STATES]} onChange={(v) => set({ status: v })} />
      <div className="cats" role="group" aria-label="Kind of part">
        {cats.map((c) => {
          const v = asCategory(c.value)!, on = f.category === v;
          return <button key={v} type="button" aria-pressed={on} title={`${CATEGORY_LABEL[v]}, ${c.count}`} aria-label={`${CATEGORY_LABEL[v]}, ${c.count}`} onClick={() => set({ category: on ? null : v })}><PartIcon category={v} icon={null} size="100%" /></button>;
        })}
      </div>
      {f.category && <p className="cat-name">{CATEGORY_LABEL[f.category]}</p>}
      <div className="where">
      {pick('Shelf', 'shelf', 'Any shelf', distinct(parts, 'shelf').map((x) => ({ value: x.value, label: x.value })))}
      {pick('Bucket', 'bucket', 'Any bucket', distinct(shelves, 'bucket').map((x) => ({ value: x.value, label: x.value })))}
      </div>
      {pick('Project', 'projectId', 'Any project', projects.map((x) => ({ value: x.id, label: x.name })))}
    </div>
  );
}
export const goFind = (q: string) => go(`/find?q=${encodeURIComponent(q)}`);
