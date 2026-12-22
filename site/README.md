# The putback website

One static page built with React and Motion. The drawers use the app's own icons and the cost switches use its measured figures, so both follow the app.

`demo/` is the app's real interface running in the browser on sample parts, with nothing saved. `demo/server.ts` stands in for the server, and `demo/agent.ts` holds the four scripted sentences.

`npm install && npm run dev` to work on it.

It runs as a Cloudflare Worker called `putback`, built from this folder on every push:

| Setting | Value |
|---|---|
| Root directory | `site` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Address | https://putback.ben-warner.dev. Set the build variable `SITE_URL` to use another |
