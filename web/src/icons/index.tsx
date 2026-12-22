import { memo } from 'react';
import type { Category } from '../../../src/core/types.js';
import { GLYPHS, type Glyph } from './glyphs.js';
import { guessIcon } from './guess.js';

export { guessIcon };

const BY_ID = new Map(GLYPHS.map((g) => [g.id, g]));

/** The first choice of each category is its default. */
export const ICON_CHOICES: { id: string; label: string; category: Category }[] =
  GLYPHS.map(({ id, label, category }) => ({ id, label, category }));

export interface PartIconProps {
  category: Category;
  /** Explicit choice; null or an unknown id falls back to a guess from the name, then the category. */
  icon?: string | null;
  /** Pixels, or any CSS length such as "100%". Omit to size it from CSS. */
  size?: number | string;
  className?: string;
  /** Part name and package, used to pick a variant ("NEMA 17" gives a stepper). */
  name?: string;
  package?: string;
  /** Set only when the icon stands alone without a text label. */
  title?: string;
}

const draw = (shapes: Glyph['soft']) => shapes.map((s, i) => typeof s === 'string'
  ? <path key={i} d={s} fillRule="evenodd" />
  : <path key={i} d={s.line} fill="none" stroke="currentColor" strokeWidth={s.w} strokeLinejoin="round" />);

export const PartIcon = memo(function PartIcon({ category, icon, size, className, name, package: pkg, title }: PartIconProps) {
  const glyph = BY_ID.get(icon ?? '') ?? BY_ID.get(guessIcon(category, name, pkg)) ?? BY_ID.get('other')!;
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} className={className} fill="currentColor"
      role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <g transform={glyph.turn ? `rotate(${glyph.turn} 24 24)` : undefined}>
        {glyph.soft.length > 0 && <g opacity=".42">{draw(glyph.soft)}</g>}
        {draw(glyph.solid)}
      </g>
    </svg>
  );
});
