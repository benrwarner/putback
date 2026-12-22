# Connections

Partwall can tell other apps when parts move, and it can read an inventory you already have. Add apps under Settings, Connected apps. **Test** sends something you can see, so you know it arrived.

Nothing here can slow down or break the inventory. If an app is down, changes wait in memory and are sent when it is back (the newest 200 for webhooks, 20 messages for ntfy, Gotify and Discord). They do not survive a restart of Partwall.

## Home Assistant (MQTT)

You need the MQTT integration in Home Assistant 2024.11 or newer and a broker, usually the Mosquitto add-on.

1. In Home Assistant, create a user for Partwall. The Mosquitto add-on accepts Home Assistant users.
2. In Partwall, add **Home Assistant (MQTT)** with `mqtt://<home assistant address>:1883` and that user.

A device named after your Partwall appears with these entities:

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
        entity_id: binary_sensor.partwall_running_low
        from: "off"
        to: "on"
    actions:
      - action: notify.notify
        data:
          message: "Order more: {{ state_attr('binary_sensor.partwall_running_low', 'parts') | map(attribute='name') | join(', ') }}"
```

Topics, for use without Home Assistant (`partwall` is the topic from the settings):

| Topic | Content | Retained |
|---|---|---|
| `partwall/status` | `online` or `offline` | yes |
| `partwall/summary` | All counts as JSON | yes |
| `partwall/low` | Parts that are low or out | yes |
| `partwall/last_movement` | The last change | yes |
| `partwall/events` | Every change, if you switch that on | no |

Two Partwalls on one broker need different topics. After removing the connection, delete the device in Home Assistant; that also clears its message on the broker. For a broker with your own certificate, set `NODE_EXTRA_CA_CERTS=/path/to/ca.pem` for Partwall.

## Webhook (n8n, Node-RED, scripts)

Each change is one POST:

```json
{
  "id": "0b0f…", "type": "movement", "at": "2026-12-21T19:30:00.000Z",
  "app": { "name": "Partwall", "url": "http://192.168.1.20:8480" },
  "data": { "movement": { "kind": "used", "quantity": 2, "partName": "10k resistor", "projectName": "Weather station", "actor": "Claude" }, "part": { "available": 46, "status": "ok" } }
}
```

`movement` and `part` are shortened here; you get the whole records. Types: `movement`, `stock.low`, `stock.out`, `part.created`, `part.updated`, `part.deleted`, `project.created`, `project.updated`, `project.deleted`, `reset` (everything was replaced) and `test`.

Headers: `X-Partwall-Event`, `X-Partwall-Delivery` (the same id on every retry, so you can skip repeats), `X-Partwall-Timestamp` (seconds), and with a signing secret `X-Partwall-Signature: sha256=<hex>`, the HMAC-SHA256 of `<timestamp>.<body>`.

Answer with any 2xx status. Partwall keeps trying while your app cannot be reached or answers 429, 502, 503 or 504. After other server errors or a 404 it tries 6 times, then moves on. Any other 4xx is not repeated.

### n8n, with the signature checked

1. **Webhook** node: method POST, path `partwall`. Use its production address in Partwall.
2. **Crypto** node: action Hmac, type SHA256, encoding HEX, property name `expected`. Put the same signing secret in the node's credential, under Hmac Secret. Value, as an expression:
   ```
   {{ $json.headers['x-partwall-timestamp'] }}.{{ JSON.stringify($json.body) }}
   ```
3. **If** node, two conditions that must both be true:
   ```
   {{ 'sha256=' + $json.expected }}   is equal to   {{ $json.headers['x-partwall-signature'] }}
   {{ Math.abs(Date.now() / 1000 - $json.headers['x-partwall-timestamp']) }}   is less than   300
   ```

The second condition stops an old request from being sent again. In Partwall, limit the events to `stock.low, stock.out` if that is all the workflow needs.

### Node-RED

Use an **http in** node (POST), then a **switch** node on `msg.payload.type`, and an **http response** node. If Node-RED already uses your MQTT broker, `partwall/events` is simpler.

## ntfy, Gotify, Discord

You get a message when a part runs low or runs out. Changes close together become one message, sent once it has been quiet for 5 seconds. A part you refill in that time is left out. There is one extra switch: hear about it when an agent moves parts.

- **ntfy**: pick a topic, and add an access token if it is protected. On ntfy.sh anyone who knows the topic can read it.
- **Gotify**: create an app under Apps and use its token, not a client token.
- **Discord**: channel settings, Integrations, Webhooks, Copy webhook URL.

## Homepage

Partwall's summary fits the `customapi` widget. In `services.yaml`:

```yaml
- Workshop:
    - Partwall:
        href: http://192.168.1.20:8480
        widget:
          type: customapi
          url: http://192.168.1.20:8480/api/v1/summary
          refreshInterval: 60000
          headers:
            Authorization: Bearer {{HOMEPAGE_VAR_PARTWALL_TOKEN}}
          mappings:
            - { field: units, label: Owned, format: number }
            - { field: available, label: Available, format: number }
            - { field: low, label: Low, format: number }
            - { field: out, label: Out, format: number }
```

Leave out `headers` if your Partwall has no token.

## Prometheus and Grafana

Switch on **Metrics**, then add this to `prometheus.yml`:

```yaml
scrape_configs:
  - job_name: partwall
    scrape_interval: 1m
    authorization:
      credentials: YOUR_PARTWALL_TOKEN
    static_configs:
      - targets: ["192.168.1.20:8480"]
```

Leave out `authorization` if you have no token. Useful in Grafana: `partwall_parts_available`, `partwall_parts_low + partwall_parts_out`, `partwall_category_parts_owned`, and `partwall_part_available` as a table. That last one only has parts that are low or out, 100 at most, so a big inventory does not fill up Prometheus.

## Bringing in parts

You see every row before anything is saved.

- **CSV**: the first row holds the column names. `Name` and `Quantity` are enough. Partwall's own export, Homebox exports, KiCad parts lists and orders from LCSC, Mouser and DigiKey are recognized. Up to 8 columns it does not know become extra fields.
- **Homebox**: with 0.26 or newer create an API key in your profile. Older versions need your email and password. Photos are not copied.
- **InvenTree**: create an API token in your account settings. Active parts come in with their total stock. If a part is in several places, the one holding the most is used and the rest go in the notes. Photos are not copied.

Partwall has a shelf and a bucket. The innermost place becomes the bucket and everything around it the shelf, so `Garage / Shelf 2 / Bin 14` becomes shelf "Garage / Shelf 2", bucket "14".

The CSV export puts an apostrophe in front of text that a spreadsheet would run as a formula. Importing the file again removes it.

## Write your own

One `.mjs` file in the `plugins` folder inside the data folder adds an app. Restart Partwall and it shows up with the others. This one posts to Mattermost, `plugins/mattermost.mjs`:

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

- `handle` gets every event, one at a time. If it throws, Partwall logs it and carries on. If it takes more than 30 seconds, Partwall moves on.
- `start` should return quickly and not fail because the other app is down. `stop` must close whatever `start` opened.
- `ctx.service` has the whole inventory: `summary()`, `listParts()`, `usePart()` and so on.
- `kind` can also be `importer`, `store`, `files`, `catalog` or `model`. The shapes are in `src/core/adapters.ts`.
- A plugin runs with all of Partwall's rights. Only use files you trust.
