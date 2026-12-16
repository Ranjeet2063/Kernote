//! Automation execution and the background scheduler.
//!
//! Direct writes (REST or sync) fire completion and label-added rules
//! synchronously inside the same transaction. The scheduler loop fires
//! reminders, `item_due` rules, and `schedule` rules. Actions never recursively
//! emit completion/label events, which prevents automation feedback loops.

use std::time::Duration;

use chrono::{DateTime, Utc};
use kernote_core::{
    due_from_now, evaluate_rule, new_id, next_occurrence, next_weekday_reminder, render_message,
    schedule_bucket, trigger_matches, ChecklistEntry, Item, ItemStatus, ItemWrite, Recurrence,
    Rule, RuleAction, RuleEvent, RuleTrigger, MAX_LABELS,
};
use sqlx::{Row, SqliteConnection, SqlitePool};
use tracing::{debug, info, warn};

use crate::error::{AppError, AppResult};
use crate::repo;
use crate::util::{now_utc, ts};

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct SchedulerReport {
    pub reminders_created: usize,
    pub due_rules_fired: usize,
    pub schedule_rules_fired: usize,
}

impl SchedulerReport {
    pub fn is_empty(&self) -> bool {
        self.reminders_created == 0 && self.due_rules_fired == 0 && self.schedule_rules_fired == 0
    }
}

/// Run one complete scheduler pass in its own transaction.
pub async fn run_scheduler_tick(
    pool: &SqlitePool,
    now: DateTime<Utc>,
) -> AppResult<SchedulerReport> {
    let mut tx = pool.begin().await?;
    let report = run_scheduler_tick_in_tx(&mut tx, now).await?;
    tx.commit().await?;
    Ok(report)
}

pub(crate) async fn run_scheduler_tick_in_tx(
    conn: &mut SqliteConnection,
    now: DateTime<Utc>,
) -> AppResult<SchedulerReport> {
    let reminders_created = fire_reminders(conn, now).await?;
    let due_rules_fired = fire_due_rules(conn, now).await?;
    let schedule_rules_fired = fire_schedule_rules(conn, now).await?;
    Ok(SchedulerReport {
        reminders_created,
        due_rules_fired,
        schedule_rules_fired,
    })
}

/// Spawn the periodic scheduler loop. The first tick runs immediately.
pub fn spawn_scheduler(pool: SqlitePool, interval: Duration) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(interval);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            match run_scheduler_tick(&pool, now_utc()).await {
                Ok(report) => {
                    if !report.is_empty() {
                        info!(
                            reminders = report.reminders_created,
                            due_rules = report.due_rules_fired,
                            schedule_rules = report.schedule_rules_fired,
                            "scheduler tick"
                        );
                    }
                }
                Err(error) => {
                    tracing::error!(%error, "scheduler tick failed");
                }
            }
        }
    })
}

fn truncate_chars(value: &str, max: usize) -> String {
    if value.chars().count() <= max {
        value.to_owned()
    } else {
        value.chars().take(max).collect()
    }
}

async fn fire_reminders(conn: &mut SqliteConnection, now: DateTime<Utc>) -> AppResult<usize> {
    let rows = sqlx::query(
        "SELECT id, user_id FROM items WHERE deleted_at IS NULL AND archived = 0 \
         AND status != 'done' AND remind_at IS NOT NULL AND remind_at <= ? \
         ORDER BY remind_at ASC, id ASC",
    )
    .bind(ts(now))
    .fetch_all(&mut *conn)
    .await?;

    let mut created = 0;
    for row in rows {
        let id: String = row.try_get("id")?;
        let user_id: String = row.try_get("user_id")?;
        let Some(item) = repo::fetch_item(conn, &user_id, &id, false).await? else {
            continue;
        };
        let Some(remind_at) = item.remind_at else {
            continue;
        };
        let dedupe_key = format!("reminder:{}:{}", item.id, ts(remind_at));
        let title = match item.title.as_deref() {
            Some(title) => format!("Reminder: {}", truncate_chars(title, 189)),
            None => "Reminder".to_owned(),
        };
        let body = item
            .body
            .as_deref()
            .map(|b| truncate_chars(b, 4000))
            .or_else(|| Some("Reminder is due.".to_owned()));
        let inserted = repo::insert_notification(
            conn,
            repo::NewNotification {
                user_id: &user_id,
                rule_id: None,
                item_id: Some(&item.id),
                title: &title,
                body: body.as_deref(),
                dedupe_key: Some(&dedupe_key),
            },
            now,
        )
        .await?;
        if inserted.is_some() {
            created += 1;
        }
        if !item.remind_weekdays.is_empty() {
            let offset = item.remind_utc_offset_minutes.unwrap_or(0);
            if let Some(next) = next_weekday_reminder(now, remind_at, &item.remind_weekdays, offset)
            {
                let mut write = repo::item_to_write(&item);
                write.remind_at = Some(next);
                repo::update_item(conn, &user_id, &item, &write, now).await?;
            }
        }
    }
    Ok(created)
}

fn is_due(item: &Item, now: DateTime<Utc>) -> bool {
    item.deleted_at.is_none()
        && !item.archived
        && item.status != ItemStatus::Done
        && item.due_at.is_some_and(|due| due <= now)
}

async fn fire_due_rules(conn: &mut SqliteConnection, now: DateTime<Utc>) -> AppResult<usize> {
    let owner_rows = sqlx::query(
        "SELECT DISTINCT user_id FROM items WHERE deleted_at IS NULL AND archived = 0 \
         AND status != 'done' AND due_at IS NOT NULL AND due_at <= ?",
    )
    .bind(ts(now))
    .fetch_all(&mut *conn)
    .await?;

    let mut fired = 0;
    for owner_row in owner_rows {
        let user_id: String = owner_row.try_get("user_id")?;
        let rules = repo::list_enabled_rules(conn, &user_id).await?;
        if rules.is_empty() {
            continue;
        }
        let rows = sqlx::query(
            "SELECT id FROM items WHERE user_id = ? AND deleted_at IS NULL AND archived = 0 \
             AND status != 'done' AND due_at IS NOT NULL AND due_at <= ? \
             ORDER BY due_at ASC, id ASC",
        )
        .bind(&user_id)
        .bind(ts(now))
        .fetch_all(&mut *conn)
        .await?;

        for row in rows {
            let item_id: String = row.try_get("id")?;
            for rule in &rules {
                let Some(current) = repo::fetch_item(conn, &user_id, &item_id, false).await? else {
                    break;
                };
                if !is_due(&current, now) {
                    break;
                }
                let Some(due_at) = current.due_at else {
                    break;
                };
                let event_key = format!("due:{}", ts(due_at));
                let action = {
                    let event = RuleEvent::ItemDue { item: &current };
                    evaluate_rule(rule, &event).cloned()
                };
                let Some(action) = action else {
                    continue;
                };
                if repo::claim_rule_run(conn, &user_id, &rule.id, &item_id, &event_key, now).await?
                {
                    execute_action(
                        conn,
                        ActionContext {
                            user_id: &user_id,
                            rule,
                            source: Some(&current),
                            ledger_item_id: &item_id,
                            event_key: &event_key,
                        },
                        &action,
                        now,
                    )
                    .await?;
                    fired += 1;
                }
            }
        }
    }
    Ok(fired)
}

async fn fire_schedule_rules(conn: &mut SqliteConnection, now: DateTime<Utc>) -> AppResult<usize> {
    let rules = repo::list_enabled_rules_all(conn).await?;
    let mut fired = 0;
    for (user_id, rule) in &rules {
        let RuleTrigger::Schedule { every_minutes } = rule.config.trigger else {
            continue;
        };
        let bucket = schedule_bucket(now, every_minutes);
        let event_key = format!("schedule:{bucket}");
        let action = evaluate_rule(rule, &RuleEvent::Schedule).cloned();
        let Some(action) = action else {
            continue;
        };
        if repo::claim_rule_run(conn, user_id, &rule.id, "", &event_key, now).await? {
            execute_action(
                conn,
                ActionContext {
                    user_id,
                    rule,
                    source: None,
                    ledger_item_id: "",
                    event_key: &event_key,
                },
                &action,
                now,
            )
            .await?;
            fired += 1;
        }
    }
    Ok(fired)
}

/// Fire `item_completed` rules after a direct write moved the item to `done`.
/// `trigger_version` is the item version produced by that direct write.
pub async fn fire_item_completed(
    conn: &mut SqliteConnection,
    user_id: &str,
    item_id: &str,
    trigger_version: i64,
    now: DateTime<Utc>,
) -> AppResult<usize> {
    let rules = repo::list_enabled_rules(conn, user_id).await?;
    let event_key = format!("completed:{trigger_version}");
    let mut fired = 0;
    for rule in &rules {
        if !matches!(rule.config.trigger, RuleTrigger::ItemCompleted) {
            continue;
        }
        let Some(current) = repo::fetch_item(conn, user_id, item_id, false).await? else {
            break;
        };
        let action = {
            let Some(item) = current.status.eq(&ItemStatus::Done).then_some(&current) else {
                break;
            };
            evaluate_rule(rule, &RuleEvent::ItemCompleted { item }).cloned()
        };
        let Some(action) = action else {
            continue;
        };
        if repo::claim_rule_run(conn, user_id, &rule.id, item_id, &event_key, now).await? {
            execute_action(
                conn,
                ActionContext {
                    user_id,
                    rule,
                    source: Some(&current),
                    ledger_item_id: item_id,
                    event_key: &event_key,
                },
                &action,
                now,
            )
            .await?;
            fired += 1;
        }
    }
    Ok(fired)
}

/// Fire `label_added` rules for labels newly introduced by a direct write.
/// `trigger_version` is the item version produced by that direct write.
pub async fn fire_labels_added(
    conn: &mut SqliteConnection,
    user_id: &str,
    item_id: &str,
    added_labels: &[String],
    trigger_version: i64,
    now: DateTime<Utc>,
) -> AppResult<usize> {
    if added_labels.is_empty() {
        return Ok(0);
    }
    let rules = repo::list_enabled_rules(conn, user_id).await?;
    let mut fired = 0;
    for rule in &rules {
        if !matches!(rule.config.trigger, RuleTrigger::LabelAdded { .. }) {
            continue;
        }
        let Some(current) = repo::fetch_item(conn, user_id, item_id, false).await? else {
            break;
        };
        let matched = added_labels.iter().find(|added| {
            trigger_matches(
                &rule.config.trigger,
                &RuleEvent::LabelAdded {
                    item: &current,
                    label: added,
                },
            )
        });
        let Some(matched) = matched.cloned() else {
            continue;
        };
        let action = {
            let event = RuleEvent::LabelAdded {
                item: &current,
                label: &matched,
            };
            evaluate_rule(rule, &event).cloned()
        };
        let Some(action) = action else {
            continue;
        };
        let event_key = format!("label:{}:{trigger_version}", matched.to_lowercase());
        if repo::claim_rule_run(conn, user_id, &rule.id, item_id, &event_key, now).await? {
            execute_action(
                conn,
                ActionContext {
                    user_id,
                    rule,
                    source: Some(&current),
                    ledger_item_id: item_id,
                    event_key: &event_key,
                },
                &action,
                now,
            )
            .await?;
            fired += 1;
        }
    }
    Ok(fired)
}

/// Create the next open occurrence of a recurring item that was just
/// completed. Returns the new item when one was created.
pub async fn spawn_next_occurrence(
    conn: &mut SqliteConnection,
    user_id: &str,
    completed: &Item,
    now: DateTime<Utc>,
) -> AppResult<Option<Item>> {
    if completed.recurrence == Recurrence::None {
        return Ok(None);
    }
    let due_at = match completed.due_at {
        Some(base) => next_occurrence(base, completed.recurrence, now),
        None => None,
    };
    let remind_at = match completed.remind_at {
        Some(base) => next_occurrence(base, completed.recurrence, now),
        None => None,
    };
    if due_at.is_none() && remind_at.is_none() {
        return Ok(None);
    }

    let write = ItemWrite {
        title: completed.title.clone(),
        body: completed.body.clone(),
        status: Some(ItemStatus::Todo),
        pinned: Some(false),
        archived: Some(false),
        labels: Some(completed.labels.clone()),
        label_colors: Some(completed.label_colors.clone()),
        checklist: Some(
            completed
                .checklist
                .iter()
                .map(|entry| ChecklistEntry {
                    id: entry.id.clone(),
                    text: entry.text.clone(),
                    done: false,
                })
                .collect(),
        ),
        due_at,
        remind_at,
        remind_weekdays: Some(if remind_at.is_some() {
            completed.remind_weekdays.clone()
        } else {
            Vec::new()
        }),
        remind_utc_offset_minutes: if remind_at.is_some() {
            completed.remind_utc_offset_minutes
        } else {
            None
        },
        recurrence: Some(completed.recurrence),
    };
    let next = repo::insert_item(conn, user_id, &new_id(), &write, now).await?;
    info!(source_item = %completed.id, next_item = %next.id, "created next recurring occurrence");
    Ok(Some(next))
}

fn delay_or_error(now: DateTime<Utc>, minutes: u32, field: &str) -> AppResult<DateTime<Utc>> {
    due_from_now(now, minutes)
        .ok_or_else(|| AppError::Internal(format!("{field} overflowed the supported date range")))
}

struct ActionContext<'a> {
    user_id: &'a str,
    rule: &'a Rule,
    source: Option<&'a Item>,
    ledger_item_id: &'a str,
    event_key: &'a str,
}

async fn execute_action(
    conn: &mut SqliteConnection,
    ctx: ActionContext<'_>,
    action: &RuleAction,
    now: DateTime<Utc>,
) -> AppResult<()> {
    let ActionContext {
        user_id,
        rule,
        source,
        ledger_item_id,
        event_key,
    } = ctx;
    match action {
        RuleAction::Reschedule {
            due_in_minutes,
            remind_in_minutes,
        } => {
            let Some(item) = source else {
                warn!(rule = %rule.id, "reschedule action had no source item");
                return Ok(());
            };
            let mut write = repo::item_to_write(item);
            if let Some(minutes) = due_in_minutes {
                write.due_at = Some(delay_or_error(now, *minutes, "due_in_minutes")?);
            }
            if let Some(minutes) = remind_in_minutes {
                write.remind_at = Some(delay_or_error(now, *minutes, "remind_in_minutes")?);
            }
            let updated = repo::update_item(conn, user_id, item, &write, now).await?;
            debug!(rule = %rule.id, item = %updated.id, version = updated.version, "rescheduled item");
        }
        RuleAction::CloneItem {
            title,
            due_in_minutes,
            remind_in_minutes,
        } => {
            let Some(item) = source else {
                warn!(rule = %rule.id, "clone_item action had no source item");
                return Ok(());
            };
            let due_at = due_in_minutes
                .map(|minutes| delay_or_error(now, minutes, "due_in_minutes"))
                .transpose()?;
            let remind_at = remind_in_minutes
                .map(|minutes| delay_or_error(now, minutes, "remind_in_minutes"))
                .transpose()?;
            let has_dates = due_at.is_some() || remind_at.is_some();
            let write = ItemWrite {
                title: title.clone().or_else(|| item.title.clone()),
                body: item.body.clone(),
                status: Some(if has_dates {
                    ItemStatus::Todo
                } else {
                    ItemStatus::Note
                }),
                pinned: Some(false),
                archived: Some(false),
                labels: Some(item.labels.clone()),
                label_colors: Some(item.label_colors.clone()),
                checklist: Some(
                    item.checklist
                        .iter()
                        .map(|entry| ChecklistEntry {
                            id: entry.id.clone(),
                            text: entry.text.clone(),
                            done: false,
                        })
                        .collect(),
                ),
                due_at,
                remind_at,
                remind_weekdays: Some(Vec::new()),
                remind_utc_offset_minutes: None,
                recurrence: Some(if has_dates {
                    item.recurrence
                } else {
                    Recurrence::None
                }),
            };
            let cloned = repo::insert_item(conn, user_id, &new_id(), &write, now).await?;
            debug!(rule = %rule.id, source = %item.id, clone = %cloned.id, "cloned item");
        }
        RuleAction::CreateItem {
            title,
            body,
            labels,
            pinned,
            status,
            due_in_minutes,
            remind_in_minutes,
        } => {
            let due_at = due_in_minutes
                .map(|minutes| delay_or_error(now, minutes, "due_in_minutes"))
                .transpose()?;
            let remind_at = remind_in_minutes
                .map(|minutes| delay_or_error(now, minutes, "remind_in_minutes"))
                .transpose()?;
            let has_dates = due_at.is_some() || remind_at.is_some();
            let write = ItemWrite {
                title: Some(title.clone()),
                body: body.clone(),
                status: Some(status.unwrap_or(if has_dates {
                    ItemStatus::Todo
                } else {
                    ItemStatus::Note
                })),
                pinned: Some(pinned.unwrap_or(false)),
                archived: Some(false),
                labels: Some(labels.clone().unwrap_or_default()),
                label_colors: None,
                checklist: Some(Vec::new()),
                due_at,
                remind_at,
                remind_weekdays: None,
                remind_utc_offset_minutes: None,
                recurrence: Some(Recurrence::None),
            };
            let created = repo::insert_item(conn, user_id, &new_id(), &write, now).await?;
            debug!(rule = %rule.id, item = %created.id, "created item from rule");
        }
        RuleAction::AddLabel { label } => {
            let Some(item) = source else {
                return Ok(());
            };
            if item
                .labels
                .iter()
                .any(|existing| existing.to_lowercase() == label.to_lowercase())
            {
                return Ok(());
            }
            if item.labels.len() >= MAX_LABELS {
                warn!(rule = %rule.id, item = %item.id, "add_label skipped: label limit reached");
                return Ok(());
            }
            let mut labels = item.labels.clone();
            labels.push(label.clone());
            labels.sort_by_key(|label| label.to_lowercase());
            let mut write = repo::item_to_write(item);
            write.labels = Some(labels);
            let updated = repo::update_item(conn, user_id, item, &write, now).await?;
            debug!(rule = %rule.id, item = %updated.id, version = updated.version, "added label");
        }
        RuleAction::RemoveLabel { label } => {
            let Some(item) = source else {
                return Ok(());
            };
            let wanted = label.to_lowercase();
            let labels: Vec<String> = item
                .labels
                .iter()
                .filter(|existing| existing.to_lowercase() != wanted)
                .cloned()
                .collect();
            if labels.len() == item.labels.len() {
                return Ok(());
            }
            let mut write = repo::item_to_write(item);
            write.labels = Some(labels);
            if let Some(colors) = write.label_colors.as_mut() {
                colors.remove(&wanted);
            }
            let updated = repo::update_item(conn, user_id, item, &write, now).await?;
            debug!(rule = %rule.id, item = %updated.id, version = updated.version, "removed label");
        }
        RuleAction::Pin => {
            let Some(item) = source else {
                return Ok(());
            };
            if item.pinned {
                return Ok(());
            }
            let mut write = repo::item_to_write(item);
            write.pinned = Some(true);
            let updated = repo::update_item(conn, user_id, item, &write, now).await?;
            debug!(rule = %rule.id, item = %updated.id, version = updated.version, "pinned item");
        }
        RuleAction::Notify { message } => {
            let title = truncate_chars(&rule.name, 200);
            let body = match message {
                Some(template) => {
                    truncate_chars(&render_message(template, &rule.name, source), 4000)
                }
                None => truncate_chars(
                    &source
                        .and_then(|item| item.title.clone().or_else(|| item.body.clone()))
                        .unwrap_or_else(|| "Automation triggered.".to_owned()),
                    4000,
                ),
            };
            let source_id = source.map(|item| item.id.as_str());
            let dedupe_key = format!("rule:{}:{}:{}", rule.id, ledger_item_id, event_key);
            let inserted = repo::insert_notification(
                conn,
                repo::NewNotification {
                    user_id,
                    rule_id: Some(&rule.id),
                    item_id: source_id,
                    title: &title,
                    body: Some(&body),
                    dedupe_key: Some(&dedupe_key),
                },
                now,
            )
            .await?;
            if inserted.is_some() {
                debug!(rule = %rule.id, "created notification");
            }
        }
    }
    Ok(())
}
