---
name: kernote-migrations
description: Add or change the Kernote SQLite schema safely using SQLx migrations embedded in crates/server. Use when adding tables, columns, indexes, checks, or JSON bounds.
---

# Kernote SQLite migrations

SQLite is a single local file in WAL mode. Migrations are embedded with `sqlx::migrate!("./migrations")` and run at startup by `crates/server/src/db.rs`.

## Files

- Migrations: `crates/server/migrations/NNNN_name.sql` (currently up to `0004_email_verification.sql`)
- Connection/migration runner: `crates/server/src/db.rs`
- Row mapping + mutations: `crates/server/src/repo.rs`
- Domain fields: `crates/core/src/models.rs`

## Steps

1. Never edit `0001_initial.sql` once a DB using it exists (checksum mismatch fails startup). Create `crates/server/migrations/0002_<verb>.sql`; use `ALTER TABLE ... ADD COLUMN` or table-rebuild pattern for SQLite.
2. Keep the hybrid schema:
   - Typed columns for filtering/sorting/status/version/sync (`id`, `kind`, `title`, `body`, `status`, `pinned`, `archived`, `due_at`, `remind_at`, `recurrence`, `version`, `created_at`, `updated_at`, `deleted_at`).
   - Bounded JSON (`*_json`) only for variable nested data; always add `json_valid(x)`, a `json_type(x)` check, and a byte bound using `length(CAST(x AS BLOB)) <= N`.
3. Update `repo.rs`:
   - `item_from_row` / `rule_from_row` / `notification_from_row`.
   - INSERT/UPDATE statements + `.bind(...)` in the same order as columns.
   - Backfill/select defaults for new columns.
   - Every mutation visible to sync must call `record_change(conn, entity, id, now)`.
4. If the column is part of the API, update core models, validation, handlers, and run `./scripts/generate-contract.sh` (see `kernote-api-contract` skill).
5. Add/adjust a migration test or fixture in `crates/server/tests/api.rs`; tests use in-memory SQLite via `db::connect_in_memory()`.

## Verify

```bash
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
```

## Gotchas

- JSON bounds must cover worst-case UTF-8: checklist `<= 524288` bytes, rule config `<= 131072`, labels `<= 8192`.
- `change_log.seq` is `INTEGER PRIMARY KEY AUTOINCREMENT`; never reuse/reset it, sync cursors depend on monotonic values.
- `rule_runs` `UNIQUE(rule_id, item_id, event_key)` uses `''` (not NULL) for schedule runs so dedupe works.
- The pool uses one connection on purpose to serialize HTTP + scheduler transactions; do not raise it casually without handling `SQLITE_BUSY_SNAPSHOT`.
- Soft delete = set `deleted_at`, bump `version`, update `updated_at`; never hard-delete synced rows.
