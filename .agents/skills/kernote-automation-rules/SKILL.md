---
name: kernote-automation-rules
description: Add or change Kernote automation triggers, conditions, actions, reminders, recurrence, or scheduler behavior. Use when touching rules.rs, automations.rs, rule validation, or the rule editor.
---

# Kernote automation rules

Model: `trigger -> condition -> action`. Direct writes fire `item_completed` and `label_added` synchronously in the same transaction. The background loop fires reminders, `item_due`, and `schedule` rules. Actions never recursively fire completion/label triggers.

## Files (touch all that apply)

- Wire types (`RuleTrigger`, `RuleCondition`, `RuleAction`, `RuleConfig`): `crates/core/src/models.rs`
- Validation/bounds/normalization: `crates/core/src/validation.rs`
- Pure evaluation, schedule buckets, recurrence math, weekday reminder helpers (`align_reminder_weekday`, `next_weekday_reminder`, `reminder_weekday_at`): `crates/core/src/rules.rs` (+ unit tests there)
- SQLite execution + scheduler tick: `crates/server/src/automations.rs`
- Direct-write hooks + recurrence spawn: `crates/server/src/sync.rs` (`upsert_item_in_tx`)
- Rule runs/notifications/dedupe SQL: `crates/server/src/repo.rs`
- Item label colors + weekday reminder fields: `Item.label_colors`, `Item.remind_weekdays`, `Item.remind_utc_offset_minutes` (migration `0003_label_colors_and_weekday_reminders.sql`); `automations.rs` advances weekday reminders after firing and copies label colors when cloning/spawning.
- OpenAPI + generated TS: run `./scripts/generate-contract.sh`
- Rule editor UI + labels/options: `web/src/app/features/rules/rule-editor.ts`
- Human summaries + action/trigger helpers: `web/src/app/core/item-utils.ts` (`ruleConfigSummary`, `ruleTriggerSummary`, `ruleActionSummary`, `actionRequiresSource`)

## Steps

1. Add/extend enum variants in `models.rs` (internally tagged `type` + `snake_case`) and docs comments for OpenAPI.
2. Add validation in `RuleConfig::normalize_and_validate` (`validation.rs`): bounds, text cleaning, schedule-vs-action compatibility.
3. Add pure matching in `rules.rs` if it affects trigger/condition evaluation or date arithmetic. Keep it deterministic and unit-tested.
4. Execute the action in `automations.rs::execute_action`:
   - Source-dependent actions use `repo::item_to_write` + `repo::update_item` (bumps version + change_log) or `repo::insert_item` for new items.
   - New items should be created with validated/normalized fields.
5. Ensure at-most-once behavior:
   - Direct events claim `rule_runs` with keys `completed:<trigger_version>` and `label:<lowercase>:<trigger_version>`.
   - Due rules use `due:<RFC3339 due_at>`; schedule rules use `schedule:<bucket>` with `item_id = ''`.
   - Reminder + rule notifications dedupe via `notifications.dedupe_key` / `rule_runs`.
6. Update `web/src/app/features/rules/rule-editor.ts` fields, options, build logic, and `item-utils.ts` summaries.
7. Add/extend Rust integration tests in `crates/server/tests/api.rs` for firing, dedupe, and non-recursion.
8. Regenerate contract: `./scripts/generate-contract.sh`; run `cargo test --workspace` and `cd web && npm test && npm run build`.

## Invariants

- Schedule triggers: empty condition, only `create_item` / `notify` actions.
- Delays: whole minutes, `1..=2_628_000`; schedule `every_minutes`: `1..=43_200`.
- `{{title}}` in notify messages expands to the source item title or the rule name.
- `title_contains` condition searches title + body, case-insensitively.
- Completing a recurring item spawns the next open occurrence (checklist reset, next dates after both base and now) before completion rules fire.
- A reschedule due rule stops later due rules for that same item because it is no longer due; keep rule creation order deterministic (`created_at`, `id`).
- Weekday reminders (`remind_weekdays` + fixed `remind_utc_offset_minutes`) advance `remind_at` to the next selected local weekday/time strictly after `now` inside the reminder tick; validation aligns initial `remind_at` to a selected weekday. `clone_item`/`create_item` clear weekday fields; `clone_item` and recurring spawn copy `label_colors`.
