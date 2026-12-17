import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';

import type { ReminderWeekday } from '../core/api.models';
import { I18nService } from '../core/i18n.service';
import { REMINDER_WEEKDAYS, sortReminderWeekdays } from '../core/item-utils';

/** Compact row of weekday toggles for repeating reminders. */
@Component({
  selector: 'app-weekday-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  templateUrl: './weekday-picker.html',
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
