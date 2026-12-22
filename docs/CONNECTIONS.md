# Connections

putback can tell other apps when parts move, and it can read an inventory you already have. Add apps under Settings, Connected apps. **Test** sends something you can see, so you know it arrived.

Nothing here can slow down or break the inventory. If an app is down, changes wait in memory and are sent when it is back (the newest 200 for webhooks, 20 messages for ntfy, Gotify and Discord). They do not survive a restart of putback.

## Home Assistant (MQTT)

You need the MQTT integration in Home Assistant 2024.11 or newer and a broker, usually the Mosquitto add-on.

1. In Home Assistant, create a user for putback. The Mosquitto add-on accepts Home Assistant users.
2. In putback, add **Home Assistant (MQTT)** with `mqtt://<home assistant address>:1883` and that user.

A device named after your putback appears with these entities:

| Entity | Shows |
|---|---|
| Parts owned, Parts available, Parts in projects | Units |
| Running low, Out | How many different parts |
| Running low (alert) | On while any part is low or out. The attribute `parts` lists the first 20 |
| Last movement | "Claude took 2 x 10k resistor for Weather station", with details as attributes |

A phone message when something runs low:

```yaml
automation:
  - alias: Parts running low
    triggers:
      - trigger: state
        entity_id: binary_sensor.putback_running_low
        from: "off"
        to: "on"
    actions:
      - action: notify.notify
        data:
          message: "Order more: {{ state_attr('binary_sensor.putback_running_low', 'parts') | map(attribute='name') | join(', ') }}"
```

Topics, for use without Home Assistant (`putback` is the topic from the settings):

| Topic | Content | Retained |
|---|---|---|
| `putback/status` | `online` or `offline` | yes |
| `putback/summary` | All counts as JSON | yes |
| `putback/low` | Parts that are low or out | yes |
| `putback/last_movement` | The last change | yes |
| `putback/events` | Every change, if you switch that on | no |

Two copies of putback on one broker need different topics. After removing the connection, delete the device in Home Assistant; that also clears its message on the broker. For a broker with your own certificate, set `NODE_EXTRA_CA_CERTS=/path/to/ca.pem` for putback.

## Webhook (n8n, Node-RED, scripts)

Each change is one POST:

```json
{
  "id": "0b0f…", "type": "movement", "at": "2026-12-21T19:30:00.000Z",
  "app": { "name": "putback", "url": "http://192.168.1.20:8480" },
  "data": { "movement": { "kind": "used", "quantity": 2, "partName": "10k resistor", "projectName": "Weather station", "actor": "Claude" }, "part": { "available": 46, "status": "ok" } }
}
```

`movement` and `part` are shortened here; you get the whole records. Types: `movement`, `stock.low`, `stock.out`, `part.created`, `part.updated`, `part.deleted`, `project.created`, `project.updated`, `project.deleted`, `reset` (everything was replaced) and `test`.

Headers: `X-putback-Event`, `X-putback-Delivery` (the same id on every retry, so you can skip repeats), `X-putback-Timestamp` (seconds), and with a signing secret `X-putback-Signature: sha256=<hex>`, the HMAC-SHA256 of `<timestamp>.<body>`.

Answer with any 2xx status. putback keeps trying while your app cannot be reached or answers 429, 502, 503 or 504. After other server errors or a 404 it tries 6 times, then moves on. Any other 4xx is not repeated.

### n8n, with the signature checked

1. **Webhook** node: method POST, path `putback`. Use its production address in putback.
2. **Crypto** node: action Hmac, type SHA256, encoding HEX, property name `expected`. Put the same signing secret in the node's credential, under Hmac Secret. Value, as an expression:
   ```
   {{ $json.headers['x-putback-timestamp'] }}.{{ JSON.stringify($json.body) }}
   ```
3. **If** node, two conditions that must both be true:
   ```
   {{ 'sha256=' + $json.expected }}   is equal to   {{ $json.headers['x-putback-signature'] }}
   {{ Math.abs(Date.now() / 1000 - $json.headers['x-putback-timestamp']) }}   is less than   300
   ```

The second condition stops an old request from being sent again. In putback, limit the events to `stock.low, stock.out` if that is all the workflow needs.

### Node-RED

Use an **http in** node (POST), then a **switch** node on `msg.payload.type`, and an **http response** node. If Node-RED already uses your MQTT broker, `putback/events` is simpler.

## ntfy, Gotify, Discord

You get a message when a part runs low or runs out. Changes close together become one message, sent once it has been quiet for 5 seconds. A part you refill in that time is left out. There is one extra switch: hear about it when an agent moves parts.

- **ntfy**: pick a topic, and add an access token if it is protected. On ntfy.sh anyone who knows the topic can read it.
- **Gotify**: create an app under Apps and use its token, not a client token.
- **Discord**: channel settings, Integrations, Webhooks, Copy webhook URL.

## Homepage

putback's summary fits the `customapi` widget. In `services.yaml`:

```yaml
- Workshop:
    - putback:
        href: http://192.168.1.20:8480
        widget:
          type: customapi
          url: http://192.168.1.20:8480/api/v1/summary
          refreshInterval: 60000
          headers:
            Authorization: Bearer {{HOMEPAGE_VAR_PUTBACK_TOKEN}}
          mappings:
            - { field: units, label: Owned, format: number }
            - { field: available, label: Available, format: number }
            - { field: low, label: Low, format: number }
            - { field: out, label: Out, format: number }
```

Leave out `headers` if your putback has no token.

## Prometheus and Grafana

Switch on **Metrics**, then add this to `prometheus.yml`:

```yaml
scrape_configs:
  - job_name: putback
    scrape_interval: 1m
    authorization:
      credentials: YOUR_PUTBACK_TOKEN
    static_configs:
      - targets: ["192.168.1.20:8480"]
```

Leave out `authorization` if you have no token. Useful in Grafana: `putback_parts_available`, `putback_parts_low + putback_parts_out`, `putback_category_parts_owned`, and `putback_part_available` as a table. That last one only has parts that are low or out, 100 at most, so a big inventory does not fill up Prometheus.

## Bringing in parts

You see every row before anything is saved. Parts you already have get the new units added to their stock; you can skip them or keep them separate instead. A part counts as the same when its catalog or part number matches, or failing that its name, and a row that names a shelf or bucket only matches that drawer.

- **CSV**: the first row holds the column names. `Name` and `Quantity` are enough. putback's own export, Homebox exports, KiCad parts lists and orders from LCSC, Mouser and DigiKey are recognized. Up to 8 columns it does not know become extra fields.
- **Homebox**: with 0.26 or newer create an API key in your profile. Older versions need your email and password. Photos are not copied.
- **InvenTree**: create an API token in your account settings. Active parts come in with their total stock. If a part is in several places, the one holding the most is used and the rest go in the notes. Photos are not copied.

putback has a shelf and a bucket. The innermost place becomes the bucket and everything around it the shelf, so `Garage / Shelf 2 / Bin 14` becomes shelf "Garage / Shelf 2", bucket "14".

The CSV export puts an apostrophe in front of text that a spreadsheet would run as a formula. Importing the file again removes it.

## Write your own

One `.mjs` file in the `plugins` folder inside the data folder adds an app. Restart putback and it shows up with the others. This one posts to Mattermost, `plugins/mattermost.mjs`:

<!-- test/integrations/docs.test.ts runs this exact code -->
```js
const options = [{ key: 'url', label: 'Incoming webhook address', type: 'secret', required: true }];

async function create({ url }, ctx) {
  let problem = '';
  async function say(text) {
    try {
      const body = JSON.stringify({ text });
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(10_000) });
      problem = res.ok ? '' : `Mattermost answered ${res.status}. Check the webhook address.`;
    } catch { problem = 'Mattermost cannot be reached.'; }
    if (problem) throw new Error(problem);
  }
  return {
    async start() {},
    async stop() {},
    async handle(e) {
      if (e.type === 'stock.low' || e.type === 'stock.out') await say(`${e.part.name}: ${e.part.available} left`);
    },
    async test() { await say(`${ctx.appName} is connected`); return 'Sent a message to Mattermost.'; },
    status: () => (problem ? { state: 'error', detail: problem } : { state: 'ok' }),
  };
}

export default { kind: 'connection', def: { id: 'mattermost', label: 'Mattermost', description: 'Posts to a channel when a part runs low.', runs: 'self-hosted', options, create } };
```

- `handle` gets every event, one at a time. If it throws, putback logs it and carries on. If it takes more than 30 seconds, putback moves on.
- `start` should return quickly and not fail because the other app is down. `stop` must close whatever `start` opened.
- `ctx.service` has the whole inventory: `summary()`, `listParts()`, `usePart()` and so on.
- `kind` can also be `importer`, `store`, `files`, `catalog` or `model`. The shapes are in `src/core/adapters.ts`.
- A plugin runs with all of putback's rights. Only use files you trust.
