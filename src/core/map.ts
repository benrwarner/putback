/** Finding a part on the shop map, and saying where that is in words. Used by the server and the web app alike. */
import type { MapSpot, MapUnit } from './types.js';

export interface Found { unit: MapUnit; spot: MapSpot }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The box for this exact bucket if there is one, otherwise the box for its whole shelf. */
export function findSpot(units: MapUnit[], p: { shelf: string; bucket: string }): Found | null {
  if (!p.shelf && !p.bucket) return null;
  let whole: Found | null = null;
  for (const unit of units) for (const spot of unit.spots) {
    if (!same(spot.shelf, p.shelf)) continue;
    if (spot.bucket && same(spot.bucket, p.bucket)) return { unit, spot };
    if (!spot.bucket && p.shelf) whole ??= { unit, spot };
  }
  return whole;
}

const ORDINAL = ['', 'second ', 'third ', 'fourth ', 'fifth ', 'sixth ', 'seventh ', 'eighth ', 'ninth ', 'tenth '];
const nth = (i: number) => ORDINAL[i] ?? `number ${i + 1} `;
/** Boxes whose middles are within each other's height are in one row. */
const level = (a: MapSpot, b: MapSpot) => Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) < Math.min(a.h, b.h) / 2;

/** "Garage rack, third from the top, second from the left" */
export function spotWords({ unit, spot }: Found): string {
  const rows: MapSpot[] = [];
  for (const s of [...unit.spots].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))) if (!rows.some((r) => level(r, s))) rows.push(s);
  const row = rows.findIndex((r) => level(r, spot));
  const across = unit.spots.filter((s) => level(s, rows[row]!)).sort((a, b) => a.x - b.x);
  const col = across.findIndex((s) => s.id === spot.id);
  return [unit.name, rows.length > 1 && (row ? `${nth(row)}from the top` : 'at the top'), across.length > 1 && col >= 0 && (col ? `${nth(col)}from the left` : 'on the left')].filter(Boolean).join(', ');
}
