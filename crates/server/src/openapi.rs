//! OpenAPI 3.1 contract generated from handler annotations and core schemas.
//!
//! `cargo run -p kerno-server -- --print-openapi > openapi.json` writes the
//! contract consumed by `web/` (`npm run generate:api`).

use std::sync::OnceLock;

use utoipa::OpenApi;

use crate::routes;

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Kerno API",
        version = env!("CARGO_PKG_VERSION"),
        description = "Local-first backend for Kerno: unified notes/tasks, exact reminders, declarative automation rules, and incremental offline sync. No authentication; bind to localhost or a trusted personal network."
    ),
    tags(
        (name = "system", description = "Health and OpenAPI contract"),
        (name = "items", description = "Unified notes/todos with optional task, reminder, and recurrence fields"),
        (name = "rules", description = "Declarative trigger -> condition -> action automation rules"),
        (name = "notifications", description = "Reminder and automation notifications"),
        (name = "sync", description = "Incremental offline sync with optimistic concurrency")
    ),
    paths(
        routes::system::health,
        routes::system::openapi_spec,
        routes::items::list_items,
        routes::items::create_item,
        routes::items::get_item,
        routes::items::put_item,
        routes::items::delete_item,
        routes::rules::list_rules,
        routes::rules::create_rule,
        routes::rules::get_rule,
        routes::rules::put_rule,
        routes::rules::delete_rule,
        routes::notifications::list_notifications,
        routes::notifications::update_notification,
        routes::sync::pull_sync,
        routes::sync::push_sync
    ),
    components(schemas(
        kerno_core::ChecklistEntry,
        kerno_core::Item,
        kerno_core::ItemKind,
        kerno_core::ItemStatus,
        kerno_core::ItemWrite,
        kerno_core::Recurrence,
        kerno_core::Rule,
        kerno_core::RuleWrite,
        kerno_core::RuleConfig,
        kerno_core::RuleTrigger,
        kerno_core::RuleCondition,
        kerno_core::RuleAction,
        kerno_core::Notification,
        kerno_core::NotificationUpdate,
        kerno_core::SyncEntity,
        kerno_core::SyncMutation,
        kerno_core::SyncRequest,
        kerno_core::SyncResponse,
        kerno_core::SyncResult,
        kerno_core::SyncOutcome,
        kerno_core::HealthResponse,
        kerno_core::ApiError
    ))
)]
pub struct ApiDoc;

/// Pretty-printed OpenAPI document, generated once per process.
pub fn openapi_json() -> &'static str {
    static DOCUMENT: OnceLock<String> = OnceLock::new();
    DOCUMENT.get_or_init(|| {
        ApiDoc::openapi()
            .to_pretty_json()
            .expect("OpenAPI document must serialize")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn document_is_valid_and_contains_core_paths() {
        let value: serde_json::Value = serde_json::from_str(openapi_json()).unwrap();
        assert_eq!(value["openapi"], "3.1.0");
        assert!(value["paths"]["/api/sync"]["post"].is_object());
        assert!(value["components"]["schemas"]["Item"].is_object());
        assert!(value["components"]["schemas"]["RuleAction"].is_object());
        assert!(value["components"]["schemas"]["SyncMutation"].is_object());
    }

    #[test]
    fn exported_contract_matches_generated_document() {
        let exported: serde_json::Value =
            serde_json::from_str(include_str!("../../../openapi.json")).unwrap();
        let generated: serde_json::Value = serde_json::from_str(openapi_json()).unwrap();
        assert_eq!(
            exported, generated,
            "openapi.json is stale; run scripts/generate-contract.sh"
        );
    }
}
