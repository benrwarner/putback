// The pages read fine without this. It adds search, copy buttons and the phone menu.
(() => {
  const menu = document.querySelector('.menu'), side = document.getElementById('side');
  menu.hidden = false;
  document.documentElement.classList.add('js');
  const open = (on) => { menu.setAttribute('aria-expanded', on); side.classList.toggle('is-open', on); document.body.classList.toggle('menu-open', on); };
  menu.addEventListener('click', () => open(menu.getAttribute('aria-expanded') !== 'true'));
  side.addEventListener('click', (e) => { if (e.target.closest('a')) open(false); });

  if (navigator.clipboard) for (const box of document.querySelectorAll('.code')) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = 'Copy';
    b.addEventListener('click', async () => { await navigator.clipboard.writeText(box.querySelector('code').textContent); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); });
    box.append(b);
  }

  const wrap = document.querySelector('.search'), q = document.getElementById('q'), hits = document.getElementById('hits');
  wrap.hidden = false;
  let index, at = 0;
  const load = () => (index ??= fetch('/search.json').then((r) => r.json()).catch(() => { index = undefined; return []; }));
  const el = (tag, text) => { const n = document.createElement(tag); n.textContent = text; return n; };
  const show = (on) => { hits.hidden = !on; q.setAttribute('aria-expanded', on); };
  const mark = (i) => { const all = hits.querySelectorAll('a'); if (!all.length) return; at = (i + all.length) % all.length; all.forEach((a, n) => a.parentElement.setAttribute('aria-selected', n === at)); all[at].scrollIntoView({ block: 'nearest' }); };
  async function search() {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return show(false);
    const all = await load();
    const found = all.map((row) => {
      const [, page, section, text] = row, head = `${page} ${section}`.toLowerCase(), body = `${head} ${text.toLowerCase()}`;
      if (!words.every((w) => body.includes(w))) return null;
      return [words.reduce((n, w) => n + (section.toLowerCase().includes(w) ? 3 : 0) + (head.includes(w) ? 2 : 0), 0), row];
    }).filter(Boolean).sort((a, b) => b[0] - a[0]).slice(0, 8);
    hits.replaceChildren(...found.map(([, [href, page, section, text]]) => {
      const li = document.createElement('li'), a = document.createElement('a');
      li.setAttribute('role', 'option'); a.href = href;
      const i = Math.max(0, text.toLowerCase().indexOf(words[0]) - 40);
      a.append(el('b', section || page), el('small', section ? page : ''), el('span', `${i ? '…' : ''}${text.slice(i, i + 110)}`));
      li.append(a); return li;
    }));
    if (!found.length) hits.append(el('li', 'Nothing found. Try one word.'));
    show(true); mark(0);
  }
  q.addEventListener('input', search);
  q.addEventListener('focus', () => { void load(); if (q.value) void search(); });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark(at + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (e.key === 'Enter') { const a = hits.querySelectorAll('a')[at]; if (a && !hits.hidden) { show(false); q.blur(); location.href = a.href; } }
    else if (e.key === 'Escape') { show(false); q.blur(); }
  });
  hits.addEventListener('click', () => show(false));
  document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) show(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && document.activeElement !== q) { e.preventDefault(); q.focus(); }
    if (e.key === 'Escape') open(false);
  });
})();
