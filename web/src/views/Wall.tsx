import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { PartView } from '../../../src/core/types';
import { Busy, Empty, Pager, useNarrow, useSwipe } from '../components/Bits';
import { Drawer } from '../components/Drawer';
import { Pic } from '../components/Pic';
import { api, message } from '../lib/api';
import { useData } from '../lib/data';
import { layoutWall, useBox, type Shelf, textScale, drawerScale } from '../lib/fit';
import { place, shelfName, short } from '../lib/labels';
import { openAdd, openPart } from '../lib/route';
import { Metrics } from './Metrics';

let lastPage = 0; // the wall comes back where you left it
const StationLately = lazy(async () => ({ default: (await import('./Station')).StationLately }));
const PAGE_MS = 12_000;

export function Wall({ station = false, idle = false }: { station?: boolean; idle?: boolean }) {
  const { app, parts, summary, tag, toast, reload } = useData();
  const small = useNarrow();
  const tight = useNarrow('(max-width: 899px)');
  const wide = useNarrow(station ? '(min-width: 1100px)' : '(min-width: 1500px)');
  const [ref, box] = useBox<HTMLDivElement>();
  const [page, setPage] = useState(lastPage);
  const [busy, setBusy] = useState(false);

  const shelves = useMemo(() => {
    const m = new Map<string, PartView[]>();
    for (const p of parts) m.set(p.shelf, [...(m.get(p.shelf) ?? []), p]);
    return [...m].map(([key, items]): Shelf<PartView> => ({ key, items }));
  }, [parts]);
  const z = textScale(), d = drawerScale();
  const layout = useMemo(() => box && box.h > 0 ? layoutWall(shelves, box, small
    ? { gap: 6, ledge: 24 * z, rowGap: 8, min: { w: 106 * z * d, h: 92 * z * d }, pager: 48 }
    : { gap: 8, ledge: 28 * z, rowGap: 12, min: { w: Math.max(116, Math.min(168, box.w / 11)) * z * d, h: Math.max(84 * z, box.h / 7) * d }, pager: 52 }) : null, [shelves, box, small, z, d]);

  const pages = layout?.pages.length ?? 1;
  const at = Math.min(page, pages - 1);
  const turn = (n: number) => { lastPage = n; setPage(n); };
  const rows = layout?.pages[at] ?? [];
  const swipe = useSwipe(at, pages, turn);

  // An agent moved something that is on another page: say so, because no drawer in view will slide.
  const told = useRef(0);
  useEffect(() => {
    if (!tag || !layout || tag.at === told.current) return;
    told.current = tag.at;
    // A station has nobody at it to turn the page, so it turns to the drawer itself
    if (station) { const to = layout.pages.findIndex((pg) => pg.some((r) => r.some((s) => s.items.some((p) => p.id === tag.partId)))); if (to >= 0) turn(to); return; }
    if (tag.text.startsWith('You ') || rows.some((r) => r.some((s) => s.items.some((p) => p.id === tag.partId)))) return;
    const p = parts.find((x) => x.id === tag.partId);
    if (p) toast(`${tag.text}: ${p.name}`);
  }, [tag, layout, rows, parts, toast, station]);

  // Left alone, a station goes round its pages, so everything is seen. A drawer that just moved stays up.
  useEffect(() => {
    if (!idle || pages < 2 || tag) return;
    const t = setTimeout(() => turn((at + 1) % pages), PAGE_MS);
    return () => clearTimeout(t);
  }, [idle, pages, at, tag]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (document.getElementById('root')!.inert || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'PageDown') return turn(Math.min(at + 1, pages - 1));
      if (e.key === 'PageUp') return turn(Math.max(at - 1, 0));
      const step = { ArrowRight: 1, ArrowDown: layout?.cols ?? 1, ArrowLeft: -1, ArrowUp: -(layout?.cols ?? 1) }[e.key];
      if (!step || (el && el !== document.body && !el.dataset.part)) return;
      const all = [...document.querySelectorAll<HTMLElement>('.drawer')];
      const i = el?.dataset.part ? all.indexOf(el) : -1;
      e.preventDefault();
      all[i < 0 ? 0 : Math.min(all.length - 1, Math.max(0, i + step))]?.focus();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  if (!parts.length) return (
    <div className="wall-view">
      <Empty title="Your wall is empty" actions={app.writable !== false && <>
        <button type="button" className="btn btn-main" onClick={() => openAdd()}>Add your first part</button>
        {!app.hosted && <Busy on={busy} className="btn" onClick={async () => { setBusy(true); try { await api.sample(); await reload(); toast('Loaded sample parts'); } catch (e) { toast(message(e), { tone: 'error' }); } setBusy(false); }}>Load sample parts</Busy>}
      </>}>Each part gets a drawer here. Give it a shelf and a bucket number and you will always find it.</Empty>
    </div>
  );

  const low = parts.filter((p) => p.status !== 'ok').sort((a, b) => a.available - b.available);
  return (
    <div className="wall-view">
      <Metrics s={summary} small={tight} />
      <div className="wall-area">
        <div className="wall-col">
          <div className="wall" ref={ref} {...swipe}>
            {rows.map((row) => (
              <div className="wall-row" key={`${row[0]!.shelf}/${row[0]!.items[0]!.id}`}>
                {row.map((s) => (
                  <section className="shelf" key={s.shelf} aria-label={shelfName(s.shelf)}>
                    <div className="shelf-drawers">
                      {s.items.map((p) => <div key={p.id} style={{ width: layout!.cell.w, height: layout!.cell.h }}><Drawer part={p} tag={tag?.partId === p.id ? tag.text : null} /></div>)}
                    </div>
                    <div className="ledge" aria-hidden="true"><span data-clamp title={shelfName(s.shelf)}>{shelfName(s.shelf)}</span></div>
                  </section>
                ))}
              </div>
            ))}
            {pages > 1 && <Pager page={at} pages={pages} onPage={turn} />}
          </div>
        </div>
        {wide && (station ? <div className="station-rail">
          {low.length > 0 && <LowList parts={low} />}
          <Suspense fallback={null}><StationLately /></Suspense>
        </div> : low.length > 0 && <LowList parts={low} />)}
      </div>
    </div>
  );
}

function LowList({ parts }: { parts: PartView[] }) {
  const [ref, box] = useBox<HTMLUListElement>();
  const n = box ? Math.max(1, Math.floor((box.h + 8) / (68 * textScale() + 8))) : 0;
  const shown = parts.length > n ? n - 1 : n;
  return (
    <aside className="low-list" aria-label="Running low">
      <h2>Running low</h2>
      <ul ref={ref}>
        {parts.slice(0, shown).map((p) => (
          <li key={p.id}><button type="button" onClick={() => openPart(p.id)}>
            <Pic part={p} />
            <span className="low-name"><strong data-clamp>{p.name}</strong><small data-clamp>{place(p)}</small></span>
            <span className={`low-n is-${p.status}`}><b>{short(p.available)}</b> {p.status === 'out' ? 'out' : 'left'}</span>
          </button></li>
        ))}
        {parts.length > shown && <li className="more">and {parts.length - shown} more</li>}
      </ul>
    </aside>
  );
}
