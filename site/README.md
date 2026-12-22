# The putback website

One static page built with React, Motion and three.js. The drawers use the app's own icons, so they follow the app.

The board at the top is modelled in code in `src/board3d.ts`. `public/board.webp` is a picture of it, shown while the 3D code loads and where WebGL is missing, so take it again after changing the model.

`demo/` is the app's real interface running in the browser on sample parts, with nothing saved. `demo/server.ts` stands in for the server, and `demo/agent.ts` holds the four scripted sentences.

`npm install && npm run dev` to work on it.

It runs as a Cloudflare Worker called `putback`, built from this folder on every push:

| Setting | Value |
|---|---|
| Root directory | `site` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Address | https://putback.ben-warner.dev. Set the build variable `SITE_URL` to use another |
