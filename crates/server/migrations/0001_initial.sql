-- Kerno initial schema.
-- Timestamps are stored as normalized UTC RFC 3339 strings (millisecond
-- precision, trailing `Z`) so lexicographic comparisons are chronological.
-- JSON columns are bounded and validated with SQLite's built-in JSON1 checks.

CREATE TABLE items (
    id             TEXT PRIMARY KEY NOT NULL,
    kind           TEXT NOT NULL DEFAULT 'item' CHECK (kind IN ('item')),
    title          TEXT CHECK (title IS NULL OR length(title) BETWEEN 1 AND 200),
    body           TEXT CHECK (body IS NULL OR length(body) BETWEEN 1 AND 20000),
    status         TEXT NOT NULL DEFAULT 'note' CHECK (status IN ('note', 'todo', 'done')),
    pinned         INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    archived       INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    labels_json    TEXT NOT NULL DEFAULT '[]' CHECK (
        json_valid(labels_json)
        AND json_type(labels_json) = 'array'
        AND length(CAST(labels_json AS BLOB)) <= 8192
    ),
    checklist_json TEXT NOT NULL DEFAULT '[]' CHECK (
        json_valid(checklist_json)
        AND json_type(checklist_json) = 'array'
        AND length(CAST(checklist_json AS BLOB)) <= 524288
    ),
    due_at         TEXT,
    remind_at      TEXT,
    recurrence     TEXT NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none', 'daily', 'weekly', 'monthly')),
    version        INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL,
    deleted_at     TEXT,
    CHECK (title IS NOT NULL OR body IS NOT NULL OR json_array_length(checklist_json) > 0)
);

CREATE INDEX idx_items_status ON items (status) WHERE deleted_at IS NULL;
CREATE INDEX idx_items_due_at ON items (due_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_items_remind_at ON items (remind_at) WHERE deleted_at IS NULL;
CREATE INDEX idx_items_updated_at ON items (updated_at);

CREATE TABLE rules (
    id               TEXT PRIMARY KEY NOT NULL,
    name             TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    enabled          INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    rule_config_json TEXT NOT NULL CHECK (
        json_valid(rule_config_json)
        AND json_type(rule_config_json) = 'object'
        AND length(CAST(rule_config_json AS BLOB)) <= 131072
    ),
    version          INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_at       TEXT NOT NULL,
    updated_at       TEXT NOT NULL,
    deleted_at       TEXT
);

CREATE INDEX idx_rules_enabled ON rules (enabled) WHERE deleted_at IS NULL;

CREATE TABLE notifications (
    id         TEXT PRIMARY KEY NOT NULL,
    rule_id    TEXT,
    item_id    TEXT,
    title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    body       TEXT CHECK (body IS NULL OR length(body) <= 4000),
    dedupe_key TEXT UNIQUE,
    created_at TEXT NOT NULL,
    read_at    TEXT,
    deleted_at TEXT
);

CREATE INDEX idx_notifications_created_at ON notifications (created_at DESC);
CREATE INDEX idx_notifications_item_id ON notifications (item_id);

-- At-most-once ledger for automation firings. `item_id` uses '' for schedule
-- rules so the UNIQUE constraint works (SQLite treats NULLs as distinct).
CREATE TABLE rule_runs (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_id   TEXT NOT NULL,
    item_id   TEXT NOT NULL DEFAULT '',
    event_key TEXT NOT NULL,
    fired_at  TEXT NOT NULL,
    UNIQUE (rule_id, item_id, event_key)
);

-- Monotonic change feed backing incremental sync cursors.
CREATE TABLE change_log (
    seq        INTEGER PRIMARY KEY AUTOINCREMENT,
    entity     TEXT NOT NULL CHECK (entity IN ('item', 'rule', 'notification')),
    entity_id  TEXT NOT NULL,
    changed_at TEXT NOT NULL
);

CREATE INDEX idx_change_log_entity ON change_log (entity, entity_id, seq);
CREATE INDEX idx_change_log_seq ON change_log (seq);
