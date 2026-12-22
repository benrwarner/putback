/* Station mode: the app takes the whole screen and behaves like a fixture on the wall, not a web page.
 * It belongs to this tab. Opening any address with ?station starts it, so a kiosk or a bookmark comes up that way. */
import { useEffect, useState, useSyncExternalStore } from 'react';

const KEY = 'putback-station';
const listeners = new Set<() => void>();
const stored = () => {
  try {
    if (new URLSearchParams(location.search).has('station')) sessionStorage.setItem(KEY, 'on');
    return sessionStorage.getItem(KEY) === 'on';
  } catch { return false; } // private window, or the unit tests
};
let on = stored();

function set(next: boolean) {
  on = next;
  try {
    if (next) sessionStorage.setItem(KEY, 'on'); else sessionStorage.removeItem(KEY);
    // A reload must not bring back a station that was just left
    const url = new URL(location.href);
    if (!next && url.searchParams.has('station')) { url.searchParams.delete('station'); history.replaceState(history.state, '', url); }
  } catch { /* lasts until reload */ }
  listeners.forEach((f) => f());
}

/** iPhones can't fill the screen from a page, and a kiosk may already be full. Station mode works either way. */
export const canFill = () => !!document.fullscreenEnabled;
export function fillScreen() {
  if (canFill() && !document.fullscreenElement) void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}
/** Call from a click: browsers only give up the whole screen when someone asks. */
export function enterStation() { set(true); fillScreen(); }
export function leaveStation() {
  set(false);
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}
// Escape, or the back gesture, closes full screen: that means leaving the station too
globalThis.document?.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && on) set(false); });

const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useStation = () => useSyncExternalStore(subscribe, () => on);

export function useFullscreen() {
  const [full, set] = useState(() => !!document.fullscreenElement);
  useEffect(() => { const f = () => set(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  return full;
}

/** True once nobody has touched the screen for `ms`. */
export function useIdle(ms: number, enabled: boolean) {
  const [idle, set] = useState(false);
  useEffect(() => {
    if (!enabled) { set(false); return; }
    let t: ReturnType<typeof setTimeout>;
    const stir = () => { set(false); clearTimeout(t); t = setTimeout(() => set(true), ms); };
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'];
    events.forEach((e) => addEventListener(e, stir, { passive: true, capture: true }));
    stir();
    return () => { clearTimeout(t); events.forEach((e) => removeEventListener(e, stir, { capture: true })); };
  }, [ms, enabled]);
  return idle;
}

/** Keeps the screen from sleeping. Browsers offer this over https and on localhost only. */
export function useAwake(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, stopped = false, asking = false;
    const take = async () => {
      if (asking || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      asking = true;
      try { lock = await navigator.wakeLock.request('screen'); if (stopped) await lock.release(); } catch { /* low battery, or not allowed */ }
      asking = false;
    };
    void take();
    // The lock is dropped whenever the page is hidden
    document.addEventListener('visibilitychange', take);
    return () => { stopped = true; document.removeEventListener('visibilitychange', take); void lock?.release().catch(() => {}); };
  }, [enabled]);
}
