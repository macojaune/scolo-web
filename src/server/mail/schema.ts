export const mailSchema = [
  `CREATE TABLE IF NOT EXISTS scolo_email_subscriptions (
    id TEXT PRIMARY KEY NOT NULL,
    player_id TEXT NOT NULL REFERENCES scolo_players(id),
    category TEXT NOT NULL CHECK(category IN ('wins','news')),
    address_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    accepted_at INTEGER NOT NULL,
    revoked_at INTEGER
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS scolo_email_active
    ON scolo_email_subscriptions(player_id,category) WHERE revoked_at IS NULL`,
  `CREATE TABLE IF NOT EXISTS scolo_email_outbox (
    id TEXT PRIMARY KEY NOT NULL,
    subscription_id TEXT NOT NULL REFERENCES scolo_email_subscriptions(id),
    player_id TEXT NOT NULL REFERENCES scolo_players(id),
    kind TEXT NOT NULL CHECK(kind IN ('win','reminder','announcement')),
    event_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    due_at INTEGER NOT NULL,
    attempted_at INTEGER,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','accepted','failed','unknown','skipped')),
    receipt TEXT,
    UNIQUE (player_id,kind,event_id)
  )`,
  'CREATE INDEX IF NOT EXISTS scolo_email_due ON scolo_email_outbox(status,due_at)',
  'CREATE INDEX IF NOT EXISTS scolo_email_frequency ON scolo_email_outbox(player_id,attempted_at)',
]
