CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  customer_id TEXT UNIQUE,
  created_at INTEGER NOT NULL
);

-- One row per attempt to subscribe, saved before Stripe is called.
CREATE TABLE checkouts (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  plan TEXT NOT NULL,
  params TEXT NOT NULL,
  session_id TEXT,
  open INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX checkouts_one_open ON checkouts(account_id, plan) WHERE open = 1;

CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  plan TEXT NOT NULL,
  status TEXT NOT NULL,
  period_end INTEGER,
  ends_at INTEGER,
  synced_at INTEGER NOT NULL
);
CREATE INDEX subscriptions_account ON subscriptions(account_id);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  processed_at INTEGER NOT NULL
);
