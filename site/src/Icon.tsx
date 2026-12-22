import { GLYPHS, type Glyph } from '../../web/src/icons/glyphs';

const BY_ID = new Map(GLYPHS.map((g) => [g.id, g]));
const draw = (shapes: Glyph['soft']) => shapes.map((s, i) => typeof s === 'string'
  ? <path key={i} d={s} fillRule="evenodd" />
  : <path key={i} d={s.line} fill="none" stroke="currentColor" strokeWidth={s.w} strokeLinejoin="round" />);

export function Icon({ id }: { id: string }) {
  const g = BY_ID.get(id);
  if (!g) throw new Error(`No icon called ${id}`);
  return <svg className="icon" viewBox="0 0 48 48" fill="currentColor" aria-hidden="true"><g transform={g.turn ? `rotate(${g.turn} 24 24)` : undefined}><g opacity=".42">{draw(g.soft)}</g>{draw(g.solid)}</g></svg>;
}
