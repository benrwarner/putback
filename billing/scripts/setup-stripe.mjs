// Creates the two products, their monthly prices and the billing portal settings in your Stripe account.
//   STRIPE_SECRET_KEY=sk_test_... npm run stripe:setup -- --storage 300 --mcp 500 [--webhook https://host/webhook] [--live]
import Stripe from 'stripe';
import { parseArgs } from 'node:util';

const { values: a } = parseArgs({ options: { storage: { type: 'string' }, mcp: { type: 'string' }, currency: { type: 'string', default: 'usd' }, webhook: { type: 'string' }, live: { type: 'boolean' } } });
const key = process.env.STRIPE_SECRET_KEY;
const stop = (m) => { console.error(m); process.exit(1); };
if (!key) stop('Set STRIPE_SECRET_KEY.');
if (/^(sk|rk)_live_/.test(key) && !a.live) stop('That is a live key. Add --live if you mean it.');
const cents = (v, n) => (/^\d+$/.test(v ?? '') && Number(v) > 0 ? Number(v) : stop(`Give --${n} as a price in cents, such as 300.`));
const amounts = { storage: cents(a.storage, 'storage'), mcp: cents(a.mcp, 'mcp') };

const stripe = new Stripe(key);
const names = { storage: 'putback Cloud storage', mcp: 'putback Cloud MCP access' };
const out = {};

for (const plan of ['storage', 'mcp']) {
  const id = `putback_${plan}`;
  // tax_code: software as a service, personal use
  await stripe.products.retrieve(id).catch((e) => (e.code === 'resource_missing' ? stripe.products.create({ id, name: names[plan], tax_code: 'txcd_10103000' }) : Promise.reject(e)));
  const lookup = `${id}_monthly`;
  let [price] = (await stripe.prices.list({ lookup_keys: [lookup], active: true })).data;
  if (!price || price.unit_amount !== amounts[plan] || price.currency !== a.currency) {
    price = await stripe.prices.create({ product: id, currency: a.currency, unit_amount: amounts[plan], recurring: { interval: 'month' }, lookup_key: lookup, transfer_lookup_key: true, metadata: { putback_plan: plan } });
  }
  out[`PRICE_${plan.toUpperCase()}`] = price.id;
}

const features = {
  invoice_history: { enabled: true },
  payment_method_update: { enabled: true },
  customer_update: { enabled: true, allowed_updates: ['email'] },
  subscription_cancel: { enabled: true, mode: 'at_period_end' },
};
const mine = (await stripe.billingPortal.configurations.list({ limit: 100 })).data.find((c) => c.metadata?.app === 'putback' && c.active);
const portal = mine ?? (await stripe.billingPortal.configurations.create({ features, login_page: { enabled: true }, metadata: { app: 'putback' } }));
out.PORTAL_CONFIG_ID = portal.id;
out.PORTAL_LOGIN_URL = portal.login_page?.url ?? '';

console.log('\nPut these in wrangler.jsonc under "vars" (or in .dev.vars):\n');
for (const [k, v] of Object.entries(out)) console.log(`${k}=${v}`);

if (a.webhook) {
  const { data } = await stripe.webhookEndpoints.list({ limit: 100 });
  if (data.some((w) => w.url === a.webhook)) console.log('\nThat webhook already exists. Its signing secret is in the Stripe Dashboard.');
  else {
    const events = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired',
      'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed'];
    const hook = await stripe.webhookEndpoints.create({ url: a.webhook, enabled_events: events, api_version: Stripe.API_VERSION });
    console.log(`\nSave this with "npx wrangler secret put STRIPE_WEBHOOK_SECRET":\n${hook.secret}`);
  }
}
