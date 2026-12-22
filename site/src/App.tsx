import { AnimatePresence, motion, useMotionValueEvent, useScroll, useSpring, useTransform, type MotionValue } from 'motion/react';
import { Fragment, useEffect, useRef, useState } from 'react';
import costs from '../../src/core/costs.json';
import { FEATURES, PRESETS, type FeatureId, type Features, type PresetId } from '../../src/core/features';
import { Icon } from './Icon';
import { Demo } from './Demo';
import { Projects } from './Projects';
import { HeroStage } from './Stage';
import { useStill } from './still';

const REPO = 'https://github.com/benrwarner/putback';
// Kept in pieces so a narrow screen breaks the line between options, not inside one
const RUN_PARTS = ['docker run -d', '--name putback', '-p 8480:8480', '-v putback:/data', 'ghcr.io/benrwarner/putback'];
const RUN = RUN_PARTS.join(' ');

export function App() {
  return <>
    <header className="top"><a className="mark" href="#top">putback</a><nav><a href="#projects">Projects</a><a href="#demo">Demo</a><a href="#run">Run it</a><a href="#cloud">Cloud</a><a className="btn btn-dark" href={REPO}>GitHub</a></nav></header>
    <main id="top">
      <HeroStage>
        <h1>Know where every part is.</h1>
        <div className="hero-side">
          <p>An open source parts inventory you can read from across the room, and that your AI agent can use. <a href="#cloud">Cloud storage and MCP access</a> are coming soon.</p>
          <div className="row"><a className="btn btn-main" href="#demo">Try the demo</a><a className="btn" href="#run">Run it yourself</a></div>
        </div>
      </HeroStage>
      <Projects />
      <Demo />
      <Drain />
      <Lookup />
      <Costs />
      <Run />
      <Cloud />
    </main>
    <footer>
      <p>putback is new. This is version 0.1, under the MIT licence. Ben Warner set the idea and the requirements, and AI agents (Claude) wrote the code.</p>
      <nav><a href={REPO}>Source</a><a href={`${REPO}/blob/main/docs/AGENTS.md`}>Connect an agent</a><a href={`${REPO}/blob/main/docs/CONNECTIONS.md`}>Connect other apps</a><a href={`${REPO}/issues`}>Report a problem</a></nav>
    </footer>
  </>;
}

/* ---------- a drawer that empties as you scroll ---------- */
const FULL = 60, LOW = 12;
function Drain() {
  const ref = useRef<HTMLElement>(null), still = useStill();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const left = useTransform(p, [0.08, 0.86], [FULL, 0]);
  const [n, setN] = useState(FULL);
  useMotionValueEvent(left, 'change', (v) => setN(Math.round(v)));
  const level = useTransform(left, (v) => v / FULL);
  const shown = still ? LOW - 3 : n, state = shown === 0 ? 'out' : shown <= LOW ? 'low' : 'ok';
  return (
    <section ref={ref} className={`drain ${still ? 'is-still' : ''}`}>
      <div className="pin">
        <h2>See it running low before you run out.</h2>
        <div className={`giant is-${state}`} role="img" aria-label="A drawer of M3 screws, its number falling from 60 to nothing">
          <div className="window">
            <motion.i className="fill" style={{ scaleY: still ? shown / FULL : level }} />
            <b>{shown}</b>
            <Icon id="fastener" />
          </div>
          <div className="label"><span>M3 x 10 mm screw</span><span>{state === 'ok' ? 'Shelf 4, bucket 7' : state === 'low' ? 'Running low' : 'Out'}</span></div>
        </div>
      </div>
    </section>
  );
}

/* ---------- a number becomes a part ---------- */
const ID = 'NE555P';
const FACTS = [['Name', 'NE555 timer'], ['Made by', 'Texas Instruments'], ['Package', 'DIP-8'], ['Supply', '4.5 to 16 V']] as const;
function Fact({ p, i, k, v }: { p: MotionValue<number>; i: number; k: string; v: string }) {
  const at = 0.33 + i * 0.035, opacity = useTransform(p, [at, at + 0.04], [0, 1]), x = useTransform(p, [at, at + 0.05], [-24, 0]);
  return <motion.div style={{ opacity, x }}><dt>{k}</dt><dd>{v}</dd></motion.div>;
}
function Lookup() {
  const ref = useRef<HTMLElement>(null), still = useStill();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const done = useSpring(1, { duration: 0 }), q = still ? done : p;
  const [typed, setTyped] = useState(ID.length);
  useMotionValueEvent(p, 'change', (v) => { if (!still) setTyped(Math.round(Math.min(1, Math.max(0, (v - 0.18) / 0.14)) * ID.length)); });
  const spin = useTransform(p, (v) => { const f = still ? 6 : Math.round(Math.min(1, Math.max(0, (v - 0.12) / 0.76)) * 35); return `${(f % 6) * 20}% ${Math.floor(f / 6) * 20}%`; });
  return (
    <section ref={ref} className="lookup">
      <div className="lookup-text">
        <h2>Type the number on the bag. Get the part.</h2>
        <div className="field" aria-label={`Part number ${ID}`}><span>{ID.slice(0, typed)}</span><i /></div>
        <dl>{FACTS.map(([k, v], i) => <Fact key={k} p={q} i={i} k={k} v={v} />)}</dl>
        <p>Look parts up by LCSC, DigiKey or Mouser number, or in a folder of your own lists that works offline. Then turn it around in 3D.</p>
      </div>
      <motion.div className="chip" role="img" aria-label="A 3D model of an eight-pin chip, turning" style={{ backgroundPosition: spin }} />
    </section>
  );
}

/* ---------- what it costs ---------- */
const mb = (id: FeatureId) => costs.features[id].serverMemoryMb;
const SHOWN = FEATURES.filter((f) => f.id !== 'motion');
function Costs() {
  const [on, setOn] = useState<Features>(PRESETS.light.features);
  const total = costs.baseMemoryMb + SHOWN.reduce((n, f) => n + (on[f.id] ? mb(f.id) : 0), 0);
  const spring = useSpring(total, { stiffness: 120, damping: 20 }), [show, setShow] = useState(total);
  useEffect(() => { spring.set(total); }, [spring, total]);
  useMotionValueEvent(spring, 'change', (v) => setShow(Math.round(v)));
  const flip = (id: FeatureId) => setOn((f) => {
    const next = { ...f, [id]: !f[id] };
    if (next.library && id === 'library') next.lookup = true;
    if (!next.lookup) next.library = false;
    return next;
  });
  const preset = (Object.keys(PRESETS) as PresetId[]).find((k) => SHOWN.every((f) => PRESETS[k].features[f.id] === on[f.id]));
  return (
    <section className="costs">
      <div className="costs-head">
        <h2>Every switch tells you what it costs.</h2>
        <p>Run it light on an old Raspberry Pi, or turn everything on. A feature that is off is never loaded. These are measured figures, so try the switches.</p>
        <div className="seg" role="group" aria-label="Setup">{(Object.keys(PRESETS) as PresetId[]).map((k) => <button key={k} type="button" aria-pressed={k === preset} onClick={() => setOn(PRESETS[k].features)}>{k === preset && <motion.i layoutId="seg" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}<span>{PRESETS[k].label}</span></button>)}</div>
        <p className="total" aria-live="polite" aria-label={`${total} megabytes`}><b>{show}</b><span>MB of memory on your server</span></p>
        <div className="stack" aria-hidden="true"><i style={{ flexGrow: costs.baseMemoryMb }} /><AnimatePresence initial={false}>{SHOWN.filter((f) => on[f.id] && mb(f.id)).map((f) => <motion.i key={f.id} className="extra" initial={{ flexGrow: 0 }} animate={{ flexGrow: mb(f.id) }} exit={{ flexGrow: 0 }} />)}</AnimatePresence></div>
      </div>
      <ul>{SHOWN.map((f) => <li key={f.id}>
        <button type="button" role="switch" aria-checked={on[f.id]} onClick={() => flip(f.id)}>
          <span className="knob" data-on={on[f.id]}><motion.i layout transition={{ type: 'spring', stiffness: 600, damping: 36 }} /></span>
          <span><strong>{f.label}</strong><small>{f.id === 'models3d' ? 'Turn a part around in 3D. Your phone or laptop does the drawing.' : f.description}</small></span>
          <b>{mb(f.id) ? `${mb(f.id)} MB` : 'None'}</b>
        </button></li>)}</ul>
    </section>
  );
}

/* ---------- run it yourself ---------- */
const STRIPS = [
  ['SQLite', 'Postgres', 'MySQL', 'MariaDB', 'One JSON file', 'Turso', 'Supabase', 'Neon'],
  ['Home Assistant', 'n8n', 'Node-RED', 'ntfy', 'Gotify', 'Discord', 'Grafana', 'Homepage'],
  ['Docker', 'k3s', 'CasaOS', 'MinIO', 'Nextcloud', 'Cloudflare R2', 'Homebox', 'InvenTree'],
];
function Strip({ p, items, back }: { p: MotionValue<number>; items: string[]; back: boolean }) {
  const x = useTransform(p, [0, 1], back ? ['-38%', '-4%'] : ['-2%', '-36%']);
  return <div className="strip"><motion.ul style={{ x }}>{[...items, ...items].map((s, i) => <li key={i} aria-hidden={i >= items.length}>{s}</li>)}</motion.ul></div>;
}
function Run() {
  const ref = useRef<HTMLElement>(null), { scrollYProgress: p } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLElement>(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(RUN); } catch { getSelection()?.selectAllChildren(code.current!); return; }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  return (
    <section ref={ref} className="run" id="run">
      <div className="run-text">
        <h2>Open source, and yours to run.</h2>
        <p>One container on a machine you already own. Your parts stay in a folder you can back up.</p>
        <div className="command"><code ref={code}>{RUN_PARTS.map((s) => <Fragment key={s}><span>{s}</span> </Fragment>)}</code><button type="button" className="btn btn-main js-only" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
        <p>Then open port 8480. For Compose, k3s, CasaOS or plain Node, see the <a href={`${REPO}#run-it`}>setup guide</a>.</p>
      </div>
      <div className="strips">{STRIPS.map((s, i) => <Strip key={i} p={p} items={s} back={i === 1} />)}</div>
    </section>
  );
}

/* ---------- soon ---------- */
function Shut({ p, from, title, children }: { p: MotionValue<number>; from: number; title: string; children: string }) {
  const y = useTransform(p, [0.1, 0.75], [from, 0]);
  return <motion.article className="shut" style={{ y }}><div className="window"><span>Coming soon</span></div><h3>{title}</h3><p>{children}</p></motion.article>;
}
function Cloud() {
  const ref = useRef<HTMLElement>(null), { scrollYProgress: p } = useScroll({ target: ref, offset: ['start end', 'end end'] });
  return (
    <section ref={ref} className="cloud" id="cloud">
      <h2>Two parts of it can soon live in the cloud.</h2>
      <div className="shuts">
        <Shut p={p} from={90} title="Cloud storage">Keep your parts, photos and 3D files with us instead of on your own disk.</Shut>
        <Shut p={p} from={170} title="Cloud MCP access">Give your agent one address that works from anywhere, with no tunnel to set up.</Shut>
      </div>
      <div className="cloud-end"><p>Use one, both or neither. The whole setup is open source, and you can still host all of it yourself.</p><a className="btn btn-dark" href={REPO}>Follow along on GitHub</a></div>
    </section>
  );
}
