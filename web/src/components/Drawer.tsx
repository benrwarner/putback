import type { CSSProperties } from 'react';
import type { PartView } from '../../../src/core/types';
import { place, plural, short, statusWord } from '../lib/labels';
import { openPart } from '../lib/route';
import { Pic } from './Pic';

/** One drawer front. You see its contents through it: the fill level is available out of owned. */
export function Drawer({ part, tag }: { part: PartView; tag: string | null }) {
  const n = short(part.available), word = statusWord(part);
  const label = `${part.name}, ${part.available} available of ${plural(part.quantity, 'owned', 'owned')}${part.reserved ? `, ${part.reserved} reserved` : ''}, ${place(part)}${word ? `, ${word === 'low' ? 'running low' : 'out'}` : ''}`;
  const style = { '--level': part.quantity ? Math.max(0, part.available / part.quantity) : 0, '--digits': n.length } as CSSProperties;
  return (
    <button type="button" className={`drawer is-${part.status} ${tag ? 'is-moving' : ''}`} style={style} aria-label={label} title={part.name} data-part={part.id} onClick={() => openPart(part.id)}>
      <span className="window">
        <span className="fill" />
        {part.bucket && <span className="bucket" data-clamp>{part.bucket}</span>}
        <Pic part={part} />
        <span className="count">{n}</span>
        {word && <span className="word">{word}</span>}
      </span>
      <span className="label"><span data-clamp>{part.name}</span></span>
      {tag && <span className="who">{tag}</span>}
    </button>
  );
}
