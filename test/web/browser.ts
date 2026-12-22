import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { build } from 'vite';
import { startMock, type MockOptions } from '../../web/dev/mock';

export const SIZES = { '1920x1080': [1920, 1080], '1440x900': [1440, 900], '1280x720': [1280, 720], '1024x768': [1024, 768], '768x1024': [768, 1024], '390x844': [390, 844] } as const;

/** The built app in a real Chrome against the mock server. */
export async function start() {
  const webDir = mkdtempSync(join(tmpdir(), 'putback-web-'));
  await build({ configFile: new URL('../../web/vite.config.ts', import.meta.url).pathname, logLevel: 'error', build: { outDir: webDir, emptyOutDir: true } });
  const browser: Browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  return {
    browser,
    mock: (o: Omit<MockOptions, 'port' | 'webDir'>) => startMock({ ...o, port: 0, webDir }),
    async page(size: keyof typeof SIZES, dark = false) {
      const [width, height] = SIZES[size];
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 700, colorScheme: dark ? 'dark' : 'light' });
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      return { page, errors };
    },
    async stop() { await browser.close(); rmSync(webDir, { recursive: true, force: true }); },
  };
}

/** Everything wrong with the layout as it is on screen now: scrolling, clipped or cut text, controls on top of each other. */
export const problems = (page: Page, root = '#root') => page.evaluate((root) => {
  const out: string[] = [], W = innerWidth, H = innerHeight;
  const name = (e: Element) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')} "${(e.textContent ?? '').trim().slice(0, 30)}"`;
  scrollTo(50, 5000);
  const doc = document.documentElement;
  if (scrollY || scrollX || doc.scrollHeight > H || doc.scrollWidth > W) out.push(`the page scrolls: ${doc.scrollWidth}x${doc.scrollHeight}`);
  const scroller = (e: Element) => { for (let p: Element | null = e; p; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p; return null; };
  const skip = (e: Element) => !!e.closest('.sr, [data-clamp], svg, option, select, .toasts, .who') || !(e as HTMLElement).checkVisibility();
  const scope = document.querySelector(root)!;
  for (const el of scope.querySelectorAll('*')) {
    if (skip(el)) continue;
    const s = scroller(el), hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
    const control = el.matches('a, button, input');
    if (!hasText && !control) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) { if (hasText) out.push(`nothing visible of ${name(el)}`); continue; }
    if (r.left < -1 || r.right > W + 1 || (!s && (r.top < -1 || r.bottom > H + 1))) out.push(`off screen: ${name(el)}`);
    if (hasText) {
      const range = document.createRange(); range.selectNodeContents(el);
      const t = range.getBoundingClientRect();
      for (let p: Element | null = el; p && p !== scope; p = p.parentElement) {
        const css = getComputedStyle(p);
        if (css.overflowX === 'visible' || (p === el && css.textOverflow === 'ellipsis')) continue;
        const b = p.getBoundingClientRect();
        if (t.right > b.right + 1.5 || t.left < b.left - 1.5) { out.push(`text cut sideways: ${name(el)}`); break; }
        if (!/auto|scroll/.test(css.overflowY) && !s && (r.bottom > b.bottom + 2 || r.top < b.top - 2)) { out.push(`cut top or bottom: ${name(el)}`); break; }
      }
    }
  }
  const hit = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1.5;
  const apart = (sel: string) => {
    const els = [...scope.querySelectorAll(sel)].filter((e) => (e as HTMLElement).checkVisibility());
    const boxes = els.map((e) => {
      // a textarea scrolls its own text; what hides part of it is the scroller around it
      const r = e.getBoundingClientRect(), s = (e.parentElement && scroller(e.parentElement))?.getBoundingClientRect();
      return s ? new DOMRect(r.x, Math.max(r.y, s.y), r.width, Math.max(0, Math.min(r.bottom, s.bottom) - Math.max(r.y, s.y))) : r;
    });
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++)
      if (!els[i]!.contains(els[j]!) && !els[j]!.contains(els[i]!) && hit(boxes[i]!, boxes[j]!) && !els[i]!.closest('.stick') && !els[j]!.closest('.stick')) out.push(`overlap: ${name(els[i]!)} and ${name(els[j]!)}`);
  };
  apart('a, button, input, select, textarea, h1, .ledge, .pager, .thead, [role=option]');
  for (const d of scope.querySelectorAll('.drawer')) {
    const [n, l, w, b] = ['.count', '.label', '.word', '.bucket'].map((x) => d.querySelector(x)?.getBoundingClientRect());
    if (n && w && hit(n, w)) out.push(`number over the status word: ${name(d)}`);
    if (n && b && hit(n, b)) out.push(`number over the bucket: ${name(d)}`);
    if (n && l && n.bottom > l.top + 4) out.push(`number under the label: ${name(d)}`);
    if (n && n.right > d.getBoundingClientRect().right) out.push(`number too wide: ${name(d)}`);
  }
  for (const t of [...scope.querySelectorAll('.metric')]) for (const x of t.querySelectorAll('b')) if (x.getBoundingClientRect().right > t.getBoundingClientRect().right + 2) out.push(`metric too wide: ${name(t)}`);
  const filters = scope.querySelector('.filters');
  if (filters && filters.scrollHeight > filters.clientHeight + 1) out.push(`the filters do not fit: ${filters.scrollHeight} in ${filters.clientHeight}`);
  if (W < 700) for (const b of scope.querySelectorAll('button, .btn, nav a, .icon-btn, select, input:not([type=file])')) {
    const r = b.getBoundingClientRect();
    if ((b as HTMLElement).checkVisibility() && !b.matches('.toggle, .link, .stepper *') && r.height < 43 && !b.closest('.stepper, .choice')) out.push(`too small to tap (${Math.round(r.height)} px): ${name(b)}`);
  }
  return [...new Set(out)];
}, root);
