import { PLANS, type Plan } from './config';
import { ENDED, ENTITLED, type Subscription } from './store';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const day = (s: number) => new Date(s * 1000).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });

export function page(title: string, body: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · putback</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:3rem auto;padding:0 1rem;color:#10262f}a{color:#1d6fa5}
section{border:1px solid #cdd8dd;border-radius:8px;padding:1rem;margin:1rem 0}h2{margin:0;font-size:1.1rem}
button{font:inherit;background:#10262f;color:#fff;border:0;border-radius:6px;padding:.5rem 1rem;cursor:pointer}</style>
<h1>${esc(title)}</h1>${body}</html>`, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", ...headers },
  });
}

export const plansBody = (prices: Record<Plan, string>) =>
  `<p>Use one, both or neither. You can still host all of putback yourself.</p>` +
  (Object.keys(PLANS) as Plan[]).map((p) => `<section><h2>${esc(PLANS[p].name)}: ${esc(prices[p])}</h2><p>${esc(PLANS[p].blurb)}</p>
<form method="post" action="/checkout"><input type="hidden" name="plan" value="${p}"><button>Subscribe</button></form></section>`).join('') +
  `<p><a href="/account">Your subscriptions</a></p>`;

function line(s: Subscription) {
  if (ENDED.includes(s.status)) return 'Ended.';
  if (s.ends_at) return `Cancelled. Stays on until ${day(s.ends_at)}.`;
  if (s.status === 'past_due') return 'The last payment failed. Update your card to keep this on.';
  if (!ENTITLED.includes(s.status)) return `Not on (${s.status}). Open billing to fix it.`;
  return s.period_end ? `On. Renews ${day(s.period_end)}.` : 'On.';
}

export function accountBody(subs: Subscription[], canManage: boolean, loginUrl?: string) {
  const list = subs.map((s) => `<section><h2>${esc(PLANS[s.plan].name)}</h2><p>${esc(line(s))}</p></section>`).join('') || '<p>No subscriptions in this browser.</p>';
  const manage = canManage ? `<form method="post" action="/portal"><button>Manage billing</button></form>` : '';
  const elsewhere = loginUrl ? `<p>Subscribed on another device? <a href="${esc(loginUrl)}">Sign in to billing with your email</a>.</p>` : '';
  return `${list}${manage}${elsewhere}<p><a href="/">Plans</a></p>`;
}
