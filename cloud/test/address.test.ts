/** Which requests stay on the Worker's own address and which belong at the one people use. */
import { describe, expect, it } from 'vitest';
import type { Env } from '../src/env';
import { isBillingPage, moved } from '../src/web';

const env = { APP_URL: 'https://cloud.putback.space' } as Env;
const at = (url: string, method = 'GET') => moved(new Request(url, { method }), env)?.headers.get('location') ?? null;
const OLD = 'https://putback-cloud-test.neb-938.workers.dev';

describe('the address people use', () => {
  it('takes a browser from the workers.dev address to it', () => {
    for (const path of ['/', '/signin', '/plans', '/account/agents', '/projects/abc?x=1']) expect(at(OLD + path)).toBe(`https://cloud.putback.space${path}`);
  });
  it('leaves agents and programs where they are', () => {
    for (const path of ['/mcp', '/api/v1/parts', '/healthz', '/.well-known/oauth-protected-resource/mcp']) expect(at(OLD + path), path).toBeNull();
    expect(at(`${OLD}/`, 'POST')).toBeNull();
    expect(at('https://cloud.putback.space/')).toBeNull();
  });
  it('serves the whole of an agent’s sign-in', () => {
    for (const path of ['/.well-known/oauth-authorization-server', '/oauth/authorize', '/oauth/register', '/oauth/token']) expect(isBillingPage(path), path).toBe(true);
  });
});
