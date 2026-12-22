# The putback website

One static page built with React, Motion, three.js and Lenis (smooth scrolling).

The bench at the top is modelled in code: `src/bench3d.ts` is the scene and `src/esp32.ts` the board. `public/bench.webp` and `public/bench-tall.webp` are pictures of it, shown while the 3D code loads and where WebGL is missing, so take them again after changing the scene.

`demo/` is the app's real interface running in the browser on sample parts, with nothing saved. `demo/server.ts` stands in for the server, and `demo/agent.ts` holds the four scripted sentences.

`npm install && npm run dev` to work on it.

It runs as a Cloudflare Worker called `putback`, built from this folder on every push:

| Setting | Value |
|---|---|
| Root directory | `site` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Address | https://putback.space. Set the build variable `SITE_URL` to use another |
