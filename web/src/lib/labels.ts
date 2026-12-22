import type { Category, Movement, PartView, ProjectStatus } from '../../../src/core/types';

export const CATEGORY_LABEL: Record<Category, string> = {
  resistor: 'Resistor', capacitor: 'Capacitor', inductor: 'Inductor', diode: 'Diode', led: 'LED', transistor: 'Transistor', ic: 'Chip',
  microcontroller: 'Microcontroller', sensor: 'Sensor', display: 'Display', motor: 'Motor', power: 'Power', battery: 'Battery',
  connector: 'Connector', cable: 'Cable', switch: 'Switch', relay: 'Relay', audio: 'Audio', wireless: 'Wireless', board: 'Board',
  fastener: 'Fastener', mechanical: 'Mechanical', tool: 'Tool', material: 'Material', other: 'Other',
};
export const CATEGORIES = Object.keys(CATEGORY_LABEL) as Category[];
export const PROJECT_STATUS: Record<ProjectStatus, string> = { planned: 'Planned', active: 'Active', done: 'Done' };

export const num = (n: number) => n.toLocaleString('en');
/** Drawer fronts have little room: 12,400 becomes 12.4k */
export const short = (n: number) => (n < 10_000 ? String(n) : n < 1_000_000 ? `${trim(n / 1000)}k` : `${trim(n / 1_000_000)}M`);
const trim = (n: number) => (n >= 100 ? Math.floor(n).toString() : (Math.floor(n * 10) / 10).toString());
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

/** "2" and "A-14" need the word in front; "Garage cabinet" already says what it is. */
const named = (word: string, v: string) => (v.length <= 5 || /^\d/.test(v) ? `${word} ${v}` : v);
export const shelfName = (v: string) => (v ? named('Shelf', v) : 'No shelf');
export function place(p: Pick<PartView, 'shelf' | 'bucket'>) {
  if (p.shelf && p.bucket) return `${named('Shelf', p.shelf)}, ${named('bucket', p.bucket)}`;
  if (p.shelf) return named('Shelf', p.shelf);
  if (p.bucket) return named('Bucket', p.bucket);
  return 'No place yet';
}
export const statusWord = (p: Pick<PartView, 'status'>) => (p.status === 'low' ? 'low' : p.status === 'out' ? 'out' : '');

/** What happened, without who: the caller puts the actor in front or behind. */
export function movementText(m: Movement, withPart = false) {
  const x = withPart ? ` ${m.partName}` : '';
  const at = m.projectName ?? (m.kind === 'used' || m.kind === 'returned' ? 'the bench' : '');
  switch (m.kind) {
    case 'added': return `Restocked ${num(m.quantity)}${x}`;
    case 'used': return `Used ${num(m.quantity)}${x} ${m.projectName ? 'in' : 'on'} ${at}`;
    case 'returned': return `Put back ${num(m.quantity)}${x} from ${at}`;
    case 'consumed': return `Used up ${num(m.quantity)}${x}${at ? ` in ${at}` : ''}`;
    case 'counted': return `Counted${x}, ${num(m.quantity)} owned`;
    case 'moved': return m.note ? `Moved${x} from ${m.note}` : `Moved${x}`;
  }
}
export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86_400) return plural(Math.floor(s / 86_400), 'day') + ' ago';
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
