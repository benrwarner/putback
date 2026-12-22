// Serves the built documentation from the files bundled beside it.
import files from './dist-worker/files.js';

const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', jpg: 'image/jpeg', woff2: 'font/woff2', xml: 'application/xml', txt: 'text/plain; charset=utf-8' };

function send(path, status, request) {
  const bytes = Uint8Array.from(atob(files[path]), (c) => c.charCodeAt(0));
  return new Response(request.method === 'HEAD' ? null : bytes, {
    status,
    headers: {
      'content-type': TYPES[path.split('.').pop()] ?? 'application/octet-stream',
      'cache-control': path.startsWith('/fonts/') ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'SAMEORIGIN',
    },
  });
}

export default {
  fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } });
    const url = new URL(request.url), path = url.pathname;
    if (path.endsWith('/') && Object.hasOwn(files, `${path}index.html`)) return send(`${path}index.html`, 200, request);
    if (Object.hasOwn(files, path)) return send(path, 200, request);
    if (Object.hasOwn(files, `${path}/index.html`)) return Response.redirect(`${url.origin}${path}/${url.search}`, 301);
    return send('/404.html', 404, request);
  },
};
