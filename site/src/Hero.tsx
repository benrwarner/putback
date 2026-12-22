import { useMotionValueEvent, useScroll } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { Anchor, Board, Point } from './board3d';
import { useStill } from './still';

interface Note { at: Anchor; side: 'left' | 'right'; label: string; value: string; detail: string; low?: boolean }
const notes = (taken: boolean): Note[] => [
  { at: 'usb', side: 'left', label: 'Part', value: 'ESP32 dev board', detail: 'Wi-Fi, Bluetooth, USB-C' },
  { at: 'header', side: 'left', label: 'Where it lives', value: 'Shelf 2, bucket 1', detail: 'The same place every time' },
  { at: 'module', side: 'right', label: 'On the shelf', value: taken ? '1 of 5' : '3 of 5', detail: taken ? 'Running low' : 'Ready to use', low: taken },
  { at: 'led', side: 'right', label: 'In projects', value: taken ? '4 in use' : '2 in use', detail: 'Weather station' },
];

export function Hero() {
  const root = useRef<HTMLElement>(null), stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), board = useRef<Board | null>(null);
  const cards = useRef(new Map<Anchor, HTMLElement>()), lines = useRef(new Map<Anchor, SVGPathElement>()), dots = useRef(new Map<Anchor, SVGCircleElement>());
  const still = useStill();
  const [ready, setReady] = useState(false), [taken, setTaken] = useState(false);
  const { scrollYProgress } = useScroll({ target: root, offset: ['start start', 'end start'] });
  useMotionValueEvent(scrollYProgress, 'change', (v) => board.current?.setScroll(v));

  // A line from each card to the spot on the board it is about
  const draw = (points: Record<Anchor, Point>) => {
    const s = stage.current, c = canvas.current;
    if (!s || !c) return;
    const o = s.getBoundingClientRect(), k = c.getBoundingClientRect();
    for (const n of notes(false)) {
      const card = cards.current.get(n.at), line = lines.current.get(n.at), dot = dots.current.get(n.at);
      if (!card || !line || !dot) continue;
      const r = card.getBoundingClientRect(), x = points[n.at].x + k.left - o.left, y = points[n.at].y + k.top - o.top;
      const from = n.side === 'left' ? r.right - o.left : r.left - o.left, cy = r.top - o.top + 22, elbow = from + (n.side === 'left' ? 28 : -28);
      line.setAttribute('d', `M${from} ${cy}H${elbow}L${x} ${y}`);
      dot.setAttribute('cx', String(x)); dot.setAttribute('cy', String(y));
    }
  };

  useEffect(() => {
    let gone = false;
    // The 3D code is the heaviest thing on the page, so the words arrive first
    void import('./board3d').then(({ mountBoard }) => {
      if (gone) return;
      try { board.current = mountBoard(canvas.current!, { still, onFrame: draw, onReady: () => setReady(true) }); } catch { /* no WebGL: the still picture stays */ }
    });
    return () => { gone = true; board.current?.dispose(); board.current = null; setReady(false); };
  }, [still]);

  return (
    <section ref={root} className="hero">
      <div className="hero-head">
        <h1>Know where every part is.</h1>
        <p>An open source parts inventory that you and your AI agent share.</p>
        <div className="choices">
          <a className="choice" href="#self-host"><strong>Self-host it</strong><span>Free, available now</span></a>
          <a className="choice" href="#cloud"><strong>Use our cloud</strong><span>$5 a month, coming soon</span></a>
        </div>
      </div>
      <div className={`stage ${ready ? 'is-ready' : ''}`} ref={stage}>
        <div className="model">
          <img src="/board.webp" alt="" width="1400" height="1000" fetchPriority="high" />
          <canvas ref={canvas} role="img" aria-label="A 3D ESP32 dev board. Drag to turn it." />
        </div>
        <svg className="leads" aria-hidden="true">{notes(taken).map((n) => <g key={n.at}><path ref={(e) => { if (e) lines.current.set(n.at, e); }} /><circle r="5" ref={(e) => { if (e) dots.current.set(n.at, e); }} /></g>)}</svg>
        {(['left', 'right'] as const).map((side) => <div key={side} className={`notes is-${side}`}>{notes(taken).filter((n) => n.side === side).map((n) =>
          <div key={n.at} className={`note ${n.low ? 'is-low' : ''}`} ref={(e) => { if (e) cards.current.set(n.at, e); }}><small>{n.label}</small><b>{n.value}</b><span>{n.detail}</span></div>)}</div>)}
      </div>
      <div className="agent js-only">
        <p aria-live="polite">{taken ? 'Took 2 for Weather station. 1 left in shelf 2, bucket 1.' : 'Tell your agent what you are taking, and the count follows.'}</p>
        <button type="button" className="btn" onClick={() => setTaken(!taken)}>{taken ? 'Put them back' : '“I’m grabbing two ESP32s.”'}</button>
      </div>
    </section>
  );
}
