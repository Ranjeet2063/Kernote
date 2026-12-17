//! OpenAPI 3.1 contract generated from handler annotations and core schemas.
//!
//! `cargo run -p kernote-server -- --print-openapi > openapi.json` writes the
//! contract consumed by `web/` (`npm run generate:api`).

use std::sync::OnceLock;

use utoipa::openapi::security::{HttpAuthScheme, HttpBuilder, SecurityScheme};
use utoipa::{Modify, OpenApi};

use crate::routes;

struct SecurityAddon;

impl Modify for SecurityAddon {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        if let Some(components) = openapi.components.as_mut() {
            components.add_security_scheme(
                "bearer_auth",
                SecurityScheme::Http(
                    HttpBuilder::new()
                        .scheme(HttpAuthScheme::Bearer)
                        .bearer_format("opaque")
                        .description(Some("Optional account session token from /api/auth/login or /api/auth/register. Required for sync, notes, rules, and notifications."))
                        .build(),
                ),
            );
        }
    }
}

#[derive(OpenApi)]
#[openapi(
    modifiers(&SecurityAddon),
    info(
        title = "Kernote API",
        version = env!("CARGO_PKG_VERSION"),
        description = "Local-first backend for Kernote: optional accounts, unified notes/tasks, exact reminders, declarative automation rules, and incremental offline sync. Data endpoints require a bearer token from /api/auth/login or /api/auth/register; bind to localhost or a trusted personal network."
    ),
    tags(
        (name = "system", description = "Health and OpenAPI contract"),
        (name = "auth", description = "Optional accounts: register, login, email confirmation, current user, logout"),
        (name = "items", description = "Unified notes/todos with optional task, reminder, and recurrence fields"),
        (name = "rules", description = "Declarative trigger -> condition -> action automation rules"),
        (name = "notifications", description = "Reminder and automation notifications"),
        (name = "sync", description = "Incremental offline sync with optimistic concurrency")
    ),
    paths(
        routes::system::health,
        routes::system::openapi_spec,
        routes::auth::register,
        routes::auth::login,
        routes::auth::verify_email,
        routes::auth::resend_verification,
        routes::auth::me,
        routes::auth::logout,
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
        kernote_core::ChecklistEntry,
        kernote_core::Item,
        kernote_core::ItemKind,
        kernote_core::ItemStatus,
        kernote_core::ItemWrite,
        kernote_core::LabelColor,
        kernote_core::ReminderWeekday,
        kernote_core::Recurrence,
        kernote_core::Rule,
        kernote_core::RuleWrite,
        kernote_core::RuleConfig,
        kernote_core::RuleTrigger,
        kernote_core::RuleCondition,
        kernote_core::RuleAction,
        kernote_core::Notification,
        kernote_core::NotificationUpdate,
        kernote_core::ThemePreference,
        kernote_core::AccentColor,
        kernote_core::UserSettings,
        kernote_core::UserSettingsWrite,
        kernote_core::SyncEntity,
        kernote_core::SyncMutation,
        kernote_core::SyncRequest,
        kernote_core::SyncResponse,
        kernote_core::SyncResult,
        kernote_core::SyncOutcome,
        kernote_core::HealthResponse,
        kernote_core::RegisterRequest,
        kernote_core::LoginRequest,
        kernote_core::VerifyEmailRequest,
        kernote_core::UserPublic,
        kernote_core::AuthResponse,
        kernote_core::ApiError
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
