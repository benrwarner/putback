---
title: Settings and features
description: Turn features on and off and see what each one costs.
---
Setup has six tabs.

| Tab | What is there |
|---|---|
| General | Name, theme, text size, access token, agent address |
| Features | What putback does, with the memory each costs |
| Storage | Where the inventory and files live |
| Part lookup | Supplier catalogs, keys and the offline library |
| Connected apps | Home Assistant, webhooks, ntfy and more |
| Import and backup | Import, download a backup, restore |

## Features

![The features list, with a switch and a memory cost for each.](/images/features.jpg)

A feature that is off is never loaded. Pick a preset, or switch features one at a time.

| Preset | Server memory | What you get |
|---|---|---|
| Light | about 88 MB | Inventory, projects, your agent |
| Balanced (default) | about 110 MB | Photos, live updates, part lookup, connected apps |
| Full | about 110 MB | 3D models, offline library, metrics |

| Feature | Extra memory | Notes |
|---|---|---|
| Agent access | 16 MB | Loads the first time an agent connects |
| Connected apps | 15 MB | Loads with the first app. Home Assistant is the biggest |
| Part lookup | 3 MB | Needs internet |
| Photos | 1 MB | Your browser shrinks each photo before sending it |
| 3D models | 1 MB | Drawn by the device you view on, not the server |
| Live updates, offline library, metrics, motion | close to 0 | |

Figures are measured on Node 22 and x64 Linux, on top of about 72 MB for Node and SQLite alone. To measure your own server, run `npx tsx scripts/measure-costs.ts`.

## Appearance

Theme follows your device unless you choose light or dark. Motion can be switched off as a feature, and putback also respects your device's reduced motion setting.
