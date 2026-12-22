import { useInView } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Slides up as it is reached. Anything already on screen, and the page without JavaScript, is left alone. */
export function Rise({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null), seen = useInView(ref, { once: true, amount: 0.15 });
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (ref.current!.getBoundingClientRect().top > innerHeight) setArmed(true); }, []);
  return <div ref={ref} className={`${className} rise ${armed && !seen ? 'is-below' : ''}`} style={{ transitionDelay: `${delay}s` }}>{children}</div>;
}
