---
title: HTTP API
description: The REST API behind the web page, for your own scripts.
---
Everything the web page does goes through a JSON API under `/api/v1`. If you use an AI agent, use [MCP](/connect-agent/) instead.

## Basics

- Authentication: `Authorization: Bearer YOUR_TOKEN`, when a token is set.
- Name your script in the history with the header `X-putback-Actor`.
- Errors look like `{"error":{"code":"…","message":"…"}}`, with status 400, 401, 403, 404, 409 or 503.
- `GET /healthz` is always open.

```sh
curl -H "Authorization: Bearer $PUTBACK_TOKEN" "http://putback:8480/api/v1/parts?q=esp32"
```

```sh
curl -X POST -H "Authorization: Bearer $PUTBACK_TOKEN" -H "content-type: application/json" \
  -d '{"quantity": 2}' http://putback:8480/api/v1/parts/PART_ID/use
```

## Parts and stock

| Request | What it does |
|---|---|
| `GET /summary`, `GET /facets` | Totals, and the values you can filter by |
| `GET /parts?q&category&shelf&bucket&projectId&status&sort` | List parts |
| `POST /parts`, `GET /parts/:id`, `PATCH /parts/:id`, `DELETE /parts/:id` | Add, read, edit, delete |
| `POST /parts/:id/use`, `return`, `restock`, `consume` | Body `{quantity, projectId?, note?}` |
| `POST /parts/:id/count` | Body `{inDrawer, note?}` |
| `POST /parts/:id/reserve` | Body `{projectId, quantity}`. The quantity is the new total held, and 0 releases |
| `PUT`, `DELETE /parts/:id/image` | The photo, as the raw body or a multipart `file` |
| `PUT /parts/:id/model?format=stl`, `DELETE`, `POST …/model/find` | The 3D model |

## Projects and history

| Request | What it does |
|---|---|
| `GET /projects`, `POST /projects`, `GET`, `PATCH /projects/:id` | Projects |
| `DELETE /projects/:id?returnParts=true` | Delete and put the parts back |
| `POST /projects/:id/start` | Take everything reserved out of the drawers |
| `GET /movements?partId&projectId&limit` | History |
| `GET /events` | Server-sent events named `change` |

## The shop map

| Request | What it does |
|---|---|
| `GET /map` | The units, and the boxes on each |
| `POST /map/units`, `PATCH`, `DELETE /map/units/:id` | Body `{name, aspect?, spots?}`. A spot is `{shelf, bucket, x, y, w, h}`, with sizes as fractions of the picture |
| `PUT /map/units/:id/image` | A photo of the unit, when photos are on |

## Lookup, delivery, import and backup

| Request | What it does |
|---|---|
| `GET /lookup?id=C25804`, `GET /lookup/search?q=` | Ask the catalogs |
| `POST /lookup/add` | Add a looked up part |
| `POST /shipments`, `POST /shipments/undo` | Receive a delivery, or reverse it |
| `POST /import/preview`, `POST /import` | Import rows |
| `GET /export.json`, `/export.csv`, `/export.zip` | Download |
| `POST /restore` | Replace everything with a backup |

With the metrics feature on, `GET /metrics` serves Prometheus metrics (bearer token or `?token=`).
