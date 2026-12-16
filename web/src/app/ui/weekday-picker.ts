import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';

import type { ReminderWeekday } from '../core/api.models';
import { I18nService } from '../core/i18n.service';
import { REMINDER_WEEKDAYS, sortReminderWeekdays } from '../core/item-utils';

/** Compact row of weekday toggles for repeating reminders. */
@Component({
  selector: 'app-weekday-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div
      class="grid grid-cols-7 gap-1 sm:flex sm:flex-wrap sm:items-center sm:gap-1.5"
      role="group"
      [attr.aria-label]="i18n.t('reminder.weekdaysLabel')"
    >
      @for (day of days; track day) {
        <button
          type="button"
          class="chip min-h-9 w-full justify-center px-0 text-xs sm:w-10"
          [class.chip-active]="isSelected(day)"
          [class.chip-idle]="!isSelected(day)"
          [attr.aria-pressed]="isSelected(day)"
          [attr.aria-label]="i18n.weekdayLongFor(day)"
          [title]="i18n.weekdayLongFor(day)"
          (click)="toggle(day)"
        >
          {{ i18n.weekdayShortFor(day) }}
        </button>
      }
    </div>
  `,
})
export class WeekdayPickerComponent {
  protected readonly i18n = inject(I18nService);
  protected readonly days = REMINDER_WEEKDAYS;

  readonly value = input<ReminderWeekday[]>([]);
  readonly valueChange = output<ReminderWeekday[]>();

  protected isSelected(day: ReminderWeekday): boolean {
    return this.value().includes(day);
  }

  protected toggle(day: ReminderWeekday): void {
    const current = this.value();
    const next = current.includes(day)
      ? current.filter((item) => item !== day)
      : sortReminderWeekdays([...current, day]);
    this.valueChange.emit(next);
  }
}
