//! Kernote core domain.
//!
//! This crate is deliberately independent of Axum and SQLx: it holds the shared
//! item/rule/notification models, their OpenAPI schemas, validation rules, and
//! the pure automation rule evaluation helpers used by the server and future
//! native clients.

pub mod models;
pub mod rules;
pub mod validation;

pub use models::*;
pub use rules::*;
pub use validation::*;
