//! Liveness and OpenAPI contract endpoints.

use axum::http::header;
use axum::response::{IntoResponse, Response};
use axum::Json;
use kernote_core::HealthResponse;

use crate::openapi::openapi_json;
use crate::util::now_utc;

/// Liveness probe with the server version and current UTC time.
#[utoipa::path(
    get,
    path = "/api/health",
    tag = "system",
    responses((status = 200, description = "Server is healthy", body = HealthResponse))
)]
pub async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        server_time: now_utc(),
    })
}

/// Serve the generated OpenAPI 3.1 contract.
#[utoipa::path(
    get,
    path = "/api/openapi.json",
    tag = "system",
    responses((
        status = 200,
        description = "OpenAPI 3.1 document generated from the Rust handlers and schemas",
        content_type = "application/json",
        body = Object
    ))
)]
pub async fn openapi_spec() -> Response {
    (
        [(header::CONTENT_TYPE, "application/json; charset=utf-8")],
        openapi_json(),
    )
        .into_response()
}
