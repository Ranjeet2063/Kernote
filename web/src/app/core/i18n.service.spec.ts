import type { Item, RuleConfig } from './api.models';
import { I18nService } from './i18n.service';

describe('I18nService', () => {
  let i18n: I18nService;

  beforeEach(() => {
    i18n = new I18nService();
  });

  it('loads English messages from the JSON dictionary and interpolates params', () => {
    expect(i18n.t('nav.notes')).toBe('Notes');
    expect(i18n.t('capture.labelsHint', { max: 20 })).toContain('20');
    expect(i18n.t('item.editLabel', { title: 'Groceries' })).toBe('Edit Groceries');
  });

  it('keeps unknown placeholders so literal template tokens can be displayed', () => {
    expect(i18n.t('ruleEditor.notifyMessagePlaceholder')).toBe('Due: {{title}}');
    expect(i18n.t('ruleEditor.notifyHint')).toContain('{{title}}');
    expect(i18n.t('rule.action.notify', { message: 'Due: {{title}}' })).toBe(
      'notify “Due: {{title}}”',
    );
  });

  it('formats compact dates from dictionary patterns', () => {
    const now = new Date(2026, 11, 16, 9, 0, 0);
    const today = new Date(2026, 11, 16, 18, 5, 0).toISOString();
    const tomorrow = new Date(2026, 11, 17, 8, 0, 0).toISOString();
    const nextYear = new Date(2027, 0, 3, 7, 30, 0).toISOString();
    expect(i18n.formatCompactDateTime(today, now)).toBe('Today 18:05');
    expect(i18n.formatCompactDateTime(tomorrow, now)).toBe('Tomorrow 08:00');
    expect(i18n.formatCompactDateTime(nextYear, now)).toBe('Jan 3, 2027 07:30');
    expect(i18n.formatCompactDateTime(null, now)).toBe('');
  });

  it('localizes statuses, recurrence, durations, and untitled notes', () => {
    expect(i18n.statusLabel('todo')).toBe('To-do');
    expect(i18n.recurrenceLabel('weekly')).toBe('Weekly');
    expect(i18n.recurrenceLabel('none')).toBe('');
    expect(i18n.formatDelay(120)).toBe('2 hours');
    expect(i18n.formatDelay(90)).toBe('90 minutes');
    const item: Item = {
      id: 'x',
      kind: 'item',
      status: 'note',
      version: 1,
      created_at: '2026-12-16T10:00:00Z',
      updated_at: '2026-12-16T10:00:00Z',
    };
    expect(i18n.itemTitle(item)).toBe('Untitled item');
    expect(i18n.itemTitle({ ...item, title: '  Groceries ' })).toBe('Groceries');
  });

  it('builds rule summaries from dictionary keys', () => {
    expect(
      i18n.ruleConditionSummary({
        status: 'todo',
        has_due: true,
        pinned: false,
        label: 'work',
        title_contains: 'invoice',
      }),
    ).toEqual([
      'status is To-do',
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
    const summary = i18n.ruleConfigSummary(config);
    expect(summary.when).toBe('label #urgent is added');
    expect(summary.if).toBe('is not pinned');
    expect(summary.then).toBe('reschedule due in 1 hour');

    expect(i18n.ruleTriggerSummary({ type: 'schedule', every_minutes: 60 })).toBe('every hour');
    expect(i18n.ruleTriggerSummary({ type: 'schedule', every_minutes: 1440 })).toBe('every day');
    expect(i18n.ruleTriggerSummary({ type: 'schedule', every_minutes: 15 })).toBe(
      'every 15 minutes',
    );
    expect(
      i18n.ruleActionSummary({
        type: 'clone_item',
        title: 'Follow-up',
        due_in_minutes: 1440,
        remind_in_minutes: null,
      }),
    ).toBe('clone the item as “Follow-up”, due in 1 day');
    expect(
      i18n.ruleActionSummary({
        type: 'create_item',
        title: 'Standup',
        due_in_minutes: 60,
        remind_in_minutes: null,
      }),
    ).toBe('create “Standup” (due in 1 hour)');
    expect(i18n.ruleActionSummary({ type: 'notify', message: 'Due: {{title}}' })).toBe(
      'notify “Due: {{title}}”',
    );
  });
});
