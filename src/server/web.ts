import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Context } from 'hono';

/** The package folder, whether running from src/ or from dist/server/ */
export const ROOT = (() => {
  let d = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(d, 'package.json')) && dirname(d) !== d) d = dirname(d);
  return d;
})();
export const VERSION: string = (() => { try { return (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version; } catch { return '0.0.0'; } })();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
};
/** Pictures may come from catalogs while you search; everything else is our own. occt needs wasm. */
const csp = (html: string) => {
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => ` 'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`).join('');
  return `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'${inline}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; font-src 'self' data:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'`;
};

export function webFiles(dir = join(ROOT, 'dist', 'web')) {
  const root = resolve(dir);
  return async (c: Context) => {
    let path: string;
    try { path = decodeURIComponent(new URL(c.req.url).pathname); } catch { return c.text('Bad address', 400); }
    const file = resolve(root, `.${path}`);
    if (path.includes('\0') || (file !== root && !file.startsWith(root + sep))) return c.text('Not found', 404);
    const ext = extname(file);
    if (ext && ext !== '.html') {
      const zip = c.req.header('accept-encoding')?.includes('gzip') ? await readFile(`${file}.gz`).catch(() => null) : null;
      const data = zip ?? await readFile(file).catch(() => null);
      // Never answer a missing script with the page: the browser would try to run HTML
      if (data) return c.body(data as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600', Vary: 'Accept-Encoding', ...(zip && { 'Content-Encoding': 'gzip' }) });
      if (path.startsWith('/assets/') || MIME[ext]) return c.text('Not found', 404);
    }
    const html = await readFile(join(root, 'index.html'), 'utf8').catch(() => null);
    if (html === null) return c.text('putback is running, but its web page has not been built. Run "npm run build:web" and reload.', 503);
    return c.body(html, 200, { 'Content-Type': MIME['.html']!, 'Cache-Control': 'no-cache', 'Content-Security-Policy': csp(html) });
  };
}
