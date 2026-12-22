import { IconFolders, IconLayoutGrid, IconMap2, IconPlus, IconSearch, IconSettings } from '@tabler/icons-react';
import { useCallback, useEffect, useState, lazy, Suspense } from 'react';
import { Busy, Empty, Link, Text, useNarrow } from './components/Bits';
import { Toasts } from './components/Toasts';
import { api, message, onApiState, type AppInfo } from './lib/api';
import { DataProvider, useData } from './lib/data';
import { go, openAdd, useRoute } from './lib/route';
import { AddPart } from './views/AddPart';
import { Find } from './views/Find';
import { PartPanel } from './views/PartPanel';
import { Project, Projects } from './views/Projects';
import { FirstRun, Setup } from './views/Setup';
import { Wall } from './views/Wall';

const ShopMap = lazy(async () => ({ default: (await import('./views/ShopMap')).ShopMap }));
const Receive = lazy(async () => ({ default: (await import('./views/Receive')).Receive }));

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

  if (!app) return online ? null : <Empty title="Can’t reach putback" actions={<button type="button" className="btn btn-main" onClick={load}>Try again</button>}>Check that the server is running and that this device is on the same network. This page keeps trying.</Empty>;
  if (app.authRequired && !app.authed) return <Login name={app.name} onDone={load} />;
  return <DataProvider app={app} reloadApp={load} online={online}>{(loaded) => <Shell loaded={loaded} />}</DataProvider>;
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

const NAV = [{ to: '/', label: 'Wall', Icon: IconLayoutGrid }, { to: '/find', label: 'Find', Icon: IconSearch }, { to: '/map', label: 'Map', Icon: IconMap2 }, { to: '/projects', label: 'Projects', Icon: IconFolders }] as const;

function Shell({ loaded }: { loaded: boolean }) {
  const { app, online } = useData();
  const { path, params } = useRoute();
  const small = useNarrow();
  const first = !app.setupDone;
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

  if (first) return <main className="app-first">{loaded && <FirstRun />}<Toasts /></main>;
  const link = ({ to, label, Icon }: (typeof NAV)[number]) => <Link key={to} to={to} aria-current={on(to) ? 'page' : undefined}><Icon aria-hidden />{label}</Link>;
  const add = <button type="button" className="btn btn-main add" onClick={() => openAdd()}><IconPlus aria-hidden />Add part</button>;
  const part = params.get('part'), id = path.match(/^\/projects\/([^/]+)/)?.[1];
  return (
    <div className="app">
      <header className="top">
        <Link to="/" className="brand">{app.name}</Link>
        {small ? <Link to="/setup" className="icon-btn" aria-label="Setup" aria-current={on('/setup') ? 'page' : undefined}><IconSettings aria-hidden /></Link> : <>
          <nav aria-label="Main">{NAV.map(link)}</nav>
          {add}
          <Link to="/setup" className="icon-btn" aria-label="Setup" aria-current={on('/setup') ? 'page' : undefined}><IconSettings aria-hidden /></Link>
        </>}
      </header>
      {!online && <p className="offline" role="alert">putback is not answering. This is the last stock it knew. Trying again on its own.</p>}
      {online && app.cloud && !app.cloud.online && <p className="offline" role="alert">No link to putback cloud. This is the last stock it knew, and it can’t be changed until the link is back.</p>}
      <main>
        {!loaded ? null
          : path === '/' ? <Wall />
          : path === '/find' ? <Find />
          : path === '/map' ? <Suspense fallback={null}><ShopMap /></Suspense>
          : id ? <Project key={id} id={id} />
          : path === '/projects' ? <Projects />
          : path.startsWith('/setup') ? <Setup tab={path.split('/')[2] ?? ''} />
          : <Empty title="Nothing here" actions={<Link className="btn btn-main" to="/">Back to the wall</Link>}>This address does not belong to anything.</Empty>}
      </main>
      {small && <nav className="bottom" aria-label="Main">{NAV.map(link)}{add}</nav>}
      <Toasts />
      {loaded && part && <PartPanel key={part} id={part} />}
      {loaded && !part && params.has('add') && <AddPart start={params.get('text') ?? ''} />}
      {loaded && !part && params.has('receive') && <Suspense fallback={null}><Receive /></Suspense>}
    </div>
  );
}
