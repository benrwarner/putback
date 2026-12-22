# Connect your agent

putback has an MCP server built in at `/mcp`, on the same port as the web page. Any agent that speaks MCP can then find parts, take them, put them back and tell you which project has them. Every change shows on the wall with the agent's name.

Agent access is on by default. You can switch it off in settings.

## Set a token first

Without a token, anyone who can reach putback can use it. If it is reachable from outside your home, set one: make a long random value and give it to putback as `PUTBACK_TOKEN`, or enter it in setup.

```
openssl rand -hex 32
```

## Which address

| Where the agent runs | Address |
|---|---|
| Same network | `http://<server>:8480/mcp` |
| Over Tailscale | `http://<machine name or 100.x address>:8480/mcp` |
| Through a Cloudflare tunnel | `https://<your hostname>/mcp` |

With a tunnel, always set a token. A Cloudflare Access login page in front of `/mcp` stops agents, because they cannot fill it in.

The examples use `http://putback:8480/mcp` and `YOUR_TOKEN`. Leave the header out if you did not set a token.

## Claude Code

```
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

Claude Desktop starts local servers over stdio, so it uses putback's bridge. The computer needs Node 22 or newer and a built copy of putback (`npm install`, then `npm run build`). It does not need to be the machine putback runs on.

Open Settings, Developer, Edit Config, and add:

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

**claude.ai in the browser and on your phone** connects from Anthropic's servers, so putback needs a public HTTPS address such as a Cloudflare tunnel; a Tailscale or home address will not work. Add it under Customize, Connectors. putback has no OAuth sign-in, so the token has to go under Request headers, which is in beta and not available on every account. If you do not see that section, use Claude Code or Claude Desktop. Do not remove the token to make it work: that opens your inventory to the internet.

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

Cursor can also read the value from the environment with `${env:NAME}`. People have reported that names ending in `_TOKEN` or `_KEY` are not filled in, so pick a name such as `PUTBACK_AUTH`.

## Anything else

- **HTTP:** streamable HTTP at `/mcp` with the header `Authorization: Bearer YOUR_TOKEN`. MCP versions up to 2025-11-25. No session is kept, so nothing needs reconnecting after a restart.
- **stdio:** run `node /full/path/to/putback/dist/server/cli.js mcp` with `PUTBACK_URL` and `PUTBACK_TOKEN` in the environment.
- **Name on the wall:** taken from what the client calls itself. To choose your own, add the header `X-putback-Actor: Bench tablet`.

## Things to say

- "I'm grabbing two ESP32s for the weather station."
- "Where are my M3 screws?"
- "I put the servo back."
- "One of the relays burnt out."
- "The 50 resistors I ordered arrived."
- "Here is a photo of my packing slip, put these away." (in an app that can read photos)
- "There are only 12 left in the LED drawer."
- "What is in the robot arm?"
- "Add C25804, 100 of them, shelf 2 bucket 14."
- "What should I order?"
- "Help me plan a plant waterer, and hold the parts we pick."
- "I'm starting on the plant waterer."

If a name fits several parts, nothing changes and the agent gets the list so it can ask you.

## Tools

| Tool | What it does |
|---|---|
| `find_parts` | Search and filter; shows place, available and in use |
| `get_part` | Everything about one part |
| `use_part` | Take units out, into a project or onto the bench |
| `return_part` | Put units back in the drawer |
| `restock_part` | New units of a part you already have |
| `consume_part` | Units that are gone for good |
| `count_part` | Correct what is in the drawer after counting |
| `move_part` | The drawer has a new shelf or bucket |
| `add_part` | A part that is new to the inventory |
| `receive_shipment` | Several things that arrived together. Shows what would change first, then does it |
| `update_part` | Edit name, values, notes, low-stock level |
| `lookup_component` | Find a component in supplier catalogs (Part lookup must be on) |
| `add_component` | Add one from a catalog with its facts filled in (Part lookup must be on) |
| `list_projects`, `get_project` | Projects and what is in them |
| `create_project`, `update_project` | Make, rename or finish a project |
| `inventory_summary` | Totals, and what is low or out |
| `recent_activity` | What moved and who did it |
| `reserve_parts` | Hold parts for a project while you plan it. They stay in the drawer |
| `release_parts` | Give reserved parts back to the free stock |
| `start_build` | Take everything reserved for a project out of the drawers |

There is no tool for deleting. That stays in the web page.

## If it does not connect

- **The token was not accepted:** the value must match putback's, with `Bearer ` in front of it in a header. For the bridge, give the token alone.
- **Could not reach putback:** open `http://putback:8480/healthz` on the same computer. If that fails too, it is the network or the address.
- **No MCP endpoint:** the address should end in `/mcp`, and Agent access must be on.
- **The bridge seems silent:** its messages go to stderr. Claude Desktop keeps them in `mcp-server-putback.log`, in `~/Library/Logs/Claude` on a Mac and `%APPDATA%\Claude\logs` on Windows.
