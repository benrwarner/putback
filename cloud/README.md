# putback cloud

The hosted version of putback's storage and agent access. Self-hosting does not need any of this.

- One Worker checks the access token and hands the request to that customer's own Durable Object.
- Each object runs the same inventory rules, REST API and MCP tools as a self-hosted putback, on its own SQLite database.
- Photos and 3D files are in R2, under the account's own prefix, up to `FILE_LIMIT_MB`.
- A copy of each inventory that changed is written to R2 once a day, and the last month is kept.
- Accounts, tokens and subscriptions come from the D1 database made by [`billing/`](../billing). When a plan ends the inventory becomes read-only, and export keeps working.

## What it answers

| Address | What it is |
| --- | --- |
| `POST /mcp` | The MCP tools, for an agent |
| `/api/v1/…` | Parts, projects, stock changes, files, lookup, `export.json` and `restore` (up to 16 MB). After a restore, send each photo and model with `PUT /api/v1/files/<name>` |
| `GET /api/v1/live` | A WebSocket that says when something changed. Send `ping` to keep it open |

Every request needs `Authorization: Bearer <token>` with a token from the account page.

A self-hosted putback connects under Setup, Storage, with the address and a token.

To connect Claude Code:

```sh
claude mcp add --transport http putback https://<worker address>/mcp --header "Authorization: Bearer <token>"
```

## Not here yet

- Import and sample data for a putback connected to the cloud.
- OAuth sign-in, which claude.ai connectors need.
- An uptime check and alerts.

## Work on it

The Worker builds from `../src`, so install there first.

```sh
npm ci && cd cloud && npm ci
npm run typecheck && npm test
```

## Deploy

`wrangler deploy --env test` makes a separate copy with its own database and bucket. Create them once, put the database id in `wrangler.jsonc`, then apply the account tables:

```sh
npx wrangler d1 create putback-cloud-test
npx wrangler r2 bucket create putback-cloud-test
npx wrangler d1 migrations apply DB --env test --remote
npx wrangler deploy --env test
```

The real one (`wrangler deploy`) uses the billing database and a bucket called `putback-cloud`.
