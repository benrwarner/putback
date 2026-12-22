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

/** A unit laid out as a table: where its columns and rows are, and which of each a box is in (both from 0). */
export interface Grid { cols: number[]; rows: number[]; cells: Map<string, { col: number; row: number }> }

/** A, B … Z, AA, AB */
export const column = (i: number): string => (i < 26 ? '' : column(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
/** "B7": second column, seventh row down. */
export const cellName = (g: Grid, id: string) => { const c = g.cells.get(id); return c ? `${column(c.col)}${c.row + 1}` : ''; };

/** The boxes sorted into lines across one direction: those whose middles are within half a box of the line's first. */
function lines(spots: MapSpot[], at: 'x' | 'y', size: 'w' | 'h') {
  const mid = (s: MapSpot) => s[at] + s[size] / 2;
  const out: MapSpot[][] = [];
  for (const s of [...spots].sort((a, b) => mid(a) - mid(b))) {
    const line = out.find((l) => Math.abs(mid(l[0]!) - mid(s)) < Math.min(l[0]![size], s[size]) / 2);
    if (line) line.push(s); else out.push([s]);
  }
  return out;
}

/**
 * A drawer cabinet or cubby wall: two or more columns and rows of like-sized boxes, with at most a quarter of the cells empty.
 * A rack of shelves, or boxes placed any which way, is not a table and gets no letters.
 */
export function gridOf(spots: MapSpot[]): Grid | null {
  const across = lines(spots, 'x', 'w'), down = lines(spots, 'y', 'h');
  if (across.length < 2 || down.length < 2 || spots.length < across.length * down.length * 0.75) return null;
  const uneven = (ns: number[]) => Math.max(...ns) > Math.min(...ns) * 1.6;
  if (uneven(spots.map((s) => s.w)) || uneven(spots.map((s) => s.h))) return null;
  const cells: Grid['cells'] = new Map(spots.map((s) => [s.id, { col: across.findIndex((l) => l.includes(s)), row: down.findIndex((l) => l.includes(s)) }]));
  if (new Set([...cells.values()].map((c) => `${c.col},${c.row}`)).size !== spots.length) return null;
  const mean = (l: MapSpot[], of: (s: MapSpot) => number) => l.reduce((n, s) => n + of(s), 0) / l.length;
  return { cols: across.map((l) => mean(l, (s) => s.x + s.w / 2)), rows: down.map((l) => mean(l, (s) => s.y + s.h / 2)), cells };
}

/** "Garage rack, third from the top, second from the left", or "Cabinet, B3 (…)" for a table */
export function spotWords({ unit, spot }: Found): string {
  const rows: MapSpot[] = [];
  for (const s of [...unit.spots].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))) if (!rows.some((r) => level(r, s))) rows.push(s);
  const row = rows.findIndex((r) => level(r, spot));
  const across = unit.spots.filter((s) => level(s, rows[row]!)).sort((a, b) => a.x - b.x);
  const col = across.findIndex((s) => s.id === spot.id);
  const words = [rows.length > 1 && (row ? `${nth(row)}from the top` : 'at the top'), across.length > 1 && col >= 0 && (col ? `${nth(col)}from the left` : 'on the left')].filter(Boolean).join(', ');
  const table = gridOf(unit.spots);
  return table ? `${unit.name}, ${cellName(table, spot.id)} (${words})` : [unit.name, words].filter(Boolean).join(', ');
}
