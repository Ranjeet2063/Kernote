import type {
  ChecklistEntry,
  Item,
  ItemStatus,
  ItemWrite,
  Recurrence,
  Rule,
  RuleAction,
  RuleCondition,
  RuleConfig,
  RuleTrigger,
  RuleWrite,
} from './api.models';

export const MAX_LABEL_LENGTH = 32;
export const MAX_LABELS = 20;
export const MAX_CHECKLIST_ENTRIES = 100;
export const MAX_TITLE_LENGTH = 200;
export const MAX_BODY_LENGTH = 20_000;

/** UUID v4 helper that also works in non-secure test environments. */
export function newId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
}

export function cleanLabel(raw: string): string {
  return raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_LENGTH);
}

/** Parse a comma-separated label input into normalized, unique, sorted labels. */
export function parseLabels(raw: string, existing: string[] = []): string[] {
  const seen = new Set(existing.map((label) => label.toLowerCase()));
  const result = [...existing];
  for (const piece of raw.split(',')) {
    const label = cleanLabel(piece);
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    result.push(label);
  }
  return sortLabels(result);
}

export function sortLabels(labels: string[]): string[] {
  return [...labels].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}

export function cleanSingleLine(raw: string): string {
  return raw.split(/\s+/).filter(Boolean).join(' ');
}

export function cleanBody(raw: string): string {
  return raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
}

export function normalizeChecklist(entries: ChecklistEntry[]): ChecklistEntry[] {
  return entries
    .map((entry) => ({
      id: entry.id || newId(),
      text: cleanSingleLine(entry.text).slice(0, 500),
      done: Boolean(entry.done),
    }))
    .filter((entry) => entry.text.length > 0)
    .slice(0, MAX_CHECKLIST_ENTRIES);
}

/**
 * Normalize a write payload locally so optimistic items look like what the
 * server will persist. Mirrors `crates/core/src/validation.rs`.
 */
export function normalizeItemWrite(write: ItemWrite): ItemWrite {
  const title = write.title ? cleanSingleLine(write.title).slice(0, MAX_TITLE_LENGTH) : '';
  const body = write.body ? cleanBody(write.body).slice(0, MAX_BODY_LENGTH) : '';
  // Preserve the first spelling of case-insensitively duplicated labels, then
  // sort like the server validation does.
  const seenLabels = new Set<string>();
  const uniqueLabels: string[] = [];
  for (const rawLabel of write.labels ?? []) {
    const label = cleanLabel(rawLabel);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seenLabels.has(key)) continue;
    seenLabels.add(key);
    uniqueLabels.push(label);
  }
  const labels = sortLabels(uniqueLabels).slice(0, MAX_LABELS);
  const checklist = normalizeChecklist(write.checklist ?? []);
  const due_at = write.due_at ? new Date(write.due_at).toISOString() : null;
  const remind_at = write.remind_at ? new Date(write.remind_at).toISOString() : null;
  let status: ItemStatus = write.status ?? 'note';
  // Dated items are tasks unless explicitly completed.
  if (status === 'note' && (due_at || remind_at)) status = 'todo';
  let recurrence: Recurrence = write.recurrence ?? 'none';
  if (!due_at && !remind_at) recurrence = 'none';

  return {
    title: title || null,
    body: body || null,
    status,
    pinned: Boolean(write.pinned),
    archived: Boolean(write.archived),
    labels,
    checklist,
    due_at,
    remind_at,
    recurrence,
  };
}

export function itemWriteHasContent(write: ItemWrite): boolean {
  return Boolean(
    (write.title && write.title.trim()) ||
    (write.body && write.body.trim()) ||
    (write.checklist ?? []).some((entry) => entry.text.trim()),
  );
}

/** Build the editable replacement payload for an existing item. */
export function writeFromItem(item: Item): ItemWrite {
  return {
    title: item.title ?? null,
    body: item.body ?? null,
    status: item.status,
    pinned: Boolean(item.pinned),
    archived: Boolean(item.archived),
    labels: [...(item.labels ?? [])],
    checklist: (item.checklist ?? []).map((entry) => ({
      id: entry.id,
      text: entry.text,
      done: Boolean(entry.done),
    })),
    due_at: item.due_at ?? null,
    remind_at: item.remind_at ?? null,
    recurrence: item.recurrence ?? 'none',
  };
}

/** Construct the optimistic local item from a normalized write payload. */
export function optimisticItemFromWrite(
  id: string,
  normalized: ItemWrite,
  existing: Item | null,
  now: string,
): Item {
  return {
    id,
    kind: 'item',
    title: normalized.title ?? null,
    body: normalized.body ?? null,
    status: normalized.status ?? 'note',
    pinned: Boolean(normalized.pinned),
    archived: Boolean(normalized.archived),
    labels: normalized.labels ?? [],
    checklist: normalized.checklist ?? [],
    due_at: normalized.due_at ?? null,
    remind_at: normalized.remind_at ?? null,
    recurrence: normalized.recurrence ?? 'none',
    version: existing?.version ?? 0,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    deleted_at: existing?.deleted_at ?? null,
  };
}

export function writeFromRule(rule: Rule): RuleWrite {
  return {
    name: rule.name,
    enabled: rule.enabled,
    config: structuredClone(rule.config),
  };
}

export function normalizeRuleWrite(write: RuleWrite): RuleWrite {
  return {
    name: cleanSingleLine(write.name),
    enabled: write.enabled ?? true,
    config: structuredClone(write.config),
  };
}

export function optimisticRuleFromWrite(
  id: string,
  normalized: RuleWrite,
  existing: Rule | null,
  now: string,
): Rule {
  return {
    id,
    name: normalized.name,
    enabled: normalized.enabled ?? true,
    config: structuredClone(normalized.config),
    version: existing?.version ?? 0,
    created_at: existing?.created_at ?? now,
    updated_at: now,
    deleted_at: existing?.deleted_at ?? null,
  };
}

export function itemTitle(item: Item): string {
  return item.title?.trim() || item.body?.trim().split('\n')[0] || 'Untitled item';
}

export function hasSchedule(item: Item): boolean {
  return Boolean(item.due_at || item.remind_at);
}

export function isDone(item: Item): boolean {
  return item.status === 'done';
}

export function itemNextDate(item: Item): string | null {
  const dates = [item.due_at, item.remind_at].filter((value): value is string => Boolean(value));
  if (dates.length === 0) return null;
  return dates.sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0];
}

/**
 * Date used to group an item in the Due view: an explicit due date takes
 * precedence over the reminder, so a reminder that already fired does not make
 * a task due tomorrow look overdue.
 */
export function itemScheduleAnchor(item: Item): string | null {
  return item.due_at ?? item.remind_at ?? null;
}

export function isOverdue(item: Item, now = new Date()): boolean {
  if (item.status === 'done' || item.archived || item.deleted_at) return false;
  const anchor = itemScheduleAnchor(item);
  return anchor !== null && new Date(anchor).getTime() < now.getTime();
}

// ---------------------------------------------------------------------------
// Date helpers for inputs and compact display
// ---------------------------------------------------------------------------

function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

/** Convert an ISO timestamp into the local `YYYY-MM-DDTHH:mm` input value. */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Convert a `datetime-local` input value into an ISO UTC timestamp. */
export function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function localClock(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function sameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Compact human-friendly date badge: `Today 18:00`, `Tomorrow 09:00`, `Dec 20, 18:00`. */
export function formatCompactDateTime(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const clock = localClock(date);
  if (sameLocalDay(date, now)) return `Today ${clock}`;
  if (sameLocalDay(date, tomorrow)) return `Tomorrow ${clock}`;
  if (sameLocalDay(date, yesterday)) return `Yesterday ${clock}`;
  const monthDay = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(date);
  if (date.getFullYear() !== now.getFullYear()) {
    return `${monthDay}, ${date.getFullYear()} ${clock}`;
  }
  return `${monthDay}, ${clock}`;
}

/** Date-only label for grouping (`Today`, `Tomorrow`, `Dec 20`). */
export function formatDayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (sameLocalDay(date, now)) return 'Today';
  if (sameLocalDay(date, tomorrow)) return 'Tomorrow';
  const monthDay = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(date);
  return date.getFullYear() === now.getFullYear() ? monthDay : `${monthDay}, ${date.getFullYear()}`;
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function formatNotificationTime(iso: string, now = new Date()): string {
  return formatCompactDateTime(iso, now);
}

export function recurrenceLabel(recurrence: Recurrence | undefined): string {
  switch (recurrence) {
    case 'daily':
      return 'Daily';
    case 'weekly':
      return 'Weekly';
    case 'monthly':
      return 'Monthly';
    default:
      return '';
  }
}

export function emptyRuleCondition(): RuleCondition {
  return {};
}

export function ruleConditionSummary(condition: RuleCondition | undefined): string[] {
  if (!condition) return [];
  const parts: string[] = [];
  if (condition.status) parts.push(`status is ${condition.status}`);
  if (condition.has_due === true) parts.push('has a due date');
  if (condition.has_due === false) parts.push('has no due date');
  if (condition.has_reminder === true) parts.push('has a reminder');
  if (condition.has_reminder === false) parts.push('has no reminder');
  if (condition.pinned === true) parts.push('is pinned');
  if (condition.pinned === false) parts.push('is not pinned');
  if (condition.label) parts.push(`has label #${condition.label}`);
  if (condition.title_contains) parts.push(`text contains “${condition.title_contains}”`);
  return parts;
}

export function ruleTriggerSummary(trigger: RuleTrigger): string {
  switch (trigger.type) {
    case 'item_completed':
      return 'an item is completed';
    case 'item_due':
      return 'an item becomes due';
    case 'label_added':
      return `label #${trigger.label} is added`;
    case 'schedule':
      return `every ${formatEveryMinutes(trigger.every_minutes)}`;
  }
}

export function formatEveryMinutes(minutes: number): string {
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? 'day' : `${days} days`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? 'hour' : `${hours} hours`;
  }
  return minutes === 1 ? 'minute' : `${minutes} minutes`;
}

export function formatDelay(minutes: number): string {
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '1 day' : `${days} days`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? '1 hour' : `${hours} hours`;
  }
  return `${minutes} min`;
}

export function ruleActionSummary(action: RuleAction): string {
  switch (action.type) {
    case 'reschedule': {
      const parts: string[] = [];
      if (action.due_in_minutes != null) parts.push(`due in ${formatDelay(action.due_in_minutes)}`);
      if (action.remind_in_minutes != null) {
        parts.push(`remind in ${formatDelay(action.remind_in_minutes)}`);
      }
      return `reschedule ${parts.join(' and ')}`;
    }
    case 'clone_item': {
      const parts: string[] = [];
      if (action.title) parts.push(`as “${action.title}”`);
      if (action.due_in_minutes != null) parts.push(`due in ${formatDelay(action.due_in_minutes)}`);
      if (action.remind_in_minutes != null) {
        parts.push(`remind in ${formatDelay(action.remind_in_minutes)}`);
      }
      return `clone the item${parts.length ? ` ${parts.join(', ')}` : ''}`;
    }
    case 'create_item': {
      const parts: string[] = [];
      if (action.due_in_minutes != null) parts.push(`due in ${formatDelay(action.due_in_minutes)}`);
      if (action.remind_in_minutes != null) {
        parts.push(`remind in ${formatDelay(action.remind_in_minutes)}`);
      }
      return `create “${action.title}”${parts.length ? ` (${parts.join(', ')})` : ''}`;
    }
    case 'add_label':
      return `add label #${action.label}`;
    case 'remove_label':
      return `remove label #${action.label}`;
    case 'pin':
      return 'pin the item';
    case 'notify':
      return action.message ? `notify “${action.message}”` : 'send a notification';
  }
}

export function ruleConfigSummary(config: RuleConfig): {
  when: string;
  if: string | null;
  then: string;
} {
  const conditions = ruleConditionSummary(config.condition);
  return {
    when: ruleTriggerSummary(config.trigger),
    if: conditions.length ? conditions.join(' and ') : null,
    then: ruleActionSummary(config.action),
  };
}

/** Whether a rule action needs a source item (invalid for schedule triggers). */
export function actionRequiresSource(type: RuleAction['type']): boolean {
  return !(type === 'create_item' || type === 'notify');
}
