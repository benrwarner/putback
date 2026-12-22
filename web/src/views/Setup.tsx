import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { Snapshot } from '../../../src/core/types';
import { Busy, Choice, Empty, Field, Link, Text, Toggle } from '../components/Bits';
import { missing, OptionForm } from '../components/OptionForm';
import { matches, type Existing } from '../../../src/core/shipments';
import { api, ApiError, message, type MoveCounts, type Moved, type Adapter, type ConnectionConfig, type Features, type ImportRow, type LibraryInfo, type Options, type SetupInfo, type SetupPatch } from '../lib/api';
import { useData } from '../lib/data';
import { num, plural } from '../lib/labels';
import { go } from '../lib/route';
import { getTextSize, getTheme, setTextSize, setTheme, type TextSize, type Theme } from '../lib/theme';
import { FeatureList, PresetPicker, Total } from './Features';

const RUNS = { local: 'On this machine', 'self-hosted': 'Your own server', cloud: 'Cloud' } as const;
const isLocked = (info: SetupInfo) => (path: string) => info.locked.some((l) => path === l || path.startsWith(`${l}.`));

function useSetup() {
  const { reloadApp } = useData();
  const [info, setInfo] = useState<SetupInfo | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.setup().then((i) => { setInfo(i); setError(''); }, (e) => setError(message(e))), []);
  useEffect(() => { void load(); }, [load]);
  const save = async (p: SetupPatch) => { setInfo(await api.saveSetup(p)); await reloadApp(); };
  return { info, error, load, save };
}
type Ctl = { info: SetupInfo; locked(path: string): boolean; save(p: SetupPatch): Promise<void>; load(): Promise<void> };

/* ---------- first run: one screen with sensible answers filled in, two more for those who want to choose ---------- */
export function FirstRun() {
  const { info, error, load, save } = useSetup();
  const { toast } = useData();
  const [step, setStep] = useState<'quick' | 'features' | 'data'>('quick');
  const [name, setName] = useState<string | null>(null);
  const [f, setF] = useState<Features | null>(null);
  const [busy, setBusy] = useState(false);
  const [store, setStore] = useState<Pending>(null), [files, setFiles] = useState<Pending>(null);
  if (error && !info) return <Empty title="Setup can’t load" actions={<button type="button" className="btn btn-main" onClick={load}>Try again</button>}>{error}</Empty>;
  if (!info) return null;
  const locked = isLocked(info), features = f ?? info.config.features;
  const finish = async () => {
    setBusy(true);
    try {
      const first = { ...(name !== null && !locked('name') && { name }), features };
      if (store || files) { await api.saveSetup(first); await store?.go(); await files?.go(); }
      await save({ ...first, setupDone: true }); go('/', { replace: true }); }
    catch (e) { toast(message(e), { tone: 'error' }); setBusy(false); }
  };
  return (
    <div className="first">
      <header><h1>{{ quick: 'Set up your wall', features: 'How much should it do?', data: 'Where your data lives' }[step]}</h1></header>
      <div className="first-body">
        {step === 'quick' ? <>
          <p className="lede">Every part you own gets a drawer on this wall, so you can see what you have and where it is.</p>
          <Text label="Name your wall" value={name ?? info.config.name} onChange={setName} disabled={locked('name')} maxLength={60} help={locked('name') ? 'Set by the server’s environment.' : undefined} />
          <div><span className="as-label">Text size</span><TextSizePicker /></div>
          <p className="lede">That is all it needs. You can change anything later from Setup.</p>
        </> : step === 'features' ? <>
          <PresetPicker info={info} f={features} onChange={setF} locked={locked} />
          <details><summary>Choose each feature</summary><FeatureList info={info} f={features} onChange={setF} locked={locked} /></details>
        </> : <>
          <p className="lede">The choices below work without any changes. You can move everything later from Setup.</p>
          <Place kind="store" ctl={{ info, locked, save, load }} pending={setStore} />
          {features.photos || features.models3d ? <Place kind="files" ctl={{ info, locked, save, load }} pending={setFiles} /> : null}
        </>}
      </div>
      <footer>
        {step === 'quick' ? <>
          <button type="button" className="btn btn-quiet btn-big push" disabled={busy} onClick={() => setStep('features')}>Choose features and storage</button>
          <Busy on={busy} className="btn btn-main btn-big" onClick={finish}>Open the wall</Busy>
        </> : <>
          <Total f={features} costs={info.costs} />
          <button type="button" className="btn btn-big" onClick={() => setStep(step === 'data' ? 'features' : 'quick')}>Back</button>
          {step === 'features' ? <button type="button" className="btn btn-main btn-big" onClick={() => setStep('data')}>Next</button>
            : <Busy on={busy} className="btn btn-main btn-big" disabled={(!!store && !store.ready) || (!!files && !files.ready)} onClick={finish}>Open the wall</Busy>}
        </>}
      </footer>
    </div>
  );
}

/* ---------- settings ---------- */
const TABS: { id: string; label: string; view(c: Ctl): ReactNode }[] = [
  { id: '', label: 'General', view: (c) => <General {...c} /> },
  { id: 'features', label: 'Features', view: (c) => <FeatureTab {...c} /> },
  { id: 'storage', label: 'Storage', view: (c) => <><Cloud {...c} />{!c.info.config.cloud && <><Place kind="store" ctl={c} /><Place kind="files" ctl={c} /></>}</> },
  { id: 'catalogs', label: 'Part lookup', view: (c) => <Catalogs {...c} /> },
  { id: 'apps', label: 'Connected apps', view: (c) => <Connections {...c} /> },
  { id: 'data', label: 'Import and backup', view: (c) => <DataTab {...c} /> },
];
export function Setup({ tab }: { tab: string }) {
  const { info, error, load, save } = useSetup();
  const at = TABS.find((t) => t.id === tab) ?? TABS[0]!;
  return (
    <div className="setup">
      <h1 className="sr">Setup</h1>
      <nav className="setup-nav" aria-label="Setup">
        {TABS.map((t) => <Link key={t.id} to={t.id ? `/setup/${t.id}` : '/setup'} aria-current={t === at ? 'page' : undefined}>{t.label}</Link>)}
      </nav>
      <div className="setup-body" key={at.id} tabIndex={-1}>
        {error && !info && <Empty title="Setup can’t load" actions={<button type="button" className="btn btn-main" onClick={load}>Try again</button>}>{error}</Empty>}
        {info && at.view({ info, load, save, locked: isLocked(info) })}
      </div>
    </div>
  );
}

const holds = (c: MoveCounts) => `${plural(c.parts, 'part')}, ${plural(c.projects, 'project')} and ${plural(c.files, 'photo or 3D file', 'photos and 3D files')}`;

function Cloud({ info, locked, load }: Ctl) {
  const { reload, reloadApp } = useData();
  const { busy, run } = useTry();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [ask, setAsk] = useState<{ here: MoveCounts | null; there: MoveCounts } | null>(null);
  const [moved, setMoved] = useState<Moved | null>(null);
  const on = info.config.cloud;
  const refresh = () => Promise.all([load(), reload(), reloadApp()]);
  const after = async (change: () => Promise<unknown>, done: string) => { setAsk(null); setMoved(null); if (await run(change, done)) await refresh(); };
  const look = (to?: { url: string; token: string }) => run(async () => setAsk(await api.previewMove(to)));
  const move = () => after(async () => setMoved((await (on ? api.bringHome() : api.moveToCloud({ url, token }))).moved), on ? 'Your inventory is back on this server' : 'Moved to putback cloud');
  const confirm = ask && <>
    <p className="note">{ask.here
      ? `This copies ${holds(ask.here)} to the cloud, replacing what is there now: ${holds(ask.there)}.`
      : `This copies ${holds(ask.there)} to this server, replacing what was stored here before you connected.`} A backup of what gets replaced is saved first.</p>
    <div className="row"><Busy on={busy} className="btn btn-main" onClick={move}>{busy ? 'Copying' : ask.here ? 'Move to cloud' : 'Bring it home'}</Busy><button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setAsk(null)}>Cancel</button></div>
  </>;
  return (
    <section className="set">
      <h2>putback cloud</h2>
      {moved && <p className="note" role="status">Copied {holds(moved)}.{moved.missing ? ` ${plural(moved.missing, 'file')} could not be found.` : ''}{moved.backup ? ` What was replaced is saved on the server as ${moved.backup}.` : ''}</p>}
      {on ? <>
        <p>Your inventory is at {on.url}. A copy is kept here for when the internet is down.</p>
        <p>Bring it home to keep using it on this server without the cloud. Disconnect only goes back to what was stored here before you connected.</p>
        {!locked('cloud') && !ask && <div className="row"><Busy on={busy} className="btn btn-main" onClick={() => look()}>Bring it home</Busy><Busy on={busy} className="btn" onClick={() => after(api.disconnectCloud, 'Disconnected')}>Disconnect</Busy></div>}
      </> : <>
        <p>Connect to use the inventory already in the cloud, or move the one here up to it.</p>
        <Text label="Cloud address" value={url} onChange={(v) => { setUrl(v); setAsk(null); }} />
        <Text label="Access token" type="password" autoComplete="off" value={token} onChange={(v) => { setToken(v); setAsk(null); }} help="Made on your putback account page. It starts with pbk_." />
        {!ask && <div className="row"><Busy on={busy} className="btn btn-main" disabled={!url || !token || locked('cloud')} onClick={() => after(() => api.connectCloud({ url, token }), 'Connected to putback cloud')}>Connect</Busy><Busy on={busy} className="btn" disabled={!url || !token || locked('cloud')} onClick={() => look({ url, token })}>Move what is here to the cloud</Busy></div>}
      </>}
      {confirm}
    </section>
  );
}

function useTry() {
  const { toast } = useData();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await fn(); if (done) toast(done); return true; } catch (e) { toast(message(e), { tone: 'error' }); return false; } finally { setBusy(false); }
  };
  return { busy, run };
}

export function TextSizePicker() {
  const [size, pick] = useState<TextSize>(getTextSize);
  return <Choice<TextSize> label="Text size" value={size} options={[{ value: 'normal', label: 'Normal' }, { value: 'large', label: 'Larger' }]} onChange={(s) => { setTextSize(s); pick(s); }} />;
}

function General({ info, locked, save }: Ctl) {
  const { app, reloadApp } = useData();
  const { busy, run } = useTry();
  const [name, setName] = useState(info.config.name);
  const [token, setToken] = useState('');
  const [theme, pickTheme] = useState<Theme>(getTheme);
  const [show, setShow] = useState(false);
  return <>
    <section className="set">
      <h2>Name</h2>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); void run(() => save({ name }), 'Saved the name'); }}>
        <Text label="Shown at the top" value={name} onChange={setName} disabled={locked('name')} maxLength={60} help={locked('name') ? 'Set by the server’s environment.' : undefined} />
        <button className="btn" disabled={busy || locked('name') || !name.trim() || name === info.config.name}>Save name</button>
      </form>
    </section>
    <section className="set">
      <h2>Theme</h2>
      <Choice<Theme> label="Theme" value={theme} options={[{ value: 'system', label: 'Same as device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={(t) => { setTheme(t); pickTheme(t); }} />
    </section>
    <section className="set">
      <h2>Text size</h2>
      <p>Larger letters and buttons on this screen only, so the wall and your phone can differ.</p>
      <TextSizePicker />
    </section>
    <section className="set">
      <h2>Access token</h2>
      <p>{app.authRequired ? 'People and agents need the token to get in.' : 'Anyone on your network can open putback and change stock. Set a token to lock it.'}</p>
      {locked('token') ? <p className="help">Set by the server’s environment.</p> : <form className="inline" onSubmit={(e) => {
        e.preventDefault();
        // The new token ends this browser's session, so sign in again with it straight away
        void run(async () => { await api.saveSetup({ token }); await api.login(token); setToken(''); await reloadApp(); }, 'Saved the token');
      }}>
        <Text label={app.authRequired ? 'New token' : 'Token'} type={show ? 'text' : 'password'} autoComplete="new-password" value={token} onChange={setToken} minLength={12} help="At least 12 characters. Give the same one to your agent." />
        <button type="button" className="btn btn-quiet" onClick={() => {
          setToken([...crypto.getRandomValues(new Uint8Array(20))].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('')); setShow(true);
        }}>Make one for me</button>
        <button className="btn" disabled={busy || token.length < 12}>Save token</button>
      </form>}
      {app.authRequired && <div className="row">
        <button type="button" className="btn" onClick={() => run(async () => { await api.logout(); await reloadApp(); })}>Sign out here</button>
        {!locked('token') && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(() => save({ token: '' }), 'Removed the token')}>Remove the token</button>}
      </div>}
    </section>
    {app.features.mcp && <section className="set">
      <h2>Agent address</h2>
      <p>Add this as an MCP server in your agent{app.authRequired && ', with the token as a bearer token'}.</p>
      <CopyLine text={`${app.publicUrl || location.origin}/mcp`} />
    </section>}
    <p className="quiet">putback {app.version}</p>
  </>;
}
export function CopyLine({ text, label = 'Agent address', done = 'Copied the address' }: { text: string; label?: string; done?: string }) {
  const { toast } = useData();
  // The clipboard needs https, which many home servers do not have; the box is selectable either way
  return <div className="inline copy"><input readOnly aria-label={label} value={text} onFocus={(e) => e.target.select()} />{navigator.clipboard && <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(text).then(() => toast(done))}>Copy</button>}</div>;
}

function FeatureTab({ info, locked, save }: Ctl) {
  const { busy, run } = useTry();
  const [f, setF] = useState(info.config.features);
  const dirty = JSON.stringify(f) !== JSON.stringify(info.config.features);
  return <>
    <PresetPicker info={info} f={f} onChange={setF} locked={locked} />
    <FeatureList info={info} f={f} onChange={setF} locked={locked} />
    <div className="stick"><Total f={f} costs={info.costs} />{info.costs && <span className="quiet measured">Measured on {info.costs.measuredOn}</span>}<Busy on={busy} className="btn btn-main" disabled={!dirty} onClick={() => run(() => save({ features: f }), 'Saved features')}>Save features</Busy></div>
  </>;
}

function State({ s }: { s?: { state: string; detail?: string } }) {
  if (!s) return null;
  return <span className={`conn is-${s.state}`}><i aria-hidden="true" />{s.state === 'ok' ? 'Working' : s.state === 'connecting' ? 'Connecting' : 'Not working'}{s.state !== 'ok' && s.detail ? `: ${s.detail}` : ''}</span>;
}
function useTest(kind: Parameters<typeof api.testAdapter>[0]['kind']) {
  const [r, setR] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const test = async (adapter: string, options: Options, id?: string) => { setBusy(true); setR(null); try { setR(await api.testAdapter({ kind, adapter, options, ...(id && { id }) })); } catch (e) { setR({ ok: false, message: message(e) }); } setBusy(false); };
  return { test, testing: busy, clear: () => setR(null), result: r && <p className={r.ok ? 'good' : 'error'} role="status">{r.message}</p> };
}
function AdapterPicker({ list, value, onChange, label, disabled }: { list: Adapter[]; value: string; onChange(id: string): void; label: string; disabled?: boolean }) {
  return (
    <div className="adapters" role="group" aria-label={label}>
      {list.map((a) => <button key={a.id} type="button" className="preset" aria-pressed={a.id === value} disabled={disabled} onClick={() => onChange(a.id)}><strong>{a.label}</strong><span>{a.description}</span><small>{RUNS[a.runs]}</small></button>)}
    </div>
  );
}

type Pending = { ready: boolean; go(): Promise<unknown> } | null;
/** `pending` (first run): the choice is reported upward and carried out by the page's own button. */
function Place({ kind, ctl, pending }: { kind: 'store' | 'files'; ctl: Ctl; pending?(p: Pending): void }) {
  const compact = !!pending;
  const { info, locked, load } = ctl;
  const { reload } = useData();
  const now = kind === 'store' ? info.config.storage : info.config.files, list = kind === 'store' ? info.stores : info.files;
  const root = kind === 'store' ? 'storage' : 'files';
  const [adapter, setAdapter] = useState(now.adapter);
  const [options, setOptions] = useState(now.options);
  const [copy, setCopy] = useState(true);
  const { busy, run } = useTry();
  const { test, testing, result, clear } = useTest(kind);
  const def = list.find((a) => a.id === adapter);
  const fixed = info.locked.some((l) => l === root || l.startsWith(`${root}.`));
  const changed = adapter !== now.adapter || JSON.stringify(options) !== JSON.stringify(now.options);
  const what = kind === 'store' ? 'inventory' : 'photos and 3D files';
  const lacks = def ? missing(def.options, options) : [];
  const [taken, setTaken] = useState(false);
  useEffect(() => { setTaken(false); }, [adapter, options, copy]);
  const ready = !!def && !lacks.length;
  useEffect(() => {
    // Nothing to copy yet; an inventory that is already there is simply opened
    pending?.(changed && !fixed ? { ready, go: () => (kind === 'store' ? api.switchStorage : api.switchFiles)({ adapter, options, copy: false }) } : null);
  }, [pending, changed, fixed, ready, kind, adapter, options]);
  const move = (overwrite = false) => run(async () => { const b = { adapter, options, copy }; try { await (kind === 'store' ? api.switchStorage({ ...b, overwrite }) : api.switchFiles(b)); } catch (e) { if (kind === 'store' && copy && !overwrite && e instanceof ApiError && e.code === 'conflict') setTaken(true); throw e; } await load(); await reload(); }, `Your ${what} now ${kind === 'store' ? 'lives' : 'live'} in ${def!.label}`);
  return (
    <section className="set">
      <h2>{kind === 'store' ? 'Inventory' : 'Photos and 3D files'} {!compact && <State s={info.status[root]} />}</h2>
      {fixed && <p className="help">Set by the server’s environment, so it can’t be changed here.</p>}
      <AdapterPicker list={list} value={adapter} label={`Where your ${what} live`} disabled={fixed} onChange={(id) => { setAdapter(id); setOptions(id === now.adapter ? now.options : {}); clear(); }} />
      {def && !fixed && (changed || !compact) && def.options.length > 0 && <OptionForm key={adapter} fields={def.options} value={options} onChange={(o) => { setOptions(o); clear(); }} locked={(k) => locked(`${root}.options.${k}`)} />}
      {changed && !fixed && <>
        {!compact && <div className="field line"><Toggle on={copy} onChange={setCopy} label={`Copy my ${what} over`} /><span>Copy my {what} over<small className="help">{copy ? 'The old copy stays where it is.' : 'Opens whatever is already there, or starts empty. The current one stays where it is.'}</small></span></div>}
        {result}
        {taken && <div className="field"><p>{def?.label} already holds an inventory, perhaps an older copy of this one. Replacing it can’t be undone.</p><Busy on={busy} className="btn" onClick={() => move(true)}>Replace it with the current inventory</Busy></div>}
        <div className="row"><Busy on={testing} className="btn" disabled={lacks.length > 0} onClick={() => test(adapter, options)}>Test</Busy>{!compact && <Busy on={busy} className="btn btn-main" disabled={lacks.length > 0} onClick={() => move()}>Move to {def?.label}</Busy>}</div>
      </>}
    </section>
  );
}

function Catalogs({ info, locked, save }: Ctl) {
  const { app } = useData();
  if (!app.features.lookup) return <Empty title="Part lookup is off" actions={<Link className="btn btn-main" to="/setup/features">Go to features</Link>}>Turn on Part lookup to fill in parts from their catalog number.</Empty>;
  return <>{info.catalogs.filter((c) => c.id !== 'library').map((c) => <CatalogRow key={c.id} def={c} info={info} locked={locked} save={save} />)}{app.features.library && <Library />}</>;
}
function CatalogRow({ def, info, locked, save }: { def: Adapter } & Omit<Ctl, 'load'>) {
  const cur = info.config.catalogs[def.id] ?? { enabled: false, options: {} };
  const [options, setOptions] = useState(cur.options);
  const [open, setOpen] = useState(false);
  const { busy, run } = useTry();
  const { test, testing, result, clear } = useTest('catalog');
  const lacks = missing(def.options, options);
  const put = (enabled: boolean, done: string) => run(() => save({ catalogs: { ...info.config.catalogs, [def.id]: { enabled, options } } }), done);
  const lockedOn = locked(`catalogs.${def.id}.enabled`);
  return (
    <section className="set">
      <div className="set-head">
        <Toggle on={cur.enabled} label={def.label} disabled={busy || lockedOn} onChange={(on) => { if (on && lacks.length) setOpen(true); else void put(on, on ? `${def.label} is on` : `${def.label} is off`); }} />
        <div><h2>{def.label}</h2><p>{def.description}</p></div>
        {def.options.length > 0 && <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Settings'}</button>}
      </div>
      {open && <><OptionForm fields={def.options} value={options} onChange={(o) => { setOptions(o); clear(); }} locked={(k) => locked(`catalogs.${def.id}.options.${k}`)} />{result}
        <div className="row"><Busy on={testing} className="btn" disabled={lacks.length > 0} onClick={() => test(def.id, options)}>Test</Busy><Busy on={busy} className="btn btn-main" disabled={lacks.length > 0} onClick={() => put(true, `Saved ${def.label}`)}>Save and turn on</Busy></div></>}
    </section>
  );
}
function Library() {
  const [lib, setLib] = useState<LibraryInfo | null>(null);
  const [error, setError] = useState('');
  const { busy, run } = useTry();
  const load = () => api.library().then(setLib, (e) => setError(message(e)));
  useEffect(() => { void load(); }, []);
  return (
    <section className="set">
      <h2>Offline library</h2>
      {error && <p className="error">{error}</p>}
      {lib && <p>{lib.installed ? `${plural(lib.parts, 'part')} ready to look up without internet.` : 'Not installed yet. Pick what to download.'}</p>}
      {lib?.sources.map((s) => <div className="set-head" key={s.id}><div><strong>{s.label}</strong><p>{s.description} {s.sizeNote}</p></div><Busy on={busy} className="btn" onClick={() => run(async () => { await api.installLibrary(s.id); await load(); }, `Installed ${s.label}`)}>{busy ? 'Working' : lib.installed ? 'Update' : 'Install'}</Busy></div>)}
      {lib?.installed && <div className="row"><Busy on={busy} className="btn btn-quiet" onClick={() => run(async () => { await api.removeLibrary(); await load(); }, 'Removed the offline library')}>Remove</Busy></div>}
    </section>
  );
}

function Connections({ info, save, load }: Ctl) {
  const { app } = useData();
  const [draft, setDraft] = useState<ConnectionConfig | null>(null);
  const { busy, run } = useTry();
  const { test, testing, result, clear } = useTest('connection');
  if (!app.features.connections) return <Empty title="Connected apps are off" actions={<Link className="btn btn-main" to="/setup/features">Go to features</Link>}>Turn on Connected apps to tell Home Assistant, n8n, ntfy and others when stock changes.</Empty>;
  const all = info.config.connections;
  const put = (connections: ConnectionConfig[], done: string) => run(async () => { await save({ connections }); setTimeout(() => void load(), 1500); }, done);
  const def = info.connections.find((d) => d.id === draft?.adapter);
  if (draft) {
    const lacks = def ? missing(def.options, draft.options) : [];
    const known = all.some((c) => c.id === draft.id);
    return (
      <section className="set">
        <h2>{known ? draft.label : `Connect ${def?.label ?? ''}`}</h2>
        {def && <p>{def.description}</p>}
        <div className="form"><Text label="Name" value={draft.label} maxLength={60} onChange={(label) => setDraft({ ...draft, label })} /></div>
        {def && <OptionForm fields={def.options} value={draft.options} onChange={(options) => { setDraft({ ...draft, options }); clear(); }} />}
        {result}
        <div className="row">
          <Busy on={busy} className="btn btn-main" disabled={lacks.length > 0} onClick={async () => { if (await put(known ? all.map((c) => (c.id === draft.id ? draft : c)) : [...all, draft], `Saved ${draft.label}`)) setDraft(null); }}>Save</Busy>
          <Busy on={testing} className="btn" disabled={lacks.length > 0} onClick={() => test(draft.adapter, draft.options, known ? draft.id : undefined)}>Test</Busy>
          <button type="button" className="btn btn-quiet" onClick={() => { setDraft(null); clear(); }}>Cancel</button>
          {known && <Busy on={busy} className="btn btn-quiet push" onClick={async () => { if (await put(all.filter((c) => c.id !== draft.id), `Removed ${draft.label}`)) setDraft(null); }}>Remove</Busy>}
        </div>
      </section>
    );
  }
  return <>
    {all.length > 0 && <section className="set"><h2>Connected</h2>{all.map((c) => (
      <div className="set-head" key={c.id}>
        <Toggle on={c.enabled} label={c.label} disabled={busy} onChange={(enabled) => put(all.map((x) => (x.id === c.id ? { ...c, enabled } : x)), `${c.label} is ${enabled ? 'on' : 'off'}`)} />
        <div><strong>{c.label}</strong>{c.enabled && <p><State s={info.status.connections[c.id]} /></p>}</div>
        <button type="button" className="btn" onClick={() => setDraft(c)}>Settings</button>
      </div>))}</section>}
    <section className="set"><h2>{all.length ? 'Connect another app' : 'Connect an app'}</h2>
      <AdapterPicker list={info.connections} value="" label="Apps" onChange={(id) => { const d = info.connections.find((x) => x.id === id)!; setDraft({ id: crypto.randomUUID?.() ?? `c${Date.now().toString(36)}`, adapter: id, label: d.label, enabled: true, options: {} }); }} />
    </section>
  </>;
}

function DataTab({ info }: Ctl) {
  const { parts, reload } = useData();
  const { busy, run } = useTry();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [zip, setZip] = useState<File | null>(null);
  const [existing, setExisting] = useState<Existing>('restock');
  const [bad, setBad] = useState('');
  const [adapter, setAdapter] = useState('');
  const [options, setOptions] = useState<Options>({});
  const [text, setText] = useState<string | null>(null);
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const def = info.importers.find((i) => i.id === adapter);
  const isCsv = adapter === 'csv';
  const known = rows ? rows.filter((r) => matches(parts, r).length).length : 0;
  const reset = () => { setExisting('restock'); setRows(null); setText(null); setOptions({}); };
  return <>
    <section className="set">
      <h2>Import parts</h2>
      <AdapterPicker list={info.importers} value={adapter} label="Import from" onChange={(id) => { setAdapter(id); reset(); }} />
      {def && !rows && <>
        {isCsv ? <Field label="CSV file" help="The first line needs column names such as name, quantity, shelf and bucket.">{(id) => <input id={id} type="file" accept=".csv,text/csv" onChange={async (e) => setText(await e.target.files?.[0]?.text() ?? null)} />}</Field>
          : <OptionForm key={adapter} fields={def.options} value={options} onChange={setOptions} />}
        <div className="row"><Busy on={busy} className="btn btn-main" disabled={isCsv ? !text : missing(def.options, options).length > 0} onClick={() => run(async () => setRows((await api.importPreview(isCsv ? { adapter, text: text! } : { adapter, options })).rows))}>Show what will be added</Busy></div>
      </>}
      {rows && <>
        <p>{rows.length ? `${plural(rows.length, 'part')} found. The first ones:` : 'No parts found there.'}</p>
        <ul className="preview">{rows.slice(0, 8).map((r, i) => <li key={i}><strong>{r.name}</strong><span>{num(r.quantity)}</span><span>{[r.shelf && `Shelf ${r.shelf}`, r.bucket && `bucket ${r.bucket}`].filter(Boolean).join(', ')}</span></li>)}</ul>
        {known > 0 && <>
          <p className="note">You already have {num(known)} of these. What should happen to them?</p>
          <Choice<Existing> label="Parts you already have" value={existing} onChange={setExisting} options={[{ value: 'restock', label: 'Add to their stock' }, { value: 'skip', label: 'Skip them' }, { value: 'separate', label: 'Keep separate' }]} />
        </>}
        <div className="row">{rows.length > 0 && <Busy on={busy} className="btn btn-main" onClick={() => run(async () => { await api.importRows(rows, existing); await reload(); setAdapter(''); reset(); }, 'Imported')}>Import {plural(rows.length, 'row')}</Busy>}<button type="button" className="btn btn-quiet" onClick={reset}>Cancel</button></div>
      </>}
    </section>
    <section className="set">
      <h2>Backup</h2>
      <p>The backup holds every part, project and movement, with the photos and 3D files.</p>
      <div className="row"><a className="btn" href="/api/v1/export.zip" download>Download backup</a><a className="btn btn-quiet" href="/api/v1/export.json" download>Without pictures</a><a className="btn btn-quiet" href="/api/v1/export.csv" download>Spreadsheet (CSV)</a></div>
    </section>
    <section className="set">
      <h2>Restore</h2>
      <Field label="Backup file">{(id) => <input id={id} type="file" accept=".zip,.json,application/zip,application/json" onChange={async (e) => {
        setBad(''); setSnap(null); setZip(null);
        const picked = e.target.files?.[0];
        if (!picked) return;
        if (/\.zip$/i.test(picked.name)) { setZip(picked); return; }
        try { const s = JSON.parse(await e.target.files![0]!.text()) as Snapshot; if (s.format !== 'putback') throw 0; setSnap(s); } catch { setBad('That file is not a putback backup. Choose a file made with Download backup.'); }
      }} />}</Field>
      {bad && <p className="error" role="alert">{bad}</p>}
      {snap && <><p>This replaces the {plural(parts.length, 'part')} here now with {plural(snap.parts.length, 'part')} from {new Date(snap.exportedAt).toLocaleString()}. It can’t be undone.</p><div className="row"><Busy on={busy} className="btn btn-danger" onClick={() => run(async () => { await api.restore(snap); setSnap(null); await reload(); }, 'Restored the backup')}>Replace everything</Busy><button type="button" className="btn btn-quiet" onClick={() => setSnap(null)}>Cancel</button></div></>}
    {zip && <><p>This replaces the {plural(parts.length, 'part')} here now with what is in {zip.name}. It can’t be undone.</p><div className="row"><Busy on={busy} className="btn btn-danger" onClick={() => run(async () => { await api.restoreZip(zip); setZip(null); await reload(); }, 'Restored the backup')}>Replace everything</Busy><button type="button" className="btn btn-quiet" onClick={() => setZip(null)}>Cancel</button></div></>}
    </section>
  </>;
}
