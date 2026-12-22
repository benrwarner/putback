import type { IClientOptions, MqttClient } from 'mqtt';
import type { Connection, ConnectionContext, ConnectionDef, OptionField } from '../core/adapters.js';
import { AppError, type AppEvent, type Movement } from '../core/types.js';
import { unreachable } from './http.js';
import { settle } from './settings.js';
import { sentence } from './words.js';

const options: OptionField[] = [
  { key: 'url', label: 'Broker address', type: 'text', required: true, placeholder: 'mqtt://homeassistant.local:1883', help: 'mqtt://, mqtts://, ws:// or wss://. With the Home Assistant Mosquitto add-on, use your Home Assistant address and port 1883.' },
  { key: 'username', label: 'User name', type: 'text' },
  { key: 'password', label: 'Password', type: 'secret' },
  { key: 'discovery', label: 'Show up in Home Assistant by itself', type: 'boolean', default: true },
  { key: 'events', label: 'Also publish every change', type: 'boolean', default: false, help: 'Sends each change as JSON to <topic>/events, for Node-RED and the like.' },
  { key: 'topic', label: 'Topic', type: 'text', default: 'putback', help: 'Change it if two copies of putback share one broker.' },
  { key: 'discoveryPrefix', label: 'Home Assistant discovery prefix', type: 'text', default: 'homeassistant', help: 'Leave it unless you changed it in Home Assistant.' },
];

const QUIET_MS = 400;
const LONGEST_MS = 2_000;
const EVENTS_KEPT_OFFLINE = 100;
const NAMES_LISTED = 20;

export const mqtt: ConnectionDef = {
  id: 'mqtt', label: 'Home Assistant (MQTT)', runs: 'self-hosted', options,
  description: 'Part counts and a running-low alert in Home Assistant. Works with any MQTT broker.',
  async create(o, ctx) {
    const s = settle('MQTT', options, o);
    let url: URL;
    try { url = new URL(s.text('url')); } catch { throw new AppError('invalid', 'The broker address is not a full address. It should look like mqtt://192.168.1.20:1883.'); }
    if (!/^(mqtts?|wss?):$/.test(url.protocol)) throw new AppError('invalid', 'The broker address must start with mqtt://, mqtts://, ws:// or wss://.');
    const topic = (key: string, label: string) => {
      const t = s.text(key).replace(/^\/+|\/+$/g, '');
      if (!t || /[+#\s\0]/.test(t)) throw new AppError('invalid', `${label} cannot be empty or contain spaces, + or #.`);
      return t;
    };
    const base = topic('topic', 'The topic');
    const prefix = topic('discoveryPrefix', 'The discovery prefix');
    const { default: lib } = await import('mqtt');
    const connect = (extra: IClientOptions) => lib.connect(url.href, {
      ...(s.text('username') && { username: s.text('username'), password: s.text('password') }),
      connectTimeout: 10_000, reconnectPeriod: Number(o.retryMs) || 5_000, reconnectOnConnackError: true, queueQoSZero: false, ...extra,
    });
    return new MqttConnection(connect, { base, prefix, host: url.host, discovery: s.on('discovery'), events: s.on('events') }, ctx);
  },
};

/** Home Assistant device discovery: https://www.home-assistant.io/integrations/mqtt/#device-discovery-payload (2024.11 or newer) */
export function discoveryPayload(base: string, ctx: { appName: string; publicUrl: string }) {
  const id = deviceId(base);
  const sensor = (key: string, name: string, icon: string, more: object) => ({ platform: 'sensor', unique_id: `${id}_${key}`, name, icon, ...more });
  const count = (field: string) => ({ value_template: `{{ value_json.${field} }}`, unit_of_measurement: 'parts', state_class: 'measurement' });
  return {
    device: {
      identifiers: [id], name: ctx.appName, manufacturer: 'putback', model: 'Parts inventory',
      ...(/^https?:\/\//i.test(ctx.publicUrl) && { configuration_url: ctx.publicUrl }),
    },
    origin: { name: 'putback' },
    availability: [{ topic: `${base}/status`, payload_available: 'online', payload_not_available: 'offline' }],
    state_topic: `${base}/summary`,
    components: {
      owned: sensor('owned', 'Parts owned', 'mdi:package-variant-closed', count('units')),
      available: sensor('available', 'Parts available', 'mdi:package-variant', count('available')),
      in_projects: sensor('in_projects', 'Parts in projects', 'mdi:hammer-wrench', count('inProjects')),
      low: sensor('low', 'Running low', 'mdi:package-down', count('low')),
      out: sensor('out', 'Out', 'mdi:package-variant-remove', count('out')),
      restock: {
        platform: 'binary_sensor', unique_id: `${id}_restock`, name: 'Running low', device_class: 'problem',
        value_template: "{{ 'ON' if value_json.low + value_json.out > 0 else 'OFF' }}", json_attributes_topic: `${base}/low`,
      },
      last_movement: sensor('last_movement', 'Last movement', 'mdi:swap-horizontal', {
        state_topic: `${base}/last_movement`, value_template: '{{ value_json.text }}', json_attributes_topic: `${base}/last_movement`,
      }),
    },
  };
}

const deviceId = (base: string) => base.toLowerCase().replace(/[^a-z0-9_-]+/g, '_');

interface Settings { base: string; prefix: string; host: string; discovery: boolean; events: boolean }

class MqttConnection implements Connection {
  private client: MqttClient | null = null;
  private problem = '';
  private last: Movement | null = null;
  private lastAvailable: number | null = null;
  private missed: string[] = [];
  private timer: NodeJS.Timeout | undefined;
  private birthTimer: NodeJS.Timeout | undefined;
  private since = 0;
  private publishing: Promise<void> | null = null;
  private again = false;

  constructor(private connect: (extra: IClientOptions) => MqttClient, private s: Settings, private ctx: ConnectionContext) {}

  /** Returns at once; the client keeps trying in the background until the broker is there. */
  async start() {
    const birthTopics = [...new Set(['homeassistant/status', `${this.s.prefix}/status`])];
    const client = this.connect({ will: { topic: `${this.s.base}/status`, payload: Buffer.from('offline'), retain: true, qos: 1 } });
    this.client = client;
    client.on('connect', () => {
      if (this.problem) this.ctx.log.info('MQTT is working again');
      this.problem = '';
      if (this.s.discovery) client.subscribe(birthTopics, () => {});
      this.publish('status', 'online', true);
      for (const body of this.missed.splice(0)) this.publish('events', body, false);
      void this.announce();
    });
    client.on('message', (topic, payload) => {
      if (!birthTopics.includes(topic) || payload.toString() !== 'online') return;
      // Home Assistant asks devices to spread out their answers after it restarts.
      clearTimeout(this.birthTimer);
      this.birthTimer = setTimeout(() => void this.announce(), Math.random() * 1000);
    });
    client.on('error', (e) => this.fail(this.explain(e)));
    client.on('close', () => { if (this.client && !this.problem) this.fail(`Lost the connection to the MQTT broker at ${this.s.host}. Trying again.`); });
  }

  async stop() {
    const client = this.client;
    this.client = null;
    clearTimeout(this.timer); clearTimeout(this.birthTimer);
    if (!client) return;
    if (client.connected) client.publish(`${this.s.base}/status`, 'offline', { retain: true });
    // A polite goodbye if the broker still answers. If it died without a word, end() waits for replies that never come.
    await new Promise<void>((resolve) => {
      const force = setTimeout(() => { client.stream?.destroy(); resolve(); }, 1_500);
      client.once('end', () => { clearTimeout(force); resolve(); });
      client.end(!client.connected);
    });
    client.on('error', () => {});
  }

  async handle(e: AppEvent) {
    if (e.type === 'movement') { this.last = e.movement; this.lastAvailable = e.part.available; }
    if (e.type === 'reset') { this.last = null; this.lastAvailable = null; }
    if (this.s.events) {
      const body = JSON.stringify({ at: new Date().toISOString(), ...e });
      if (this.client?.connected) this.publish('events', body, false);
      else { this.missed.push(body); if (this.missed.length > EVENTS_KEPT_OFFLINE) this.missed.shift(); }
    }
    this.since ||= Date.now();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.publishState(), Math.max(0, Math.min(QUIET_MS, this.since + LONGEST_MS - Date.now())));
  }

  async test() {
    const client = this.connect({ reconnectPeriod: 0 });
    try {
      await new Promise<void>((resolve, reject) => {
        client.once('connect', () => resolve());
        client.once('error', reject);
        client.once('close', () => reject(new Error('the broker closed the connection')));
      });
      const topic = `${this.s.base}/test`;
      await client.publishAsync(topic, `Hello from ${this.ctx.appName}`, { qos: 1 });
      return `Connected to ${this.s.host} and sent a test message to ${topic}.${this.s.discovery ? ` Once this is switched on, ${this.ctx.appName} shows up under MQTT in Home Assistant.` : ''}`;
    } catch (e) {
      throw new AppError('unavailable', this.explain(e));
    } finally {
      client.on('error', () => {});
      client.end(true);
    }
  }

  status() {
    if (this.client?.connected) return { state: 'ok' as const };
    return this.problem ? { state: 'error' as const, detail: this.problem } : { state: 'connecting' as const };
  }

  private publish(topic: string, body: string, retain: boolean) {
    // Not queued while offline: everything is sent fresh on reconnect, and an old count must not overwrite a new one.
    if (this.client?.connected) this.client.publish(`${this.s.base}/${topic}`, body, { retain }, () => {});
  }

  private async announce() {
    // An empty message removes what an earlier run with discovery switched on left behind.
    const body = this.s.discovery ? JSON.stringify(discoveryPayload(this.s.base, this.ctx)) : '';
    if (this.client?.connected) this.client.publish(`${this.s.prefix}/device/${deviceId(this.s.base)}/config`, body, { retain: true }, () => {});
    this.publish('status', 'online', true);
    await this.publishState();
  }

  /** One run at a time; a change that lands during a run triggers one more. */
  private publishState(): Promise<void> {
    this.since = 0;
    if (this.publishing) { this.again = true; return this.publishing; }
    this.publishing = (async () => {
      do { this.again = false; await this.sendState(); } while (this.again);
    })().finally(() => { this.publishing = null; });
    return this.publishing;
  }

  private async sendState() {
    if (!this.client?.connected) return;
    try {
      const { service } = this.ctx;
      const { byCategory: _, ...summary } = await service.summary();
      const short = [...await service.listParts({ status: 'out' }), ...await service.listParts({ status: 'low' })];
      this.last ??= (await service.movements({ limit: 1 }))[0] ?? null;
      this.publish('summary', JSON.stringify(summary), true);
      this.publish('low', JSON.stringify({
        parts: short.slice(0, NAMES_LISTED).map((p) => ({ name: p.name, available: p.available, shelf: p.shelf, bucket: p.bucket })), total: short.length,
      }), true);
      const m = this.last;
      // Home Assistant states stop at 255 characters. A null state shows as "Unknown".
      this.publish('last_movement', JSON.stringify(m
        ? { text: sentence(m).slice(0, 255), kind: m.kind, part: m.partName, quantity: m.quantity, project: m.projectName, actor: m.actor, note: m.note, at: m.at, available: this.lastAvailable }
        : { text: null }), true);
    } catch (e) {
      this.ctx.log.warn(`MQTT could not read the inventory: ${(e as Error).message}`);
    }
  }

  private fail(message: string) {
    if (!this.client) return;
    if (message !== this.problem) this.ctx.log.warn(`MQTT: ${message}`);
    this.problem = message;
  }

  private explain(e: unknown) {
    const code = (e as { code?: unknown })?.code;
    // 4 and 5 in MQTT 3.1.1, 134 and 135 in MQTT 5
    if (typeof code === 'number' && [4, 5, 134, 135].includes(code)) return 'The MQTT broker refused the login. Check the user name and password.';
    return unreachable('the MQTT broker', this.s.host, e);
  }
}
