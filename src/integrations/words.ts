import type { Movement, PartView } from '../core/types.js';

/** "shelf 2, bucket 14", or "" */
export function place(p: { shelf: string; bucket: string }): string {
  return [p.shelf && `shelf ${p.shelf}`, p.bucket && `bucket ${p.bucket}`].filter(Boolean).join(', ');
}

/** "3 left in shelf 2, bucket 14" */
export function left(p: PartView): string {
  const where = place(p);
  return `${p.available > 0 ? p.available : 'None'} left${where ? ` in ${where}` : ''}`;
}

/** "Claude took 2 x 10k resistor for Weather station" */
export function sentence(m: Movement): string {
  const what = `${m.quantity} x ${m.partName}`;
  const project = m.projectName;
  switch (m.kind) {
    case 'added': return `${m.actor} added ${what}`;
    case 'used': return `${m.actor} took ${what}${project ? ` for ${project}` : ''}`;
    case 'returned': return `${m.actor} put back ${what}${project ? ` from ${project}` : ''}`;
    case 'consumed': return `${m.actor} used up ${what}${project ? ` in ${project}` : ''}`;
    case 'counted': return `${m.actor} counted ${m.partName}: ${m.quantity} owned`;
    case 'moved': return `${m.actor} moved ${m.partName}${m.note ? ` from ${m.note}` : ''}`;
  }
}

/** The web app is always "You"; everyone else is an agent. */
export const byAgent = (m: Movement) => m.actor !== 'You';
