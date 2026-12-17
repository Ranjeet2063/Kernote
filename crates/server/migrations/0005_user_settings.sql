-- Account-scoped appearance settings synced across devices, plus change-log
-- support for the new `settings` entity. The change_log table is rebuilt to
-- extend its entity CHECK constraint while preserving existing sequence values.

CREATE TABLE user_settings (
    user_id    TEXT PRIMARY KEY NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    theme      TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
    accent     TEXT NOT NULL DEFAULT 'emerald' CHECK (
        accent IN ('emerald', 'blue', 'violet', 'rose', 'amber')
    ),
    version    INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_at TEXT NOT NULL
);

CREATE TABLE change_log_new (
    seq        INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    TEXT NOT NULL DEFAULT '',
    entity     TEXT NOT NULL CHECK (entity IN ('item', 'rule', 'notification', 'settings')),
    entity_id  TEXT NOT NULL,
    changed_at TEXT NOT NULL
);

INSERT INTO change_log_new (seq, user_id, entity, entity_id, changed_at)
SELECT seq, user_id, entity, entity_id, changed_at FROM change_log;

DROP TABLE change_log;
ALTER TABLE change_log_new RENAME TO change_log;

CREATE INDEX idx_change_log_entity ON change_log (entity, entity_id, seq);
CREATE INDEX idx_change_log_seq ON change_log (seq);
CREATE INDEX idx_change_log_user_seq ON change_log (user_id, seq);

DELETE FROM sqlite_sequence WHERE name = 'change_log';
INSERT INTO sqlite_sequence (name, seq)
SELECT 'change_log', COALESCE(MAX(seq), 0) FROM change_log;
