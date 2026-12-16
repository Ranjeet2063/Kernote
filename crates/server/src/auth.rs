//! Optional accounts: password hashing, bearer sessions, and the request
//! extractor used by every protected route.

use argon2::password_hash::SaltString;
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use axum::extract::FromRequestParts;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use chrono::{DateTime, Duration, Utc};
use kernote_core::{
    new_id, normalize_email, normalize_user_name, validate_password, AuthResponse, LoginRequest,
    RegisterRequest, UserPublic,
};
use rand_core::OsRng;
use sha2::{Digest, Sha256};
use sqlx::{Row, SqliteConnection, SqlitePool};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::util::ts;
use crate::AppState;

const SESSION_DAYS: i64 = 30;
const INVALID_CREDENTIALS: &str = "invalid email or password";

/// Authenticated caller resolved from `Authorization: Bearer <token>`.
#[derive(Debug, Clone)]
pub struct AuthUser {
    pub id: String,
    pub email: String,
    pub name: Option<String>,
    pub token_hash: String,
}

impl AuthUser {
    pub fn public(&self) -> UserPublic {
        UserPublic {
            id: self.id.clone(),
            email: self.email.clone(),
            name: self.name.clone(),
        }
    }
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .map(str::trim)
            .filter(|token| !token.is_empty())
            .ok_or_else(|| AppError::Unauthorized("authentication required".into()))?;
        authenticate(&state.pool, token, crate::util::now_utc()).await
    }
}

fn hash_password(password: &str) -> AppResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|error| AppError::Internal(format!("password hashing failed: {error}")))
}

fn verify_password(password: &str, stored_hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(stored_hash) else {
        tracing::warn!("stored password hash could not be parsed");
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

fn generate_token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

async fn insert_session(
    conn: &mut SqliteConnection,
    user_id: &str,
    now: DateTime<Utc>,
) -> AppResult<String> {
    let token = generate_token();
    let expires_at = now + Duration::days(SESSION_DAYS);
    sqlx::query(
        "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    )
    .bind(hash_token(&token))
    .bind(user_id)
    .bind(ts(now))
    .bind(ts(expires_at))
    .execute(&mut *conn)
    .await?;
    Ok(token)
}

/// Create an account and an initial session. Emails are unique (case-insensitive).
pub async fn register(
    pool: &SqlitePool,
    request: RegisterRequest,
    now: DateTime<Utc>,
) -> AppResult<AuthResponse> {
    let email = normalize_email(&request.email)?;
    validate_password(&request.password)?;
    let name = normalize_user_name(request.name)?;

    let mut tx = pool.begin().await?;
    let existing = sqlx::query("SELECT id FROM users WHERE email = ?")
        .bind(&email)
        .fetch_optional(&mut *tx)
        .await?;
    if existing.is_some() {
        return Err(AppError::Conflict(
            "an account with this email already exists".into(),
        ));
    }

    let user_id = new_id();
    let password_hash = hash_password(&request.password)?;
    sqlx::query(
        "INSERT INTO users (id, email, name, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&user_id)
    .bind(&email)
    .bind(name.as_deref())
    .bind(password_hash)
    .bind(ts(now))
    .bind(ts(now))
    .execute(&mut *tx)
    .await?;
    let token = insert_session(&mut tx, &user_id, now).await?;
    tx.commit().await?;

    Ok(AuthResponse {
        token,
        user: UserPublic {
            id: user_id,
            email,
            name,
        },
    })
}

/// Verify credentials and open a new session. Unknown email and wrong password
/// intentionally produce the same error message.
pub async fn login(
    pool: &SqlitePool,
    request: LoginRequest,
    now: DateTime<Utc>,
) -> AppResult<AuthResponse> {
    let email = normalize_email(&request.email)?;
    if request.password.is_empty() {
        return Err(AppError::Unauthorized(INVALID_CREDENTIALS.into()));
    }
    let mut tx = pool.begin().await?;
    let row = sqlx::query("SELECT id, email, name, password_hash FROM users WHERE email = ?")
        .bind(&email)
        .fetch_optional(&mut *tx)
        .await?;
    let Some(row) = row else {
        return Err(AppError::Unauthorized(INVALID_CREDENTIALS.into()));
    };
    let stored_hash: String = row.try_get("password_hash")?;
    if !verify_password(&request.password, &stored_hash) {
        return Err(AppError::Unauthorized(INVALID_CREDENTIALS.into()));
    }
    let user = UserPublic {
        id: row.try_get("id")?,
        email: row.try_get("email")?,
        name: row.try_get("name")?,
    };
    let token = insert_session(&mut tx, &user.id, now).await?;
    tx.commit().await?;
    Ok(AuthResponse { token, user })
}

/// Resolve a raw bearer token into an authenticated user, enforcing expiry.
pub async fn authenticate(
    pool: &SqlitePool,
    token: &str,
    now: DateTime<Utc>,
) -> AppResult<AuthUser> {
    let token_hash = hash_token(token);
    let row = sqlx::query(
        "SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id \
         WHERE s.token_hash = ? AND s.expires_at > ?",
    )
    .bind(&token_hash)
    .bind(ts(now))
    .fetch_optional(pool)
    .await?;
    let Some(row) = row else {
        return Err(AppError::Unauthorized("authentication required".into()));
    };
    Ok(AuthUser {
        id: row.try_get("id")?,
        email: row.try_get("email")?,
        name: row.try_get("name")?,
        token_hash,
    })
}

/// Revoke the current session. Idempotent for an already-removed token.
pub async fn logout(pool: &SqlitePool, token_hash: &str) -> AppResult<()> {
    sqlx::query("DELETE FROM sessions WHERE token_hash = ?")
        .bind(token_hash)
        .execute(pool)
        .await?;
    Ok(())
}
