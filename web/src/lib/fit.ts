import { useCallback, useState } from 'react';

/** For layouts measured in pixels, so their rows and drawers grow with the text. Matches --zoom in base.css. */
export const textScale = () => ({ small: 0.9, large: 1.25, xlarge: 1.4 } as Record<string, number>)[document.documentElement.dataset.text ?? ''] ?? 1;
/** The smallest a drawer may get before the wall turns a page, so it decides how many are on one. */
export const drawerScale = () => ({ small: 0.75, big: 1.45 } as Record<string, number>)[document.documentElement.dataset.drawers ?? ''] ?? 1;

export interface Box { w: number; h: number }
/** The size an element has been given, so its contents can be made to fit instead of scrolling. */
export function useBox<E extends HTMLElement>() {
  const [box, set] = useState<Box | null>(null);
  // A callback, not an effect: the element often appears later than the component, once its data is there
  const ref = useCallback((el: E | null) => {
    if (!el) return;
    const measure = () => set((b) => (b && b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, box] as const;
}

export interface Shelf<T> { key: string; items: T[] }
export interface Segment<T> { shelf: string; col: number; items: T[] }
export type Row<T> = Segment<T>[];
export interface WallLayout<T> { cols: number; cell: Box; pages: Row<T>[][] }
export interface WallRules { gap: number; ledge: number; rowGap: number; min: Box; pager: number }

/** Shelves in order, `cols` drawers to a row. `whole` starts a shelf on a new row unless all of it fits beside the last one. */
export function packRows<T>(shelves: Shelf<T>[], cols: number, whole: boolean): Row<T>[] {
  const rows: Row<T>[] = [];
  let used = cols;
  for (const s of shelves) {
    let left = s.items;
    if (whole && left.length > cols - used) used = cols;
    while (left.length) {
      if (used === cols) { rows.push([]); used = 0; }
      const items = left.slice(0, cols - used);
      rows.at(-1)!.push({ shelf: s.key, col: used, items });
      used += items.length;
      left = left.slice(items.length);
    }
  }
  return rows;
}

const WIDEST = 2.1, TALLEST = 1.2;
const shape = (w: number, h: number): Box => ({ w: Math.floor(Math.min(w, h * WIDEST)), h: Math.floor(Math.min(h, w * TALLEST)) });

/** The biggest drawers that show everything on one page; when they would be too small to read, pages of readable ones.
 *  Whole shelves are easier to read, so they only run on into each other when that saves a page, makes drawers clearly bigger, or stops pages from being mostly gaps. */
export function layoutWall<T>(shelves: Shelf<T>[], box: Box, r: WallRules): WallLayout<T> {
  const tidy = layoutBy(shelves, box, r, true), tight = layoutBy(shelves, box, r, false);
  const area = (l: WallLayout<T>) => l.cell.w * l.cell.h;
  const count = shelves.reduce((n, x) => n + x.items.length, 0), rows = tidy.pages.reduce((n, p) => n + p.length, 0);
  const gappy = tidy.pages.length > 1 && count / (rows * tidy.cols) < 0.8;
  return gappy || tight.pages.length < tidy.pages.length || (tight.pages.length === tidy.pages.length && area(tight) > area(tidy) * 1.25) ? tight : tidy;
}
function layoutBy<T>(shelves: Shelf<T>[], box: Box, r: WallRules, whole: boolean): WallLayout<T> {
  const count = shelves.reduce((n, s) => n + s.items.length, 0);
  const maxCols = Math.max(1, Math.floor((box.w + r.gap) / (r.min.w + r.gap)));
  const width = (cols: number) => (box.w - (cols - 1) * r.gap) / cols;
  const height = (rows: number, h: number) => (h - (rows - 1) * r.rowGap) / rows - r.ledge;
  let best: WallLayout<T> | null = null;
  for (let cols = 1; cols <= Math.min(maxCols, Math.max(count, 1)); cols++) {
    const rows = packRows(shelves, cols, whole);
    const h = height(rows.length, box.h);
    if (h < r.min.h) continue;
    const cell = shape(width(cols), h);
    if (!best || cell.w * cell.h > best.cell.w * best.cell.h) best = { cols, cell, pages: [rows] };
  }
  if (best) return best;
  const h = box.h - r.pager;
  const perPage = Math.max(1, Math.floor((h + r.rowGap) / (r.min.h + r.ledge + r.rowGap)));
  const rows = packRows(shelves, maxCols, whole);
  const pages: Row<T>[][] = [];
  for (let i = 0; i < rows.length; i += perPage) pages.push(rows.slice(i, i + perPage));
  return { cols: maxCols, cell: { w: Math.floor(width(maxCols)), h: Math.max(1, Math.floor(height(perPage, h))) }, pages };
}

/** Rows of a list, stretched so the last one ends exactly at the bottom. */
export function fitRows(h: number, min: number, max: number, count: number) {
  const per = Math.max(1, Math.floor(h / min));
  return { per, rowH: Math.min(max, Math.floor(h / Math.min(per, Math.max(1, count)))) };
}
