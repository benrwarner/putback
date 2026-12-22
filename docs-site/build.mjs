// Turns pages/*.md into dist/. Fails on a link or anchor that goes nowhere.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, 'dist');
const read = (p) => readFileSync(join(here, p), 'utf8');
const SITE = 'https://docs.putback.space';
const REPO = 'https://github.com/benrwarner/putback';

/** Sidebar order. `index` is the front page. */
const NAV = [
  ['Start here', [['index', 'Overview'], ['install', 'Install'], ['first-run', 'First run']]],
  ['Using putback', [['wall-and-find', 'See and find parts'], ['add-parts', 'Add parts'], ['stock', 'Use and put back'], ['projects', 'Projects'], ['settings', 'Settings and features']]],
  ['AI agents (MCP)', [['connect-agent', 'Connect your agent'], ['talking', 'Things to say'], ['mcp-tools', 'MCP tools']]],
  ['Running it', [['remote-access', 'Token and remote access'], ['backup', 'Backup and storage'], ['connected-apps', 'Connected apps'], ['configuration', 'Configuration'], ['troubleshooting', 'Troubleshooting']]],
  ['More', [['api', 'HTTP API'], ['cloud', 'Cloud (coming soon)']]],
];
const ORDER = NAV.flatMap(([, pages]) => pages);
const url = (slug) => (slug === 'index' ? '/' : `/${slug}/`);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const plain = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const slugify = (s) => plain(s).toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').trim().replace(/ /g, '-');

function source(slug) {
  // The connections page is the repository's own document, so there is one copy to keep right
  if (slug === 'connected-apps') {
    const body = readFileSync(join(here, '../docs/CONNECTIONS.md'), 'utf8').replace(/^# .*\n/, '');
    return { title: 'Connected apps', description: 'Home Assistant, webhooks, ntfy, Prometheus, importers and your own adapters.', body };
  }
  const [, head, body] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(read(`pages/${slug}.md`)) ?? [];
  if (!head) throw new Error(`pages/${slug}.md needs a title and a description`);
  return { ...Object.fromEntries(head.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()])), body };
}

/* The MCP tools, from tools.json (see tools.ts) */
function toolList() {
  const tools = JSON.parse(read('tools.json'));
  const groups = [
    ['Look', ['find_parts', 'get_part', 'inventory_summary', 'recent_activity']],
    ['Move stock', ['use_part', 'return_part', 'restock_part', 'consume_part', 'count_part', 'move_part']],
    ['Add and edit', ['add_part', 'update_part', 'receive_shipment', 'lookup_component', 'add_component']],
    ['Projects', ['list_projects', 'get_project', 'create_project', 'update_project', 'reserve_parts', 'release_parts', 'start_build']],
  ];
  const listed = groups.flatMap(([, names]) => names);
  const missing = tools.filter((t) => !listed.includes(t.name)).map((t) => t.name);
  if (missing.length || listed.length !== tools.length) throw new Error(`Put these tools in a group in build.mjs: ${missing.join(', ')}`);
  return groups.map(([group, names]) => `## ${group}\n\n${names.map((n) => {
    const t = tools.find((x) => x.name === n);
    const rows = t.inputs.map((i) => `<tr><td><code>${i.name}</code>${i.required ? ' <b>required</b>' : ''}</td><td>${esc(i.type)}${i.default !== undefined ? `, default ${esc(i.default)}` : ''}</td><td>${esc(i.description)}</td></tr>`).join('');
    return `### ${t.name}\n\n<p>${esc(t.description)}</p>\n<p class="effect">${t.readOnly ? 'Only reads.' : 'Changes the inventory.'}</p>\n${rows ? `<div class="scroll"><table class="args"><thead><tr><th>Input</th><th>Type</th><th>Meaning</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p>No inputs.</p>'}\n`;
  }).join('\n')}`).join('\n');
}

function render(slug) {
  const page = source(slug);
  const headings = [], sections = [{ id: '', title: page.title, text: '' }], seen = new Map();
  const marked = new Marked({ gfm: true });
  marked.use({ renderer: {
    heading({ tokens, depth }) {
      const html = this.parser.parseInline(tokens);
      let id = slugify(html); const n = seen.get(id) ?? 0; seen.set(id, n + 1); if (n) id += `-${n}`;
      if (depth <= 3) { headings.push({ id, depth, html }); sections.push({ id, title: plain(html), text: '' }); }
      return `<h${depth} id="${id}">${html}<a class="anchor" href="#${id}" aria-label="Link to this section">#</a></h${depth}>\n`;
    },
    table(token) {
      const cell = (c, tag) => `<${tag}>${this.parser.parseInline(c.tokens)}</${tag}>`;
      return `<div class="scroll"><table><thead><tr>${token.header.map((c) => cell(c, 'th')).join('')}</tr></thead><tbody>${token.rows.map((r) => `<tr>${r.map((c) => cell(c, 'td')).join('')}</tr>`).join('')}</tbody></table></div>\n`;
    },
    code({ text, lang }) { return `<div class="code"><pre><code${lang ? ` class="language-${esc(lang)}"` : ''}>${esc(text)}</code></pre></div>\n`; },
    image({ href, text }) { return `<img src="${href}" alt="${esc(text)}" loading="lazy">`; },
  } });
  const html = marked.parse(page.body.replace('<!-- tools -->', () => toolList()));
  // Search text, split at the same headings
  html.split(/(?=<h[23] id=")/).forEach((chunk) => {
    const id = /^<h[23] id="([^"]+)"/.exec(chunk)?.[1] ?? '';
    const s = sections.find((x) => x.id === id);
    if (s) s.text = plain(chunk.replace(/<h[23][\s\S]*?<\/h[23]>/, '').replace(/<a class="anchor"[\s\S]*?<\/a>/g, ''));
  });
  return { slug, ...page, html, headings, sections };
}

const pages = ORDER.map(([slug]) => render(slug));

/* Every internal link and anchor must lead somewhere */
const ids = new Map(pages.map((p) => [url(p.slug), new Set([...p.html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))]));
const bad = [];
for (const p of pages) for (const [, ref] of p.html.matchAll(/(?:href|src)="([^"]+)"/g)) {
  if (/^(https?:|mailto:)/.test(ref)) continue;
  if (ref.startsWith('/images/')) { try { readFileSync(join(here, ref.slice(1))); } catch { bad.push(`${p.slug}: ${ref}`); } continue; }
  const [path, hash] = ref.split('#');
  const to = ids.get(path || url(p.slug));
  if (!to || (hash && !to.has(hash))) bad.push(`${p.slug}: ${ref}`);
}
if (bad.length) throw new Error(`Broken links:\n${bad.join('\n')}`);

const side = (current) => NAV.map(([group, list]) => `<div class="group"><p>${group}</p><ul>${list.map(([slug, label]) => `<li><a href="${url(slug)}"${slug === current ? ' aria-current="page"' : ''}>${label}</a></li>`).join('')}</ul></div>`).join('');

function layout({ slug, title, description, html, headings }) {
  const at = ORDER.findIndex(([s]) => s === slug);
  const step = (i, label, cls) => (ORDER[i] ? `<a class="${cls}" href="${url(ORDER[i][0])}"><span>${label}</span>${ORDER[i][1]}</a>` : '<span></span>');
  const toc = headings.filter((h) => h.depth === 2 || (slug === 'mcp-tools' && h.depth === 3));
  const full = slug === 'index' ? title : `${title} | putback docs`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#12332A">
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
${slug === '404' ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${SITE}${url(slug)}">`}
<link rel="icon" href="/favicon.svg">
<link rel="preload" href="/fonts/archivo.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
<script src="/docs.js" defer></script>
</head>
<body>
<a class="skip" href="#content">Skip to the text</a>
<header class="top">
  <a class="mark" href="/">putback <span>docs</span></a>
  <div class="search" hidden><input type="search" id="q" placeholder="Search the docs" aria-label="Search the docs" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="hits"><ul id="hits" role="listbox" hidden></ul></div>
  <nav class="out" aria-label="putback"><a href="https://putback.space/">Website</a><a href="https://putback.space/demo/">Demo</a><a href="${REPO}">GitHub</a></nav>
  <button type="button" class="menu" aria-expanded="false" aria-controls="side" hidden>Menu</button>
</header>
<div class="frame">
  <nav class="side" id="side" aria-label="Documentation">${side(slug)}</nav>
  <main id="content">
    <article>
<h1>${esc(title)}</h1>
<p class="lede">${esc(description)}</p>
${html}
    </article>
    ${at < 0 ? '' : `<nav class="pager" aria-label="Next and previous">${step(at - 1, 'Previous', 'prev')}${step(at + 1, 'Next', 'next')}</nav>`}
    <footer><a href="${REPO}/issues">Report a problem</a><a href="${REPO}/blob/main/LICENSE">MIT licence</a></footer>
  </main>
  <aside class="toc">${toc.length > 1 ? `<p>On this page</p><ul>${toc.map((h) => `<li><a href="#${h.id}">${h.html}</a></li>`).join('')}</ul>` : ''}</aside>
</div>
</body>
</html>
`;
}

rmSync(out, { recursive: true, force: true });
const write = (path, text) => { mkdirSync(dirname(join(out, path)), { recursive: true }); writeFileSync(join(out, path), text); };
for (const p of pages) write(p.slug === 'index' ? 'index.html' : `${p.slug}/index.html`, layout(p));
write('404.html', layout({ slug: '404', title: 'That drawer is empty', description: 'There is no page at this address.', html: '<p><a href="/">Go to the start of the documentation</a></p>', headings: [] }));
write('search.json', JSON.stringify(pages.flatMap((p) => p.sections.map((s) => [url(p.slug) + (s.id && `#${s.id}`), p.title, s.id ? s.title : '', s.id ? s.text : `${p.description} ${s.text}`]))));
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map((p) => `<url><loc>${SITE}${url(p.slug)}</loc></url>`).join('')}</urlset>\n`);
write('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
for (const f of ['style.css', 'docs.js']) cpSync(join(here, f), join(out, f));
cpSync(join(here, 'public'), out, { recursive: true });
cpSync(join(here, 'images'), join(out, 'images'), { recursive: true });
const font = createRequire(import.meta.url).resolve('@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2');
mkdirSync(join(out, 'fonts'), { recursive: true });
cpSync(font, join(out, 'fonts/archivo.woff2'));
rmSync(join(out, '_headers'), { force: true });

/* The files travel inside the Worker's script, so one `wrangler deploy` publishes everything from anywhere */
const files = Object.fromEntries(readdirSync(out, { recursive: true }).filter((f) => statSync(join(out, f)).isFile()).sort()
  .map((f) => [`/${f.replaceAll('\\', '/')}`, readFileSync(join(out, f)).toString('base64')]));
write('../dist-worker/files.js', `export default ${JSON.stringify(files)};\n`);
console.log(`Built ${pages.length} pages`);
