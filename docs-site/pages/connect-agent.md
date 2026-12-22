---
title: Connect your agent
description: Add putback's MCP server to Claude Code, Claude Desktop, Cursor or any MCP client.
---
putback has an [MCP](https://modelcontextprotocol.io) server built in. MCP is how AI agents use other programs. Once connected, you can say "I'm grabbing two ESP32s for the weather station" and the counts update.

## The address

It is your putback address with `/mcp` on the end. **Setup, General** shows it with a Copy button.

| Where the agent runs | Address |
|---|---|
| Same computer | `http://localhost:8480/mcp` |
| Same network | `http://<server>:8480/mcp` |
| Over Tailscale | `http://<machine name or 100.x address>:8480/mcp` |
| Through a Cloudflare tunnel | `https://<your hostname>/mcp` |

In the examples below, replace `putback` with your server and `YOUR_TOKEN` with your access token. If you did not set a token, leave the header out.

## Claude Code

Run this once in a terminal:

```sh
claude mcp add --transport http --scope user putback http://putback:8480/mcp --header "Authorization: Bearer YOUR_TOKEN"
```

`--scope user` makes it available in every folder. To share it through a repository instead, put this in `.mcp.json` and keep the token in an environment variable:

```json
{
  "mcpServers": {
    "putback": {
      "type": "http",
      "url": "http://putback:8480/mcp",
      "headers": { "Authorization": "Bearer ${PUTBACK_TOKEN}" }
    }
  }
}
```

## Claude Desktop

Claude Desktop uses a small bridge that comes with putback. The computer needs Node 22 or newer and a built copy of putback, even if putback itself runs somewhere else:

```sh
git clone https://github.com/benrwarner/putback && cd putback
npm ci && npm run build
```

Then open **Settings, Developer, Edit Config** and add this, with the full path to your copy:

```json
{
  "mcpServers": {
    "putback": {
      "command": "node",
      "args": ["/full/path/to/putback/dist/server/cli.js", "mcp"],
      "env": {
        "PUTBACK_URL": "http://putback:8480/mcp",
        "PUTBACK_TOKEN": "YOUR_TOKEN"
      }
    }
  }
}
```

Quit Claude Desktop completely and open it again.

## claude.ai and the phone app

These connect from Anthropic's servers, so putback needs a public HTTPS address such as a Cloudflare tunnel. A home or Tailscale address will not work. Add it under **Customize, Connectors**.

A self-hosted putback has no sign-in page for connectors, so the token has to go under **Request headers**, which is in beta and not on every account. If you do not see it, use Claude Code or Claude Desktop. **Do not remove the token to make it work:** that opens your inventory to the internet.

## Cursor

In `~/.cursor/mcp.json`, or `.cursor/mcp.json` inside a project:

```json
{
  "mcpServers": {
    "putback": {
      "url": "http://putback:8480/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

Cursor can read the value from the environment with `${env:NAME}`. People have reported that names ending in `_TOKEN` or `_KEY` are not filled in, so pick a name such as `PUTBACK_AUTH`.

## Any other MCP client

| Setting | Value |
|---|---|
| Transport | Streamable HTTP at `/mcp`, or stdio with `node dist/server/cli.js mcp` |
| Authentication | Header `Authorization: Bearer YOUR_TOKEN` |
| Protocol versions | Up to 2025-11-25 |
| Sessions | None kept, so nothing needs reconnecting after a restart |
| Name on the wall | Taken from the client. Override with the header `X-putback-Actor: Bench tablet` |

For stdio, set `PUTBACK_URL` and `PUTBACK_TOKEN` in the environment.

## Check it works

Ask your agent "What am I running low on?". If it does not answer from your inventory, see [Troubleshooting](/troubleshooting/#the-agent-does-not-connect).
