// Puts the finished page into index.html, so it reads without JavaScript and paints at once.
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
const { render } = await import('./dist-ssr/server.js');
let html = readFileSync('dist/index.html', 'utf8').replace('<!--app-->', () => render());
const font = readdirSync('dist/assets').find((f) => /^archivo-latin-standard-normal.*woff2$/.test(f));
html = html.replace('</title>', `</title>\n    <link rel="preload" href="/assets/${font}" as="font" type="font/woff2" crossorigin />`);
// Share previews need a full address. Set SITE_URL in the Cloudflare build once the domain is settled.
const site = (process.env.SITE_URL ?? '').replace(/\/$/, '');
if (site) html = html.replace('content="/social.png"', `content="${site}/social.png"`).replace('</title>', `</title>\n    <link rel="canonical" href="${site}/" />\n    <meta property="og:url" content="${site}/" />`);
writeFileSync('dist/index.html', html);
rmSync('dist-ssr', { recursive: true });
console.log(`Prerendered ${(html.length / 1024).toFixed(0)} KB`);
