---
title: Configuration
description: Environment variables, the data folder and your own adapters.
---
Most settings are changed in the web page and saved in `config.json` in the data folder. An environment variable wins over that file, and the setting then shows as fixed in Setup.

## Environment variables

| Variable | Default | What it does |
|---|---|---|
| `PUTBACK_TOKEN` | none | Access token, or a hash from `hash-token` |
| `PUTBACK_PUBLIC_URL` | none | The address people and agents use |
| `PUTBACK_NAME` | `putback` | Name shown at the top |
| `PUTBACK_PORT` | `8480` | Port to listen on |
| `PUTBACK_HOST` | `0.0.0.0` | Address to listen on |
| `PUTBACK_DATA_DIR` | `./data` (`/data` in Docker) | The data folder |
| `PUTBACK_PRESET` | `balanced` | `light`, `balanced` or `full`, for a new setup |
| `PUTBACK_FEATURES` | | Fix single features, for example `+models3d,-photos` |
| `PUTBACK_DATABASE_URL` | | A `postgres:`, `mysql:`, `libsql:` or `file:` address |
| `PUTBACK_STORAGE` | `sqlite` | `sqlite`, `json`, `postgres`, `mysql` or `libsql` |
| `PUTBACK_STORAGE_<OPTION>` | | An option of that storage, such as `PUTBACK_STORAGE_HOST` |
| `PUTBACK_FILES` | `disk` | `disk`, `s3` or `webdav` |
| `PUTBACK_FILES_<OPTION>` | | For example `PUTBACK_FILES_BUCKET` or `PUTBACK_FILES_ACCESS_KEY_ID` |
| `PUTBACK_CATALOG_<ID>_<OPTION>` | | For example `PUTBACK_CATALOG_MOUSER_API_KEY` |

Feature names are `mcp`, `live`, `photos`, `lookup`, `library`, `models3d`, `connections`, `metrics` and `motion`.

Add `_FILE` to any of them to read the value from a file, which suits Docker and Kubernetes secrets:

```sh
PUTBACK_TOKEN_FILE=/run/secrets/putback_token
```

## The data folder

| Path | What it is |
|---|---|
| `config.json` | Settings, including the hashed token |
| `putback.db` | The inventory, when using SQLite |
| `files/` | Photos and 3D files, when kept on disk |
| `library/` | Your own part library files |
| `plugins/` | Your own adapters |
| `backups/` | Copies saved automatically before an inventory is replaced by a move |

## Your own adapters

Any `*.mjs` file in `plugins/` is loaded at start. It can add a storage, a file store, a connected app, a catalog, a 3D model source or an importer. The shapes are in [src/core/adapters.ts](https://github.com/benrwarner/putback/blob/main/src/core/adapters.ts), and there is a full example under [Connected apps](/connected-apps/#write-your-own).

A plugin runs with all of putback's rights. Only use files you trust.
