import type {
  ChecklistEntry,
  Item,
  ItemStatus,
  ItemWrite,
  Recurrence,
  Rule,
  RuleAction,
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

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Whether a rule action needs a source item (invalid for schedule triggers). */
export function actionRequiresSource(type: RuleAction['type']): boolean {
  return !(type === 'create_item' || type === 'notify');
}
