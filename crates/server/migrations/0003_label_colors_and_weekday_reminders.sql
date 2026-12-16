-- Label color hints (bounded lowercase-label -> palette map) and repeating
-- weekday reminders. Weekdays are interpreted in local time using the stored
-- fixed UTC offset in minutes (local = UTC + offset).

ALTER TABLE items ADD COLUMN label_colors_json TEXT NOT NULL DEFAULT '{}' CHECK (
    json_valid(label_colors_json)
    AND json_type(label_colors_json) = 'object'
    AND length(CAST(label_colors_json AS BLOB)) <= 8192
);

ALTER TABLE items ADD COLUMN remind_weekdays_json TEXT NOT NULL DEFAULT '[]' CHECK (
    json_valid(remind_weekdays_json)
    AND json_type(remind_weekdays_json) = 'array'
    AND length(CAST(remind_weekdays_json AS BLOB)) <= 2048
);

ALTER TABLE items ADD COLUMN remind_utc_offset_minutes INTEGER CHECK (
    remind_utc_offset_minutes IS NULL
    OR (remind_utc_offset_minutes BETWEEN -840 AND 840)
);
