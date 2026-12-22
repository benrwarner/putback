---
title: Backup and storage
description: Back up, restore, and move your inventory to another database or file store.
---
## Back up

Under **Setup, Import and backup**:

| Button | What you get |
|---|---|
| **Download backup** | One zip with every part, project and movement, the photos and 3D files, and a spreadsheet |
| **Without pictures** | The same inventory as JSON |
| **Spreadsheet (CSV)** | A table of parts |

Take one now and then, and always before an update.

## Restore

In the same place, choose a backup file and press **Replace everything**. This replaces what is there now and cannot be undone, so download a backup of the current state first if you might want it.

## Where your data lives

By default everything is in the data folder: a SQLite database and a folder of files.

| Inventory | Photos and 3D files |
|---|---|
| SQLite (default) | A folder (default) |
| One JSON file, for Git or Syncthing | S3: MinIO, Garage, Cloudflare R2, Backblaze B2, AWS |
| Postgres, Supabase, Neon | WebDAV: Nextcloud |
| MySQL, MariaDB | |
| libSQL, Turso | |

## Move your data

Under **Setup, Storage**, pick the new place, fill in its details, press **Test**, then **Move to**. With "Copy over" on, putback copies everything, checks the copy and only then switches. The old copy stays where it was.

A new database has to exist already. putback creates its own tables, all starting with `pb_`.

## From the command line

Run these with `node dist/server/cli.js`.

| Command | What it does |
|---|---|
| `export <file>` | Saves a backup (`.json`) or a table (`.csv`), without photos and 3D files |
| `restore <file> --yes` | Replaces the whole inventory with a JSON backup. Stop the server first |
| `migrate --to <url>` | Copies everything to another database and switches to it. Stop the server first. Add `--overwrite` to replace what is there |
| `hash-token [token]` | Turns a token into a hash you can use as `PUTBACK_TOKEN` |
| `healthcheck` | Exits 0 when the server and its storage work |
| `mcp --url <address>` | The [bridge for desktop agents](/connect-agent/#claude-desktop) |

In Docker, `export` and `healthcheck` run inside the running container:

```sh
docker exec putback node dist/server/cli.js export /data/backup.json
docker cp putback:/data/backup.json .
```

`restore` and `migrate` need the server stopped, so run them in a second container that uses the same volume:

```sh
docker stop putback
docker run --rm -v putback:/data ghcr.io/benrwarner/putback node dist/server/cli.js restore /data/backup.json --yes
docker start putback
```
