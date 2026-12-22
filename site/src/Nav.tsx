import { useEffect, useState } from 'react';

const REPO = 'https://github.com/benrwarner/putback';
// Named for what you find there, in the order the page has them
const SPOTS = [['agent', 'What you can say', 'Say'], ['demo', 'Live demo', 'Demo'], ['pricing', 'Pricing', 'Pricing']] as const;

/** Stays with you down the page and marks where you are. */
export function Nav() {
  const [at, setAt] = useState(''), [down, setDown] = useState(false);
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      // On the bench the bar is clear; a little before the paper starts it takes a background
      setDown(document.querySelector('.hero')!.getBoundingClientRect().bottom < 72);
      let here = '';
      for (const [id] of SPOTS) if (document.getElementById(id)!.getBoundingClientRect().top < innerHeight * 0.45) here = id;
      setAt(here);
    };
    const wake = () => { raf ||= requestAnimationFrame(read); };
    read(); addEventListener('scroll', wake, { passive: true }); addEventListener('resize', wake);
    return () => { cancelAnimationFrame(raf); removeEventListener('scroll', wake); removeEventListener('resize', wake); };
  }, []);
  return (
    <header className={`top ${down ? 'is-down' : ''}`}>
      <a className="mark" href="#top">putback</a>
      <nav aria-label="Main">
        {SPOTS.map(([id, label, short]) => <a key={id} className="spot" href={`#${id}`} aria-current={at === id ? 'true' : undefined}><span className="long">{label}</span><span className="short">{short}</span></a>)}
        <a className="docs" href="https://docs.putback.space/">Docs</a>
        <a className="code" href={REPO}>GitHub</a>
      </nav>
    </header>
  );
}
