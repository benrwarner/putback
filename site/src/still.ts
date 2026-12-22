import { useEffect, useState } from 'react';

/** True when the person asked for less motion. Decided after the first paint, so the prerendered page always matches. */
export function useStill() {
  const [still, set] = useState(false);
  useEffect(() => {
    const q = matchMedia('(prefers-reduced-motion: reduce)'), read = () => set(q.matches);
    read(); q.addEventListener('change', read);
    return () => q.removeEventListener('change', read);
  }, []);
  return still;
}
