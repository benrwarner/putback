import type { Category, PartQuery, PartView } from '../../../src/core/types';

/** Same rules as InventoryService.listParts. It runs here because the wall already holds every part, so typing is instant. */
export type Filters = Omit<PartQuery, 'sort'>;
export type SortKey = 'name' | 'available' | 'location' | 'updated';

const hay = new WeakMap<PartView, string>();
function haystack(p: PartView) {
  let h = hay.get(p);
  if (h === undefined) {
    h = [p.name, p.partNumber, p.manufacturer, p.description, p.package, p.category, p.notes, p.shelf && `shelf ${p.shelf}`, p.bucket && `bucket ${p.bucket}`, p.catalog?.id, ...p.specs.flatMap((s) => [s.label, s.value])].join(' ').toLowerCase();
    hay.set(p, h);
  }
  return h;
}
export const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const last = (s: string) => s || '\uffff';
export const byPlace = (a: PartView, b: PartView) =>
  collator.compare(last(a.shelf), last(b.shelf)) || collator.compare(last(a.bucket), last(b.bucket)) || collator.compare(a.name, b.name);
const ORDER: Record<SortKey, (a: PartView, b: PartView) => number> = {
  name: (a, b) => collator.compare(a.name, b.name),
  available: (a, b) => a.available - b.available || collator.compare(a.name, b.name),
  location: byPlace,
  updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
};

export function filterParts(parts: PartView[], f: Filters, sort: SortKey = 'name', reverse = false) {
  const words = (f.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const rows = parts.filter((p) =>
    words.every((w) => haystack(p).includes(w))
    && (!f.category || p.category === f.category)
    && (!f.shelf || p.shelf === f.shelf)
    && (!f.bucket || p.bucket === f.bucket)
    && (!f.projectId || p.projectIds.includes(f.projectId))
    && (!f.status || (f.status === 'available' ? p.available > 0 : f.status === 'in_use' ? p.inUse > 0 : f.status === p.status)));
  rows.sort(ORDER[sort]);
  return reverse ? rows.reverse() : rows;
}
export function distinct(parts: PartView[], key: 'shelf' | 'bucket' | 'category') {
  const m = new Map<string, number>();
  for (const p of parts) if (p[key]) m.set(p[key], (m.get(p[key]) ?? 0) + 1);
  return [...m].map(([value, count]) => ({ value, count })).sort((a, b) => collator.compare(a.value, b.value));
}
export const asCategory = (s: string | null) => (s || undefined) as Category | undefined;
