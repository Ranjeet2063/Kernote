//! Pure automation rule evaluation engine.
//!
//! The server owns persistence and side effects; this module decides *whether*
//! a stored rule matches an event and computes deterministic date arithmetic.

use chrono::{DateTime, Datelike, Duration, Months, NaiveDateTime, Utc, Weekday};

use crate::models::{
    Item, Recurrence, ReminderWeekday, Rule, RuleAction, RuleCondition, RuleTrigger,
};

/// A normalized event delivered to the rule engine. Item events always carry
/// the current source item snapshot.
#[derive(Debug, Clone, Copy)]
pub enum RuleEvent<'a> {
    ItemCompleted { item: &'a Item },
    ItemDue { item: &'a Item },
    LabelAdded { item: &'a Item, label: &'a str },
    Schedule,
}

impl<'a> RuleEvent<'a> {
    pub fn item(&self) -> Option<&'a Item> {
        match self {
            RuleEvent::ItemCompleted { item }
            | RuleEvent::ItemDue { item }
            | RuleEvent::LabelAdded { item, .. } => Some(item),
            RuleEvent::Schedule => None,
        }
    }
}

/// Whether `trigger` listens to `event`. Label matching is case-insensitive.
pub fn trigger_matches(trigger: &RuleTrigger, event: &RuleEvent<'_>) -> bool {
    match (trigger, event) {
        (RuleTrigger::ItemCompleted, RuleEvent::ItemCompleted { .. }) => true,
        (RuleTrigger::ItemDue, RuleEvent::ItemDue { .. }) => true,
        (RuleTrigger::LabelAdded { label }, RuleEvent::LabelAdded { label: added, .. }) => {
            label.to_lowercase() == added.to_lowercase()
        }
        (RuleTrigger::Schedule { .. }, RuleEvent::Schedule) => true,
        _ => false,
    }
}

/// Whether all configured conditions match the item (logical AND).
pub fn condition_matches(condition: &RuleCondition, item: &Item) -> bool {
    if let Some(status) = condition.status {
        if item.status != status {
            return false;
        }
    }
    if let Some(has_due) = condition.has_due {
        if item.due_at.is_some() != has_due {
            return false;
        }
    }
    if let Some(has_reminder) = condition.has_reminder {
        if item.remind_at.is_some() != has_reminder {
            return false;
        }
    }
    if let Some(label) = &condition.label {
        let wanted = label.to_lowercase();
        if !item.labels.iter().any(|l| l.to_lowercase() == wanted) {
            return false;
        }
    }
    if let Some(needle) = &condition.title_contains {
        let needle = needle.to_lowercase();
        let haystack = format!(
            "{}\n{}",
            item.title.as_deref().unwrap_or_default(),
            item.body.as_deref().unwrap_or_default()
        )
        .to_lowercase();
        if !haystack.contains(&needle) {
            return false;
        }
    }
    if let Some(pinned) = condition.pinned {
        if item.pinned != pinned {
            return false;
        }
    }
    true
}

/// Evaluate a rule against an event. Returns the action to execute when the
/// rule is enabled, not deleted, its trigger matches, and its conditions hold.
///
/// Schedule timing (the `every_minutes` bucket) is claimed by the server before
/// calling this; the pure engine only checks trigger/condition compatibility.
pub fn evaluate_rule<'a>(rule: &'a Rule, event: &RuleEvent<'_>) -> Option<&'a RuleAction> {
    if !rule.enabled || rule.deleted_at.is_some() {
        return None;
    }
    if !trigger_matches(&rule.config.trigger, event) {
        return None;
    }
    match event.item() {
        Some(item) => {
            if !condition_matches(&rule.config.condition, item) {
                return None;
            }
        }
        None => {
            if !rule.config.condition.is_empty() {
                return None;
            }
        }
    }
    Some(&rule.config.action)
}

/// Bucket number for a periodic schedule rule. A rule fires at most once per
/// bucket, which makes polling idempotent and avoids skipped/duplicated runs.
pub fn schedule_bucket(now: DateTime<Utc>, every_minutes: u32) -> i64 {
    let seconds = i64::from(every_minutes.max(1)) * 60;
    now.timestamp().div_euclid(seconds)
}

/// Compute `now + minutes`, returning `None` if the delay is not representable.
pub fn due_from_now(now: DateTime<Utc>, minutes: u32) -> Option<DateTime<Utc>> {
    now.checked_add_signed(Duration::minutes(i64::from(minutes)))
}

/// Compute the next recurring timestamp.
///
/// The result is always strictly after both `base` and `after`, so completing a
/// task early still advances to the next interval and completing an overdue
/// task skips missed intervals instead of immediately re-firing.
pub fn next_occurrence(
    base: DateTime<Utc>,
    recurrence: Recurrence,
    after: DateTime<Utc>,
) -> Option<DateTime<Utc>> {
    if recurrence == Recurrence::None {
        return None;
    }
    let mut candidate = base;
    // Bounded by 400 years of daily steps; protects against pathological input.
    for _ in 0..150_000 {
        candidate = match recurrence {
            Recurrence::None => return None,
            Recurrence::Daily => candidate.checked_add_signed(Duration::days(1))?,
            Recurrence::Weekly => candidate.checked_add_signed(Duration::weeks(1))?,
            Recurrence::Monthly => candidate.checked_add_months(Months::new(1))?,
        };
        if candidate > after {
            return Some(candidate);
        }
    }
    None
}

fn reminder_weekday(weekday: Weekday) -> ReminderWeekday {
    match weekday {
        Weekday::Sun => ReminderWeekday::Sun,
        Weekday::Mon => ReminderWeekday::Mon,
        Weekday::Tue => ReminderWeekday::Tue,
        Weekday::Wed => ReminderWeekday::Wed,
        Weekday::Thu => ReminderWeekday::Thu,
        Weekday::Fri => ReminderWeekday::Fri,
        Weekday::Sat => ReminderWeekday::Sat,
    }
}

/// The local weekday of a timestamp shifted by a fixed UTC offset in minutes
/// (`local = utc + offset`).
pub fn reminder_weekday_at(remind_at: DateTime<Utc>, offset_minutes: i32) -> ReminderWeekday {
    let local = remind_at + Duration::minutes(i64::from(offset_minutes));
    reminder_weekday(local.weekday())
}

/// Earliest timestamp on or after `remind_at` whose local weekday is selected.
/// The local clock time is preserved.
pub fn align_reminder_weekday(
    remind_at: DateTime<Utc>,
    weekdays: &[ReminderWeekday],
    offset_minutes: i32,
) -> DateTime<Utc> {
    if weekdays.is_empty() {
        return remind_at;
    }
    let offset = Duration::minutes(i64::from(offset_minutes));
    let current = reminder_weekday_at(remind_at, offset_minutes);
    if weekdays.contains(&current) {
        return remind_at;
    }
    for days in 1..=7i64 {
        let candidate = remind_at + offset + Duration::days(days);
        if weekdays.contains(&reminder_weekday(candidate.weekday())) {
            return remind_at + Duration::days(days);
        }
    }
    remind_at
}

/// Next selected-weekday occurrence strictly after `after`, keeping the local
/// clock time from `template` and using the fixed UTC offset.
pub fn next_weekday_reminder(
    after: DateTime<Utc>,
    template: DateTime<Utc>,
    weekdays: &[ReminderWeekday],
    offset_minutes: i32,
) -> Option<DateTime<Utc>> {
    if weekdays.is_empty() {
        return None;
    }
    let offset = Duration::minutes(i64::from(offset_minutes));
    let template_local = template + offset;
    let after_local = after + offset;
    let time = template_local.time();
    let mut date = after_local.date_naive();
    for _ in 0..=8 {
        let candidate_naive = NaiveDateTime::new(date, time);
        let candidate_local = DateTime::<Utc>::from_naive_utc_and_offset(candidate_naive, Utc);
        if candidate_local > after_local
            && weekdays.contains(&reminder_weekday(candidate_local.weekday()))
        {
            return Some(candidate_local - offset);
        }
        date = date.succ_opt()?;
    }
    None
}

/// Render a notification message template. `{{title}}` expands to the source
/// item's title, falling back to `fallback` when there is no title or item.
pub fn render_message(template: &str, fallback: &str, item: Option<&Item>) -> String {
    let title = item
        .and_then(|i| i.title.as_deref())
        .filter(|t| !t.is_empty())
        .unwrap_or(fallback);
    template.replace("{{title}}", title)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{ItemKind, ItemStatus, RuleCondition, RuleConfig, RuleTrigger};
    use chrono::TimeZone;

    fn ts(y: i32, m: u32, d: u32, h: u32, min: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(y, m, d, h, min, 0).unwrap()
    }

    fn item(status: ItemStatus, labels: &[&str]) -> Item {
        Item {
            id: "00000000-0000-4000-8000-000000000001".into(),
            kind: ItemKind::Item,
            title: Some("Buy milk".into()),
            body: Some("Two liters".into()),
            status,
            pinned: false,
            archived: false,
            labels: labels.iter().map(|s| s.to_string()).collect(),
            label_colors: Default::default(),
            checklist: vec![],
            due_at: Some(ts(2026, 12, 16, 9, 0)),
            remind_at: None,
            remind_weekdays: vec![],
            remind_utc_offset_minutes: None,
            recurrence: Recurrence::None,
            version: 2,
            created_at: ts(2026, 12, 16, 8, 0),
            updated_at: ts(2026, 12, 16, 8, 30),
            deleted_at: None,
        }
    }

    fn rule(trigger: RuleTrigger, condition: RuleCondition, action: RuleAction) -> Rule {
        Rule {
            id: "00000000-0000-4000-8000-000000000002".into(),
            name: "Test rule".into(),
            enabled: true,
            config: RuleConfig {
                trigger,
                condition,
                action,
            },
            version: 1,
            created_at: ts(2026, 12, 16, 8, 0),
            updated_at: ts(2026, 12, 16, 8, 0),
            deleted_at: None,
        }
    }

    #[test]
    fn label_added_is_case_insensitive() {
        let r = rule(
            RuleTrigger::LabelAdded {
                label: "Work".into(),
            },
            RuleCondition::default(),
            RuleAction::Pin,
        );
        let i = item(ItemStatus::Todo, &["work"]);
        assert!(evaluate_rule(
            &r,
            &RuleEvent::LabelAdded {
                item: &i,
                label: "WORK"
            }
        )
        .is_some());
        assert!(evaluate_rule(
            &r,
            &RuleEvent::LabelAdded {
                item: &i,
                label: "home"
            }
        )
        .is_none());
    }

    #[test]
    fn conditions_are_anded() {
        let r = rule(
            RuleTrigger::ItemCompleted,
            RuleCondition {
                label: Some("work".into()),
                has_due: Some(true),
                title_contains: Some("milk".into()),
                ..RuleCondition::default()
            },
            RuleAction::Pin,
        );
        let matching = item(ItemStatus::Done, &["Work"]);
        assert!(evaluate_rule(&r, &RuleEvent::ItemCompleted { item: &matching }).is_some());

        let mut missing_label = matching.clone();
        missing_label.labels.clear();
        assert!(evaluate_rule(
            &r,
            &RuleEvent::ItemCompleted {
                item: &missing_label
            }
        )
        .is_none());
    }

    #[test]
    fn disabled_and_deleted_rules_do_not_fire() {
        let i = item(ItemStatus::Done, &[]);
        let mut r = rule(
            RuleTrigger::ItemCompleted,
            RuleCondition::default(),
            RuleAction::Pin,
        );
        r.enabled = false;
        assert!(evaluate_rule(&r, &RuleEvent::ItemCompleted { item: &i }).is_none());
        r.enabled = true;
        r.deleted_at = Some(ts(2026, 12, 16, 9, 0));
        assert!(evaluate_rule(&r, &RuleEvent::ItemCompleted { item: &i }).is_none());
    }

    #[test]
    fn schedule_bucket_is_stable_within_interval() {
        let a = ts(2026, 12, 16, 10, 0);
        let b = ts(2026, 12, 16, 10, 14);
        let c = ts(2026, 12, 16, 10, 15);
        assert_eq!(schedule_bucket(a, 15), schedule_bucket(b, 15));
        assert_ne!(schedule_bucket(b, 15), schedule_bucket(c, 15));
    }

    #[test]
    fn next_occurrence_advances_even_when_completed_early() {
        let base = ts(2026, 12, 18, 9, 0);
        let now = ts(2026, 12, 16, 9, 0);
        assert_eq!(
            next_occurrence(base, Recurrence::Daily, now),
            Some(ts(2026, 12, 19, 9, 0))
        );
        assert_eq!(
            next_occurrence(base, Recurrence::Weekly, now),
            Some(ts(2026, 12, 25, 9, 0))
        );
        assert_eq!(
            next_occurrence(base, Recurrence::Monthly, now),
            Some(ts(2027, 1, 18, 9, 0))
        );
    }

    #[test]
    fn next_occurrence_skips_missed_intervals() {
        let base = ts(2026, 12, 10, 9, 0);
        let now = ts(2026, 12, 16, 10, 0);
        assert_eq!(
            next_occurrence(base, Recurrence::Daily, now),
            Some(ts(2026, 12, 17, 9, 0))
        );
        assert_eq!(
            next_occurrence(base, Recurrence::Weekly, now),
            Some(ts(2026, 12, 17, 9, 0))
        );
    }

    #[test]
    fn next_occurrence_none_for_non_recurring() {
        let base = ts(2026, 12, 10, 9, 0);
        assert_eq!(next_occurrence(base, Recurrence::None, base), None);
    }

    #[test]
    fn message_rendering_replaces_title_token() {
        let i = item(ItemStatus::Todo, &[]);
        assert_eq!(
            render_message("Done with {{title}} ({{title}})", "Fallback", Some(&i)),
            "Done with Buy milk (Buy milk)"
        );
        assert_eq!(
            render_message("Hello {{title}}", "My rule", None),
            "Hello My rule"
        );
        assert_eq!(render_message("No token", "My rule", None), "No token");
    }
    #[test]
    fn weekday_reminders_align_and_advance_in_local_time() {
        // 2026-12-16 is a Wednesday. UTC+1 (e.g. CET).
        let base = ts(2026, 12, 16, 8, 30);
        let days = [ReminderWeekday::Mon, ReminderWeekday::Fri];
        let aligned = align_reminder_weekday(base, &days, 60);
        // Next selected local day after Wednesday is Friday.
        assert_eq!(aligned, ts(2026, 12, 18, 8, 30));
        assert_eq!(reminder_weekday_at(aligned, 60), ReminderWeekday::Fri);
        let next = next_weekday_reminder(ts(2026, 12, 18, 8, 30), aligned, &days, 60).unwrap();
        assert_eq!(next, ts(2026, 12, 21, 8, 30));
        let next2 = next_weekday_reminder(ts(2026, 12, 21, 9, 0), aligned, &days, 60).unwrap();
        assert_eq!(next2, ts(2026, 12, 25, 8, 30));
    }

    #[test]
    fn weekday_reminder_respects_fixed_offset_near_midnight() {
        // 23:30 UTC on Sunday = Monday 00:30 at UTC+1.
        let base = ts(2026, 12, 20, 23, 30);
        assert_eq!(reminder_weekday_at(base, 60), ReminderWeekday::Mon);
        let aligned = align_reminder_weekday(base, &[ReminderWeekday::Wed], 60);
        assert_eq!(aligned, ts(2026, 12, 22, 23, 30));
        let next = next_weekday_reminder(
            ts(2026, 12, 22, 23, 30),
            aligned,
            &[ReminderWeekday::Wed],
            60,
        )
        .unwrap();
        assert_eq!(next, ts(2026, 12, 29, 23, 30));
    }
}
