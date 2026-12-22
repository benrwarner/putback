// Puts the finished page into index.html, so it reads without JavaScript and paints at once.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
const { render } = await import('./dist-ssr/server.js');
let html = readFileSync('dist/index.html', 'utf8').replace('<!--app-->', () => render());
const font = readdirSync('dist/assets').find((f) => /^archivo-latin-(?!ext).*-normal.*woff2$/.test(f));
if (!font) throw new Error('The page font is missing from dist/assets');
html = html.replace('</title>', `</title>\n    <link rel="preload" href="/assets/${font}" as="font" type="font/woff2" crossorigin />`);
// Share previews need a full address. Set SITE_URL in the build to use another one.
const site = (process.env.SITE_URL || 'https://putback.ben-warner.dev').replace(/\/$/, '');
if (site) html = html.replace('content="/social.png"', `content="${site}/social.png"`).replace('</title>', `</title>\n    <link rel="canonical" href="${site}/" />\n    <meta property="og:url" content="${site}/" />`);
writeFileSync('dist/index.html', html);
// The demo is one page with several addresses, so a reload on any of them has to find it
for (const at of ['find', 'projects', 'setup']) { mkdirSync(`dist/demo/${at}`, { recursive: true }); copyFileSync('dist/demo/index.html', `dist/demo/${at}/index.html`); }
rmSync('dist-ssr', { recursive: true });
console.log(`Prerendered ${(html.length / 1024).toFixed(0)} KB`);
