# docs.putback.space

The documentation, written in `pages/*.md` and built into static files by `build.mjs`. The Connected apps page is `../docs/CONNECTIONS.md`, and the MCP tools page comes from `tools.json`.

```sh
npm ci && npm run dev     # build and serve locally
npm run deploy            # publish the `putback-docs` Worker
```

After changing an MCP tool, run `npx tsx docs-site/tools.ts` from the repository root and commit `tools.json`. CI fails if it is out of date, or if a link between pages is broken.

The order of the sidebar is `NAV` in `build.mjs`. Screenshots in `images/` are of the app with its sample parts.
