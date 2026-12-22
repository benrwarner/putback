# putback accounts and billing

One optional $5 a month subscription for both hosted add-ons, cloud storage and cloud MCP access, using Stripe Billing. It is its own Cloudflare Worker with a D1 database. The self-hosted app does not import it or talk to it.

The hosted add-ons don't exist yet, so **don't open checkout to the public until they do**.

## How it works

- `/signin` emails a link. There are no passwords. A link works once, for 15 minutes, and a new address gets a new account.
- `/` shows the plan. Subscribing needs a signed-in account and redirects to Stripe-hosted Checkout.
- `/account` shows the subscription, opens Stripe's customer portal and manages access tokens.
- `GET /api/me` with `Authorization: Bearer pbk_...` says which account a token belongs to and whether it has paid. The hosted services will use `authenticate()` in `src/auth.ts`.
- `/oauth/authorize`, `/oauth/token`, `/oauth/register` and `/.well-known/oauth-authorization-server` let apps such as claude.ai connect by signing in (`src/oauth.ts`). `CLOUD_URLS` lists the cloud addresses they may ask for.
- `/account/email` changes the address, confirmed from the new one. `/account/delete` cancels the subscription, refunds the first payment if it was made in the last 14 days (`REFUND_DAYS`, matching the refund terms), erases the hosted data through the `CLOUD` service binding (`src/manage.ts`) and removes the account's rows. Stripe keeps its payment records.
- Only hashes of links, sessions and tokens are saved. Sign-in emails are limited per address, per network and per day (`LIMITS` in `src/auth.ts`).
- `/webhook` keeps the database in step with Stripe. It reads each subscription from Stripe again rather than trusting the event.

## Try it in a sandbox

Use keys from a [Stripe sandbox](https://docs.stripe.com/sandboxes). Never commit them or paste them in an issue or chat.

```
cd billing && npm ci
cp .dev.vars.example .dev.vars          # add STRIPE_SECRET_KEY
STRIPE_SECRET_KEY=sk_test_... npm run stripe:setup -- --price 500   # prices in cents
# copy the printed values into .dev.vars
npm run db:local && npm run dev
stripe listen --forward-to localhost:8787/webhook   # put its whsec_ value in .dev.vars
```

Open `localhost:8787/signin`. The email with your link is not sent: `wrangler dev` prints where it saved it. Pay with card `4242 4242 4242 4242`, any future date and any CVC.

## Deploy

```
npx wrangler d1 create putback-billing                        # only for a new account: put the id in wrangler.jsonc
npx wrangler d1 migrations apply putback-billing --remote
npx wrangler deploy
npx wrangler secret put STRIPE_SECRET_KEY
STRIPE_SECRET_KEY=... npm run stripe:setup -- --price 500 --webhook https://<worker address>/webhook
npx wrangler secret put STRIPE_WEBHOOK_SECRET                 # printed by the line above
```

To send sign-in links, onboard the domain of `EMAIL_FROM` in Cloudflare under Email Service, Email Sending. A subdomain keeps its mail records apart from your own mail. Sending to anyone but your own verified addresses needs the Workers Paid plan.

Put the printed price and portal values under `vars` in `wrangler.jsonc` and deploy again.

A live key does nothing until `ALLOW_LIVE` is `"true"`, and the setup script needs `--live`.

## Before going live

- In the Stripe Dashboard, turn on Smart Retries and the failed payment emails (Billing, Revenue recovery). Choose to cancel the subscription when all retries fail.
- Check Settings, Managed Payments in the Stripe Dashboard. When it is on, Stripe is the seller of record: it adds and remits tax and charges an extra 3.5%. When it is off, no tax is collected, and Stripe Tax can warn you as you near a threshold.
- `ENTITLED` in `src/store.ts` lists the statuses the hosted services let in.
- Add a privacy page.
- Add rate limiting to `/signin` and `/checkout` in Cloudflare.
