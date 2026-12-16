//! Optional account endpoints: register, login, current user, logout.

use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use kernote_core::{AuthResponse, LoginRequest, RegisterRequest, UserPublic};

use crate::auth::{self, AuthUser};
use crate::error::AppResult;
use crate::util::now_utc;
use crate::AppState;

/// Create an account and return a bearer session token.
#[utoipa::path(
    post,
    path = "/api/auth/register",
    tag = "auth",
    request_body = RegisterRequest,
    responses(
        (status = 201, description = "Account created and signed in", body = AuthResponse),
        (status = 409, description = "Email already registered", body = kernote_core::ApiError),
        (status = 422, description = "Validation failed", body = kernote_core::ApiError)
    )
)]
pub async fn register(
    State(state): State<AppState>,
    Json(request): Json<RegisterRequest>,
) -> AppResult<(StatusCode, Json<AuthResponse>)> {
    let response = auth::register(&state.pool, request, now_utc()).await?;
    Ok((StatusCode::CREATED, Json(response)))
}

/// Sign in with email and password.
#[utoipa::path(
    post,
    path = "/api/auth/login",
    tag = "auth",
    request_body = LoginRequest,
    responses(
        (status = 200, description = "Signed in", body = AuthResponse),
        (status = 401, description = "Invalid email or password", body = kernote_core::ApiError),
        (status = 422, description = "Validation failed", body = kernote_core::ApiError)
    )
)]
pub async fn login(
    State(state): State<AppState>,
    Json(request): Json<LoginRequest>,
) -> AppResult<Json<AuthResponse>> {
    let response = auth::login(&state.pool, request, now_utc()).await?;
    Ok(Json(response))
}

/// Return the account owning the current bearer token.
#[utoipa::path(
    get,
    path = "/api/auth/me",
    tag = "auth",
    security(("bearer_auth" = [])),
    responses(
        (status = 200, description = "Current account", body = UserPublic),
        (status = 401, description = "Missing or invalid bearer token", body = kernote_core::ApiError)
    )
)]
pub async fn me(auth: AuthUser) -> Json<UserPublic> {
    Json(auth.public())
}

/// Revoke the current bearer session.
#[utoipa::path(
    post,
    path = "/api/auth/logout",
    tag = "auth",
    security(("bearer_auth" = [])),
    responses(
        (status = 204, description = "Session revoked"),
        (status = 401, description = "Missing or invalid bearer token", body = kernote_core::ApiError)
    )
)]
pub async fn logout(State(state): State<AppState>, auth: AuthUser) -> AppResult<StatusCode> {
    auth::logout(&state.pool, &auth.token_hash).await?;
    Ok(StatusCode::NO_CONTENT)
}
