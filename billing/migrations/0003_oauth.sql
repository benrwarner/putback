-- Sign-in for apps such as claude.ai, which cannot be handed a token by hand.
-- A connection is a row in tokens like any other, so it is listed and revoked on the account page.
ALTER TABLE tokens ADD COLUMN client_id TEXT;
ALTER TABLE tokens ADD COLUMN refresh_hash TEXT;
ALTER TABLE tokens ADD COLUMN expires_at INTEGER;
CREATE UNIQUE INDEX tokens_refresh ON tokens(refresh_hash);

-- Apps that registered themselves. One that publishes its own details at an https address is not stored.
CREATE TABLE oauth_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  redirect_uris TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX oauth_clients_created ON oauth_clients(created_at);

CREATE TABLE oauth_codes (
  hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  client_id TEXT NOT NULL,
  name TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
