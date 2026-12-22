import { motion, useMotionValueEvent, useScroll, useTransform, motionValue, type MotionValue } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Drawer } from './Drawer';
import { Icon } from './Icon';
import { ESP, WALL } from './parts';
import { useStill } from './still';

const useIsoLayout = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const part = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

interface Geo { W: number; H: number; sx: number; sy: number; sw: number; sh: number }
/** Where things end up once the camera has arrived. */
function places({ W, H, sw, sh }: Geo) {
  const wide = W >= 900, w = wide ? Math.min(480, W * 0.29, H * 0.55) : Math.min(400, W * 0.62, H * 0.32);
  return wide
    ? { wide, w, h: (w * sh) / sw, x: W * 0.53, y: H * 0.52, tx: W * 0.845, ty: H * 0.52, tray: 300, gap: 69, board: 106, lift: 16 }
    : { wide, w, h: (w * sh) / sw, x: W * 0.5, y: H * 0.5, tx: W * 0.5, ty: H * 0.82, tray: Math.min(300, W * 0.51), gap: Math.min(300, W * 0.51) * 0.23, board: Math.min(300, W * 0.51) * 0.35, lift: 14 };
}

function Word({ p, at, children }: { p: MotionValue<number>; at: number; children: ReactNode }) {
  const opacity = useTransform(p, [at, at + 0.018], [0.14, 1]);
  return <motion.span style={{ opacity }}>{children} </motion.span>;
}
const ASK = 'I’m grabbing two ESP32s for the weather station.'.split(' ');

function Board({ p, g, i }: { p: MotionValue<number>; g: Geo; i: number }) {
  const at = places(g), t = (v: number) => ease(part(v, 0.5 + i * 0.045, 0.66 + i * 0.045));
  const x = useTransform(p, (v) => mix(at.x + at.w * 0.26, at.tx + (i ? 1 : -1) * at.gap, t(v)) - at.board / 2);
  const y = useTransform(p, (v) => mix(at.y - at.h * 0.2, at.ty - at.lift, t(v)) - Math.sin(Math.PI * t(v)) * g.H * 0.16 - at.board / 2);
  const rotate = useTransform(p, (v) => Math.sin(Math.PI * t(v)) * (i ? -16 : 20));
  const opacity = useTransform(p, [0.495 + i * 0.045, 0.505 + i * 0.045], [0, 1]);
  return <motion.div className="board" style={{ x, y, rotate, opacity, width: at.board }}><Icon id="microcontroller" /></motion.div>;
}

/** The wall, then one drawer of it. p runs 0 to 1. */
function Scene({ p, children }: { p: MotionValue<number>; children?: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null), wall = useRef<HTMLDivElement>(null), slot = useRef<HTMLDivElement>(null);
  const [g, setG] = useState<Geo | null>(null);
  const [taken, setTaken] = useState(p.get() >= 0.5);
  useIsoLayout(() => {
    const read = () => {
      const s = stage.current!, w = wall.current!, e = slot.current!;
      setG({ W: s.clientWidth, H: s.clientHeight, sx: w.offsetLeft + e.offsetLeft + e.offsetWidth / 2, sy: w.offsetTop + e.offsetTop + e.offsetHeight / 2, sw: e.offsetWidth, sh: e.offsetHeight });
    };
    read();
    const o = new ResizeObserver(read);
    o.observe(stage.current!); o.observe(wall.current!);
    return () => o.disconnect();
  }, []);
  useMotionValueEvent(p, 'change', (v) => setTaken(v >= 0.5));

  const zoom = (v: number) => ease(part(v, 0.04, 0.3));
  const at = g && places(g), small = g && at ? g.sw / at.w : 1;
  const dx = useTransform(p, (v) => (g && at ? mix(g.sx, at.x, zoom(v)) : 0));
  const dy = useTransform(p, (v) => (g && at ? mix(g.sy, at.y, zoom(v)) : 0));
  const scale = useTransform(p, (v) => (at ? mix(small, 1, zoom(v)) * (1 + 0.05 * Math.sin(Math.PI * part(v, 0.47, 0.6))) : 1));
  const wallScale = useTransform(p, (v) => mix(small, 1, zoom(v)) / small);
  const wallX = useTransform(dx, (x) => (g ? x - g.sx : 0)), wallY = useTransform(dy, (y) => (g ? y - g.sy : 0));
  const wallOpacity = useTransform(p, (v) => 1 - part(v, 0.16, 0.29));
  const headOpacity = useTransform(p, [0.02, 0.11], [1, 0]), headY = useTransform(p, [0, 0.13], [0, -120]);
  const headEvents = useTransform(p, (v) => (v > 0.08 ? 'none' : 'auto'));
  const wallShown = useTransform(p, (v) => (v > 0.3 ? 'hidden' : 'visible'));
  const talk = useTransform(p, [0.27, 0.31], [0, 1]), answer = useTransform(p, [0.7, 0.75], [0, 1]), answerY = useTransform(p, [0.7, 0.75], [18, 0]);
  const tray = useTransform(p, [0.4, 0.46], [0, 1]);

  return (
    <div className="stage" ref={stage}>
      {children && <motion.div className="hero-copy" style={{ opacity: headOpacity, y: headY, pointerEvents: headEvents }}>{children}</motion.div>}
      <motion.div className="wall" ref={wall} aria-hidden="true" style={{ scale: wallScale, x: wallX, y: wallY, opacity: wallOpacity, visibility: wallShown, transformOrigin: g ? `${g.sx - (wall.current?.offsetLeft ?? 0)}px ${g.sy - (wall.current?.offsetTop ?? 0)}px` : '50% 30%' }}>
        <div className="slot" ref={slot} style={{ '--i': 6 } as CSSProperties}><Drawer part={ESP} /></div>
        {WALL.map((d, i) => <div key={d.name} className="cell" style={{ '--i': i % 11 } as CSSProperties}><Drawer part={d} /></div>)}
      </motion.div>
      {g && at && <>
        <motion.div className="talk" style={{ opacity: talk }}>
          <p className="ask">{ASK.map((w, i) => <Word key={i} p={p} at={0.31 + i * 0.019}>{w}</Word>)}</p>
          <motion.p className="answer" style={{ opacity: answer, y: answerY }}>Took 2 x ESP32 dev board for Weather station. 1 left in shelf 2, bucket 1. Running low.</motion.p>
        </motion.div>
        <motion.div className="tray" style={{ opacity: tray, left: at.tx, top: at.ty, width: at.tray }} aria-hidden="true"><i /><i /><strong>Weather station</strong></motion.div>
        <motion.div className={`close ${taken ? 'is-taken' : ''}`} aria-hidden="true" style={{ width: at.w, height: at.h, marginLeft: -at.w / 2, marginTop: -at.h / 2, x: dx, y: dy, scale }}>
          <Drawer part={taken ? { ...ESP, n: 1, low: true } : ESP} />
          <span className="who">Claude Code used 2</span>
        </motion.div>
        <Board p={p} g={g} i={0} /><Board p={p} g={g} i={1} />
      </>}
    </div>
  );
}

export function HeroStage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null), still = useStill();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const [start, end] = [useRef(motionValue(0)).current, useRef(motionValue(0.9)).current];
  // Asked for less motion: the same two pictures, one after the other, nothing moving
  if (still) return <><section ref={ref} className="hero is-still"><Scene p={start}>{children}</Scene></section><section className="hero is-still"><Scene p={end} /></section></>;
  return <section ref={ref} className="hero"><div className="pin"><Scene p={scrollYProgress}>{children}</Scene></div></section>;
}
