# The signed-in web app

What someone signed in to putback cloud comes to do, and where each thing is. The pages are the same web app a
self-hosted putback serves, with Home and Account on top.

## Pages

| Page | What it is for |
| --- | --- |
| Home | Parts at a glance, three actions (find, add, receive a delivery), then Lately, To buy, Projects, Agents and devices |
| Wall, Find, Projects | As at home |
| Account: Plan and sign-in | Plan status, billing, sign out here or everywhere, change email, delete account |
| Account: Agents and devices | Connect Claude, make a token, disconnect anything |
| Account: Your data | Download, move home, move here, restore |
| Account: Appearance | Theme, colours, button colour, text size, drawer size, corners |

Station mode (the expand button beside Account) fills the screen with the wall, a clock and recent changes, for a
monitor that stays up. It is the same at home.

Home never scrolls. Each panel shows as many rows as fit and says how many more there are. On a phone the four panels
are one panel with a switch.

## Goals and scenarios

| Someone who | wants to | Path |
| --- | --- | --- |
| just subscribed, owns nothing in putback | get parts in without reading a manual | Home shows three ways: add or receive here, bring from home, connect an agent |
| is at the parts shop | know what to buy | Home, To buy, Copy list |
| is at the parts shop | know whether they already have one | Home, Find a part (or the `/` key) |
| just got a delivery | put it all away at once | Home, Receive a delivery (scan labels, type numbers or give a CSV) |
| let an agent work | see what it did | Home, Lately: who, what and when; press a line for the part |
| planned a build with an agent | take the reserved parts when starting | Home, Projects, Take |
| wants to talk to putback | connect Claude or Claude Code | Home, Agents and devices, then Account |
| lost a laptop | cut it off | Account, Agents and devices, Disconnect; Plan and sign-in, Sign out everywhere |
| stopped paying, or has not started | still see and keep their data | Read-only, with a banner to the plan; add buttons are gone; download works |
| is leaving for self-hosting | take everything | Account, Your data: bring it home from their own server, photos included |
| finds small text hard | read the screen | Account, Appearance, Larger |
| uses a second device | see the same thing, live | Sign in; changes arrive over a WebSocket |

## How signing in works

The cloud Worker serves the app and passes `/signin`, `/signin/verify`, `/plans`, `/checkout`, `/welcome` and
`/portal`,
`/account/email`, `/account/delete` and `/account/confirm` to the billing Worker over a service binding, so the session cookie belongs to one address. A request with
the cookie may change something only if its `Origin` is that address. Tokens work as before, and cannot see or make
tokens. `/mcp` takes a token only.

## Not built

In rough order of how much they would be missed.

1. **Photos and 3D files in the cloud download.** `export.json` leaves them out; bringing the inventory home includes them.
2. **Low-stock email.** Connected apps (ntfy, Discord) are a self-hosted feature, so the cloud only shows To buy.
3. **Undo from Lately**, not only right after making a change.
4. **Sample parts** for trying the cloud before putting anything real in.
5. **Drawer labels.** Researched, not built. The shop map is built: see the Map screen.
6. **A second person on one account.**
