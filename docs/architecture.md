# Kerno architecture

Kerno is a local-first system split into three layers:

```text
┌──────────────────────────── Browser (Angular 22, zoneless, Tailwind 4) ────────────────────────────┐
│  Views (Notes, Due, Labels, Rules, Notifications)                                                  │
│        │ inject signals / call actions only (never HTTP or IndexedDB directly)                     │
│  KernoStore ── optimistic signals ── outbox (1 coalesced mutation per entity)                     │
│        │ atomic PersistPlan                 │ outboxRevision effect                               │
│  IndexedDB (items, rules, notifications,    ▼                                                      │
│             outbox, meta)             SyncService ── ApiClient ── /api/sync (GET pull / POST push) │
│  Service Worker (prod): app shell cache only; /api is never cached                                 │
└────────────────────────────────────────────────────────────────────────────────────────────────────┘
                                                   │ HTTP + JSON
┌──────────────────────────────────────────────────▼─────────────────────────────────────────────────┐
│  Axum API (kerno-server)                                                                           │
│   /api/sync  /api/items  /api/rules  /api/notifications  /api/health  /api/openapi.json           │
│        │ routes validate via kerno-core, then call shared write services in sync.rs               │
│  sync.rs ──► repo.rs ──► SQLite (single file, WAL)                                                │
│     │           ▲                                                                                  │
│     └── automations.rs (direct event rules, recurrence spawn)                                      │
│  scheduler loop ──► reminders, item_due rules, schedule rules ──► rule_runs / notifications       │
│  kerno-core: models + utoipa schemas, validation/normalization, pure rule engine                   │
└────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Workspace layout

| Path | Responsibility |
| --- | --- |
| `Cargo.toml` | Virtual workspace with `crates/core` and `crates/server`. Future `gtk-client` / `android` crates can be added as members without touching the server crate. |
| `crates/core` | No Axum/SQLx dependencies. Shared wire models (`ToSchema`), validation/normalization, pure automation evaluation, schedule bucket math, recurrence arithmetic, message rendering. Reusable by future native clients or tooling. |
| `crates/server` | Axum router, SQLx SQLite pool + embedded migrations, repositories, sync services, scheduler, background loop, OpenAPI generation, binary entrypoint. |
| `web` | Angular 22 standalone app with signals, IndexedDB, outbox sync, service worker app shell, component tests. |
| `openapi.json` | Generated OpenAPI 3.1 contract; served at `/api/openapi.json`. |
| `docs` | Architecture and sync/rules reference. |
| `.agents/skills` | Concise agent skills keyed to recurring changes. |
| `scripts/generate-contract.sh` | Rust → `openapi.json` → generated TypeScript types. |

## Backend modules

### `crates/core`

- `models.rs`: wire types for `Item`, `ItemWrite`, `Rule`, `RuleWrite`, `RuleConfig` (`RuleTrigger`, `RuleCondition`, `RuleAction`), `Notification`, `SyncRequest`, `SyncResponse`, `SyncMutation`, `SyncResult`, errors, health. All derive `utoipa::ToSchema`.
- `validation.rs`: `normalize_and_validate()` on `ItemWrite`, `RuleWrite`, `RuleConfig`. Normalizes titles/bodies/labels/checklists, enforces bounds and cross-field rules. Returns normalized values so persistence and rule matching share one definition of clean data.
- `rules.rs`: pure `trigger_matches`, `condition_matches`, `evaluate_rule`, `schedule_bucket`, `due_from_now`, `next_occurrence`, `render_message`. Unit tested without a database.

### `crates/server`

- `main.rs`: CLI (`--print-openapi`, `--help`, `--version`), env config, tracing, DB connect/migrate, scheduler spawn, TCP listener, graceful Ctrl+C shutdown.
- `lib.rs`: `AppState { pool }` and `build_app` (routes + permissive local CORS + HTTP tracing).
- `db.rs`: file pool with WAL, `synchronous=NORMAL`, foreign keys, 5s busy timeout, max one connection; in-memory helper for tests; `sqlx::migrate!("./migrations")`.
- `repo.rs`: row mapping, SELECT/INSERT/UPDATE helpers. Mutation helpers (`insert_item`, `update_item`, `soft_delete_item`, `insert_rule`, `update_rule`, `soft_delete_rule`, `insert_notification`, `set_notification_read`) own `version`/timestamp bumps and `change_log` insertion. Also hosts `claim_rule_run`.
- `sync.rs`: transaction-scoped write services shared by REST and sync:
  - `upsert_item_in_tx`: conflict checks, update/insert, fire label-added rules, spawn next recurring occurrence on `-> done`, fire completion rules.
  - `delete_item_in_tx`, `upsert_rule_in_tx`, `delete_rule_in_tx`: version-checked upserts/soft deletes, idempotent deletes.
  - `pull`: read-only cursor snapshot + changed entities.
  - `push`: validates/pushes mutations in order inside one transaction, aggregates per-mutation results, force-includes authoritative entities for conflicts/rejections, returns changes after `since`.
- `automations.rs`: `run_scheduler_tick` (reminders → due rules → schedule rules in one transaction), `spawn_next_occurrence`, direct hooks (`fire_item_completed`, `fire_labels_added`), and `execute_action` for all seven actions. `spawn_scheduler` ticks immediately then every interval (`MissedTickBehavior::Skip`).
- `routes/`: `system.rs`, `items.rs`, `rules.rs`, `notifications.rs`, `sync.rs`. Each handler carries its `#[utoipa::path]` annotation next to the code.
- `openapi.rs`: `ApiDoc` listing all paths/schemas/tags; `openapi_json()` renders once via `OnceLock`; tests verify core paths and freshness against `openapi.json`.
- `util.rs`: UTC timestamp truncation to milliseconds, fixed-width formatting `YYYY-MM-DDTHH:MM:SS.mmmZ`, parsing. Fixed-width storage strings make SQLite text comparisons chronological.

## SQLite schema

One local file (`kerno.db`, WAL mode). Five tables in `0001_initial.sql`:

### `items`

Typed columns: `id` (UUID PK), `kind` (`item`), `title`, `body`, `status` (`note|todo|done`), `pinned`, `archived`, `due_at`, `remind_at`, `recurrence` (`none|daily|weekly|monthly`), `version`, `created_at`, `updated_at`, `deleted_at`.

Bound JSON columns:
- `labels_json`: array, byte bound 8192, max 20 labels × 32 chars.
- `checklist_json`: array, byte bound 524288, max 100 entries × (id ≤ 64, text ≤ 500 chars).

Checks enforce enum domains, boolean flags, title/body length, at least one content field (title/body/non-empty checklist), and JSON validity/type/bounds. Partial indexes cover open/dated queries; `updated_at` is indexed.

### `rules`

`id`, `name` (1–120), `enabled`, `rule_config_json` (object, byte bound 131072), `version`, `created_at`, `updated_at`, `deleted_at`.

### `notifications`

`id`, nullable `rule_id` / `item_id`, `title`, `body`, `dedupe_key UNIQUE`, `created_at`, `read_at`, `deleted_at`. Generated only by reminders or `notify` actions.

### `rule_runs`

At-most-once firing ledger: `UNIQUE(rule_id, item_id, event_key)` with `item_id = ''` for schedule runs (SQLite treats NULLs as distinct in UNIQUE indexes).

### `change_log`

`seq INTEGER PRIMARY KEY AUTOINCREMENT`, `entity` (`item|rule|notification`), `entity_id`, `changed_at`. Indexed by `(entity, entity_id, seq)` and `seq`. All mutation helpers append one row per change; sync pulls rows whose `entity_id` has any log entry with `seq > since`.

### Connection model

The server pool uses **one connection**. HTTP handlers and the scheduler therefore serialize at the connection; there is no `SQLITE_BUSY_SNAPSHOT` upgrade race within the process, and a batch sync transaction cannot interleave with a scheduler tick. WAL still provides crash-safe durability and lets external read-only tools inspect the file. For a personal local app this is simpler and fast (microseconds–low milliseconds per transaction).

### Schema evolution

Migrations are embedded in the binary. Never edit a migration that has been applied to a real database; add `NNNN_name.sql`. `sqlx` records checksums in `_sqlx_migrations`. See `.agents/skills/kerno-migrations/SKILL.md`.

## OpenAPI contract flow

```text
Rust models + handler annotations
        │  cargo run -p kerno-server -- --print-openapi
        ▼
openapi.json  ──►  GET /api/openapi.json
        │  npm run generate:api  (openapi-typescript)
        ▼
web/src/app/core/api.types.ts   (generated, never hand-edited)
        │  type aliases
        ▼
web/src/app/core/api.models.ts  (hand-written aliases)  ──►  ApiClient, store, components
```

- `scripts/generate-contract.sh` does the whole pipeline and validates JSON before replacing `openapi.json`.
- `crates/server/src/openapi.rs` test fails if `openapi.json` differs from the generated document.
- `web npm run check:api` fails if `api.types.ts` is stale.
- `SyncRequest`/`SyncResponse`/`SyncMutation` and rule payloads are typed from the generated schemas; no duplicated contract interfaces exist in the frontend.

## Scheduler and automation runtime

`spawn_scheduler(pool, interval)` runs one tick immediately and then each interval. One tick is one transaction:

1. **Reminders**: open, non-archived items with `remind_at <= now` get a notification keyed `reminder:<item_id>:<remind_at>`, so each reminder timestamp notifies once. Moving `remind_at` later enables a new notification; completing/archiving suppresses it.
2. **Due rules**: open, non-archived items with `due_at <= now`, evaluated against enabled `item_due` rules in rule creation order. Each firing claims `rule_runs(rule_id, item_id, "due:<due_at>")`. A `reschedule` action changes `due_at`, so subsequent due rules for that item in the same pass see it as no longer due.
3. **Schedule rules**: for each enabled `schedule` rule, bucket = `floor(unix_seconds / (every_minutes * 60))`; claim `schedule:<bucket>` with `item_id = ''`; execute. A rule fires at most once per bucket, and missed buckets are not replayed.

Completion and label-added rules execute inside the direct write transaction (`upsert_item_in_tx`), not in the scheduler, so clients receive rule side effects in the same sync response. Actions never recursively fire completion/label triggers. See `docs/sync-and-rules.md` for the rule DSL and dedupe keys.

## Frontend architecture (`web/`)

### Runtime bootstrap

`app.config.ts`:
- `provideHttpClient()`, `provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling(...))`, and `{ provide: TitleStrategy, useClass: KernoTitleStrategy }` (route `title` values are dictionary keys such as `titles.notes`).
- `provideServiceWorker('ngsw-worker.js', { enabled: !isDevMode(), registrationStrategy: 'registerWhenStable:30000' })`.
- `provideAppInitializer`: resolves `ThemeService`, `I18nService`, `KernoStore`, and `SyncService` synchronously; sets `<html lang>` and the meta description from the dictionary; awaits `store.init()` (IndexedDB hydration), then calls `sync.start()`.
- `angular.json` loads `@fontsource-variable/dm-sans/wght.css` before `src/styles.css`, bundling DM Sans Variable (SIL OFL; license notice in `web/public/fonts/DM-SANS-LICENSE.txt`).

### Core services (`web/src/app/core`)

| File | Role |
| --- | --- |
| `api.types.ts` | Generated from `openapi.json`. |
| `api.models.ts` | Type aliases over generated schemas. |
| `api.client.ts` | `pull(since)` / `push(request)` via `HttpClient`; maps `HttpErrorResponse` to `ApiRequestError` with localized status/code/message. |
| `kerno-db.ts` | IndexedDB `kerno` v1: `items`, `rules`, `notifications` (keyPath `id`), `outbox` (keyPath `key`), `meta` (keyPath `key`). Atomic `write(PersistPlan)` starts IDB requests synchronously. Falls back to in-memory if IndexedDB is unavailable. |
| `i18n.service.ts` + `src/app/i18n/en.json` | Flat-key JSON dictionary for all UI strings, `t(key, params)` interpolation, localized date/duration/rule summaries. New languages = another JSON dictionary registered in `DICTIONARIES`. Route `title` values are keys resolved by `title.strategy.ts`. |
| `theme.service.ts` | System-first light/dark preference (`system` writes no `data-theme`; `light`/`dark` override stored in `localStorage` under `kerno.theme`) and dynamic `theme-color` meta. |
| `search.service.ts` | Global notes/labels search query shared by the top app bar and Notes page. |
| `kerno-store.ts` | Signals + optimistic actions + outbox coalescing + `applySync(response, pushed)`. |
| `sync.service.ts` | Single-flight sync loop, 350ms debounce after local mutations, 15s visible-tab poll, focus/visibility/online triggers, exponential retry (2s→30s cap), cursor-ahead auto full-resync. |
| `item-utils.ts` | Normalization mirroring Rust validation, local datetime input helpers, schedule anchors, action/trigger helpers. All display formatting and rule summaries live in `I18nService`. |
| `editor.service.ts` | Global item editor state (`openNew(prefill)`, `openEdit(item snapshot)`, `close()`). |

### IndexedDB stores and signals

- Signals (`_items`, `_rules`, `_notifications`, `_outbox`, `_cursor`, `_lastSyncedAt`) are the reactive UI source after boot; IndexedDB is the durable source across reloads.
- Every local action computes new optimistic state and calls `db.write(plan)` atomically for entity + outbox (and possibly deletes/meta) before any network request. `db.write` opens the transaction and issues requests synchronously; signals update immediately after.
- `outbox` has one entry per entity key (`item:<uuid>`, `rule:<uuid>`, `notification:<uuid>`) with a random `token`, entity, entityId, `baseVersion`, generated `SyncMutation`, and monotonic `queuedAt` (preserves push order).
- `outboxRevision` increments only on local outbox changes, driving `SyncService` debounce. `applySync` never bumps it (avoids sync loops); `SyncService` schedules a follow-up pass if pending entries remain after a push.

### Local actions

- `createItem`/`replaceItem`/`deleteItem`, convenience actions `toggleDone`, `togglePin`, `toggleChecklistEntry`, `setArchived`. Creating/editing normalizes locally, sets `version: 0` for new items (server version otherwise), updates `updated_at`, and queues `upsert_item` with `base_version` from the existing outbox entry or the item's server version (`null` for new).
- Deleting a never-synced entity hard-removes it and cancels its outbox entry. Deleting a synced entity writes a local tombstone and queues `delete_item` with the stored base version.
- Rule actions mirror items (`createRule`, `updateRule`, `toggleRuleEnabled`, `deleteRule`).
- Notifications mark read/unread locally and queue `mark_notification_read`; mark-all loops the unread list (each entry coalesces independently).

### Applying a sync response (`applySync`)

1. Snapshot current maps from signals.
2. Resolve `response.results` by `mutation_index` against the pushed snapshot and the *current* outbox:
   - `applied` + matching token → remove pending entry; response entity applies.
   - `applied` + token mismatch (edited during flight) → keep newer optimistic entity, rebase pending mutation's `base_version` to `result.version`, response entity is skipped.
   - `applied` + pending missing (new local entity hard-deleted during flight) → queue a compensating delete at `result.version`; response entity is skipped.
   - `conflict`/`rejected` → drop pending entry; server state wins.
3. Apply response arrays unless an outbox entry remains for that entity key.
4. For conflict/rejected results whose entity is absent from response arrays, delete the local entity (server does not have it).
5. Diff old vs new maps, write only changed entries/deletes + outbox + meta (`cursor`, `last_synced_at`) in one IndexedDB readwrite transaction.
6. Update signals; await IDB completion.

### Views and components

- `app.html` / `app.ts` (Keep-inspired Material 3 shell):
  - Top app bar: brand, global search (`SearchService`) — always visible pill field on desktop, icon expands to a search bar on mobile — and notification bell with unread badge. **No sync state or sync button in the chrome**; sync lives only in Settings.
  - Desktop: permanent left navigation drawer (Notes, Due & reminders, Labels, Automation rules, Settings) with tonal pill active state. Mobile: 5-tab Material navigation bar (Notes, Due, Labels, Rules, Settings) with a pill indicator and safe-area padding.
  - Global extended FAB “New note” (`ItemEditorService.openNew()`) shown only on note-list routes (`/notes`, `/due`, `/labels`), hidden on Rules and Settings.
- `features/notes/notes-page.ts`: URL-driven filters (`?label=`, `?archived=1`), horizontally scrollable filter chips, active notes pinned-first then updated desc in a masonry/column grid (`.notes-grid`: 1 column mobile, 2 from `md`, 3 from `2xl`), collapsed Completed `<details>`, tonal empty states. Search comes from the top app bar.
- `features/notes/quick-capture.ts`: elevated rounded composer; textarea + pinned Save button; scrollable chip row for Task, Reminder, Checklist, Labels with inline tonal panels. Ctrl/Cmd+Enter saves. Pending labels/checklist drafts fold into the payload. No title required; new notes start as notes unless marked Task/Reminder/dated.
- `features/notes/item-card.ts`: Keep-style tonal card. Checkbox only for `todo|done`; title/body button opens editor; inline checklist preview (4 + more); rounded badges for due/reminder/recurrence/labels with overdue styling; pin button.
- `features/notes/item-editor.ts`: Material dialog/bottom sheet (`rounded-[28px]`) for new and existing notes, editing title, body, status (segmented), due, reminder, recurrence, labels, checklist entries, pin, archive, and delete confirmation. Auto-promotes to `todo` when a date is set, disables Note while dates exist, clears recurrence when dates are cleared.
- `features/due/due-page.ts`: open dated notes grouped Overdue / Today / Upcoming, earliest first, 30s clock refresh. Grouping uses `due_at ?? remind_at`, so a reminder that already fired does not make a task due tomorrow look overdue; items with only a past reminder are overdue.
- `features/labels/labels-page.ts`: label cards (2-column grid on `sm+`) derived from non-archived notes with counts; links to `/notes?label=...`.
- `features/rules/rules-page.ts` + `rule-editor.ts`: tonal rule cards with summaries from `I18nService.ruleConfigSummary`, Material switch, edit/delete confirmation; Material dialog editor covers all triggers/conditions/actions with schedule-aware action options and validation. Option `<select>`s using `@for` bind `[selected]` per option so initial edit values display correctly.
- `features/notifications/notifications-panel.ts`: Material side sheet listing notifications newest first, unread styling, per-item toggle and “Mark all read”.
- `features/settings/settings-page.ts` (`/settings`): the only place sync messages are shown (status pill, pending count, last synced/detail/error, “Sync now”), plus Appearance (System/Light/Dark segmented theme control + automatic hint), Language card (current dictionary language + explanation), Data & storage (stat tiles for notes/tasks, labels, rules, notifications; IndexedDB status; local JSON backup export), and About (version, OpenAPI contract link).
- `ui/icon.ts`: inline rounded 24×24 stroke icon component, including new icons for settings, theme, language, storage, download, info, search navigation, and contrast.

### Styling and accessibility

- Tailwind CSS 4 via `.postcssrc.json` (`@tailwindcss/postcss`) and `@import 'tailwindcss'` in `styles.css`.
- **Material 3 tokens**: CSS custom properties in `:root` use `light-dark()` with `color-scheme: light dark`; `@theme inline` exposes semantic utilities (`bg-surface`, `bg-surface-lowest`, `bg-surface-low`, `bg-surface-container`, `text-on-surface`, `text-on-surface-variant`, `bg-primary`, `bg-primary-container`, `bg-secondary-container`, `bg-error-container`, `border-outline-variant`, …). Components never use fixed stone/emerald/red palette classes.
- **Automatic dark mode**: `system` preference leaves `data-theme` unset so `prefers-color-scheme` selects the dark values; `ThemeService` can set `data-theme="light"|"dark"` for a per-device override, persisted in `localStorage` (`kerno.theme`) and pre-applied by an inline script in `index.html`. Elevation shadows adapt for dark surfaces. Status bar `theme-color` meta updates with the effective theme.
- **DM Sans Variable** (open-source geometric sans, SIL OFL, chosen for a friendly Keep-like feel instead of Roboto) is bundled through `@fontsource-variable/dm-sans/wght.css`; no external font CDN. The service worker precaches `/media/*.woff2` alongside the app shell so offline reloads keep the typography.
- Shared component classes: rounded-full Material buttons (`btn-primary`, `btn-tonal`, `btn-secondary`, `btn-ghost`, `btn-text`, `btn-danger`), `icon-btn`, filled `field`/`search-field`, `card`/tonal surfaces, Material filter `chip-*`, rounded `badge-*`, `label-chip`, drawer/tab navigation, `fab`, `icon-tile*`, `elevation-*`.
- Layout/responsive: header and main share a `max-w-[1440px]` wrapper; drawer is `w-60`, desktop header brand column is `md:w-60` with no gap so the search pill aligns with main content; main uses `px-4 sm:px-6`; cards use a masonry column grid on wide screens; mobile bottom nav reserves `pb-36` for FAB clearance; dialogs become bottom sheets with 28px top radius.
- Keyboard/AT: skip link, semantic landmarks/headings, visible primary focus outlines, `aria-pressed` toggles, `role="switch"` rule switches, labeled icon buttons, `role="alert"` errors, Escape closes dialogs, body scroll lock while overlays are open.
- All visible text, aria-labels, placeholders, native dialog errors, sync error messages, browser titles, and empty states come from `src/app/i18n/en.json`. Only the brand name “Kerno” and the “99+” badge are literal.

## Key trade-offs and known limits

- **Server-wins conflicts.** Optimistic concurrency protects against silent overwrites; a conflicted local edit is discarded in favor of the server entity. There is no merge UI.
- **No auth.** Local/trusted-network use only. The permissive CORS layer is for local development.
- **One action per rule.** Rules are intentionally simple (`trigger -> AND conditions -> one action`). Multiple rules can share a trigger to compose behavior.
- **Scheduler resolution.** Reminders/rules fire on the next tick (default 15s, configurable). Web notification visibility also depends on the 15s poll or focus/manual sync. There is no push/WebSocket channel yet.
- **At-most-once ledger growth.** `rule_runs` grows one row per schedule bucket or due timestamp; rows are tiny and never pruned automatically because due dedupe depends on them.
- **Schedule buckets are epoch-aligned**, not wall-clock aligned: an `every_minutes = 1440` rule fires at 00:00 UTC, not local midnight.
- **Recurrence is calendar-simple.** Daily = +24h, weekly = +7d, monthly = `checked_add_months(1)` (day clamping per chrono); next dates are always after both the previous base and now.
- **No offline shell in dev mode.** Service worker is disabled under `isDevMode`; test offline reload with the production build served over HTTP(S) (not `file://`).
- **API base URL is `/api`.** Dev uses `proxy.conf.json`; production needs a reverse proxy/static host forwarding `/api`.
- **Axum JSON/query extractor rejections** (malformed JSON, wrong query type) occur before handlers and return Axum's default 400/422 body rather than `ApiError`; valid requests use the documented error schema.

## Adding future clients

- Rust GTK client: add a workspace member (e.g. `crates/gtk-client`) depending on `kerno-core` for models/validation/rule summaries; talk to the same `/api/sync` protocol or share the database read-only. No server or contract breakage needed.
- Android/native client: implement the same cursor + outbox semantics against `openapi.json`; entity IDs are client-generated UUIDs, timestamps are UTC RFC 3339.
- New endpoints/models: follow `.agents/skills/kerno-api-contract/SKILL.md` and regenerate the contract.
