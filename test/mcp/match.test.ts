import { describe, expect, it } from 'vitest';
import { actorFromSession, prettyActor, sessionFor } from '../../src/mcp/actor.js';
import { findOne, matchesWords } from '../../src/mcp/match.js';

const find = (q: string, names: string[]) => findOne(q, names.map((n) => ({ item: n, id: `id:${n}`, name: n, codes: [], more: [] })));

describe('matchesWords', () => {
  it.each([
    ['M3 screws', 'M3x10 screw'], ['10 k resistor', '10k resistor'], ['10k resistors', 'Resistor 10 kΩ'], ['10kohm', '10k resistor'],
    ['esp-32', 'ESP32-WROOM-32 dev board'], ['esp 32', 'ESP32 board'], ['ESP32s', 'ESP32'], ['usbc', 'USB-C breakout'], ['usb-c', 'USBC breakout'],
    ['the servo', 'SG90 servo'], ['SG-90', 'SG90 servo'], ['batteries', '18650 battery'], ['switches', 'Toggle switch'], ['100 nF', '100nF capacitor'],
    ['10µF', '10uF capacitor'], ['M3 x 10', 'M3x10 screw'], ['M3x10mm', 'M3x10 screw'], ['220 ohm', '220R resistor'], ['ICs', 'Timer IC'],
  ])('%s finds %s', (q, name) => expect(matchesWords(q, [name])).toBe(true));
  it.each([['10k', '100k resistor'], ['1k', '1k5 resistor'], ['M3 screw', 'M30 screw'], ['m3', 'M3', false], ['red led', 'green LED'], ['', 'anything'], ['the', 'SG90 servo']] as [string, string, boolean?][])(
    '%s against %s', (q, name, no = true) => expect(matchesWords(q, [name])).toBe(!no));
});

describe('findOne', () => {
  it('lets an exact name beat longer names that contain it', () => {
    expect(find('m3 screws', ['M3 screw', 'M3 screw black'])).toEqual({ kind: 'one', item: 'M3 screw' });
    expect(find('resistor 10k', ['10k resistor', '10k resistor array'])).toEqual({ kind: 'one', item: '10k resistor' });
  });
  it('does not choose between several', () => expect(find('screw', ['M3 screw', 'M4 screw']).kind).toBe('many'));
  it('does not choose between two with the same name', () => expect(find('relay', ['Relay', 'relay']).kind).toBe('many'));
  it('suggests near misses', () => expect(find('resister 10k', ['10k resistor', 'SG90 servo'])).toEqual({ kind: 'none', near: ['10k resistor'] }));
});

describe('actor', () => {
  it.each([
    ['claude-ai', 'Claude'], ['claude-code', 'Claude Code'], ['claude-ai (via mcp-remote 0.1.37)', 'Claude'], ['cursor-vscode', 'Cursor'], ['codex-mcp-client', 'Codex'],
    ['my-home-agent', 'My Home Agent'], ['malcolm-mcp-client', 'Malcolm'], ['mcp', 'Agent'], ['', 'Agent'], ['You', 'Agent'],
  ])('%s is shown as %s', (name, label) => expect(prettyActor({ name })).toBe(label));
  it('round-trips through the session id', () => {
    expect(actorFromSession(sessionFor('Zoë’s agent'))).toBe('Zoë’s agent');
    for (const bad of [null, '', 'pw1..x', crypto.randomUUID(), `pw1.${'A'.repeat(5000)}.${crypto.randomUUID()}`]) expect(actorFromSession(bad)).toBe('Agent');
  });
  it('drops control characters and angle brackets', () => expect(prettyActor({ name: 'x\n\u202e<b>y' })).toBe('Xby'));
});
