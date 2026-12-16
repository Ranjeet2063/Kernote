---
name: kerno-api-contract
description: Add or change Kerno models, REST endpoints, sync payloads, and regenerate the OpenAPI contract and typed Angular client. Use when editing crates/core models/validation, crates/server handlers, or anything affecting openapi.json.
---

# Kerno API contract

Single source of truth: Rust types + `#[utoipa::path]` → `openapi.json` → `web/src/app/core/api.types.ts`. Never hand-edit either generated file.

## Files

- Wire models + `ToSchema`: `crates/core/src/models.rs`
- Validation + normalization: `crates/core/src/validation.rs` (call `normalize_and_validate` before persistence)
- Handlers + `#[utoipa::path]`: `crates/server/src/routes/{items,rules,notifications,sync,system}.rs`
- Route table: `crates/server/src/routes/mod.rs`
- Path/schema registration + `ApiDoc`: `crates/server/src/openapi.rs`
- Shared write logic: `crates/server/src/sync.rs`, SQL: `crates/server/src/repo.rs`
- Generated: `openapi.json`, `web/src/app/core/api.types.ts`
- Hand-written aliases: `web/src/app/core/api.models.ts` (add new schema aliases here if needed)

## Steps

1. Change the Rust model in `models.rs`; keep optional request fields as `Option<T>` (do **not** put a struct-level `#[serde(default)]` with `Option` fields: utoipa emits `default: null`, which makes openapi-typescript treat them as required).
2. Update `validation.rs` for bounds/normalization and unit tests.
3. Add/extend SQL mapping + repo helpers if the DB shape changes.
4. Add/update the handler. Always annotate:
   - `tag`, path, `params(...)` for every path/query param, `request_body = Type` for bodies.
   - `responses((status = 200, body = Type), ...)` including `ApiError` for 4xx.
5. Register new handler functions in `openapi.rs` `paths(...)` and new schemas in `components(schemas(...))`; add the route in `routes/mod.rs`.
6. Add aliases in `web/src/app/core/api.models.ts` only if the frontend consumes the new schema.
7. Regenerate and verify:

```bash
./scripts/generate-contract.sh
cargo test --workspace          # includes openapi.json freshness test
cd web && npm run check:api && npm run build
```

If the test says `openapi.json is stale`, rerun `./scripts/generate-contract.sh`.

## Rules

- Timestamps are UTC RFC 3339; DB strings are normalized with `util::ts(...)` (ms + `Z`).
- Error responses use `AppError` (JSON `{ code, message }`).
- Do not remove or rename existing JSON fields/endpoints without a migration/compat plan; offline clients rely on them.
- Sync contract changes must update `docs/sync-and-rules.md` and both Rust + web sync tests.
