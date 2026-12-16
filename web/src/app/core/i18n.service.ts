import { Injectable, computed, signal } from '@angular/core';

import en from '../i18n/en.json';
import type {
  Item,
  ItemStatus,
  Recurrence,
  ReminderWeekday,
  RuleAction,
  RuleCondition,
  RuleConfig,
  RuleTrigger,
} from './api.models';

export type MessageKey = keyof typeof en;
export type TranslateParams = Record<string, string | number>;
export type TranslateFn = (key: MessageKey, params?: TranslateParams) => string;

type Dictionary = Record<MessageKey, string>;

const DICTIONARIES = {
  en: en as Dictionary,
} as const;

export type Locale = keyof typeof DICTIONARIES;

function pad(value: number): string {
  return value.toString().padStart(2, '0');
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

/**
 * Tiny dictionary-backed translation layer.
 *
 * Every user-facing string lives in `src/app/i18n/en.json` as a flat key. Add a
 * new language by adding a JSON file with the same keys and registering it in
 * `DICTIONARIES`. `t()` is an arrow function so it can be passed around as a
 * plain function reference; it reads the `messages` signal, which means
 * templates using `i18n.t(...)` update automatically if the locale changes.
 */
@Injectable({ providedIn: 'root' })
export class I18nService {
  readonly locale = signal<Locale>('en');
  private readonly messages = computed<Dictionary>(() => DICTIONARIES[this.locale()]);

  readonly t: TranslateFn = (key, params) => {
    const template = this.messages()[key] ?? key;
    if (!params) return template;
    return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) => {
      const value = params[name];
      return value === undefined ? match : String(value);
    });
  };

  statusLabel(status: ItemStatus): string {
    switch (status) {
      case 'note':
        return this.t('status.note');
      case 'todo':
        return this.t('status.todo');
      case 'done':
        return this.t('status.done');
    }
  }

  recurrenceLabel(recurrence: Recurrence | undefined): string {
    switch (recurrence) {
      case 'daily':
        return this.t('recurrence.daily');
      case 'weekly':
        return this.t('recurrence.weekly');
      case 'monthly':
        return this.t('recurrence.monthly');
      default:
        return '';
    }
  }

  itemTitle(item: Item): string {
    return item.title?.trim() || item.body?.trim().split('\n')[0] || this.t('item.untitled');
  }

  /** Compact date badge: `Today 18:00`, `Tomorrow 09:00`, `Dec 20, 18:00`. */
  formatCompactDateTime(iso: string | null | undefined, now = new Date()): string {
    if (!iso) return '';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    const clock = localClock(date);
    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);

    if (sameLocalDay(date, now)) return this.t('date.today', { time: clock });
    if (sameLocalDay(date, tomorrow)) return this.t('date.tomorrow', { time: clock });
    if (sameLocalDay(date, yesterday)) return this.t('date.yesterday', { time: clock });

    const monthDay = new Intl.DateTimeFormat(this.locale(), {
      month: 'short',
      day: 'numeric',
    }).format(date);
    if (date.getFullYear() !== now.getFullYear()) {
      return this.t('date.monthDayYearTime', {
        date: monthDay,
        year: date.getFullYear(),
        time: clock,
      });
    }
    return this.t('date.monthDayTime', { date: monthDay, time: clock });
  }

  formatLocalDateTimeField(localValue: string): string {
    if (!localValue) return '';
    const date = new Date(localValue);
    if (Number.isNaN(date.getTime())) return '';
    const datePart = new Intl.DateTimeFormat(this.locale(), {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
    return `${datePart} · ${localClock(date)}`;
  }

  formatMonthYear(year: number, monthIndex: number): string {
    const value = new Intl.DateTimeFormat(this.locale(), {
      month: 'long',
      year: 'numeric',
    }).format(new Date(year, monthIndex, 1));
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  weekdayShort(jsDay: number): string {
    // Jan 7 2024 is a Sunday.
    return new Intl.DateTimeFormat(this.locale(), { weekday: 'short' }).format(
      new Date(2024, 0, 7 + jsDay),
    );
  }

  weekdayShortFor(day: ReminderWeekday): string {
    const index: Record<ReminderWeekday, number> = {
      sun: 0,
      mon: 1,
      tue: 2,
      wed: 3,
      thu: 4,
      fri: 5,
      sat: 6,
    };
    return this.weekdayShort(index[day]);
  }

  weekdayLongFor(day: ReminderWeekday): string {
    const index: Record<ReminderWeekday, number> = {
      sun: 0,
      mon: 1,
      tue: 2,
      wed: 3,
      thu: 4,
      fri: 5,
      sat: 6,
    };
    return new Intl.DateTimeFormat(this.locale(), { weekday: 'long' }).format(
      new Date(2024, 0, 7 + index[day]),
    );
  }

  formatWeekdayList(days: ReminderWeekday[]): string {
    if (days.length === 0) return '';
    if (days.length === 7) return this.t('reminder.everyDay');
    return days.map((day) => this.weekdayShortFor(day)).join(', ');
  }

  formatDelay(minutes: number): string {
    if (minutes % 1440 === 0) {
      const days = minutes / 1440;
      return days === 1 ? this.t('duration.day') : this.t('duration.days', { count: days });
    }
    if (minutes % 60 === 0) {
      const hours = minutes / 60;
      return hours === 1 ? this.t('duration.hour') : this.t('duration.hours', { count: hours });
    }
    return minutes === 1
      ? this.t('duration.minute')
      : this.t('duration.minutes', { count: minutes });
  }

  ruleConditionSummary(condition: RuleCondition | undefined): string[] {
    if (!condition) return [];
    const parts: string[] = [];
    if (condition.status) {
      parts.push(this.t('rule.cond.status', { status: this.statusLabel(condition.status) }));
    }
    if (condition.has_due === true) parts.push(this.t('rule.cond.hasDue'));
    if (condition.has_due === false) parts.push(this.t('rule.cond.noDue'));
    if (condition.has_reminder === true) parts.push(this.t('rule.cond.hasReminder'));
    if (condition.has_reminder === false) parts.push(this.t('rule.cond.noReminder'));
    if (condition.pinned === true) parts.push(this.t('rule.cond.pinned'));
    if (condition.pinned === false) parts.push(this.t('rule.cond.notPinned'));
    if (condition.label) parts.push(this.t('rule.cond.label', { label: condition.label }));
    if (condition.title_contains) {
      parts.push(this.t('rule.cond.text', { text: condition.title_contains }));
    }
    return parts;
  }

  ruleTriggerSummary(trigger: RuleTrigger): string {
    switch (trigger.type) {
      case 'item_completed':
        return this.t('rule.trigger.completed');
      case 'item_due':
        return this.t('rule.trigger.due');
      case 'label_added':
        return this.t('rule.trigger.labelAdded', { label: trigger.label });
      case 'schedule':
        if (trigger.every_minutes === 60) return this.t('rule.trigger.everyHour');
        if (trigger.every_minutes === 1440) return this.t('rule.trigger.everyDay');
        return this.t('rule.trigger.schedule', {
          duration: this.formatDelay(trigger.every_minutes),
        });
    }
  }

  ruleActionSummary(action: RuleAction): string {
    const separator = this.t('common.listSeparator');
    const joinAnd = this.t('common.and');
    const delayParts = (due?: number | null, remind?: number | null): string[] => {
      const parts: string[] = [];
      if (due != null) parts.push(this.t('rule.action.dueIn', { delay: this.formatDelay(due) }));
      if (remind != null) {
        parts.push(this.t('rule.action.remindIn', { delay: this.formatDelay(remind) }));
      }
      return parts;
    };

    switch (action.type) {
      case 'reschedule':
        return this.t('rule.action.reschedule', {
          parts: delayParts(action.due_in_minutes, action.remind_in_minutes).join(joinAnd),
        });
      case 'clone_item': {
        const parts: string[] = [];
        if (action.title) parts.push(this.t('rule.action.asTitle', { title: action.title }));
        parts.push(...delayParts(action.due_in_minutes, action.remind_in_minutes));
        return parts.length
          ? this.t('rule.action.cloneWith', { parts: parts.join(separator) })
          : this.t('rule.action.clone');
      }
      case 'create_item': {
        const parts = delayParts(action.due_in_minutes, action.remind_in_minutes);
        return parts.length
          ? this.t('rule.action.createWith', {
              title: action.title,
              parts: parts.join(separator),
            })
          : this.t('rule.action.create', { title: action.title });
      }
      case 'add_label':
        return this.t('rule.action.addLabel', { label: action.label });
      case 'remove_label':
        return this.t('rule.action.removeLabel', { label: action.label });
      case 'pin':
        return this.t('rule.action.pin');
      case 'notify':
        return action.message
          ? this.t('rule.action.notify', { message: action.message })
          : this.t('rule.action.notifyDefault');
    }
  }

  ruleConfigSummary(config: RuleConfig): { when: string; if: string | null; then: string } {
    const conditions = this.ruleConditionSummary(config.condition);
    return {
      when: this.ruleTriggerSummary(config.trigger),
      if: conditions.length ? conditions.join(this.t('common.and').trim()) : null,
      then: this.ruleActionSummary(config.action),
    };
  }
}
