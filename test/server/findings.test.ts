import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Auth, hashToken } from '../../src/server/auth.js';
import { SET, readEnv, unmaskOptions } from '../../src/server/config.js';

const log = { info() {}, warn() {}, error() {} };

describe('a stored secret stays with the address it was entered for', () => {
  const stored = { url: 'https://ntfy.home', topic: 'parts', token: 'tk_secret' };
  it('is kept when the address is the same', () => expect(unmaskOptions({ ...stored, topic: 'bench', token: SET }, stored)).toEqual({ ...stored, topic: 'bench' }));
  it('is refused when the address changed or was dropped', () => {
    expect(() => unmaskOptions({ ...stored, url: 'http://evil', token: SET }, stored)).toThrow(/enter the password or token again/);
    expect(() => unmaskOptions({ topic: 'x', token: SET }, stored)).toThrow(/again/);
    expect(() => unmaskOptions({ host: 'evil', password: SET }, { host: 'db', password: 'p' })).toThrow(/again/);
    expect(() => unmaskOptions({ endpoint: 'http://evil', secretAccessKey: SET }, { bucket: 'b', secretAccessKey: 'p' })).toThrow(/again/);
  });
  it('lets the address change when the secret is typed again', () => expect(unmaskOptions({ url: 'http://new', token: 'new' }, stored)).toEqual({ url: 'http://new', token: 'new' }));
});

it('ignores the PARTWALL_PORT that Kubernetes injects for a Service', () => {
  const env = readEnv({ PARTWALL_PORT: 'tcp://10.43.0.7:80', PARTWALL_DATA_DIR: mkdtempSync(join(tmpdir(), 'pw-')) }, log);
  expect(env.port).toBe(8480);
});

it.each(['plain', 'hashed'])('wrong guesses slow guessing down but do not shut the owner out (%s)', async (kind) => {
  const auth = new Auth(kind === 'plain' ? 'right' : await hashToken('right'));
  for (let i = 0; i < 20; i++) expect(await auth.check('wrong', 'proxy')).toBe('no');
  expect(await auth.check('wrong', 'proxy')).toBe('wait');
  await new Promise((r) => setTimeout(r, 1050));
  expect(await auth.check('right', 'proxy')).toBe('ok');
});
