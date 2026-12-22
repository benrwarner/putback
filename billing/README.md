# putback billing

One optional $5 a month subscription for both hosted add-ons, cloud storage and cloud MCP access, using Stripe Billing. It is its own Cloudflare Worker with a D1 database. The self-hosted app does not import it or talk to it.

The hosted add-ons don't exist yet, so **don't open checkout to the public until they do**.

## How it works

- `/` shows the plan.
- Subscribing redirects to Stripe-hosted Checkout. There are no accounts or passwords: a signed cookie ties the browser to its subscriptions.
- `/account` shows each subscription, and "Manage billing" opens Stripe's customer portal. From another device, people sign in to the portal with their email.
- `/webhook` keeps the database in step with Stripe. It reads each subscription from Stripe again rather than trusting the event.

## Try it in a sandbox

Use keys from a [Stripe sandbox](https://docs.stripe.com/sandboxes). Never commit them or paste them in an issue or chat.

```
cd billing && npm ci
cp .dev.vars.example .dev.vars          # add STRIPE_SECRET_KEY and SESSION_SECRET
STRIPE_SECRET_KEY=sk_test_... npm run stripe:setup -- --price 500   # prices in cents
# copy the printed values into .dev.vars
npm run db:local && npm run dev
stripe listen --forward-to localhost:8787/webhook   # put its whsec_ value in .dev.vars
```

Pay with card `4242 4242 4242 4242`, any future date and any CVC.

## Deploy

```
npx wrangler d1 create putback-billing                        # only for a new account: put the id in wrangler.jsonc
npx wrangler d1 migrations apply putback-billing --remote
npx wrangler deploy
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put SESSION_SECRET                        # openssl rand -hex 32
STRIPE_SECRET_KEY=... npm run stripe:setup -- --price 500 --webhook https://<worker address>/webhook
npx wrangler secret put STRIPE_WEBHOOK_SECRET                 # printed by the line above
```

Put the printed price and portal values under `vars` in `wrangler.jsonc` and deploy again.

A live key does nothing until `ALLOW_LIVE` is `"true"`, and the setup script needs `--live`.

## Before going live

- In the Stripe Dashboard, turn on Smart Retries and the failed payment emails (Billing, Revenue recovery). Choose to cancel the subscription when all retries fail.
- Check Settings, Managed Payments in the Stripe Dashboard. When it is on, Stripe is the seller of record: it adds and remits tax and charges an extra 3.5%. When it is off, no tax is collected, and Stripe Tax can warn you as you near a threshold.
- The hosted services need their own sign-in before they can serve a subscriber. `ENTITLED` in `src/store.ts` lists the statuses that should be let in.
- Add rate limiting to `/checkout` in Cloudflare.
