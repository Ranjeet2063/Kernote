-- Optional accounts: every item, rule, notification, change-log entry, and
-- automation run belongs to a user. Rows created before accounts existed keep
-- user_id = '' and are invisible to every account.

CREATE TABLE users (
    id            TEXT PRIMARY KEY NOT NULL,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);

CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY NOT NULL,
    user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
);

CREATE INDEX idx_sessions_user ON sessions (user_id);
CREATE INDEX idx_sessions_expires ON sessions (expires_at);

ALTER TABLE items ADD COLUMN user_id TEXT NOT NULL DEFAULT '';
ALTER TABLE rules ADD COLUMN user_id TEXT NOT NULL DEFAULT '';
ALTER TABLE notifications ADD COLUMN user_id TEXT NOT NULL DEFAULT '';
ALTER TABLE change_log ADD COLUMN user_id TEXT NOT NULL DEFAULT '';
ALTER TABLE rule_runs ADD COLUMN user_id TEXT NOT NULL DEFAULT '';

CREATE INDEX idx_items_user ON items (user_id, updated_at);
CREATE INDEX idx_rules_user ON rules (user_id, created_at);
CREATE INDEX idx_notifications_user ON notifications (user_id, created_at DESC);
CREATE INDEX idx_change_log_user_seq ON change_log (user_id, seq);
CREATE INDEX idx_rule_runs_user ON rule_runs (user_id);
