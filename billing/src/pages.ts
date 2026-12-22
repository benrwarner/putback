import type { Account, Token } from './auth';
import { PLANS, REFUND_DAYS, type Plan } from './config';
import { ENDED, ENTITLED, type Subscription } from './store';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const link = (path: string, label: string) => `<a href="https://putback.space/${path}">${label}</a>`;
const agree = `the ${link('terms', 'terms of use')} and ${link('privacy', 'privacy policy')}`;
const day = (s: number) => new Date(s * 1000).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });

export function page(title: string, body: string, status = 200, headers: Record<string, string> = {}) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · putback</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:3rem auto;padding:0 1rem;color:#10262f}a{color:#1d6fa5}
section{border:1px solid #cdd8dd;border-radius:8px;padding:1rem;margin:1rem 0}h2{margin:0;font-size:1.1rem}
input{font:inherit;padding:.5rem;border:1px solid #cdd8dd;border-radius:6px;margin-right:.5rem}code{word-break:break-all}
button{font:inherit;background:#10262f;color:#fff;border:0;border-radius:6px;padding:.5rem 1rem;cursor:pointer}</style>
<h1>${esc(title)}</h1>${body}</html>`, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", ...headers },
  });
}

export const plansBody = (prices: Record<Plan, string>) =>
  `<p>Optional. You can still host all of putback yourself.</p>` +
  `<p>The plan renews every month until you cancel. ${link('refunds', 'Cancel any time')} from your account. By subscribing you agree to ${agree}.</p>` +
  (Object.keys(PLANS) as Plan[]).map((p) => `<section><h2>${esc(PLANS[p].name)}: ${esc(prices[p])}</h2><p>${esc(PLANS[p].blurb)}</p>
<form method="post" action="/checkout"><input type="hidden" name="plan" value="${p}"><button>Subscribe</button></form></section>`).join('') +
  `<p><a href="/account">Your account</a></p>`;

export function line(s: Subscription) {
  if (ENDED.includes(s.status)) return 'Ended.';
  if (s.ends_at) return `Cancelled. Stays on until ${day(s.ends_at)}.`;
  if (s.status === 'past_due') return 'The last payment failed. Update your card to keep this on.';
  if (!ENTITLED.includes(s.status)) return `Not on (${s.status}). Open billing to fix it.`;
  return s.period_end ? `On. Renews ${day(s.period_end)}.` : 'On.';
}

export const signInBody = `<p>We email you a link. There is no password.</p>
<form method="post" action="/signin"><input type="email" name="email" required autocomplete="email" aria-label="Email"><button>Send link</button></form>
<p>By signing in you agree to ${agree}.</p>`;

export const confirmBody = (email: string, token: string) =>
  `<p>Sign in as <b>${esc(email)}</b>?</p><form method="post" action="/signin/verify"><input type="hidden" name="token" value="${esc(token)}"><button>Sign in</button></form>`;

export const consentBody = (app: string, email: string, host: string, local: boolean, fields: Record<string, string>) =>
  `<p>Let <b>${esc(app)}</b> see and change your putback inventory?</p>
<p>Signed in as ${esc(email)}. You will be sent back to <b>${esc(host)}</b>.</p>${local ? '<p>That is a program on this computer. Only allow it if you just started this yourself.</p>' : ''}
<form method="post" action="/oauth/authorize">${Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join('')}<button name="allow" value="yes">Allow</button> <button name="allow" value="no">Don’t allow</button></form>`;

export const emailBody = (email: string) =>
  `<p>You sign in with ${esc(email)}. We send a link to the new address to check that it is yours.</p>
<form method="post" action="/account/email"><input type="email" name="email" required autocomplete="email" aria-label="New email"><button>Send link</button></form><p><a href="/account">Keep this address</a></p>`;

export const deleteBody = (email: string) =>
  `<p>This deletes the account for <b>${esc(email)}</b>:</p>
<ul><li>Your subscription is cancelled now. If your first payment was less than ${REFUND_DAYS} days ago, it is refunded in full. Otherwise there is no refund for the time left.</li><li>Your cloud inventory, photos, 3D files and backups are erased.</li><li>Your access tokens and connected apps stop working.</li></ul>
<p>It can't be undone, so <b>download your data first</b> if you want to keep it. Stripe keeps its records of past payments, and our database provider’s recovery history can hold a copy for up to 30 days.</p>
<form method="post" action="/account/delete"><button>Email me a link to delete it</button></form><p><a href="/account">Keep my account</a></p>`;

export const deletedBody = (refunded: string | null) =>
  `<p>Your subscription is cancelled and your putback cloud data is gone.</p>` +
  (refunded ? `<p>Your first payment of ${esc(refunded)} was refunded to the way you paid. It can take a few days to show.</p>` : '');

export const confirmChangeBody = (purpose: 'email' | 'delete', email: string, token: string) =>
  (purpose === 'delete'
    ? `<p>Delete the account for <b>${esc(email)}</b> and everything in it, for good?</p>`
    : `<p>Sign in with <b>${esc(email)}</b> from now on?</p>`) +
  `<form method="post" action="/account/confirm"><input type="hidden" name="token" value="${esc(token)}"><button>${purpose === 'delete' ? 'Delete my account' : 'Change email'}</button></form><p><a href="/account">Cancel</a></p>`;

export const tokenBody = (name: string, token: string) =>
  `<p>Copy the token for <b>${esc(name)}</b> now. It is not shown again.</p><p><code>${esc(token)}</code></p><p><a href="/account">Your account</a></p>`;

const button = (action: string, label: string, id = '') =>
  `<form method="post" action="${action}">${id && `<input type="hidden" name="id" value="${esc(id)}">`}<button>${label}</button></form>`;

export function accountBody(account: Account, subs: Subscription[], tokens: Token[], loginUrl?: string) {
  const list = subs.map((s) => `<section><h2>${esc(PLANS[s.plan].name)}</h2><p>${esc(line(s))}</p></section>`).join('') || '<p>No subscription. <a href="/">See the plan</a></p>';
  const manage = account.customer_id ? button('/portal', 'Manage billing') : '';
  const elsewhere = loginUrl ? `<p><a href="${esc(loginUrl)}">Sign in to billing with your email</a></p>` : '';
  const keys = tokens.map((t) => `<section><h2>${esc(t.name)}</h2><p>Made ${esc(day(t.created_at / 1000))}. ${t.last_used_at ? `Last used ${esc(day(t.last_used_at / 1000))}.` : 'Never used.'}</p>${button('/tokens/revoke', 'Revoke', t.id)}</section>`).join('');
  return `<p>Signed in as ${esc(account.email)}.</p>${list}${manage}${elsewhere}
<h2>Access tokens</h2><p>For your own putback and your agent to reach this account. Apps you connected are listed here too.</p>${keys}
<form method="post" action="/tokens"><input name="name" maxlength="60" placeholder="Name, such as Workshop" aria-label="Token name"><button>New token</button></form>
<h2>Sign out</h2>${button('/signout', 'Sign out')}<br>${button('/signout/everywhere', 'Sign out everywhere')}
<p><a href="/account/email">Change email</a> · <a href="/account/delete">Delete account</a></p>`;
}
