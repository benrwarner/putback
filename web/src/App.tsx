import { IconArrowsMaximize, IconFolders, IconHome, IconLayoutGrid, IconMap2, IconPlus, IconSearch, IconSettings, IconUserCircle } from '@tabler/icons-react';
import { useCallback, useEffect, useState, lazy, Suspense } from 'react';
import { Busy, Empty, Link, Text, useNarrow } from './components/Bits';
import { Loading } from './components/Loading';
import { Toasts } from './components/Toasts';
import { api, message, onApiState, type AppInfo } from './lib/api';
import { DataProvider, useData } from './lib/data';
import { go, openAdd, useRoute } from './lib/route';
import { enterStation, useAwake, useIdle, useStation } from './lib/station';
import { AddPart } from './views/AddPart';
import { Find } from './views/Find';
import { PartPanel } from './views/PartPanel';
import { Project, Projects } from './views/Projects';
import { FirstRun, Setup } from './views/Setup';
import { Wall } from './views/Wall';

const ShopMap = lazy(async () => ({ default: (await import('./views/ShopMap')).ShopMap }));
// Only putback cloud shows these, so a putback at home never downloads them
const loadHome = () => import('./views/Home');
const Home = lazy(async () => ({ default: (await loadHome()).Home }));
const Account = lazy(async () => ({ default: (await import('./views/Account')).Account }));
const Receive = lazy(async () => ({ default: (await import('./views/Receive')).Receive }));
// Station mode is only fetched by screens that use it
const StationCorner = lazy(async () => ({ default: (await import('./views/Station')).StationCorner }));
const StationNews = lazy(async () => ({ default: (await import('./views/Station')).StationNews }));

export function App() {
  const [app, setApp] = useState<AppInfo | null>(null);
  const [online, setOnline] = useState(true);
  const load = useCallback(async () => { try { setApp(await api.app()); } catch { /* onApiState shows it */ } }, []);
  useEffect(() => onApiState((e) => { if (e === 'unauthorized') setApp((a) => a && { ...a, authed: false, authRequired: true }); else setOnline(e === 'online'); }), []);
  useEffect(() => { void load(); }, [load]);
  // Keep asking while the server is away, so the wall comes back by itself
  useEffect(() => { if (online) return; const t = setInterval(load, 4000); return () => clearInterval(t); }, [online, load]);
  useEffect(() => { if (app) document.title = app.name; }, [app]);
  useEffect(() => { if (app) document.documentElement.dataset.motion = app.features.motion ? 'on' : 'off'; }, [app]);

  // Fetch the front page's code while the inventory is on its way, not after it
  useEffect(() => { if (app?.hosted && location.pathname === '/') void loadHome(); }, [app?.hosted]);

  if (!app) return online ? <Loading whole /> : <Empty title="Can’t reach putback" actions={<button type="button" className="btn btn-main" onClick={load}>Try again</button>}>Check that the server is running and that this device is on the same network. This page keeps trying.</Empty>;
  if (app.authRequired && !app.authed) return app.hosted ? <SignIn /> : <Login name={app.name} onDone={load} />;
  return <DataProvider app={app} reloadApp={load} online={online}>{(loaded, failed) => <Shell loaded={loaded} failed={failed} />}</DataProvider>;
}

/** The email link is sent by the accounts service, on a page of its own, so this is a full page load. */
function SignIn() {
  return (
    <main className="login">
      <div className="signin">
        <h1>Your parts, from anywhere</h1>
        <p>Sign in with your email to see your putback cloud inventory. We send you a link, so there is no password.</p>
        <a className="btn btn-main btn-big" href="/signin">Sign in with email</a>
        <a className="btn btn-quiet" href="/plans">See the plan</a>
      </div>
    </main>
  );
}

function Login({ name, onDone }: { name: string; onDone(): Promise<void> }) {
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const enter = async () => { setBusy(true); setError(''); try { await api.login(token); await onDone(); } catch (e) { setError(message(e)); } setBusy(false); };
  return (
    <main className="login">
      <form onSubmit={(e) => { e.preventDefault(); void enter(); }}>
        <h1>{name}</h1>
        <Text label="Access token" type="password" autoComplete="current-password" value={token} onChange={setToken} autoFocus className="big-input" help="It was chosen when putback was set up, or is in PUTBACK_TOKEN on the server." />
        {error && <p className="error" role="alert">{error}</p>}
        <Busy on={busy} type="submit" className="btn btn-main btn-big" disabled={!token}>Sign in</Busy>
      </form>
    </main>
  );
}

const HOME_NAV = [{ to: '/', label: 'Wall', Icon: IconLayoutGrid }, { to: '/find', label: 'Find', Icon: IconSearch }, { to: '/map', label: 'Map', Icon: IconMap2 }, { to: '/projects', label: 'Projects', Icon: IconFolders }];
// Signed in to the cloud you are away from the drawers, so it opens on what needs attention
const CLOUD_NAV = [{ to: '/', label: 'Home', Icon: IconHome }, { to: '/wall', label: 'Wall', Icon: IconLayoutGrid }, ...HOME_NAV.slice(1)];

function Shell({ loaded, failed }: { loaded: boolean; failed: boolean }) {
  const { app, online, reload } = useData();
  const { path, params } = useRoute();
  const small = useNarrow();
  const first = !app.setupDone;
  const hosted = !!app.hosted, locked = app.writable === false;
  const station = useStation() && !first;
  // A station is a board on the wall, so it opens on the drawers, in the cloud too
  const NAV = hosted && !station ? CLOUD_NAV : HOME_NAV;
  const gear = hosted ? { to: '/account', label: 'Account', Icon: IconUserCircle } : { to: '/setup', label: 'Setup', Icon: IconSettings };
  const on = (to: string) => (to === '/' ? path === '/' : path === to || path.startsWith(`${to}/`));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (e.key !== '/' || first || e.metaKey || e.ctrlKey || document.getElementById('root')!.inert || el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || path === '/find') return;
      e.preventDefault(); go('/find');
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [first, path]);

  useAwake(station);
  const idle = useIdle(20_000, station);
  // Whoever walked away comes back to the board. A half typed part is left alone.
  const away = useIdle(120_000, station);
  useEffect(() => { if (away && !params.has('add') && !params.has('receive')) go('/', { replace: true }); }, [away, params]);
  useEffect(() => { if (station) document.documentElement.dataset.station = ''; else delete document.documentElement.dataset.station; }, [station]);

  const waiting = failed
    ? <Empty title="Your parts can’t load" actions={<button type="button" className="btn btn-main" onClick={() => void reload()}>Try again</button>}>putback answered with an error.</Empty>
    : <Loading />;
  if (first) return <main className="app-first">{loaded ? <FirstRun /> : waiting}<Toasts /></main>;
  const link = ({ to, label, Icon }: (typeof HOME_NAV)[number]) => <Link key={to} to={to} aria-current={on(to) ? 'page' : undefined}><Icon aria-hidden />{label}</Link>;
  // Home has its own large Add button, so it is not offered twice there
  const add = !locked && !(hosted && !station && path === '/') && <button type="button" className="btn btn-main add" aria-label="Add part" onClick={() => openAdd()}><IconPlus aria-hidden />{small ? 'Add' : 'Add part'}</button>;
  const settings = <Link to={gear.to} className="icon-btn" aria-label={gear.label} aria-current={on(gear.to) ? 'page' : undefined}><gear.Icon aria-hidden /></Link>;
  const part = params.get('part'), id = path.match(/^\/projects\/([^/]+)/)?.[1];
  // In a station the corner holds the clock and the way out, not the account
  const enter = <button type="button" className="icon-btn" aria-label="Station mode" title="Station mode: fill the screen" onClick={() => { go('/'); enterStation(); }}><IconArrowsMaximize aria-hidden /></button>;
  const corner = station ? <Suspense fallback={null}><StationCorner /></Suspense> : settings;
  return (
    <div className={`app ${station ? 'station' : ''} ${station && idle && !part && !params.has('add') && !params.has('receive') ? 'is-idle' : ''}`}>
      <header className="top">
        <Link to="/" className="brand">{app.name}</Link>
        {small ? <>{!station && <span className="top-end">{enter}{settings}</span>}{station && corner}</> : <>
          <nav aria-label="Main">{NAV.map(link)}</nav>
          {add}
          {!station && enter}
          {corner}
        </>}
      </header>
      {!online && <p className="offline" role="alert">putback is not answering. This is the last stock it knew. Trying again on its own.</p>}
      {online && app.cloud && !app.cloud.online && <p className="offline" role="alert">No link to putback cloud. This is the last stock it knew, and it can’t be changed until the link is back.</p>}
      {locked && <p className="offline lapsed" role="status"><span>There is no active plan, so this is read-only. Everything is here to look at and download.</span><a className="btn" href="/plans">See the plan</a></p>}
      <main>
        {!loaded ? waiting
          : hosted && !station && path === '/' ? <Suspense fallback={<Loading />}><Home /></Suspense>
          : hosted && (path === '/account' || path.startsWith('/account/') || path.startsWith('/setup')) ? <Suspense fallback={<Loading />}><Account tab={path.split('/')[2] ?? ''} /></Suspense>
          : path === '/' || (hosted && path === '/wall') ? <Wall station={station} idle={station && idle && !part} />
          : path === '/find' ? <Find />
          : path === '/map' ? <Suspense fallback={<Loading />}><ShopMap /></Suspense>
          : id ? <Project key={id} id={id} />
          : path === '/projects' ? <Projects />
          : path.startsWith('/setup') ? <Setup tab={path.split('/')[2] ?? ''} />
          : <Empty title="Nothing here" actions={<Link className="btn btn-main" to="/">{hosted ? 'Back to Home' : 'Back to the wall'}</Link>}>This address does not belong to anything.</Empty>}
      </main>
      {small && <nav className="bottom" aria-label="Main" style={{ gridTemplateColumns: `repeat(${NAV.length + (add ? 1 : 0)}, 1fr)` }}>{NAV.map(link)}{add}</nav>}
      <Toasts />
      {station && loaded && !part && <Suspense fallback={null}><StationNews /></Suspense>}
      {loaded && part && <PartPanel key={part} id={part} />}
      {loaded && !part && !locked && params.has('add') && <AddPart start={params.get('text') ?? ''} />}
      {loaded && !part && !locked && params.has('receive') && <Suspense fallback={null}><Receive /></Suspense>}
    </div>
  );
}
