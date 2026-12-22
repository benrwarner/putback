import { motion, useMotionValueEvent, useScroll, useTransform, type MotionValue } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Drawer } from './Drawer';
import { Icon } from './Icon';
import { useStill } from './still';

/** The app's sample Weather station, and the drawers its parts live in. */
const PARTS = [
  { name: 'ESP32 dev board', icon: 'microcontroller', n: 5, take: 1, bucket: '1' }, { name: 'OLED display', icon: 'oled', n: 4, take: 1, bucket: '8' },
  { name: 'BME280 sensor', icon: 'sensor', n: 3, take: 2, bucket: '4' }, { name: '18650 cell', icon: 'battery-18650', n: 8, take: 2, bucket: '4' },
  { name: '10k resistor', icon: 'resistor', n: 100, take: 6, bucket: '4' }, { name: 'Hall sensor', icon: 'transistor-to92', n: 10, take: 2, bucket: '6' },
  { name: 'Jumper wire', icon: 'jumper-wires', n: 40, take: 8, bucket: '6' }, { name: 'L7805 regulator', icon: 'transistor', n: 10, take: 1, bucket: '1' },
];
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
/** 0 in the drawer, 1 in the project. Out, a pause, and home again. */
const trip = (p: number, i: number) => ease(clamp((p - 0.08 - i * 0.026) / 0.13)) - ease(clamp((p - 0.6 - i * 0.026) / 0.13));

interface Spot { x: number; y: number; s: number }
function Flyer({ p, i, icon, from, to }: { p: MotionValue<number>; i: number; icon: string; from: Spot; to: Spot }) {
  const t = (v: number) => trip(v, i), mix = (a: number, b: number, v: number) => a + (b - a) * t(v);
  const x = useTransform(p, (v) => mix(from.x, to.x, v)), y = useTransform(p, (v) => mix(from.y, to.y, v));
  const scale = useTransform(p, (v) => mix(from.s, to.s, v) / 100), rotate = useTransform(p, (v) => Math.sin(Math.PI * t(v)) * (i % 2 ? 18 : -18));
  const opacity = useTransform(p, (v) => clamp(t(v) * 12));
  return <motion.div className="flyer" style={{ x, y, scale, rotate, opacity }}><Icon id={icon} /></motion.div>;
}

export function Projects() {
  const ref = useRef<HTMLElement>(null), stage = useRef<HTMLDivElement>(null), still = useStill();
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const [v, setV] = useState(0);
  // Only the moments that change a number or a word need React
  useMotionValueEvent(p, 'change', (x) => setV(Math.round(x * 100) / 100));
  const now = still ? 0.5 : v, home = now > 0.57;
  const [spots, setSpots] = useState<{ from: Spot; to: Spot }[]>([]);
  useEffect(() => {
    const el = stage.current!;
    const read = () => {
      const o = el.getBoundingClientRect();
      const spot = (e: Element): Spot => { const r = e.getBoundingClientRect(); return { x: r.left - o.left + r.width / 2 - 50, y: r.top - o.top + r.height / 2 - 50, s: Math.min(r.width, r.height) }; };
      const from = [...el.querySelectorAll('.source .icon')], to = [...el.querySelectorAll('.hold span')];
      setSpots(from.map((f, i) => ({ from: spot(f), to: spot(to[i]!) })));
    };
    read();
    const w = new ResizeObserver(read); w.observe(el);
    void document.fonts?.ready.then(read);
    return () => w.disconnect();
  }, []);
  return (
    <section ref={ref} className={`projects ${still ? 'is-still' : ''}`} id="projects">
      <div className="pin"><div className="projects-stage" ref={stage}>
        <div className="projects-text">
          <h2>{home ? 'Finished? Put it all back.' : 'See what every project is holding.'}</h2>
          <p>{home ? 'Tell your agent the build is done and each part goes back to its own shelf and bucket. Or put them back yourself, one part at a time.' : 'Parts in a project still count as yours. Open one to see all of its parts, or open a part to see every project that has some.'}</p>
        </div>
        <div className="holder">
          <div className="holder-head"><strong>Weather station</strong><span className={home ? 'is-done' : ''}>{home ? 'Done' : 'Active'}</span></div>
          <ul>{PARTS.map((x, i) => <li key={x.name} aria-label={`${x.take} ${x.name}`}><div className="hold"><span>{still && <Icon id={x.icon} />}</span></div><b style={{ opacity: trip(now, i) > 0.9 || still ? 1 : 0 }}>{x.take}</b></li>)}</ul>
        </div>
        <div className="sources" aria-hidden="true">{PARTS.map((x, i) => <div className="source" key={x.name}><Drawer part={{ name: x.name, icon: x.icon, bucket: x.bucket, of: x.n, n: trip(now, i) > 0.1 || still ? x.n - x.take : x.n }} /></div>)}</div>
        {!still && spots.map((s, i) => <Flyer key={i} p={p} i={i} icon={PARTS[i]!.icon} {...s} />)}
      </div></div>
    </section>
  );
}
