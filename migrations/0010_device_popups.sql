-- Pop-up notifications on a person's own devices (Web Push).
CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  -- Everything up to these times has been shown on this device. Matches follow the person's alert frequency.
  notices_until TEXT NOT NULL,
  matches_until TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_push_user ON push_subscriptions(user_id);
CREATE INDEX idx_push_checked ON push_subscriptions(checked_at);

-- The key that proves pop-ups come from this site. Made by the Worker the first time it is needed.
CREATE TABLE push_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  public_key TEXT NOT NULL,
  private_jwk TEXT NOT NULL,
  created_at TEXT NOT NULL
);
