import type { CSSProperties } from 'react';
import { Icon } from './Icon';

export interface Part { name: string; icon: string; n: number; of: number; bucket: string; low?: boolean }
/** The same drawer front the app draws: contents show through as a level, available out of owned. */
export function Drawer({ part, className = '' }: { part: Part; className?: string }) {
  const { name, icon, n, of, bucket } = part, state = n === 0 ? 'out' : part.low ? 'low' : 'ok';
  return (
    <div className={`drawer is-${state} ${className}`} style={{ '--level': of ? n / of : 0, '--digits': Math.max(2.2, String(n).length) } as CSSProperties}>
      <div className="window"><i className="fill" /><span className="bucket">{bucket}</span><Icon id={icon} /><b className="count">{n}</b>{state !== 'ok' && <span className="word">{state}</span>}</div>
      <div className="label"><span>{name}</span></div>
    </div>
  );
}
