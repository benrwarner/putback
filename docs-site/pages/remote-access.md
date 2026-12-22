---
title: Token and remote access
description: Lock putback with a token and reach it from away from home safely.
---
## Set an access token

Without a token, anyone who can reach putback can change your inventory. A token is one long password shared by you and your agents.

Set it under **Setup, General**, or give it to the server:

```sh
openssl rand -hex 32
```

```sh
docker run -d --name putback -p 8480:8480 -v putback:/data -e PUTBACK_TOKEN=paste-it-here ghcr.io/benrwarner/putback
```

To keep the plain token out of your files, run `putback hash-token` (`docker exec putback node dist/server/cli.js hash-token`) and use the hash as `PUTBACK_TOKEN`. You still sign in with the plain token.

Browsers stay signed in for a year. Changing the token signs everyone out. After many wrong tries from one address, putback slows further guesses down.

## Reach it from away from home

| Way | How | Good for |
|---|---|---|
| Tailscale or another VPN | Install it on the server and your devices, then use the machine's name | Private, nothing exposed to the internet |
| Cloudflare tunnel | Point a hostname at port 8480 | claude.ai and phone apps that need a public address |
| Reverse proxy | Put HTTPS in front of port 8480 | An existing homelab setup |

For a public address:

1. Set `PUTBACK_TOKEN`.
2. Set `PUTBACK_PUBLIC_URL` to the full address, for example `https://parts.example.com`. Without a token, putback refuses public names it has not been told about.

A login page in front of `/mcp`, such as Cloudflare Access, stops agents because they cannot fill it in.
