import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InventoryService } from '../../src/core/service';
import { MemoryStore } from '../../src/storage/memory';
import { seed } from '../../web/dev/seed';
import { fitRows, layoutWall, packRows, type Shelf } from '../../web/src/lib/fit';
import { place, short } from '../../web/src/lib/labels';
import { inside } from '../../web/src/lib/route';
import { ACCENTS, textOn } from '../../web/src/lib/theme';
import { filterParts, type Filters } from '../../web/src/lib/search';
import { layoutBar } from '../../web/src/views/Metrics';

const shelves = (...n: number[]): Shelf<number>[] => { let i = 0; return n.map((c, s) => ({ key: String(s + 1), items: Array.from({ length: c }, () => i++) })); };
const rules = { gap: 8, ledge: 28, rowGap: 12, min: { w: 118, h: 84 }, pager: 52 };

describe('wall layout', () => {
  it('shows every drawer once, in order, and fits the box', () => {
    for (const s of [shelves(1), shelves(3), shelves(11, 11, 9, 8, 6), shelves(...Array(29).fill(14)), shelves(1, 1, 1, 1, 1, 1, 1, 40)]) for (const box of [{ w: 1400, h: 690 }, { w: 1864, h: 850 }, { w: 992, h: 590 }, { w: 1248, h: 530 }]) {
      const l = layoutWall(s, box, rules);
      expect(l.pages.flat(2).flatMap((x) => x.items)).toEqual(s.flatMap((x) => x.items));
      expect(l.cell.w * l.cols + 8 * (l.cols - 1)).toBeLessThanOrEqual(box.w);
      for (const p of l.pages) expect(p.length * (l.cell.h + 28) + (p.length - 1) * 12 + (l.pages.length > 1 ? 52 : 0)).toBeLessThanOrEqual(box.h);
    }
  });
  it('grows drawers when there are few', () => {
    const size = (n: number) => layoutWall(shelves(n), { w: 1400, h: 690 }, rules).cell.w;
    expect(size(3)).toBeGreaterThan(size(12));
    expect(size(12)).toBeGreaterThan(size(45));
  });
  it('keeps a shelf together when it fits beside the last one', () => {
    expect(packRows(shelves(3, 2, 4), 5, true).map((r) => r.map((s) => [s.shelf, s.col, s.items.length]))).toEqual([[['1', 0, 3], ['2', 3, 2]], [['3', 0, 4]]]);
    expect(packRows(shelves(3, 4), 5, false).map((r) => r.map((s) => [s.shelf, s.items.length]))).toEqual([[['1', 3], ['2', 2]], [['2', 2]]]);
  });
  it('never cuts a list row', () => {
    const { per, rowH } = fitRows(509, 60, 84, 45);
    expect(per * rowH).toBeLessThanOrEqual(509);
  });
});

describe('metrics bar', () => {
  const part = (key: string, value: number) => ({ key, value, word: 'on the bench', to: '' });
  it('draws every block on one scale, however small', () => {
    const cells = layoutBar([part('a', 2600), part('b', 400), part('c', 20)], 1000, 40, 9);
    const [a, b, c] = cells as [typeof cells[0], typeof cells[0], typeof cells[0]];
    expect(a.fill / b.fill).toBeCloseTo(6.5, 0);
    expect(c.outside).toBe(true);
    expect(cells.reduce((n, x) => n + x.fill + (x.outside ? x.room : 0) + 2, 0)).toBeLessThanOrEqual(1006);
  });
});

describe('search in the browser', () => {
  it('gives the same parts as the server', async () => {
    const s = new InventoryService(new MemoryStore());
    await seed(s, 90);
    const all = await s.listParts({ sort: 'location' }), project = (await s.listProjects())[0]!;
    const queries: Filters[] = [{}, { q: 'resistor 0603' }, { q: 'shelf 2 esp32' }, { q: 'RC0603FR' }, { category: 'sensor' }, { shelf: '2', status: 'low' }, { status: 'out' }, { status: 'in_use' }, { status: 'available', bucket: '1' }, { projectId: project.id }];
    for (const q of queries) for (const sort of ['name', 'available', 'location'] as const)
      expect(filterParts(all, q, sort).map((p) => p.id), JSON.stringify(q)).toEqual((await s.listParts({ ...q, sort })).map((p) => p.id));
  });
});

describe('words', () => {
  it('names places and shortens big counts', () => {
    expect(place({ shelf: '2', bucket: '14' })).toBe('Shelf 2, bucket 14');
    expect(place({ shelf: 'Garage cabinet', bucket: '' })).toBe('Garage cabinet');
    expect([9999, 12_400, 999_999, 4_738_080].map(short)).toEqual(['9999', '12.4k', '999k', '4.7M']);
  });
});

describe('contrast', () => {
  const css = readFileSync(new URL('../../web/src/styles/base.css', import.meta.url), 'utf8');
  const tokens = (block: string) => Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*(#[0-9a-f]{3,6})/g)].map((m) => [m[1]!, m[2]!]));
  const light = tokens(css.slice(0, css.indexOf('}'))), dark = { ...light, ...tokens(css.slice(css.indexOf('[data-theme=dark]'), css.indexOf('}', css.indexOf('[data-theme=dark]')))) };
  const lum = (hex: string) => {
    const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
  const TEXT = [['ink', 'cabinet'], ['ink', 'front'], ['ink', 'stock'], ['ink', 'line'], ['ink', 'hole'], ['quiet', 'cabinet'], ['quiet', 'front'], ['quiet', 'hole'], ['on-use', 'use'], ['on-tape', 'tape'], ['on-out', 'out'], ['out', 'cabinet'], ['out', 'front'], ['cabinet', 'ink']] as const;
  const EDGES = [['edge', 'cabinet'], ['edge', 'front'], ['use', 'cabinet'], ['use', 'front'], ['use', 'stock']] as const;
  // every colour set, laid over the theme it belongs to, the way the page applies them
  const sets = ['warm', 'forest', 'contrast'].flatMap((name) => ([['light', light], ['dark', dark]] as const).map(([mode, base]) => {
    const at = css.indexOf(`:root[data-colours=${name}][data-theme=${mode}]`);
    expect(at).toBeGreaterThan(0);
    return [`${name} ${mode}`, { ...base, ...tokens(css.slice(at, css.indexOf('}', at))) }] as const;
  }));
  it.each([['light', light], ['dark', dark], ...sets] as const)('%s theme meets AA', (_n, t) => {
    const bad = [...TEXT.map((p) => [...p, 4.5] as const), ...EDGES.map((p) => [...p, 3] as const)].map(([a, b, min]) => ({ pair: `${a} on ${b}`, ratio: +ratio(t[a]!, t[b]!).toFixed(2), min })).filter((x) => x.ratio < x.min);
    expect(bad).toEqual([]);
  });
});

it('keeps the words on any button colour readable', () => {
  const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const steps = [0, 51, 102, 119, 136, 153, 204, 255].map((n) => n.toString(16).padStart(2, '0'));
  for (const colour of [...Object.values(ACCENTS), ...steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)))]) {
    const [x, y] = [lum(colour), lum(textOn(colour))].sort((p, q) => q - p) as [number, number];
    expect((x + 0.05) / (y + 0.05), colour).toBeGreaterThanOrEqual(4.5);
  }
});

it('reads its own path wherever it is served from', () => {
  expect(['/', '/find', '/find/', '/demo'].map((p) => inside(p, ''))).toEqual(['/', '/find', '/find', '/demo']);
  expect(['/demo', '/demo/', '/demo/find', '/demo/projects/', '/demography'].map((p) => inside(p, '/demo'))).toEqual(['/', '/', '/find', '/projects', '/demography']);
});
