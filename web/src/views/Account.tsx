import { useState, type ReactNode } from 'react';
import type { Snapshot } from '../../../src/core/types';
import { Busy, Choice, Empty, Field, Link, Text } from '../components/Bits';
import { api, message, type CloudAccount } from '../lib/api';
import { useData, useLoad } from '../lib/data';
import { ago, plural } from '../lib/labels';
import { getTheme, setTheme, type Theme } from '../lib/theme';
import { CopyLine, TextSizePicker } from './Setup';
import '../styles/home.css';

/** What a signed-in person can change about their cloud account. Takes the place of Setup, which is for a server you run. */
export function Account({ tab }: { tab: string }) {
  const { data, error } = useLoad(() => api.account(), 'account');
  // Making or revoking a token changes no stock, so ask again by hand
  const [fresh, setFresh] = useState<CloudAccount | null>(null);
  const account = fresh ?? data;
  const refresh = async () => setFresh(await api.account());
  const tabs: { id: string; label: string; view(a: CloudAccount): ReactNode }[] = [
    { id: '', label: 'Plan and sign-in', view: (a) => <Plan a={a} /> },
    { id: 'agents', label: 'Agents and devices', view: (a) => <Agents a={a} refresh={refresh} /> },
    { id: 'data', label: 'Your data', view: () => <Data /> },
    { id: 'screen', label: 'This screen', view: () => <Screen /> },
  ];
  const at = tabs.find((t) => t.id === tab) ?? tabs[0]!;
  return (
    <div className="setup account">
      <h1 className="sr">Account</h1>
      <nav className="setup-nav" aria-label="Account">
        {tabs.map((t) => <Link key={t.id} to={t.id ? `/account/${t.id}` : '/account'} aria-current={t === at ? 'page' : undefined}>{t.label}</Link>)}
      </nav>
      <div className="setup-body" key={at.id} tabIndex={-1}>
        {error && !account && <Empty title="Your account can’t load">{error}</Empty>}
        {account && at.view(account)}
      </div>
    </div>
  );
}

function useTry() {
  const { toast } = useData();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); try { await fn(); } catch (e) { toast(message(e), { tone: 'error' }); } setBusy(false); };
  return { busy, run };
}

function Plan({ a }: { a: CloudAccount }) {
  const { reloadApp } = useData();
  const { busy, run } = useTry();
  const [sure, setSure] = useState(false);
  const out = (everywhere: boolean) => run(async () => { await api.signOut(everywhere); await reloadApp(); });
  return <>
    <section className="set">
      <h2>Plan</h2>
      <p>{a.plan}</p>
      {/* Billing has pages of its own, so these leave the app */}
      <div className="row">
        {!a.entitled && <a className="btn btn-main" href="/plans">See the plan</a>}
        {a.billing && <form method="post" action="/portal"><button className="btn">Manage billing</button></form>}
      </div>
    </section>
    <section className="set">
      <h2>Sign-in</h2>
      <p>Signed in as <b>{a.email}</b>. There is no password: we email you a link.</p>
      <div className="row">
        <Busy on={busy} className="btn" onClick={() => out(false)}>Sign out</Busy>
        {sure ? <Busy on={busy} className="btn btn-danger" onClick={() => out(true)}>Yes, sign out every browser</Busy>
          : <button type="button" className="btn btn-quiet" onClick={() => setSure(true)}>Sign out everywhere</button>}
        <a className="btn btn-quiet" href="/account/email">Change email</a>
      </div>
      <p className="quiet">Agents and devices stay connected. Remove those under Agents and devices.</p>
    </section>
    <section className="set">
      <h2>Delete account</h2>
      <p>Cancels the plan and erases your cloud inventory. <Link to="/account/data">Download a copy</Link> first if you want to keep it.</p>
      <div className="row"><a className="btn btn-quiet" href="/account/delete">Delete account</a></div>
    </section>
  </>;
}

function Agents({ a, refresh }: { a: CloudAccount; refresh(): Promise<void> }) {
  const { busy, run } = useTry();
  const [name, setName] = useState('');
  const [made, setMade] = useState<{ name: string; token: string } | null>(null);
  const [sure, setSure] = useState('');
  const address = location.origin;
  return <>
    <section className="set">
      <h2>Connect Claude</h2>
      <ol className="steps">
        <li>In Claude, open Settings, then Connectors, and choose Add custom connector.</li>
        <li>Paste this address.</li>
        <li>Sign in with the same email and choose Allow.</li>
      </ol>
      <CopyLine text={`${address}/mcp`} />
    </section>
    <section className="set">
      <h2>Other agents, or a putback at home</h2>
      <p>These need an access token. It is shown once, so copy it straight away.</p>
      {a.entitled ? null : <p className="note">Without an active plan a token can only read.</p>}
      <form className="inline" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); void run(async () => { setMade({ name: n, token: (await api.createToken(n)).token }); setName(''); await refresh(); }); }}>
        <Text label="What is it for?" placeholder="Claude Code, or Workshop" value={name} onChange={setName} maxLength={60} />
        <button className="btn" disabled={busy || !name.trim()}>Make a token</button>
      </form>
      {made && <div className="act-form" role="status">
        <p><b>Token for {made.name}</b></p>
        <CopyLine text={made.token} label="New token" done="Copied the token" />
        <p>For Claude Code, run:</p>
        <CopyLine text={`claude mcp add --transport http putback ${address}/mcp --header "Authorization: Bearer ${made.token}"`} label="Claude Code command" done="Copied the command" />
        <p>For a putback at home: open Setup, then Storage, and enter {address} with the token.</p>
        <div className="row"><button type="button" className="btn" onClick={() => setMade(null)}>I have copied it</button></div>
      </div>}
    </section>
    <section className="set">
      <h2>Connected</h2>
      {!a.connections.length && <p className="quiet">Nothing is connected yet.</p>}
      <ul className="acct-list">{a.connections.map((c) => (
        <li key={c.id}>
          <span><strong>{c.name}</strong><small>{c.app ? 'Signed in by itself' : 'Token'}. {c.lastUsedAt ? `Used ${ago(new Date(c.lastUsedAt).toISOString()).toLowerCase()}` : 'Not used yet'}</small></span>
          {sure === c.id ? <Busy on={busy} className="btn btn-danger" onClick={() => run(async () => { await api.revokeToken(c.id); await refresh(); })}>Yes, disconnect</Busy>
            : <button type="button" className="btn" onClick={() => setSure(c.id)}>Disconnect</button>}
        </li>
      ))}</ul>
    </section>
  </>;
}

const cell = (v: string | number) => { const s = String(v), safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };

function Data() {
  const { app, parts, reload, toast } = useData();
  const { busy, run } = useTry();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [bad, setBad] = useState('');
  const sheet = () => {
    const rows = [['name', 'partNumber', 'category', 'quantity', 'available', 'lowAt', 'shelf', 'bucket'], ...parts.map((p) => [p.name, p.partNumber, p.category, p.quantity, p.available, p.lowAt, p.shelf, p.bucket])];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
    Object.assign(document.createElement('a'), { href: url, download: 'putback-parts.csv' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <>
    <section className="set">
      <h2>Download a copy</h2>
      <p>The backup holds every part, project and movement. Photos and 3D files are not in it.</p>
      <div className="row"><a className="btn" href="/api/v1/export.json" download>Download backup</a><button type="button" className="btn btn-quiet" onClick={sheet}>Spreadsheet (CSV)</button></div>
    </section>
    <section className="set">
      <h2>Host it yourself instead</h2>
      <p>This takes everything with you, photos and 3D files too.</p>
      <ol className="steps">
        <li>Run putback on your own machine. The website shows how.</li>
        <li>Make a token under <Link to="/account/agents">Agents and devices</Link>.</li>
        <li>On your putback, open Setup, then Storage, connect with {location.origin} and the token, and choose Bring it home.</li>
      </ol>
    </section>
    <section className="set">
      <h2>Bring a putback here</h2>
      <p>On your putback at home, open Setup, then Storage, and choose Move what is here to the cloud. Or restore a backup file below.</p>
      {app.writable === false ? <p className="note">Restoring needs an active plan.</p> : <Field label="Backup file (.json)">{(id) => <input id={id} type="file" accept=".json,application/json" onChange={async (e) => {
        setBad(''); setSnap(null);
        const file = e.target.files?.[0];
        if (!file) return;
        try { const s = JSON.parse(await file.text()) as Snapshot; if (s.format !== 'putback') throw 0; setSnap(s); } catch { setBad('That file is not a putback backup. Choose a .json file made with Download backup. For a .zip backup, restore it at home and then move it here.'); }
      }} />}</Field>}
      {bad && <p className="error" role="alert">{bad}</p>}
      {snap && <><p>This replaces the {plural(parts.length, 'part')} here now with {plural(snap.parts.length, 'part')} from {new Date(snap.exportedAt).toLocaleString()}. It can’t be undone.</p>
        <div className="row"><Busy on={busy} className="btn btn-danger" onClick={() => run(async () => { await api.restore(snap); setSnap(null); await reload(); toast('Restored the backup'); })}>Replace everything</Busy><button type="button" className="btn btn-quiet" onClick={() => setSnap(null)}>Cancel</button></div></>}
    </section>
  </>;
}

function Screen() {
  const [theme, pick] = useState<Theme>(getTheme);
  return <>
    <section className="set"><h2>Theme</h2><Choice<Theme> label="Theme" value={theme} options={[{ value: 'system', label: 'Same as device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={(t) => { setTheme(t); pick(t); }} /></section>
    <section className="set"><h2>Text size</h2><p>Larger letters and buttons on this screen only.</p><TextSizePicker /></section>
  </>;
}
