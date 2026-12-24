import { IconMessageChatbot, IconPackageImport, IconPlus, IconSearch } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import type { Movement, PartView, ProjectView } from '../../../src/core/types';
import { Busy, Choice, Link, useNarrow } from '../components/Bits';
import { Pic } from '../components/Pic';
import { api, message, type CloudAccount } from '../lib/api';
import { useData, useLoad } from '../lib/data';
import { textScale, useBox } from '../lib/fit';
import { ago, movementText, num, place, plural, short } from '../lib/labels';
import { go, openAdd, openPart, openReceive } from '../lib/route';
import { Metrics } from './Metrics';
import '../styles/home.css';

type Tab = 'buy' | 'lately' | 'projects' | 'agents';

/** The signed-in front page: what needs doing, what happened, and the few things people come to do. */
export function Home() {
  const { app, parts, projects, summary } = useData();
  const small = useNarrow();
  const tight = useNarrow('(max-width: 899px)');
  const [tab, setTab] = useState<Tab>('lately');
  const moves = useLoad(() => api.movements(40), 'movements');
  const account = useLoad(() => api.account(), 'account', { outside: true });
  const writable = app.writable !== false;
  if (!parts.length) return <Start writable={writable} account={account.data} />;

  const buy = parts.filter((p) => p.status !== 'ok').sort((a, b) => a.available - b.available || a.name.localeCompare(b.name));
  const open = projects.filter((p) => p.status !== 'done').sort((a, b) => b.reservedCount - a.reservedCount || b.updatedAt.localeCompare(a.updatedAt));
  const panels: Record<Tab, ReactNode> = {
    buy: <ToBuy parts={buy} />,
    lately: <Lately moves={moves.data} error={moves.error} />,
    projects: <Building projects={open} writable={writable} />,
    agents: <Agents account={account.data} error={account.error} />,
  };
  return (
    <div className="home">
      <h1 className="sr">Home</h1>
      <Metrics s={summary} small={tight} />
      <div className="quick">
        <Link to="/find" className="btn btn-big"><IconSearch aria-hidden />{small ? 'Find' : 'Find a part'}</Link>
        {writable && <>
          <button type="button" className="btn btn-big" onClick={() => openAdd()}><IconPlus aria-hidden />{small ? 'Add' : 'Add a part'}</button>
          <button type="button" className="btn btn-big" onClick={openReceive}><IconPackageImport aria-hidden />{small ? 'Delivery' : 'Receive a delivery'}</button>
        </>}
      </div>
      {small ? <>
        <Choice<Tab> label="Show" value={tab} onChange={setTab} options={[{ value: 'lately', label: 'Lately' }, { value: 'buy', label: `To buy${buy.length ? ` ${buy.length}` : ''}` }, { value: 'projects', label: 'Projects' }, { value: 'agents', label: 'Agents' }]} />
        <div className="panels">{panels[tab]}</div>
      </> : <div className="panels">{panels.lately}{panels.buy}{panels.projects}{panels.agents}</div>}
    </div>
  );
}

/** As many rows as fit, then a line saying how many more there are. Nothing on this page scrolls. */
function Panel<T>({ title, action, items, row, rowH, empty, more, foot }: { title: string; action?: ReactNode; items: T[] | null; row(x: T): ReactNode; rowH: number; empty: ReactNode; more: { to: string; label(n: number): string }; foot?: ReactNode }) {
  const [ref, box] = useBox<HTMLDivElement>();
  const h = rowH * textScale();
  const fit = box ? Math.max(0, Math.floor(box.h / h)) : 0;
  // The "more" line takes about half a row
  const n = items && items.length > fit ? Math.max(0, Math.floor(((box?.h ?? 0) - 44 * textScale()) / h)) : fit;
  return (
    <section className="panel" aria-label={title}>
      <header><h2>{title}</h2>{action}</header>
      <div className="panel-body" ref={ref}>
        {items && !items.length && <div className="panel-empty">{empty}</div>}
        {items && items.length > 0 && <ul>{items.slice(0, n).map((x, i) => <li key={i} style={{ height: h }}>{row(x)}</li>)}</ul>}
        {items && items.length > n && <Link to={more.to} className="panel-more">{more.label(items.length - n)}</Link>}
      </div>
      {foot}
    </section>
  );
}

const shopping = (parts: PartView[]) => parts.map((p) => `${p.name}${p.partNumber ? ` (${p.partNumber})` : ''}: ${p.available} left${p.lowAt ? `, warns at ${p.lowAt}` : ''}`).join('\n');

function ToBuy({ parts }: { parts: PartView[] }) {
  const { toast } = useData();
  const copy = () => navigator.clipboard.writeText(shopping(parts)).then(() => toast('Copied the shopping list'), () => toast('The browser would not copy it', { tone: 'error' }));
  return <Panel title="To buy" rowH={60} items={parts} more={{ to: '/find?status=low', label: (n) => `${n} more` }}
    action={parts.length > 0 && <button type="button" className="btn btn-quiet" onClick={copy}>Copy list</button>}
    empty={<p>Nothing is running low. Give a part a “warn at” number and it shows up here in time to reorder.</p>}
    row={(p) => <button type="button" className="panel-row" onClick={() => openPart(p.id)}>
      <Pic part={p} />
      <span><strong data-clamp>{p.name}</strong><small data-clamp>{place(p)}</small></span>
      <span className={`panel-n is-${p.status}`}><b>{short(p.available)}</b> {p.status === 'out' ? 'out' : 'left'}</span>
    </button>} />;
}

function Lately({ moves, error }: { moves: Movement[] | null; error: string | null }) {
  return <Panel title="Lately" rowH={56} items={moves} more={{ to: '/find', label: () => 'Find a part to see its history' }}
    empty={<p>Changes show up here, with who made them.</p>} foot={error && <p className="error">{error}</p>}
    row={(m) => <button type="button" className="panel-row" onClick={() => openPart(m.partId)}>
      <span><strong data-clamp title={movementText(m, true)}>{movementText(m, true)}</strong><small data-clamp>{m.actor}, {ago(m.at)}</small></span>
    </button>} />;
}

function Building({ projects, writable }: { projects: ProjectView[]; writable: boolean }) {
  const { reload, toast } = useData();
  const [busy, setBusy] = useState('');
  const take = async (p: ProjectView) => {
    setBusy(p.id);
    try { const r = await api.startBuild(p.id); await reload(); toast(`Took ${plural(r.taken.reduce((n, x) => n + x.quantity, 0), 'part')} for ${p.name}`); } catch (e) { toast(message(e), { tone: 'error' }); }
    setBusy('');
  };
  return <Panel title="Projects" rowH={60} items={projects} more={{ to: '/projects', label: (n) => `${n} more` }}
    action={<Link className="btn btn-quiet" to="/projects">All</Link>}
    empty={<p>Start a project, or ask your agent to plan a build. It can hold the parts so they are not promised twice.</p>}
    row={(p) => <div className="panel-row">
      <Link to={`/projects/${p.id}`}><strong data-clamp>{p.name}</strong><small data-clamp>{[p.unitCount && `${num(p.unitCount)} in use`, p.reservedCount && `${num(p.reservedCount)} reserved`].filter(Boolean).join(', ') || 'No parts yet'}</small></Link>
      {writable && p.reservedCount > 0 && <Busy on={busy === p.id} className="btn" onClick={() => take(p)}>Take {short(p.reservedCount)}</Busy>}
    </div>} />;
}

function Agents({ account, error }: { account: CloudAccount | null; error: string | null }) {
  const list = account && [...account.connections].sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0));
  return <Panel title="Agents and devices" rowH={56} items={list} more={{ to: '/account/agents', label: (n) => `${n} more` }}
    action={list && list.length > 0 && <Link className="btn btn-quiet" to="/account/agents">Manage</Link>}
    empty={<><p>Connect Claude, then just say “I’m taking two ESP32s for the weather station”.</p><button type="button" className="btn btn-main" onClick={() => go('/account/agents')}><IconMessageChatbot aria-hidden />Connect an agent</button></>}
    foot={error && <p className="error">{error}</p>}
    row={(c) => <div className="panel-row"><span><strong data-clamp>{c.name}</strong><small data-clamp>{c.lastUsedAt ? `Used ${ago(new Date(c.lastUsedAt).toISOString()).toLowerCase()}` : 'Not used yet'}</small></span></div>} />;
}

/** Before there is anything to show: the three ways in. */
function Start({ writable, account }: { writable: boolean; account: CloudAccount | null }) {
  const connected = !!account?.connections.length;
  if (!writable) return (
    <div className="start"><h1>Welcome to putback cloud</h1><p className="lede">Start the plan to put your parts here. You can bring over everything from a putback at home.</p><div className="row"><a className="btn btn-main btn-big" href="/plans">See the plan</a></div></div>
  );
  return (
    <div className="start">
      <h1>Let’s get your parts in</h1>
      <ol className="start-ways">
        <li><h2>Add them here</h2><p>Type a part number, scan a bag label, or add a whole delivery at once, from a spreadsheet too.</p>
          <div className="row"><button type="button" className="btn btn-main" onClick={() => openAdd()}>Add a part</button><button type="button" className="btn" onClick={openReceive}>Receive a delivery</button></div></li>
        <li><h2>Bring them from home</h2><p>Already run putback yourself? Move it here with photos and projects, or restore a backup file.</p>
          <div className="row"><Link className="btn" to="/account/data">Show me how</Link></div></li>
        <li><h2>{connected ? 'Ask your agent' : 'Connect your agent'}</h2><p>{connected ? 'Your agent is connected. Try “add 10 NE555 timers to shelf 2, bucket 4”.' : 'Then say what you have, such as “add 10 NE555 timers to shelf 2, bucket 4”.'}</p>
          <div className="row"><Link className="btn" to="/account/agents">{connected ? 'Manage agents' : 'Connect'}</Link></div></li>
      </ol>
    </div>
  );
}
