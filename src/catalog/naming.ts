import type { Category, Spec } from '../core/types.js';

const VALUE: Partial<Record<Category, string[]>> = { resistor: ['Resistance'], capacitor: ['Capacitance'], inductor: ['Inductance', 'Impedance'], other: ['Frequency'] };
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "TB6612FNG(O,C,8,EL" -> "TB6612FNG" */
export const shortNumber = (pn: string) => pn.replace(/\s*\(.*$/, '').trim() || pn.trim();
/** "Raspberry Pi(树莓派)" -> "Raspberry Pi" */
export const makerName = (m: string) => m.replace(/\s*[(（][^)）]*[^\x00-\x7f][^)）]*[)）]/g, '').trim();

/** What a person would write on the drawer. */
export function partName(p: { category: Category; noun: string; partNumber: string; package: string; specs: Spec[]; description: string }): string {
  const spec = (l: string) => p.specs.find((s) => s.label === l)?.value ?? '';
  const pkg = p.package && p.package.length <= 14 && !/[,;]/.test(p.package) ? `, ${p.package}` : '';
  const pn = shortNumber(p.partNumber);
  const value = (VALUE[p.category] ?? []).map(spec).find(Boolean);
  if (value && p.noun) return `${value} ${p.noun}${pkg}`;
  if (p.category === 'led' && spec('Color')) return `${upper(spec('Color').split(/[,/]/)[0]!.trim().toLowerCase()).replace(/^Rgb$/, 'RGB')} ${p.noun || 'LED'}${pkg}`;
  if (p.category === 'transistor') {
    const type = /[NP]-?channel|NPN|PNP/i.exec(`${spec('Type')} ${p.description}`)?.[0].replace(/^([np])-?channel$/i, (_, c: string) => `${c.toUpperCase()}-channel`);
    return [pn, type, p.noun || 'transistor'].filter(Boolean).join(' ').slice(0, 120);
  }
  return ([pn, p.noun].filter(Boolean).join(' ') || p.description || 'Unnamed part').slice(0, 120);
}
