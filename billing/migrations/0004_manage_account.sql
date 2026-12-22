-- Emailed links can also confirm a new address or a deletion. Both are NULL for a sign-in link.
ALTER TABLE login_links ADD COLUMN purpose TEXT;
ALTER TABLE login_links ADD COLUMN account_id TEXT;

-- Only the random id, so that Stripe's late events about a deleted account are accepted and ignored.
CREATE TABLE deleted_accounts (
  id TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL
);
