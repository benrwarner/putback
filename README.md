<div align="center">

# putback

**Every part you own on one screen, and an MCP server so your AI agent can take a part, put it back and tell you where it is.**

[**Try the demo**](https://putback.space/demo/) in your browser, with sample parts and nothing to install. [Website](https://putback.space) · [Documentation](https://docs.putback.space)

[![Tests](https://github.com/benrwarner/putback/actions/workflows/image.yml/badge.svg)](https://github.com/benrwarner/putback/actions/workflows/image.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-1D6FA5)](LICENSE)
![Self-hosted](https://img.shields.io/badge/self--hosted-one%20container-10262F)

![An agent takes two ESP32 boards, puts two servos back, then takes three timers. Each drawer slides forward as it happens.](docs/images/demo.gif)

*Claude Code working through the MCP server. Each drawer slides forward as its stock changes. Sample parts.*

</div>

You have an ESP32 somewhere. Maybe it is in the drawer, maybe it is in the weather station you never finished. putback keeps count of both, and you can update it by telling your agent "I'm grabbing two ESP32s for the weather station".

- **A wall, not a table.** Drawers sit by shelf and bucket and show how full they are. The main screens never scroll, so it works on a wall tablet or a TV. Station mode fills the screen and turns it into a board with a clock.
- **A map of your shop.** Photograph a rack and tap each shelf, or start from a plain drawing made from your shelf names. Open a part and its shelf lights up, and your agent says where it is in words.
- **Made for agents.** 22 MCP tools that take plain names. When a name is ambiguous, the agent gets the options back instead of a guess.
- **Holds parts for a plan.** While your agent works out a build with you, it reserves the parts so they are not promised twice. They stay in the drawer until you start building.
- **Knows which project has what.** Parts in a project still count as yours. When a build is done, tell your agent and it puts each part back in its own drawer.
- **Look up a part by its number.** LCSC needs no key. DigiKey and Mouser use your free keys. A folder of your own CSV files works offline.
- **3D models** from EasyEDA and KiCad, or your own STEP and STL files.
- **Fits your homelab.** SQLite, Postgres, MySQL or a plain JSON file. Home Assistant, n8n, ntfy, Prometheus. Docker, k3s, CasaOS.
- **You see what each feature costs.** Every switch has its measured memory beside it, from about 88 MB for the basics to 110 MB for everything.

![The projects view. Each project shows its parts and how many of each it is holding.](docs/images/projects.png)

*The projects view: what each build is holding right now.*

## Status

putback is new: this is version 0.1, and few people have run it. Keep a backup (Settings, Import and backup); it includes your photos and 3D files.

**How it was made.** [Ben Warner](https://github.com/benrwarner) set the idea and the requirements. The code, tests and docs were written by AI agents (Claude), and a separate agent tried to break the result before release. It has 553 automated tests, including thousands of concurrent stock changes and killing the server mid-write.

**Not yet confirmed against the real thing:** live lookups on LCSC, EasyEDA, DigiKey and Mouser, and real ntfy, Gotify, Discord, n8n, Homebox, InvenTree, Nextcloud and S3 servers. These follow each service's documentation and pass tests against stand-ins. If you try one, please [open an issue](https://github.com/benrwarner/putback/issues) either way.

**Something else may suit you better.** [InvenTree](https://github.com/inventree/InvenTree) handles bills of materials, suppliers and purchase orders. [Part-DB](https://github.com/Part-DB/Part-DB-server) has user accounts and a KiCad integration. putback is for one person or one workshop that wants to glance at a wall or ask an agent.

## Run it

```
docker run -d --name putback -p 8480:8480 -v putback:/data ghcr.io/benrwarner/putback
```

Then open `http://<this machine>:8480`. The image is for amd64 and arm64, so a Raspberry Pi 4 or an Apple silicon Mac should work.

To build it yourself, with Docker:

```
git clone https://github.com/benrwarner/putback && cd putback
docker compose up -d --build
```

Or with Node 22:

```
npm ci && npm run build && npm start
```

The first screen asks how much putback should do. Two clicks and you are on the wall. Everything is kept in the data folder: the `putback` volume above, or `./data` with Compose or Node. Back it up.

| You run | Use |
|---|---|
| One machine with Docker | `compose.yaml` |
| Postgres and MinIO alongside it | `deploy/compose.postgres-minio.yaml` |
| k3s with Argo CD | `deploy/k8s` |
| CasaOS | `deploy/casaos/docker-compose.yml` |

The k3s and CasaOS files use the image that this repository builds for amd64 and arm64, `ghcr.io/benrwarner/putback`.

## Connect your agent

```
claude mcp add --transport http --scope user putback http://<server>:8480/mcp
```

Then say things like "I'm taking two ESP32s for the weather station", "where are the M3 screws?" or "I put the servo back". Other agents, tokens and tunnels: [docs/AGENTS.md](docs/AGENTS.md).

## What each feature costs

Every feature has a switch in Settings with its cost beside it. A feature that is off is never loaded. The figures come from `scripts/measure-costs.ts`, on Node 22 and x64 Linux; run it on your own server for its numbers.

| Setup | Server memory | What you get |
|---|---|---|
| Light | about 88 MB | Inventory, projects, your agent |
| Balanced | about 110 MB | Photos, live updates, part lookup, connected apps |
| Full | about 110 MB | 3D models, offline library, metrics |

Node and SQLite alone take 72 MB. The biggest additions are the agent (16 MB, once one connects) and Home Assistant (15 MB, once connected). 3D costs the server almost nothing because the phone or laptop you view on does the drawing. Idle CPU is close to zero.

## Where your data lives

Change it in Settings, which tests the new place, copies everything, checks the copy and only then switches.

| Inventory | Photos and 3D files |
|---|---|
| SQLite (default) | A folder (default) |
| One JSON file, for Git or Syncthing | S3: MinIO, Garage, Cloudflare R2, Backblaze B2, AWS |
| Postgres, Supabase, Neon | WebDAV: Nextcloud |
| MySQL, MariaDB | |
| libSQL, Turso | |

**Connected apps:** Home Assistant (MQTT), n8n or Node-RED (webhook), ntfy, Gotify, Discord, Prometheus and Grafana, Homepage. **Import from:** CSV, Homebox, InvenTree. Details, and how to write your own adapter in one file: [docs/CONNECTIONS.md](docs/CONNECTIONS.md).

## Look up a part by its number

Choose Add part and type or scan the number.

| Catalog | Needs | Example |
|---|---|---|
| LCSC / JLCPCB | nothing | `C25804` |
| DigiKey | a free API client id and secret | `296-6501-1-ND` |
| Mouser | a free API key | `595-NE555DR` |
| Your own library folder | nothing | whatever you put in it |

Labels on LCSC, DigiKey and Mouser bags can be scanned with a USB scanner; the quantity is filled in too.

**A whole delivery.** Choose Add part, then Receive a whole shipment. Photograph the bag labels with a phone, open the supplier's order file, or type the numbers. Parts you have get more stock, the rest become new drawers, and one button undoes it. Your agent can do the same from a packing slip.

**Library folder.** Drop `.csv`, `.json` or `.jsonl` files into `data/library`. Columns: `id`, `part_number`, `name`, `category`, `manufacturer`, `package`, `description`, `datasheet_url`, `image_url`, `url`, `lcsc_id`, `price`, `currency`, `specs` (`Voltage=50 V; Tolerance=1%`). Any other column becomes an extra field. Settings can also download the JLCPCB list of common parts.

**3D models.** A part with an LCSC number gets the model of that exact part from EasyEDA. Otherwise putback looks for KiCad's model of the package, such as SOIC-8. If neither has one, it draws a typical shape and says so. You can also upload STEP, STL, OBJ, GLB, 3MF or WRL.

Check the online catalogs from your own network: `npx tsx test/catalog/live.ts C25804 --library`

## Roadmap

- **Better storage filters.** Change how filtering by shelf and bucket works.
- **A cart.** Shop your own inventory for a project: browse, add parts to the cart, then take everything out in one go.
- **Optional cloud storage and cloud MCP access.** Keep your parts with us instead of on your own disk, or give your agent an address that works from anywhere. The whole setup stays open source and self-hostable.
- **Integrate Restocking and Scanning**
- **Optimize Runtime Resource Management**

Ideas and votes are welcome in [issues](https://github.com/benrwarner/putback/issues).

## Before you expose it

- Set `PUTBACK_TOKEN` (`openssl rand -hex 32`). Without it, anyone who can reach the address can change your inventory.
- Set `PUTBACK_PUBLIC_URL` to the public address. Without a token, putback refuses public names it has not been told about.
- Any setting can come from the environment as `PUTBACK_*`, or from a file as `PUTBACK_*_FILE`. See [docs/REFERENCE.md](docs/REFERENCE.md).

## Work on it

`npm run dev:server` and `npm run dev:web`. `npm test` runs everything; the browser tests need Chrome. How it fits together: [docs/REFERENCE.md](docs/REFERENCE.md).

## Licence

[MIT](LICENSE). Bundled code, fonts and 3D models have their own: [THIRD-PARTY.md](THIRD-PARTY.md).
