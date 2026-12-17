//! Low-level SQLite persistence. Every entity is owned by a `user_id`; mutation
//! helpers own change-log bookkeeping so every write is visible to that user's
//! incremental sync.

use std::collections::BTreeMap;

use chrono::{DateTime, Utc};
use kernote_core::{
    new_id, ChecklistEntry, Item, ItemKind, ItemWrite, LabelColor, Notification, ReminderWeekday,
    Rule, RuleConfig, RuleWrite, UserSettings, UserSettingsWrite,
};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;
use sqlx::sqlite::SqliteRow;
use sqlx::{Row, SqliteConnection};

use crate::error::{AppError, AppResult};
use crate::util::{parse_ts, ts};

macro_rules! item_select {
    () => {
        "SELECT id, kind, title, body, status, pinned, archived, labels_json, label_colors_json, \
         checklist_json, due_at, remind_at, remind_weekdays_json, remind_utc_offset_minutes, \
         recurrence, version, created_at, updated_at, deleted_at FROM items"
    };
}

macro_rules! rule_select {
    () => {
        "SELECT id, name, enabled, rule_config_json, version, created_at, updated_at, deleted_at \
         FROM rules"
    };
}

macro_rules! notification_select {
    () => {
        "SELECT id, rule_id, item_id, title, body, created_at, read_at, deleted_at FROM notifications"
    };
}

macro_rules! settings_select {
    () => {
        "SELECT theme, accent, version, updated_at FROM user_settings"
    };
}

/// Fixed entity id used for the per-account settings singleton in change_log
/// and sync mutation results.
pub const SETTINGS_ID: &str = "settings";

fn db_enum<T: DeserializeOwned>(value: &str, field: &str) -> AppResult<T> {
    serde_json::from_value(Value::String(value.to_owned())).map_err(|error| {
        AppError::Internal(format!("invalid stored {field} value {value:?}: {error}"))
    })
}

fn enum_to_db<T: Serialize>(value: &T, field: &str) -> AppResult<String> {
    match serde_json::to_value(value)? {
        Value::String(text) => Ok(text),
        _ => Err(AppError::Internal(format!(
            "{field} did not serialize to a string"
        ))),
    }
}

fn item_from_row(row: &SqliteRow) -> AppResult<Item> {
    let labels_json: String = row.try_get("labels_json")?;
    let label_colors_json: String = row.try_get("label_colors_json")?;
    let checklist_json: String = row.try_get("checklist_json")?;
    let remind_weekdays_json: String = row.try_get("remind_weekdays_json")?;
    let labels: Vec<String> = serde_json::from_str(&labels_json)?;
    let label_colors: BTreeMap<String, LabelColor> = serde_json::from_str(&label_colors_json)?;
    let checklist: Vec<ChecklistEntry> = serde_json::from_str(&checklist_json)?;
    let remind_weekdays: Vec<ReminderWeekday> = serde_json::from_str(&remind_weekdays_json)?;

    let kind_text: String = row.try_get("kind")?;
    let status_text: String = row.try_get("status")?;
    let recurrence_text: String = row.try_get("recurrence")?;
    let due_at: Option<String> = row.try_get("due_at")?;
    let remind_at: Option<String> = row.try_get("remind_at")?;
    let created_at: String = row.try_get("created_at")?;
    let updated_at: String = row.try_get("updated_at")?;
    let deleted_at: Option<String> = row.try_get("deleted_at")?;

    Ok(Item {
        id: row.try_get("id")?,
        kind: db_enum(&kind_text, "item kind")?,
        title: row.try_get("title")?,
        body: row.try_get("body")?,
        status: db_enum(&status_text, "item status")?,
        pinned: row.try_get::<i64, _>("pinned")? != 0,
        archived: row.try_get::<i64, _>("archived")? != 0,
        labels,
        label_colors,
        checklist,
        due_at: due_at.as_deref().map(parse_ts).transpose()?,
        remind_at: remind_at.as_deref().map(parse_ts).transpose()?,
        remind_weekdays,
        remind_utc_offset_minutes: row.try_get("remind_utc_offset_minutes")?,
        recurrence: db_enum(&recurrence_text, "recurrence")?,
        version: row.try_get("version")?,
        created_at: parse_ts(&created_at)?,
        updated_at: parse_ts(&updated_at)?,
        deleted_at: deleted_at.as_deref().map(parse_ts).transpose()?,
    })
}

fn rule_from_row(row: &SqliteRow) -> AppResult<Rule> {
    let config_json: String = row.try_get("rule_config_json")?;
    let config: RuleConfig = serde_json::from_str(&config_json)?;
    let created_at: String = row.try_get("created_at")?;
    let updated_at: String = row.try_get("updated_at")?;
    let deleted_at: Option<String> = row.try_get("deleted_at")?;
    Ok(Rule {
        id: row.try_get("id")?,
        name: row.try_get("name")?,
        enabled: row.try_get::<i64, _>("enabled")? != 0,
        config,
        version: row.try_get("version")?,
        created_at: parse_ts(&created_at)?,
        updated_at: parse_ts(&updated_at)?,
        deleted_at: deleted_at.as_deref().map(parse_ts).transpose()?,
    })
}

fn notification_from_row(row: &SqliteRow) -> AppResult<Notification> {
    let created_at: String = row.try_get("created_at")?;
    let read_at: Option<String> = row.try_get("read_at")?;
    let deleted_at: Option<String> = row.try_get("deleted_at")?;
    Ok(Notification {
        id: row.try_get("id")?,
        rule_id: row.try_get("rule_id")?,
        item_id: row.try_get("item_id")?,
        title: row.try_get("title")?,
        body: row.try_get("body")?,
        created_at: parse_ts(&created_at)?,
        read_at: read_at.as_deref().map(parse_ts).transpose()?,
        deleted_at: deleted_at.as_deref().map(parse_ts).transpose()?,
    })
}

fn settings_from_row(row: &SqliteRow) -> AppResult<UserSettings> {
    let theme_text: String = row.try_get("theme")?;
    let accent_text: String = row.try_get("accent")?;
    let updated_at: String = row.try_get("updated_at")?;
    Ok(UserSettings {
        theme: db_enum(&theme_text, "settings theme")?,
        accent: db_enum(&accent_text, "settings accent")?,
        version: row.try_get("version")?,
        updated_at: parse_ts(&updated_at)?,
    })
}

fn flag(value: bool) -> i64 {
    if value {
        1
    } else {
        0
    }
}

// ---------------------------------------------------------------------------
// Change feed
// ---------------------------------------------------------------------------

pub async fn record_change(
    conn: &mut SqliteConnection,
    user_id: &str,
    entity: &str,
    entity_id: &str,
    now: DateTime<Utc>,
) -> AppResult<i64> {
    let result = sqlx::query(
        "INSERT INTO change_log (user_id, entity, entity_id, changed_at) VALUES (?, ?, ?, ?)",
    )
    .bind(user_id)
    .bind(entity)
    .bind(entity_id)
    .bind(ts(now))
    .execute(&mut *conn)
    .await?;
    Ok(result.last_insert_rowid())
}

/// Global monotonic cursor. `change_log.seq` is shared across accounts so a
/// cursor never moves backwards, while queries only return the caller's rows.
pub async fn latest_cursor(conn: &mut SqliteConnection) -> AppResult<i64> {
    let row = sqlx::query("SELECT COALESCE(MAX(seq), 0) AS cursor FROM change_log")
        .fetch_one(&mut *conn)
        .await?;
    Ok(row.try_get("cursor")?)
}

pub async fn changed_items(
    conn: &mut SqliteConnection,
    user_id: &str,
    since: i64,
) -> AppResult<Vec<Item>> {
    let sql = concat!(
        item_select!(),
        " WHERE user_id = ? AND id IN (SELECT entity_id FROM change_log \
          WHERE entity = 'item' AND user_id = ? AND seq > ?) \
          ORDER BY updated_at ASC, id ASC"
    );
    let rows = sqlx::query(sql)
        .bind(user_id)
        .bind(user_id)
        .bind(since)
        .fetch_all(&mut *conn)
        .await?;
    rows.iter().map(item_from_row).collect()
}

pub async fn changed_rules(
    conn: &mut SqliteConnection,
    user_id: &str,
    since: i64,
) -> AppResult<Vec<Rule>> {
    let sql = concat!(
        rule_select!(),
        " WHERE user_id = ? AND id IN (SELECT entity_id FROM change_log \
          WHERE entity = 'rule' AND user_id = ? AND seq > ?) \
          ORDER BY updated_at ASC, id ASC"
    );
    let rows = sqlx::query(sql)
        .bind(user_id)
        .bind(user_id)
        .bind(since)
        .fetch_all(&mut *conn)
        .await?;
    rows.iter().map(rule_from_row).collect()
}

pub async fn changed_notifications(
    conn: &mut SqliteConnection,
    user_id: &str,
    since: i64,
) -> AppResult<Vec<Notification>> {
    let sql = concat!(
        notification_select!(),
        " WHERE user_id = ? AND id IN (SELECT entity_id FROM change_log \
          WHERE entity = 'notification' AND user_id = ? AND seq > ?) \
          ORDER BY created_at ASC, id ASC"
    );
    let rows = sqlx::query(sql)
        .bind(user_id)
        .bind(user_id)
        .bind(since)
        .fetch_all(&mut *conn)
        .await?;
    rows.iter().map(notification_from_row).collect()
}

pub async fn changed_settings(
    conn: &mut SqliteConnection,
    user_id: &str,
    since: i64,
) -> AppResult<Option<UserSettings>> {
    let sql = concat!(
        settings_select!(),
        " WHERE user_id = ? AND EXISTS (SELECT 1 FROM change_log \
          WHERE entity = 'settings' AND entity_id = ? AND user_id = ? AND seq > ?)"
    );
    let row = sqlx::query(sql)
        .bind(user_id)
        .bind(SETTINGS_ID)
        .bind(user_id)
        .bind(since)
        .fetch_optional(&mut *conn)
        .await?;
    row.as_ref().map(settings_from_row).transpose()
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

pub async fn fetch_item(
    conn: &mut SqliteConnection,
    user_id: &str,
    id: &str,
    include_deleted: bool,
) -> AppResult<Option<Item>> {
    let sql = if include_deleted {
        concat!(item_select!(), " WHERE id = ? AND user_id = ?")
    } else {
        concat!(
            item_select!(),
            " WHERE id = ? AND user_id = ? AND deleted_at IS NULL"
        )
    };
    let row = sqlx::query(sql)
        .bind(id)
        .bind(user_id)
        .fetch_optional(&mut *conn)
        .await?;
    row.as_ref().map(item_from_row).transpose()
}

/// Whether an item UUID exists under any account (used to reject cross-account
/// id collisions before hitting the global primary key).
pub async fn item_id_exists(conn: &mut SqliteConnection, id: &str) -> AppResult<bool> {
    let row = sqlx::query("SELECT 1 AS present FROM items WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *conn)
        .await?;
    Ok(row.is_some())
}

pub async fn list_items(conn: &mut SqliteConnection, user_id: &str) -> AppResult<Vec<Item>> {
    let sql = concat!(
        item_select!(),
        " WHERE deleted_at IS NULL AND user_id = ? ORDER BY pinned DESC, updated_at DESC, id ASC"
    );
    let rows = sqlx::query(sql).bind(user_id).fetch_all(&mut *conn).await?;
    rows.iter().map(item_from_row).collect()
}

async fn insert_item_row(
    conn: &mut SqliteConnection,
    user_id: &str,
    id: &str,
    write: &ItemWrite,
    version: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
) -> AppResult<()> {
    let kind = enum_to_db(&ItemKind::Item, "item kind")?;
    let status = enum_to_db(&write.status.unwrap_or_default(), "item status")?;
    let recurrence = enum_to_db(&write.recurrence.unwrap_or_default(), "recurrence")?;
    let labels_json = serde_json::to_string(write.labels.as_deref().unwrap_or(&[]))?;
    let label_colors_json = serde_json::to_string(
        write
            .label_colors
            .as_ref()
            .unwrap_or(&BTreeMap::<String, LabelColor>::new()),
    )?;
    let checklist_json = serde_json::to_string(write.checklist.as_deref().unwrap_or(&[]))?;
    let weekdays_json = serde_json::to_string(write.remind_weekdays.as_deref().unwrap_or(&[]))?;

    sqlx::query(
        "INSERT INTO items (id, user_id, kind, title, body, status, pinned, archived, labels_json, \
         label_colors_json, checklist_json, due_at, remind_at, remind_weekdays_json, \
         remind_utc_offset_minutes, recurrence, version, created_at, updated_at, deleted_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)",
    )
    .bind(id)
    .bind(user_id)
    .bind(kind)
    .bind(write.title.as_deref())
    .bind(write.body.as_deref())
    .bind(status)
    .bind(flag(write.pinned.unwrap_or(false)))
    .bind(flag(write.archived.unwrap_or(false)))
    .bind(labels_json)
    .bind(label_colors_json)
    .bind(checklist_json)
    .bind(write.due_at.map(ts))
    .bind(write.remind_at.map(ts))
    .bind(weekdays_json)
    .bind(write.remind_utc_offset_minutes)
    .bind(recurrence)
    .bind(version)
    .bind(ts(created_at))
    .bind(ts(updated_at))
    .execute(&mut *conn)
    .await?;
    Ok(())
}

async fn update_item_row(
    conn: &mut SqliteConnection,
    user_id: &str,
    id: &str,
    write: &ItemWrite,
    version: i64,
    updated_at: DateTime<Utc>,
) -> AppResult<()> {
    let status = enum_to_db(&write.status.unwrap_or_default(), "item status")?;
    let recurrence = enum_to_db(&write.recurrence.unwrap_or_default(), "recurrence")?;
    let labels_json = serde_json::to_string(write.labels.as_deref().unwrap_or(&[]))?;
    let label_colors_json = serde_json::to_string(
        write
            .label_colors
            .as_ref()
            .unwrap_or(&BTreeMap::<String, LabelColor>::new()),
    )?;
    let checklist_json = serde_json::to_string(write.checklist.as_deref().unwrap_or(&[]))?;
    let weekdays_json = serde_json::to_string(write.remind_weekdays.as_deref().unwrap_or(&[]))?;

    sqlx::query(
        "UPDATE items SET title = ?, body = ?, status = ?, pinned = ?, archived = ?, \
         labels_json = ?, label_colors_json = ?, checklist_json = ?, due_at = ?, remind_at = ?, \
         remind_weekdays_json = ?, remind_utc_offset_minutes = ?, recurrence = ?, version = ?, \
         updated_at = ? WHERE id = ? AND user_id = ?",
    )
    .bind(write.title.as_deref())
    .bind(write.body.as_deref())
    .bind(status)
    .bind(flag(write.pinned.unwrap_or(false)))
    .bind(flag(write.archived.unwrap_or(false)))
    .bind(labels_json)
    .bind(label_colors_json)
    .bind(checklist_json)
    .bind(write.due_at.map(ts))
    .bind(write.remind_at.map(ts))
    .bind(weekdays_json)
    .bind(write.remind_utc_offset_minutes)
    .bind(recurrence)
    .bind(version)
    .bind(ts(updated_at))
    .bind(id)
    .bind(user_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

pub async fn insert_item(
    conn: &mut SqliteConnection,
    user_id: &str,
    id: &str,
    write: &ItemWrite,
    now: DateTime<Utc>,
) -> AppResult<Item> {
    insert_item_row(conn, user_id, id, write, 1, now, now).await?;
    record_change(conn, user_id, "item", id, now).await?;
    fetch_item(conn, user_id, id, true)
        .await?
        .ok_or_else(|| AppError::Internal("inserted item disappeared".into()))
}

pub async fn update_item(
    conn: &mut SqliteConnection,
    user_id: &str,
    existing: &Item,
    write: &ItemWrite,
    now: DateTime<Utc>,
) -> AppResult<Item> {
    let version = existing.version + 1;
    update_item_row(conn, user_id, &existing.id, write, version, now).await?;
    record_change(conn, user_id, "item", &existing.id, now).await?;
    fetch_item(conn, user_id, &existing.id, true)
        .await?
        .ok_or_else(|| AppError::Internal("updated item disappeared".into()))
}

pub async fn soft_delete_item(
    conn: &mut SqliteConnection,
    user_id: &str,
    existing: &Item,
    now: DateTime<Utc>,
) -> AppResult<Item> {
    let version = existing.version + 1;
    sqlx::query(
        "UPDATE items SET deleted_at = ?, updated_at = ?, version = ? WHERE id = ? AND user_id = ?",
    )
    .bind(ts(now))
    .bind(ts(now))
    .bind(version)
    .bind(&existing.id)
    .bind(user_id)
    .execute(&mut *conn)
    .await?;
    record_change(conn, user_id, "item", &existing.id, now).await?;
    fetch_item(conn, user_id, &existing.id, true)
        .await?
        .ok_or_else(|| AppError::Internal("deleted item disappeared".into()))
}

/// Convert a full `Item` (e.g. mutated by an automation) back into a
/// replacement write payload.
pub fn item_to_write(item: &Item) -> ItemWrite {
    ItemWrite {
        title: item.title.clone(),
        body: item.body.clone(),
        status: Some(item.status),
        pinned: Some(item.pinned),
        archived: Some(item.archived),
        labels: Some(item.labels.clone()),
        label_colors: Some(item.label_colors.clone()),
        checklist: Some(item.checklist.clone()),
        due_at: item.due_at,
        remind_at: item.remind_at,
        remind_weekdays: Some(item.remind_weekdays.clone()),
        remind_utc_offset_minutes: item.remind_utc_offset_minutes,
        recurrence: Some(item.recurrence),
    }
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

pub async fn fetch_rule(
    conn: &mut SqliteConnection,
    user_id: &str,
    id: &str,
    include_deleted: bool,
) -> AppResult<Option<Rule>> {
    let sql = if include_deleted {
        concat!(rule_select!(), " WHERE id = ? AND user_id = ?")
    } else {
        concat!(
            rule_select!(),
            " WHERE id = ? AND user_id = ? AND deleted_at IS NULL"
        )
    };
    let row = sqlx::query(sql)
        .bind(id)
        .bind(user_id)
        .fetch_optional(&mut *conn)
        .await?;
    row.as_ref().map(rule_from_row).transpose()
}

pub async fn rule_id_exists(conn: &mut SqliteConnection, id: &str) -> AppResult<bool> {
    let row = sqlx::query("SELECT 1 AS present FROM rules WHERE id = ?")
        .bind(id)
        .fetch_optional(&mut *conn)
        .await?;
    Ok(row.is_some())
}

pub async fn list_rules(conn: &mut SqliteConnection, user_id: &str) -> AppResult<Vec<Rule>> {
    let sql = concat!(
        rule_select!(),
        " WHERE deleted_at IS NULL AND user_id = ? ORDER BY created_at ASC, id ASC"
    );
    let rows = sqlx::query(sql).bind(user_id).fetch_all(&mut *conn).await?;
    rows.iter().map(rule_from_row).collect()
}

pub async fn list_enabled_rules(
    conn: &mut SqliteConnection,
    user_id: &str,
) -> AppResult<Vec<Rule>> {
    let sql = concat!(
        rule_select!(),
        " WHERE deleted_at IS NULL AND enabled = 1 AND user_id = ? ORDER BY created_at ASC, id ASC"
    );
    let rows = sqlx::query(sql).bind(user_id).fetch_all(&mut *conn).await?;
    rows.iter().map(rule_from_row).collect()
}

/// Enabled rules across every account, paired with their owner.
pub async fn list_enabled_rules_all(conn: &mut SqliteConnection) -> AppResult<Vec<(String, Rule)>> {
    let rows = sqlx::query(
        "SELECT user_id, id, name, enabled, rule_config_json, version, created_at, updated_at, \
         deleted_at FROM rules WHERE deleted_at IS NULL AND enabled = 1 \
         ORDER BY created_at ASC, id ASC",
    )
    .fetch_all(&mut *conn)
    .await?;
    let mut result = Vec::with_capacity(rows.len());
    for row in &rows {
        let user_id: String = row.try_get("user_id")?;
        result.push((user_id, rule_from_row(row)?));
    }
    Ok(result)
}

async fn insert_rule_row(
    conn: &mut SqliteConnection,
    user_id: &str,
    id: &str,
    write: &RuleWrite,
    version: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
) -> AppResult<()> {
    let config_json = serde_json::to_string(&write.config)?;
    sqlx::query(
        "INSERT INTO rules (id, user_id, name, enabled, rule_config_json, version, created_at, \
         updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)",
    )
    .bind(id)
    .bind(user_id)
    .bind(&write.name)
    .bind(flag(write.enabled.unwrap_or(true)))
    .bind(config_json)
    .bind(version)
    .bind(ts(created_at))
    .bind(ts(updated_at))
    .execute(&mut *conn)
    .await?;
    Ok(())
}

async fn update_rule_row(
    conn: &mut SqliteConnection,
    user_id: &str,
    id: &str,
    write: &RuleWrite,
    version: i64,
    updated_at: DateTime<Utc>,
) -> AppResult<()> {
    let config_json = serde_json::to_string(&write.config)?;
    sqlx::query(
        "UPDATE rules SET name = ?, enabled = ?, rule_config_json = ?, version = ?, updated_at = ? \
         WHERE id = ? AND user_id = ?",
    )
    .bind(&write.name)
    .bind(flag(write.enabled.unwrap_or(true)))
    .bind(config_json)
    .bind(version)
    .bind(ts(updated_at))
    .bind(id)
    .bind(user_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

pub async fn insert_rule(
    conn: &mut SqliteConnection,
    user_id: &str,
    id: &str,
    write: &RuleWrite,
    now: DateTime<Utc>,
) -> AppResult<Rule> {
    insert_rule_row(conn, user_id, id, write, 1, now, now).await?;
    record_change(conn, user_id, "rule", id, now).await?;
    fetch_rule(conn, user_id, id, true)
        .await?
        .ok_or_else(|| AppError::Internal("inserted rule disappeared".into()))
}

pub async fn update_rule(
    conn: &mut SqliteConnection,
    user_id: &str,
    existing: &Rule,
    write: &RuleWrite,
    now: DateTime<Utc>,
) -> AppResult<Rule> {
    let version = existing.version + 1;
    update_rule_row(conn, user_id, &existing.id, write, version, now).await?;
    record_change(conn, user_id, "rule", &existing.id, now).await?;
    fetch_rule(conn, user_id, &existing.id, true)
        .await?
        .ok_or_else(|| AppError::Internal("updated rule disappeared".into()))
}

pub async fn soft_delete_rule(
    conn: &mut SqliteConnection,
    user_id: &str,
    existing: &Rule,
    now: DateTime<Utc>,
) -> AppResult<Rule> {
    let version = existing.version + 1;
    sqlx::query(
        "UPDATE rules SET deleted_at = ?, updated_at = ?, version = ? WHERE id = ? AND user_id = ?",
    )
    .bind(ts(now))
    .bind(ts(now))
    .bind(version)
    .bind(&existing.id)
    .bind(user_id)
    .execute(&mut *conn)
    .await?;
    record_change(conn, user_id, "rule", &existing.id, now).await?;
    fetch_rule(conn, user_id, &existing.id, true)
        .await?
        .ok_or_else(|| AppError::Internal("deleted rule disappeared".into()))
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

pub async fn fetch_notification(
    conn: &mut SqliteConnection,
    user_id: &str,
    id: &str,
    include_deleted: bool,
) -> AppResult<Option<Notification>> {
    let sql = if include_deleted {
        concat!(notification_select!(), " WHERE id = ? AND user_id = ?")
    } else {
        concat!(
            notification_select!(),
            " WHERE id = ? AND user_id = ? AND deleted_at IS NULL"
        )
    };
    let row = sqlx::query(sql)
        .bind(id)
        .bind(user_id)
        .fetch_optional(&mut *conn)
        .await?;
    row.as_ref().map(notification_from_row).transpose()
}

pub async fn list_notifications(
    conn: &mut SqliteConnection,
    user_id: &str,
    unread_only: bool,
) -> AppResult<Vec<Notification>> {
    let sql = concat!(
        notification_select!(),
        " WHERE deleted_at IS NULL AND user_id = ? AND (? = 0 OR read_at IS NULL) \
          ORDER BY created_at DESC, id DESC LIMIT 200"
    );
    let rows = sqlx::query(sql)
        .bind(user_id)
        .bind(flag(unread_only))
        .fetch_all(&mut *conn)
        .await?;
    rows.iter().map(notification_from_row).collect()
}

/// Fields required to create a server-generated notification.
pub struct NewNotification<'a> {
    pub user_id: &'a str,
    pub rule_id: Option<&'a str>,
    pub item_id: Option<&'a str>,
    pub title: &'a str,
    pub body: Option<&'a str>,
    pub dedupe_key: Option<&'a str>,
}

/// Insert a notification, ignoring duplicates by `dedupe_key` (or id). Returns
/// `None` when ignored. Records a change-feed entry only when inserted.
pub async fn insert_notification(
    conn: &mut SqliteConnection,
    notification: NewNotification<'_>,
    now: DateTime<Utc>,
) -> AppResult<Option<Notification>> {
    let id = new_id();
    let result = sqlx::query(
        "INSERT OR IGNORE INTO notifications (id, user_id, rule_id, item_id, title, body, \
         dedupe_key, created_at, read_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)",
    )
    .bind(&id)
    .bind(notification.user_id)
    .bind(notification.rule_id)
    .bind(notification.item_id)
    .bind(notification.title)
    .bind(notification.body)
    .bind(notification.dedupe_key)
    .bind(ts(now))
    .execute(&mut *conn)
    .await?;
    if result.rows_affected() == 0 {
        return Ok(None);
    }
    record_change(conn, notification.user_id, "notification", &id, now).await?;
    fetch_notification(conn, notification.user_id, &id, true).await
}

/// Set read state. Returns the notification and whether anything changed.
pub async fn set_notification_read(
    conn: &mut SqliteConnection,
    user_id: &str,
    existing: &Notification,
    read: bool,
    now: DateTime<Utc>,
) -> AppResult<(Notification, bool)> {
    if existing.deleted_at.is_some() {
        return Err(AppError::Conflict("notification was deleted".into()));
    }
    let already_desired = if read {
        existing.read_at.is_some()
    } else {
        existing.read_at.is_none()
    };
    if already_desired {
        return Ok((existing.clone(), false));
    }
    let read_at = if read { Some(ts(now)) } else { None };
    sqlx::query("UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?")
        .bind(read_at)
        .bind(&existing.id)
        .bind(user_id)
        .execute(&mut *conn)
        .await?;
    record_change(conn, user_id, "notification", &existing.id, now).await?;
    let updated = fetch_notification(conn, user_id, &existing.id, true)
        .await?
        .ok_or_else(|| AppError::Internal("updated notification disappeared".into()))?;
    Ok((updated, true))
}

// ---------------------------------------------------------------------------
// Account settings (per-user singleton)
// ---------------------------------------------------------------------------

pub async fn fetch_settings(
    conn: &mut SqliteConnection,
    user_id: &str,
) -> AppResult<Option<UserSettings>> {
    let sql = concat!(settings_select!(), " WHERE user_id = ?");
    let row = sqlx::query(sql)
        .bind(user_id)
        .fetch_optional(&mut *conn)
        .await?;
    row.as_ref().map(settings_from_row).transpose()
}

pub async fn insert_settings(
    conn: &mut SqliteConnection,
    user_id: &str,
    write: &UserSettingsWrite,
    now: DateTime<Utc>,
) -> AppResult<UserSettings> {
    let theme = enum_to_db(&write.theme.unwrap_or_default(), "settings theme")?;
    let accent = enum_to_db(&write.accent.unwrap_or_default(), "settings accent")?;
    sqlx::query(
        "INSERT INTO user_settings (user_id, theme, accent, version, updated_at) \
         VALUES (?, ?, ?, 1, ?)",
    )
    .bind(user_id)
    .bind(theme)
    .bind(accent)
    .bind(ts(now))
    .execute(&mut *conn)
    .await?;
    record_change(conn, user_id, "settings", SETTINGS_ID, now).await?;
    fetch_settings(conn, user_id)
        .await?
        .ok_or_else(|| AppError::Internal("inserted settings disappeared".into()))
}

pub async fn update_settings(
    conn: &mut SqliteConnection,
    user_id: &str,
    existing: &UserSettings,
    write: &UserSettingsWrite,
    now: DateTime<Utc>,
) -> AppResult<UserSettings> {
    let theme = enum_to_db(&write.theme.unwrap_or_default(), "settings theme")?;
    let accent = enum_to_db(&write.accent.unwrap_or_default(), "settings accent")?;
    let version = existing.version + 1;
    sqlx::query(
        "UPDATE user_settings SET theme = ?, accent = ?, version = ?, updated_at = ? \
         WHERE user_id = ?",
    )
    .bind(theme)
    .bind(accent)
    .bind(version)
    .bind(ts(now))
    .bind(user_id)
    .execute(&mut *conn)
    .await?;
    record_change(conn, user_id, "settings", SETTINGS_ID, now).await?;
    fetch_settings(conn, user_id)
        .await?
        .ok_or_else(|| AppError::Internal("updated settings disappeared".into()))
}

// ---------------------------------------------------------------------------
// Automation run ledger
// ---------------------------------------------------------------------------

/// Claim an at-most-once firing. Returns `true` only for the first claim.
pub async fn claim_rule_run(
    conn: &mut SqliteConnection,
    user_id: &str,
    rule_id: &str,
    item_id: &str,
    event_key: &str,
    now: DateTime<Utc>,
) -> AppResult<bool> {
    let result = sqlx::query(
        "INSERT OR IGNORE INTO rule_runs (user_id, rule_id, item_id, event_key, fired_at) \
         VALUES (?, ?, ?, ?, ?)",
    )
    .bind(user_id)
    .bind(rule_id)
    .bind(item_id)
    .bind(event_key)
    .bind(ts(now))
    .execute(&mut *conn)
    .await?;
    Ok(result.rows_affected() == 1)
}
