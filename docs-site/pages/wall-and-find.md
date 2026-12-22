---
title: See and find parts
description: Read the wall, search by name, number or place, and see the shelf on a map of your shop.
---
## The wall

![The wall of drawers.](/images/wall.jpg)

Each drawer shows the part, its bucket number and how many are **available**. The fill level shows available against owned, so a half empty drawer means half are out.

- A yellow label means **running low**.
- A red zero marked **out** means none are free.
- When stock changes, by you or by an agent, that drawer slides forward and shows who did it.

The numbers across the top are totals. Press one to see those parts.

The wall never scrolls. When there are more drawers than fit, use the arrows at the bottom, swipe, or use Page Up and Page Down. The arrow keys move between drawers.

## Station mode

For a monitor or tablet that stays on the wall. Press the expand button at the top right. putback fills the screen and becomes a board: a clock, the totals, the drawers, and on a wide screen what is running low and what changed lately.

- When an agent or another device changes stock, a banner names the part and where it lives, and the wall turns to its page.
- Left alone for 20 seconds, the buttons and pointer fade out, and the wall goes round its pages.
- Left alone for two minutes, it returns to the wall.
- Press Escape, or the button beside the clock, to leave.

Add `?station` to the address (for example `http://putback.local:8480/?station`) to have a kiosk or bookmark open straight into it. Browsers only fill the screen after a press, so use **Fill the screen** once, or start the browser in kiosk mode.

The screen is kept awake where the browser allows it, which is on `https` or `localhost`. On plain `http` across your network, turn off sleep in the device's own settings.

## Find

![The Find screen with its search box, filters and results.](/images/find.jpg)

Type part of a name, a part number or a value. Every word you type has to match. Press Enter to open the highlighted part.

Narrow the list by stock (available, low, out, in use), kind of part, shelf, bucket or project. On a phone these are behind the filter button. Press a column heading to sort.

**Scanning.** A USB barcode scanner types like a keyboard, so just scan on this screen. With [part lookup](/add-parts/#look-up-a-part-by-its-number) on, scanning the label on an LCSC, DigiKey or Mouser bag opens the matching part, or offers to add it.

## The map

![The map with one shelf lit and the name of the part on it.](/images/map.jpg)

**Map** shows your racks and cabinets as you see them. Press **Start from my shelf names** for a first drawing, or add a unit from a photo of it or a plain shape of rows and buckets.

Press **Edit**, then tap a shelf to add a box, or drag to draw one. Drag a box to move it, and the round handle to resize it. Each box carries a shelf name, and a bucket if you want it that exact. It matches the shelf and bucket written on your parts.

On a part, **Show on map** lights up its box and says where it is in words, such as "Garage rack, second from the top". Your agent says the same when you ask where something is. Press a box to list what is on that shelf.

When a unit is laid out as a table, such as a drawer cabinet, the map letters its columns and numbers its rows, so a box is also called something like B7: second column, seventh row down.

Photos need the photos [feature](/settings/). The map is included in [backups](/backup/).

## Open a part

![A part panel showing stock, place, buttons and the projects using it.](/images/part.jpg)

A part shows what is available, where it lives, which projects have some, its details and its history, with the name of whoever made each change. From here you can [move stock](/stock/).
