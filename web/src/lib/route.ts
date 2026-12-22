import { useSyncExternalStore } from 'react';

/** The address bar is the only place navigation and filters live, so back, refresh and shared links all work. */
export interface Route { path: string; params: URLSearchParams }
type Params = Record<string, string | null | undefined>;

const read = () => location.pathname + location.search;
const subscribe = (fn: () => void) => { addEventListener('popstate', fn); return () => removeEventListener('popstate', fn); };
export function useRoute(): Route {
  const url = new URL(useSyncExternalStore(subscribe, read), location.origin);
  return { path: url.pathname, params: url.searchParams };
}
export function href(path: string, params: Params = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
export function go(to: string, opts: { replace?: boolean } = {}) {
  if (to === read()) return;
  if (opts.replace) history.replaceState(history.state, '', to); else history.pushState({ inApp: true }, '', to);
  dispatchEvent(new PopStateEvent('popstate'));
}
/** Change some query parameters and keep the rest. */
export function setParams(patch: Params, opts: { replace?: boolean } = {}) {
  const q = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(patch)) { if (v) q.set(k, v); else q.delete(k); }
  const s = q.toString();
  go(location.pathname + (s ? `?${s}` : ''), opts);
}
export const openPart = (id: string) => setParams({ part: id, add: null, text: null });
export const openAdd = (text = '') => setParams({ add: '1', text, part: null });
/** Close a sheet that lives in the query string. Goes back when we opened it, so the back button never reopens it. */
export function closeSheet(...keys: string[]) {
  if ((history.state as { inApp?: boolean } | null)?.inApp) history.back();
  else setParams(Object.fromEntries(keys.map((k) => [k, null])), { replace: true });
}
