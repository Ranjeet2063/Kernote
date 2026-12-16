//! Time helpers. All persisted timestamps are UTC, truncated to milliseconds,
//! and formatted with a fixed-width RFC 3339 representation so SQLite text
//! ordering matches chronological ordering.

use chrono::{DateTime, SecondsFormat, TimeZone, Utc};

use crate::error::{AppError, AppResult};

/// Normalize any timestamp to UTC millisecond precision.
pub fn truncate_ms(value: DateTime<Utc>) -> DateTime<Utc> {
    Utc.timestamp_millis_opt(value.timestamp_millis())
        .single()
        .unwrap_or(value)
}

/// Current UTC time at millisecond precision.
pub fn now_utc() -> DateTime<Utc> {
    truncate_ms(Utc::now())
}

/// Format a timestamp for storage or SQL comparison.
pub fn ts(value: DateTime<Utc>) -> String {
    truncate_ms(value).to_rfc3339_opts(SecondsFormat::Millis, true)
}

/// Parse a timestamp read from SQLite.
pub fn parse_ts(value: &str) -> AppResult<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .map(|dt| truncate_ms(dt.with_timezone(&Utc)))
        .map_err(|error| AppError::Internal(format!("invalid stored timestamp {value:?}: {error}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formatting_is_fixed_width_and_roundtrips() {
        let value = Utc.with_ymd_and_hms(2026, 1, 2, 3, 4, 5).unwrap()
            + chrono::Duration::milliseconds(678);
        let text = ts(value);
        assert_eq!(text, "2026-01-02T03:04:05.678Z");
        assert_eq!(parse_ts(&text).unwrap(), value);
    }
}
