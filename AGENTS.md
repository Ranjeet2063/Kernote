# Kerno agent guide

Kerno is a Rust + SQLite local backend with an Angular offline-first web client. All code, docs, and skills are in English.

## Fast commands

```bash
cargo test --workspace                         # core + server tests (includes contract freshness)
cargo clippy --workspace --all-targets -- -D warnings
./scripts/generate-contract.sh                 # regenerate openapi.json + web/src/app/core/api.types.ts
cargo run -p kerno-server                      # API on 127.0.0.1:8787, DB kerno.db
cd web && npm start                            # Angular dev server on 4300 with /api proxy
cd web && npm test && npm run build            # vitest + production build
```

## Where things live

- `crates/core/src/models.rs`: wire models + utoipa schemas.
- `crates/core/src/validation.rs`: normalization + bounds shared by REST and sync.
- `crates/core/src/rules.rs`: pure rule trigger/condition evaluation, schedule buckets, recurrence math.
- `crates/server/src/repo.rs`: SQLite reads/writes + change_log bookkeeping.
- `crates/server/src/sync.rs`: upserts/deletes, tombstones, automation hooks, batch sync.
- `crates/server/src/automations.rs`: reminder/due/schedule scheduler + action execution.
- `crates/server/src/auth.rs` + `routes/auth.rs`: Argon2 passwords, hashed 30-day bearer sessions, `AuthUser` extractor.
- `crates/server/src/routes/`: Axum handlers with `#[utoipa::path]`; every data handler takes `auth: AuthUser` and passes `&auth.id` to user-scoped repo/sync calls.
- `crates/server/migrations/`: embedded SQLx migrations (never edit an applied migration in production).
- `web/src/app/core/`: generated API types (`api.types.ts`), IndexedDB, optimistic store/outbox, sync, optional accounts (`auth.service.ts`), i18n, theme/accent, browser notifications.
- `web/src/app/features/`: Notes/Quick capture/Item card/Editor, Due, Labels, Rules, Notifications.
- `docs/`: architecture and sync/rules reference.

## Strict rules

1. Never hand-edit `openapi.json` or `web/src/app/core/api.types.ts`. Change Rust and run `./scripts/generate-contract.sh`.
2. Never hand-edit an existing migration that has shipped; add `crates/server/migrations/NNNN_name.sql` and run `cargo test`.
3. Any write that sync clients must see must call `repo::record_change` (the existing `insert_*`/`update_*`/`soft_delete_*` helpers already do).
4. Item mutations go through `repo::insert_item` / `update_item` (version bump, updated_at, change_log) inside a transaction.
5. Rule actions never recursively fire completion/label triggers; keep it that way to avoid automation loops.
6. Frontend reads/writes IndexedDB first via `KernoStore`; never call REST item/rule CRUD directly from components. The only network path is `SyncService` → `/api/sync`.
7. When changing sync or outbox behavior, update `web/src/app/core/kerno-store.ts`, tests in `kerno-store.spec.ts`, and `docs/sync-and-rules.md`.
8. All `/api/sync`, `/api/items`, `/api/rules`, `/api/notifications` endpoints require `Authorization: Bearer <token>`. Never call them from the guest UI: `SyncService` only runs when `AuthService.isAuthenticated()`. New synced tables/functions must be `user_id`-scoped.
9. Keep sync messages only in Settings; keep developer/architecture copy out of normal UI; all visible text goes in `web/src/app/i18n/en.json`.

## Skills

Read the matching skill before editing:

- `.agents/skills/kerno-api-contract/SKILL.md` — endpoints, models, OpenAPI, generated client.
- `.agents/skills/kerno-migrations/SKILL.md` — SQLite schema changes.
- `.agents/skills/kerno-automation-rules/SKILL.md` — triggers, conditions, actions, scheduler.
- `.agents/skills/kerno-offline-sync/SKILL.md` — IndexedDB, outbox, incremental sync.
- `.agents/skills/kerno-frontend-ui/SKILL.md` — Angular views, Tailwind, accessibility.
