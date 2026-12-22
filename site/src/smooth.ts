import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import { useEffect } from 'react';

const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Eased wheel scrolling, and a glide to the spot for links within the page. Off for anyone who asks for less motion. */
export function useSmoothScroll() {
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.09 });
    // A link sets off gently, travels and settles. The further it goes the longer it takes, within reason
    const go = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const hash = (e.target as Element).closest?.('a[href^="#"]')?.getAttribute('href');
      const to = hash && document.getElementById(hash.slice(1));
      if (!to) return;
      e.preventDefault();
      const far = Math.abs(to.getBoundingClientRect().top);
      history.pushState(null, '', hash === '#top' ? location.pathname : hash);
      lenis.scrollTo(hash === '#top' ? 0 : to, { duration: Math.min(1.8, 0.8 + far / 5000), easing: inOut });
      // Keyboard users carry on from where they landed
      to.setAttribute('tabindex', '-1'); to.focus({ preventScroll: true });
    };
    addEventListener('click', go);
    return () => { removeEventListener('click', go); lenis.destroy(); };
  }, []);
}
