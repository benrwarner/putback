import type { Summary } from '../../../src/core/types';
import { Link } from '../components/Bits';
import { useBox, textScale } from '../lib/fit';
import { num, plural, short } from '../lib/labels';
import { href } from '../lib/route';

interface Part { key: string; value: number; word: string; to: string }
const PAD = 28;
const ORDER = ['available', 'reserved', 'projects', 'bench'];

/** Everything owned, as one bar cut into where it is now. Every colored width is on the same scale;
 *  a number too wide for its block sits just outside it instead of stretching the block. */
export function layoutBar(parts: Part[], width: number, digit: number, letter: number, write = num, gap = 2) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  const need = (p: Part) => Math.ceil(Math.max(write(p.value).length * digit, p.word.length * letter)) + PAD;
  let outside = new Set<string>(), scale = 0;
  for (let i = 0; i <= parts.length; i++) {
    const spare = width - (parts.length - 1) * gap - parts.filter((p) => outside.has(p.key)).reduce((n, p) => n + need(p), 0);
    scale = Math.max(0, spare) / total;
    const next = new Set(parts.filter((p) => outside.has(p.key) || p.value * scale < need(p)).map((p) => p.key));
    if (next.size === outside.size) break;
    outside = next;
  }
  return parts.map((p) => ({ ...p, text: write(p.value), fill: Math.max(3, Math.floor(p.value * scale)), outside: outside.has(p.key), room: need(p) }));
}

export function Metrics({ s, small }: { s: Summary; small: boolean }) {
  const [ref, box] = useBox<HTMLDivElement>();
  let parts = [
    { key: 'available', value: s.available, word: 'available', to: href('/find', { status: 'available' }) },
    { key: 'projects', value: s.inProjects, word: 'in projects', to: href('/find', { status: 'in_use' }) },
    { key: 'bench', value: s.onBench, word: 'on the bench', to: href('/find', { status: 'in_use' }) },
    { key: 'reserved', value: s.reserved, word: 'reserved', to: '/projects' },
  ].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key)).filter((p) => p.value > 0);
  const size = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--metric')) || 60;
  const width = (cells: ReturnType<typeof layoutBar>) => cells.reduce((n, c) => n + c.fill + (c.outside ? c.room : 0) + 2, 0);
  const bar = (write?: typeof num) => layoutBar(parts, box!.w, size * 0.74, 9.2 * textScale(), write);
  let cells = box && s.units && !small ? bar() : [];
  if (box && width(cells) > box.w + 4) cells = bar(short);
  // Still too tight for four blocks: what is reserved is in the drawers too, so it moves into the first block's words
  if (box && width(cells) > box.w + 4 && s.reserved) {
    parts = parts.flatMap((p) => (p.key === 'reserved' ? [] : p.key === 'available' ? [{ ...p, word: `available, ${short(s.reserved)} reserved` }] : [p]));
    cells = bar(short);
  }
  // Larger text on a small tablet can still be too much: projects and the bench become one block of parts in use
  if (box && width(cells) > box.w + 4 && s.inProjects && s.onBench) {
    parts = parts.flatMap((p) => (p.key === 'bench' ? [] : p.key === 'projects' ? [{ ...p, value: s.inProjects + s.onBench, word: 'in use' }] : [p]));
    cells = bar(short);
  }
  const big = (n: number) => (n >= (small ? 10_000 : innerWidth < 1200 ? 100_000 : 1_000_000) ? short(n) : num(n));
  const share = (n: number) => `${Math.round((n / s.units) * 100)}% of everything owned`;
  return (
    <section className="metrics" aria-label="Stock at a glance">
      <Link to="/find" className="metric owned" title={`${num(s.units)} units, ${plural(s.partTypes, 'kind of part', 'kinds of parts')}`}><b>{big(s.units)}</b><span>{s.units === 1 ? 'part owned' : 'parts owned'}</span></Link>
      <div className="bar" ref={ref}>
        {cells.map((c) => (
          <Link key={c.key} to={c.to} className={`metric seg seg-${c.key} ${c.outside ? 'is-outside' : ''}`} title={share(c.value)} aria-label={`${num(c.value)} ${c.word}, ${share(c.value)}`}
            style={c.outside ? { width: c.fill + c.room } : { width: c.fill, flexGrow: 1 }}>
            <i style={c.outside ? { width: c.fill } : undefined} />
            <span className="seg-text"><b>{c.text}</b><span>{c.word}</span></span>
          </Link>
        ))}
        {small && s.units > 0 && <>
          {parts.map((p) => <Link key={p.key} to={p.to} className={`metric seg-${p.key}`} aria-label={`${num(p.value)} ${p.word}, ${share(p.value)}`}><b>{big(p.value)}</b><span><i />{p.word}</span></Link>)}
          <span className="strip" aria-hidden="true">{parts.map((p) => <span key={p.key} className={`seg-${p.key}`} style={{ flexGrow: p.value }}><i /></span>)}</span>
        </>}
        {box && !s.units && <span className="metric seg seg-none">Nothing in stock yet</span>}
      </div>
      <Link to={href('/find', { status: 'low' })} className={`metric low ${s.low ? 'is-on' : ''}`}><b>{num(s.low)}</b><span>running low</span></Link>
      {s.out > 0 && <Link to={href('/find', { status: 'out' })} className="metric out"><b>{num(s.out)}</b><span>out</span></Link>}
    </section>
  );
}
