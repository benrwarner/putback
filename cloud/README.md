# putback cloud

The hosted version of putback's storage and agent access. Self-hosting does not need any of this.

- One Worker checks the access token and hands the request to that customer's own Durable Object.
- Each object runs the same inventory rules, REST API and MCP tools as a self-hosted putback, on its own SQLite database.
- Photos and 3D files are in R2, under the account's own prefix, up to `FILE_LIMIT_MB`.
- A copy of each inventory that changed is written to R2 once a day, and the last month is kept.
- Accounts, tokens and subscriptions come from the D1 database made by [`billing/`](../billing). When a plan ends the inventory becomes read-only, and export keeps working.

## EasyEDA is off here

EasyEDA's component service is meant for personal use, so the hosted copy doesn't ask it for anything and doesn't fetch
pictures from EasyEDA or LCSC addresses. Lookups still come from jlcsearch, and 3D models are KiCad's package models
(CC-BY-SA 4.0 with the KiCad library exception, shown with a source link on each part). There is no automatic photo:
people upload their own. To switch EasyEDA back on, set `EASYEDA` to `"on"` in `wrangler.jsonc` and deploy.
A self-hosted putback keeps using EasyEDA.

## In a browser

The same web app a self-hosted putback serves, with a Home page on top. Sign in with the emailed link; `/signin`,
`/plans`, `/checkout` and `/portal` are billing's pages, served here over a service binding so that one cookie covers
everything. The cookie can read and change the inventory only from this address, and only it (never a token) can make or
revoke tokens. [`docs/DASHBOARD.md`](../docs/DASHBOARD.md) lists what the signed-in pages are for.

## What it answers

| Address | What it is |
| --- | --- |
| `POST /mcp` | The MCP tools, for an agent |
| `/api/v1/…` | Parts, projects, stock changes, files, lookup, `export.json` and `restore` (up to 16 MB). After a restore, send each photo and model with `PUT /api/v1/files/<name>` |
| `GET /api/v1/live` | A WebSocket that says when something changed. Send `ping` to keep it open |

Every request from a program needs `Authorization: Bearer <token>` with a token from the account page.

A self-hosted putback connects under Setup, Storage, with the address and a token.

In claude.ai, add a custom connector with `https://<worker address>/mcp`. You are sent to the account page to sign in and allow it.

To connect Claude Code:

```sh
claude mcp add --transport http putback https://<worker address>/mcp --header "Authorization: Bearer <token>"
```

## Not here yet

- Import and sample data for a putback connected to the cloud.
- An uptime check and alerts.

## Work on it

The Worker builds from `../src`, so install there first.

```sh
npm ci && cd cloud && npm ci
npm run typecheck && npm test
```

## Deploy

`wrangler deploy --env test` makes a separate copy with its own bucket and inventories. It reads accounts from the sandbox billing database, so make a token on that account page to use it. Create the bucket once:

```sh
npx wrangler r2 bucket create putback-cloud-test
npx wrangler deploy --env test
```

Deploying builds the web app first (`npm ci` at the root once). The billing Worker named in `services` must exist.

The real one (`wrangler deploy`) uses a bucket called `putback-cloud`. Before going live, give the test copy a database of its own.

## Deleting an account

billing/ calls the `Purge` entrypoint (`src/purge.ts`) over a service binding. It closes that account's walls, empties its Durable Object and deletes `accounts/<id>/` in R2, nightly copies included. Deploy this Worker before billing/.
