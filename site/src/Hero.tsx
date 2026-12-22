import { animate, useMotionValueEvent, useScroll } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import type { Bench } from './bench3d';
import { useStill } from './still';

const SAID = {
  take: ['“Grab what the weather station needs.”', 'Your agent finds each part, tells you which drawer it is in and takes it off the count.'],
  build: ['Every part, accounted for.', 'putback knows what you own, where it lives and which project has it. You and your AI agent share one inventory.'],
  back: ['“It’s finished. Put it all back.”', 'Each part goes home to the same drawer, and the counts go back up.'],
} as const;
type Phase = keyof typeof SAID;

export function Hero() {
  const root = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), bench = useRef<Bench | null>(null);
  // How far the parts are from the bench: the opening brings them out, scrolling sends them home
  const intro = useRef(0), scroll = useRef(0);
  const still = useStill();
  const [ready, setReady] = useState(false), [phase, setPhase] = useState<Phase>('build');
  const { scrollYProgress } = useScroll({ target: root, offset: ['start start', 'end end'] });
  const show = () => {
    const away = Math.max(intro.current, scroll.current);
    bench.current?.set(away);
    setPhase(intro.current > 0.02 && intro.current >= scroll.current ? 'take' : scroll.current > 0.06 ? 'back' : 'build');
  };
  useMotionValueEvent(scrollYProgress, 'change', (v) => { scroll.current = still ? 0 : Math.min(1, v / 0.88); show(); });

  useEffect(() => {
    let gone = false, opening: { stop(): void } | undefined;
    // The 3D code is the heaviest thing on the page, so the words arrive first
    void import('./bench3d').then(({ mountBench }) => {
      if (gone) return;
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      // Play the opening only for someone who starts at the top
      intro.current = reduced || scrollY > 40 ? 0 : 1;
      try {
        bench.current = mountBench(canvas.current!, { onReady: () => {
          setReady(true);
          if (intro.current) opening = animate(1, 0, { duration: 3.4, delay: 0.5, ease: [0.45, 0, 0.25, 1], onUpdate: (v) => { intro.current = v; show(); } });
        } });
        show();
      } catch { intro.current = 0; /* no WebGL: the still picture stays */ }
    });
    return () => { gone = true; opening?.stop(); bench.current?.dispose(); bench.current = null; setReady(false); };
  }, []);

  return (
    <section ref={root} className={`hero ${still ? 'is-still' : ''}`}>
      <div className={`hero-pin ${ready ? 'is-ready' : ''}`}>
        <picture>
          <source media="(max-aspect-ratio: 20/21)" srcSet="/bench-tall.webp" />
          <img src="/bench.webp" alt="" fetchPriority="high" />
        </picture>
        <canvas ref={canvas} role="img" aria-label="A workbench in 3D: an ESP32 weather station on a cutting mat in front of a cabinet of parts drawers. Scrolling sends each part back into its drawer." />
        <div className="hero-words">
          <h1><span className={phase === 'take' ? 'is-on' : ''}>Take it.</span> <span className={phase === 'build' ? 'is-on' : ''}>Build it.</span> <span className={phase === 'back' ? 'is-on' : ''}>Put it back.</span></h1>
          <div className="said-now" aria-live="polite">{(Object.keys(SAID) as Phase[]).map((k) => <div key={k} className={k === phase ? 'is-on' : ''} aria-hidden={k !== phase}><strong>{SAID[k][0]}</strong><p>{SAID[k][1]}</p></div>)}</div>
          <div className="row"><a className="btn btn-tape" href="#demo">Try the demo</a><a className="btn btn-ghost" href="#agent">What your agent can do</a></div>
        </div>
        <p className={`cue ${phase === 'back' ? 'is-gone' : ''}`} aria-hidden="true">Scroll to put it back</p>
      </div>
    </section>
  );
}
