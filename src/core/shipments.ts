/** Parts that arrive together: which of them are already in a drawer, and what to do with each. */
import type { Part, PartInput } from './types.js';

export interface ShipmentLine extends PartInput {
  quantity: number;
  /** Say which part this is, instead of having it matched */
  partId?: string;
}
/** What to do with a line whose part is already here */
export type Existing = 'restock' | 'skip' | 'separate';
/** What a shipment did, one entry for each part, so that it can be undone */
export interface Received { partId: string; name: string; quantity: number; created: boolean; movementId: string | null }
export interface Receipt { received: Received[]; skipped: { name: string; reason: string }[] }

const flat = (s: string | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const natural = new Intl.Collator('en', { numeric: true }).compare;

/**
 * Drawers that already hold what this line describes, in wall order. The same catalog number or part number is
 * the same part; a name only counts when nothing else says otherwise. A line that names a shelf or bucket only
 * matches that drawer.
 */
export function matches<T extends Part>(parts: T[], line: ShipmentLine): T[] {
  if (line.partId) return parts.filter((p) => p.id === line.partId);
  const ids = new Set([line.catalog?.id, line.catalog?.lcscId, line.partNumber].map(flat).filter(Boolean));
  const here = (p: Part) => (!line.shelf?.trim() || flat(p.shelf) === flat(line.shelf)) && (!line.bucket?.trim() || flat(p.bucket) === flat(line.bucket));
  const byNumber = parts.filter((p) => [p.partNumber, p.catalog?.id, p.catalog?.lcscId].some((n) => n && ids.has(flat(n))));
  const differ = (a: string | undefined, b: string) => !!flat(a) && !!flat(b) && flat(a) !== flat(b);
  const found = byNumber.length ? byNumber : parts.filter((p) => flat(p.name) === flat(line.name) && !differ(line.partNumber, p.partNumber) && !differ(line.package, p.package));
  return found.filter(here).sort((a, b) => natural(a.shelf, b.shelf) || natural(a.bucket, b.bucket));
}
