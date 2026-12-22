---
title: Troubleshooting
description: What to check when putback or your agent does not answer.
---
## The page does not open

- Open `http://<server>:8480/healthz` from the same device. If it fails, it is the network, the address or the server.
- In Docker, run `docker ps` and `docker logs putback`.
- If port 8480 is taken, map another one, for example `-p 8481:8480`.

"Can't reach putback" in an open page means the server stopped answering. The page keeps trying and comes back by itself.

## I lost the token

Restart the server with a new `PUTBACK_TOKEN` in its environment. It wins over the saved one.

## A public address is refused

Set `PUTBACK_PUBLIC_URL` to the exact address you use, and set a token.

## The agent does not connect

| What you see | What to check |
|---|---|
| Token not accepted | It must match putback's, with `Bearer ` in front in a header. For the bridge, give the token alone |
| Could not reach putback | Open `/healthz` from the computer the agent runs on |
| No MCP endpoint | The address must end in `/mcp`, and **Agent access** must be on |
| The bridge seems silent | Its messages are in `mcp-server-putback.log`, in `~/Library/Logs/Claude` on a Mac and `%APPDATA%\Claude\logs` on Windows |
| It cannot find lookup tools | Turn **Part lookup** on, then reconnect the agent |

## The counts are wrong

Open the part, press **Count** and enter what is really in the drawer. The history shows each change and who made it.

## putback says config.json is not readable

It will not start with a damaged settings file, so that your parts never appear to vanish. Fix the file, or move it away and set up again. The inventory is stored separately.

## Still stuck

[Open an issue](https://github.com/benrwarner/putback/issues) with what you did, what you saw and the server log.
