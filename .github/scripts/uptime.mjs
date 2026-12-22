// Checks that putback's hosted services answer, and keeps one GitHub issue open while any of them does not.
// GitHub sends the owner that issue, so there is nothing else to sign up for. Run by .github/workflows/uptime.yml;
// without GITHUB_TOKEN it only prints: `node .github/scripts/uptime.mjs`
import { pathToFileURL } from 'node:url';

const LABEL = 'uptime';
// Shaped like an access token and belonging to nobody: a 401 shows the accounts database was asked and answered
const NOBODY = `Bearer pbk_${'0'.repeat(43)}`;

export function checks(env) {
  const site = env.SITE_URL, billing = env.BILLING_URL, cloud = env.CLOUD_URL;
  const list = [
    { name: 'Website', url: `${site}/`, status: 200, has: 'putback' },
    { name: 'Sign-in page', url: `${billing}/signin`, status: 200, has: 'type="email"' },
    { name: 'Accounts and billing database', url: `${billing}/api/me`, status: 401, headers: { authorization: NOBODY } },
    { name: 'Cloud service', url: `${cloud}/healthz`, status: 200, has: '"ok":true' },
    { name: 'Cloud MCP', url: `${cloud}/mcp`, method: 'POST', status: 401, headers: { authorization: NOBODY, 'content-type': 'application/json' }, body: '{}' },
  ];
  // Optional: with a real account's token the check also reads that account's inventory
  if (env.MONITOR_TOKEN) list.push({ name: 'Cloud storage', url: `${cloud}/api/v1/parts`, status: 200, headers: { authorization: `Bearer ${env.MONITOR_TOKEN}` } });
  return list;
}

/** Null when the check passes, otherwise what went wrong. A failure is tried again, so one blip is not an alert. */
export async function probe(c, { fetch = globalThis.fetch, tries = 3, wait = 20_000 } = {}) {
  let problem;
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, wait));
    try {
      const res = await fetch(c.url, { method: c.method ?? 'GET', headers: c.headers, body: c.body, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
      const text = await res.text();
      if (res.status !== c.status) problem = `answered ${res.status}, expected ${c.status}`;
      else if (c.has && !text.includes(c.has)) problem = `answered ${res.status} without the expected content`;
      else return null;
    } catch (e) {
      problem = e.name === 'TimeoutError' ? 'no answer in 15 seconds' : `could not connect (${e.cause?.code ?? e.message})`;
    }
  }
  return problem;
}

/** Opens, updates or closes the alert issue to match what is down now. `api(method, path, body)` calls the repository. */
export async function report(down, { api, owner, now = new Date() }) {
  const found = await api('GET', `/issues?state=open&labels=${LABEL}&creator=${encodeURIComponent('github-actions[bot]')}`);
  const issue = found[0];
  const names = down.map((d) => d.name).join(', ');
  const marker = `<!-- down: ${names} -->`;
  const lines = down.map((d) => `- **${d.name}** (${d.url}): ${d.problem}`).join('\n');
  const at = `${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  if (!down.length) {
    if (!issue) return 'fine';
    await api('POST', `/issues/${issue.number}/comments`, { body: `Everything answered again at ${at}.` });
    await api('PATCH', `/issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
    return 'closed';
  }
  const title = `putback is down: ${names}`;
  const body = `@${owner} these did not answer at ${at}:\n\n${lines}\n\nThis issue closes itself when they answer again.\n${marker}`;
  if (!issue) {
    await api('POST', '/issues', { title, body, labels: [LABEL], assignees: [owner] });
    return 'opened';
  }
  // Say something only when what is down changes, not on every run
  if (issue.body?.includes(marker)) return 'unchanged';
  await api('POST', `/issues/${issue.number}/comments`, { body: `What is down changed at ${at}:\n\n${lines}` });
  await api('PATCH', `/issues/${issue.number}`, { title, body });
  return 'updated';
}

async function main(env) {
  const list = checks(env);
  const results = await Promise.all(list.map(async (c) => ({ ...c, problem: await probe(c) })));
  for (const r of results) console.log(`${r.problem ? 'DOWN' : 'ok  '} ${r.name}${r.problem ? `: ${r.problem}` : ''}`);
  const down = results.filter((r) => r.problem);
  // Asked for by hand, to see that the alert arrives. The next ordinary run closes it.
  if (env.TEST_ALERT === 'true') down.push({ name: 'Test alert (nothing is wrong)', url: env.SITE_URL, problem: 'requested by hand' });
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY) {
    process.exitCode = down.length ? 1 : 0;
    return;
  }
  const api = async (method, path, body) => {
    const res = await fetch(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}${path}`, {
      method,
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path} answered ${res.status}`);
    return res.json();
  };
  console.log(`alert issue: ${await report(down, { api, owner: env.GITHUB_REPOSITORY_OWNER })}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const defaults = { SITE_URL: 'https://putback.space', BILLING_URL: 'https://putback-billing.neb-938.workers.dev', CLOUD_URL: 'https://putback-cloud-test.neb-938.workers.dev' };
  const set = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v));
  await main({ ...defaults, ...set });
}
