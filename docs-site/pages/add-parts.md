---
title: Add parts
description: Add one part, look it up by number, receive a whole delivery or import a list.
---
Press **Add part**.

![The Add a part dialog, with one box for a number or name.](/images/add.jpg)

## By hand

Choose **Fill in by hand**. A name and how many you have are enough. The rest is optional:

| Field | What it does |
|---|---|
| Kind | Picks the icon and lets you filter |
| Shelf, bucket | Where the drawer is |
| Warn at | Marks the part as running low at this number or fewer |
| Photo | Shown on the drawer. You can drop or paste one |
| Part number, maker, package, key values, notes, datasheet link | Searchable details |

To change any of this later, open the part and press **Edit part**.

## Look up a part by its number

Type or scan a number and press **Look up**. putback fills in the name, values and datasheet, and you choose the quantity and place.

| Catalog | Needs | Example |
|---|---|---|
| LCSC / JLCPCB | nothing | `C25804` |
| DigiKey | a free API client id and secret | `296-6501-1-ND` |
| Mouser | a free API key | `595-NE555DR` |
| Your own library folder | nothing | whatever you put in it |

Turn catalogs on and enter keys under **Setup, Part lookup**.

> Live lookups on these suppliers are tested against stand-ins and have not all been confirmed against the real services. If one fails for you, please [report it](https://github.com/benrwarner/putback/issues).

### Your own library

Drop `.csv`, `.json` or `.jsonl` files into the `library` folder inside the data folder. The columns are `id`, `part_number`, `name`, `category`, `manufacturer`, `package`, `description`, `datasheet_url`, `image_url`, `url`, `lcsc_id`, `price`, `currency` and `specs` (written as `Voltage=50 V; Tolerance=1%`). Any other column becomes an extra field. Setup can also download the JLCPCB list of common parts, so lookups work without internet.

## A whole delivery

Choose **Add part**, then **Receive a whole shipment**.

1. **Photograph a bag label** with your phone, **open an order file** (CSV), or type part numbers one at a time.
2. Check the list. Parts you already have get more stock. New ones ask for a shelf and bucket.
3. Press **Add**. **Undo** reverses the whole delivery, keeping any part whose stock has changed since.

Your agent can do this from a packing slip too. See [Things to say](/talking/).

## Import a list you already have

Under **Setup, Import and backup**, pick a source. You see every row before anything is saved, and you choose what happens to parts you already have: add to their stock, skip them or keep them separate.

- **CSV.** The first row holds the column names, and `Name` and `Quantity` are enough. putback's own export, Homebox exports, KiCad parts lists and LCSC, Mouser and DigiKey orders are recognised.
- **Homebox** and **InvenTree**, directly from your server. Photos are not copied. [Details](/connected-apps/#bringing-in-parts).

## 3D models

With the 3D models feature on, open a part and choose **3D**, then **Get 3D model**. A part with an LCSC number gets the model of that exact part from EasyEDA. Otherwise putback looks for KiCad's model of the package. If neither has one, it draws a typical shape and says so. **Use my own file** takes STEP, STL, OBJ, GLB, 3MF or WRL.
