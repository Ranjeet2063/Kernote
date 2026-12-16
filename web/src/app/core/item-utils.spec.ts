import {
  formatCompactDateTime,
  formatDelay,
  itemNextDate,
  itemScheduleAnchor,
  normalizeItemWrite,
  parseLabels,
  recurrenceLabel,
  ruleConfigSummary,
  ruleConditionSummary,
  toLocalInput,
  fromLocalInput,
  writeFromItem,
} from './item-utils';
import type { Item, RuleConfig } from './api.models';

describe('item-utils', () => {
  it('parses, cleans, deduplicates, and sorts labels', () => {
    expect(parseLabels(' #Work, errands, work ,  home ')).toEqual(['errands', 'home', 'Work']);
    expect(parseLabels('', ['b', 'A'])).toEqual(['A', 'b']);
  });

  it('normalizes item writes like the server', () => {
    const normalized = normalizeItemWrite({
      title: '  My   title \n ',
      body: '  hello\r\nworld  ',
      labels: ['#Work', 'work', 'home'],
      checklist: [
        { id: 'a', text: '  one  ', done: false },
        { id: 'b', text: '   ', done: false },
      ],
      due_at: '2026-12-20T10:00:00.000Z',
    });
    expect(normalized.title).toBe('My title');
    expect(normalized.body).toBe('hello\nworld');
    expect(normalized.labels).toEqual(['home', 'Work']);
    expect(normalized.checklist).toEqual([{ id: 'a', text: 'one', done: false }]);
    expect(normalized.status).toBe('todo');
    expect(normalized.pinned).toBe(false);
    expect(normalized.recurrence).toBe('none');
  });

  it('drops recurrence when there is no date', () => {
    const normalized = normalizeItemWrite({ body: 'note', recurrence: 'daily' });
    expect(normalized.recurrence).toBe('none');
    expect(normalized.status).toBe('note');
  });

  it('round-trips datetime-local values', () => {
    const iso = '2026-12-20T10:30:00.000Z';
    const local = toLocalInput(iso);
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(fromLocalInput(local)).toBe(iso);
    expect(fromLocalInput('')).toBeNull();
  });

  it('formats compact dates and picks the earliest due/reminder', () => {
    const now = new Date(2026, 11, 16, 9, 0, 0);
    const today = new Date(2026, 11, 16, 18, 5, 0).toISOString();
    const tomorrow = new Date(2026, 11, 17, 8, 0, 0).toISOString();
    expect(formatCompactDateTime(today, now)).toBe('Today 18:05');
    expect(formatCompactDateTime(tomorrow, now)).toBe('Tomorrow 08:00');
    expect(formatCompactDateTime(null, now)).toBe('');

    const item: Item = {
      id: 'x',
      kind: 'item',
      status: 'todo',
      version: 1,
      created_at: today,
      updated_at: today,
      due_at: tomorrow,
      remind_at: today,
    };
    expect(itemNextDate(item)).toBe(today);
    expect(itemScheduleAnchor(item)).toBe(tomorrow);
    expect(itemScheduleAnchor({ ...item, due_at: null })).toBe(today);
    expect(writeFromItem(item).status).toBe('todo');
    expect(recurrenceLabel('weekly')).toBe('Weekly');
    expect(formatDelay(90)).toBe('90 min');
    expect(formatDelay(120)).toBe('2 hours');
  });

  it('summarizes rule conditions and actions for the UI', () => {
    expect(
      ruleConditionSummary({
        status: 'todo',
        has_due: true,
        pinned: false,
        label: 'work',
        title_contains: 'invoice',
      }),
    ).toEqual([
      'status is todo',
      'has a due date',
      'is not pinned',
      'has label #work',
      'text contains “invoice”',
    ]);

    const config: RuleConfig = {
      trigger: { type: 'label_added', label: 'urgent' },
      condition: { pinned: false },
      action: { type: 'reschedule', due_in_minutes: 60, remind_in_minutes: null },
    };
    const summary = ruleConfigSummary(config);
    expect(summary.when).toBe('label #urgent is added');
    expect(summary.if).toBe('is not pinned');
    expect(summary.then).toBe('reschedule due in 1 hour');
  });
});
