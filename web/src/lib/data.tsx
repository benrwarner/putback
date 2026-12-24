import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AppEvent, Movement, PartView, ProjectView, Summary } from '../../../src/core/types';
import { api, ApiError, message, onApiState, type AppInfo, type MoveKind } from './api';
import { num } from './labels';
import { byPlace } from './search';

export interface Toast { id: number; text: string; tone: 'done' | 'error'; undo?: () => void }
/** A drawer that just moved, and who moved it. */
export interface Tag { partId: string; text: string; at: number }

export interface Data {
  app: AppInfo; parts: PartView[]; projects: ProjectView[]; summary: Summary;
  online: boolean;
  /** goes up whenever anything changed; views that load their own details depend on it */ version: number;
  tag: Tag | null; toasts: Toast[];
  reload(): Promise<void>; reloadApp(): Promise<void>;
  upsert(p: PartView): void;
  toast(text: string, opts?: { tone?: Toast['tone']; undo?: () => void }): void;
  dismiss(id: number): void;
  move(kind: MoveKind, part: PartView, a: { quantity: number; projectId?: string | null }): Promise<boolean>;
  count(part: PartView, inDrawer: number): Promise<boolean>;
}
const Ctx = createContext<Data | null>(null);
export const useData = () => useContext(Ctx)!;

const EMPTY: Summary = { partTypes: 0, units: 0, available: 0, inProjects: 0, onBench: 0, reserved: 0, low: 0, out: 0, projects: 0, activeProjects: 0, byCategory: [] };
const TAG_MS = 4500;

export function DataProvider({ app, reloadApp, online, children }: { app: AppInfo; reloadApp(): Promise<void>; online: boolean; children: (loaded: boolean, failed: boolean) => ReactNode }) {
  const [parts, setParts] = useState<PartView[]>([]);
  const [projects, setProjects] = useState<ProjectView[]>([]);
  const [summary, setSummary] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [tag, setTag] = useState<Tag | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seen = useRef(new Set<string>());
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);

  const toast = useCallback((text: string, o: { tone?: Toast['tone']; undo?: () => void } = {}) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-1), { id, text, tone: o.tone ?? 'done', undo: o.undo }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), o.tone === 'error' ? 9000 : 7000);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const totals = useCallback(async () => {
    try { const [s, p] = await Promise.all([api.summary(), api.projects()]); setSummary(s); setProjects(p); setVersion((v) => v + 1); } catch { /* onApiState shows it */ }
  }, []);
  /** Several events often arrive together, so ask for the totals once. */
  const totalsSoon = useCallback(() => { clearTimeout(soon.current); soon.current = setTimeout(totals, 60); }, [totals]);
  const reload = useCallback(async () => {
    setFailed(false);
    try { const [p] = await Promise.all([api.parts(), totals()]); setParts(p); setLoaded(true); }
    catch (e) { if (!(e instanceof ApiError) || !['offline', 'unauthorized'].includes(e.code)) { setFailed(true); toast(message(e), { tone: 'error' }); } }
  }, [totals, toast]);

  const upsert = useCallback((p: PartView) => { setParts((all) => [...all.filter((x) => x.id !== p.id), p].sort(byPlace)); totalsSoon(); }, [totalsSoon]);
  const show = useCallback((m: Movement, p: PartView) => {
    if (seen.current.has(m.id)) return;
    seen.current.add(m.id);
    upsert(p);
    const word = { added: 'restocked', used: 'used', returned: 'put back', consumed: 'used up', counted: 'counted', moved: 'moved this' }[m.kind];
    setTag({ partId: p.id, text: m.kind === 'moved' ? `${m.actor} ${word}` : `${m.actor} ${word} ${num(m.quantity)}`, at: Date.now() });
  }, [upsert]);
  useEffect(() => { if (!tag) return; const t = setTimeout(() => setTag(null), TAG_MS); return () => clearTimeout(t); }, [tag]);

  useEffect(() => { void reload(); }, [reload]);
  const wasOnline = useRef(online);
  useEffect(() => { if (online && !wasOnline.current) void reload(); wasOnline.current = online; }, [online, reload]);

  useEffect(() => {
    if (!app.features.live) {
      const f = () => { if (document.visibilityState === 'visible') void reload(); };
      addEventListener('focus', f); document.addEventListener('visibilitychange', f);
      return () => { removeEventListener('focus', f); document.removeEventListener('visibilitychange', f); };
    }
    let dropped = false;
    const hear = (data: string) => {
      const e = JSON.parse(data) as AppEvent;
      if (e.type === 'movement') show(e.movement, e.part);
      else if (e.type === 'part.created' || e.type === 'part.updated') upsert(e.part);
      else if (e.type === 'part.deleted') { setParts((all) => all.filter((p) => p.id !== e.partId)); totalsSoon(); }
      // Also sent when the link to putback cloud drops or comes back
      else if (e.type === 'reset') { void reload(); void reloadApp(); }
      else totalsSoon();
    };
    const opened = () => { if (dropped) void reload(); dropped = false; };
    // putback cloud says what changed over a WebSocket, so an idle screen costs nothing there
    if (app.hosted) return liveSocket(hear, opened, () => { dropped = true; });
    const es = new EventSource('/api/v1/events');
    es.onopen = opened;
    es.onerror = () => { dropped = true; };
    es.addEventListener('change', (ev) => hear((ev as MessageEvent<string>).data));
    return () => es.close();
  }, [app.features.live, app.hosted, reload, reloadApp, show, upsert, totalsSoon]);

  const run = useCallback(async (part: PartView, text: string | ((now: PartView) => string), fn: () => Promise<{ part: PartView; movement: Movement }>, undo: (() => Promise<{ part: PartView; movement: Movement }>) | null) => {
    try {
      const r = await fn();
      show(r.movement, r.part);
      toast(typeof text === 'string' ? text : text(r.part), undo ? { undo: () => { void run(part, (now) => `Undone. ${num(now.available)} of ${now.name} available`, undo, null); } } : {});
      return true;
    } catch (e) { toast(message(e), { tone: 'error' }); return false; }
  }, [show, toast]);

  const move = useCallback<Data['move']>((kind, part, a) => {
    const n = num(a.quantity);
    const where = a.projectId ? projects.find((p) => p.id === a.projectId)?.name ?? 'the project' : a.projectId === null ? 'the bench' : '';
    const text = {
      use: `Used ${n} ${part.name} ${a.projectId ? 'in' : 'on'} ${where}`,
      return: `Put back ${n} ${part.name}`,
      restock: `Restocked ${n} ${part.name}`,
      consume: `Used up ${n} ${part.name}`,
    }[kind];
    const note = 'Undo';
    const held = projects.find((p) => p.id === a.projectId)?.reserved.find((r) => r.partId === part.id)?.quantity ?? 0;
    const undo = {
      use: async () => {
        const r = await api.move(part.id, 'return', { ...a, note });
        // Taking them may have used up the project's reservation: put that back too
        return held && a.projectId ? { ...r, part: (await api.reserve(part.id, a.projectId, held)).part } : r;
      },
      return: () => api.move(part.id, 'use', { ...a, note }),
      restock: () => api.move(part.id, 'consume', { quantity: a.quantity, note }),
      consume: async () => {
        const r = await api.move(part.id, 'restock', { quantity: a.quantity, note });
        return a.projectId === undefined ? r : api.move(part.id, 'use', { ...a, note });
      },
    }[kind];
    return run(part, text, () => api.move(part.id, kind, a), undo);
  }, [projects, run]);
  const count = useCallback<Data['count']>((part, n) => run(part, `Counted ${part.name}: ${num(n)} in the drawer`, () => api.count(part.id, n), () => api.count(part.id, part.available + part.reserved, 'Undo')), [run]);

  const value = useMemo<Data>(() => ({ app, parts, projects, summary, online, version, tag, toasts, reload, reloadApp, upsert, toast, dismiss, move, count }),
    [app, parts, projects, summary, online, version, tag, toasts, reload, reloadApp, upsert, toast, dismiss, move, count]);
  return <Ctx.Provider value={value}>{children(loaded, failed)}</Ctx.Provider>;
}

/** A WebSocket that reconnects by itself and is pinged, so a silent loss is noticed. Returns how to stop. */
function liveSocket(hear: (data: string) => void, opened: () => void, lost: () => void) {
  let ws: WebSocket, retry: ReturnType<typeof setTimeout>, beat: ReturnType<typeof setInterval>, wait = 1000, stopped = false;
  const connect = () => {
    ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/v1/live`);
    ws.onopen = () => { wait = 1000; beat = setInterval(() => ws.send('ping'), 30_000); opened(); };
    ws.onmessage = (m) => { if (m.data !== 'pong') hear(String(m.data)); };
    ws.onclose = () => { clearInterval(beat); if (stopped) return; lost(); retry = setTimeout(connect, wait); wait = Math.min(wait * 2, 30_000); };
  };
  connect();
  return () => { stopped = true; clearTimeout(retry); clearInterval(beat); ws.close(); };
}

/** How many times someone has come back to this window. Stays at 0 while not asked for. */
function useReturns(on: boolean) {
  const [n, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const f = () => { if (document.visibilityState === 'visible') set((x) => x + 1); };
    addEventListener('focus', f); document.addEventListener('visibilitychange', f);
    return () => { removeEventListener('focus', f); document.removeEventListener('visibilitychange', f); };
  }, [on]);
  return n;
}

/**
 * Load something for the current view and load it again when the inventory changes. Keeps the old value while loading.
 * What does not come from the inventory passes `outside`, and is loaded again when someone comes back to the window.
 */
export function useLoad<T>(fn: () => Promise<T>, key: string, { outside = false } = {}): { data: T | null; error: string | null } {
  const { version } = useData();
  const returns = useReturns(outside);
  const again = outside ? returns : version;
  const [s, set] = useState<{ key: string; data: T | null; error: string | null }>({ key, data: null, error: null });
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    let live = true;
    latest.current().then((data) => { if (live) set({ key, data, error: null }); }, (e) => { if (live) set((o) => ({ key, data: o.key === key ? o.data : null, error: message(e) })); });
    return () => { live = false; };
  }, [key, again]);
  return s.key === key ? s : { data: null, error: null };
}
