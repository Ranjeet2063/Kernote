import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { I18nService } from '../core/i18n.service';
import { IconComponent } from './icon';
import { POPOVER_EXIT_MS, exitDelay } from './motion';

interface CalendarCell {
  iso: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
}

interface ParsedLocalValue {
  date: string;
  hour: number;
  minute: number;
}

function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseLocalValue(raw: string): ParsedLocalValue | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(raw);
  if (!match) return null;
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (hour > 23 || minute > 59) return null;
  return { date: `${match[1]}-${match[2]}-${match[3]}`, hour, minute };
}

function clampNumber(raw: string, max: number): number {
  const value = Number(raw);
  if (!raw || Number.isNaN(value)) return 0;
  return Math.min(Math.max(0, Math.trunc(value)), max);
}

/**
 * Material-styled local date/time picker replacing the browser's native
 * `datetime-local` control. Values use the local `YYYY-MM-DDTHH:mm` format
 * already used by the item model helpers.
 */
@Component({
  selector: 'app-date-time-field',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <button
      #trigger
      type="button"
      [id]="controlId()"
      class="field flex items-center justify-between gap-2 text-left"
      [attr.aria-label]="ariaLabel() || null"
      aria-haspopup="dialog"
      [attr.aria-expanded]="open()"
      (click)="toggle()"
      (keydown)="onTriggerKeydown($event)"
    >
      <span class="flex min-w-0 items-center gap-2">
        <app-icon name="calendar" class="size-4 shrink-0 text-on-surface-variant" />
        <span class="truncate" [class.text-on-surface-variant]="!hasValue()">
          {{ displayValue() }}
        </span>
      </span>
      <app-icon
        name="chevron-down"
        class="size-4 shrink-0 text-on-surface-variant transition-transform duration-200"
        [class.rotate-180]="open()"
      />
    </button>

    <div
      #panel
      popover="manual"
      class="date-picker-panel"
      [class.menu-closing]="closing()"
      role="dialog"
      [attr.aria-label]="ariaLabel() || placeholder()"
      (keydown)="onPanelKeydown($event)"
    >
      <div class="flex items-center justify-between gap-2">
        <button
          type="button"
          class="icon-btn size-10"
          [attr.aria-label]="i18n.t('dateTime.prevMonth')"
          (click)="shiftMonth(-1)"
        >
          <app-icon name="chevron-down" class="size-4 rotate-90" />
        </button>
        <span class="text-sm font-medium text-on-surface">{{ monthTitle() }}</span>
        <button
          type="button"
          class="icon-btn size-10"
          [attr.aria-label]="i18n.t('dateTime.nextMonth')"
          (click)="shiftMonth(1)"
        >
          <app-icon name="chevron-down" class="size-4 -rotate-90" />
        </button>
      </div>

      <div class="mt-2 grid grid-cols-7 gap-1 text-center">
        @for (label of weekdayHeaders(); track $index) {
          <span class="py-1 text-[11px] font-semibold uppercase text-on-surface-variant">
            {{ label }}
          </span>
        }
        @for (cell of calendarCells(); track cell.iso) {
          <button
            type="button"
            class="calendar-day"
            [class.calendar-day-selected]="cell.iso === selectedDate()"
            [class.calendar-day-today]="cell.isToday && cell.iso !== selectedDate()"
            [class.calendar-day-muted]="!cell.inMonth"
            [attr.aria-pressed]="cell.iso === selectedDate()"
            [attr.aria-label]="cell.iso"
            (click)="selectDate(cell.iso)"
          >
            {{ cell.day }}
          </button>
        }
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2 border-t border-outline-variant/40 pt-3">
        <span class="text-xs font-medium text-on-surface-variant">
          {{ i18n.t('dateTime.timeLabel') }}
        </span>
        <div class="flex items-center gap-1">
          <input
            type="text"
            inputmode="numeric"
            maxlength="2"
            class="time-input"
            [value]="hourText()"
            [attr.aria-label]="i18n.t('dateTime.hourLabel')"
            (input)="onHourInput($event)"
            (blur)="normalizeTime()"
          />
          <span class="text-on-surface-variant">:</span>
          <input
            type="text"
            inputmode="numeric"
            maxlength="2"
            class="time-input"
            [value]="minuteText()"
            [attr.aria-label]="i18n.t('dateTime.minuteLabel')"
            (input)="onMinuteInput($event)"
            (blur)="normalizeTime()"
          />
        </div>
        <button
          type="button"
          class="btn btn-ghost ml-auto min-h-9 px-3 text-xs"
          (click)="setToday()"
        >
          {{ i18n.t('dateTime.today') }}
        </button>
      </div>

      <div class="mt-3 flex items-center justify-between gap-2">
        <button type="button" class="btn btn-ghost min-h-9 px-3 text-sm" (click)="clear()">
          {{ i18n.t('dateTime.clear') }}
        </button>
        <button type="button" class="btn btn-primary min-h-9 px-4 text-sm" (click)="done()">
          {{ i18n.t('dateTime.done') }}
        </button>
      </div>
    </div>
  `,
})
export class DateTimeFieldComponent implements OnDestroy {
  protected readonly i18n = inject(I18nService);

  readonly value = input<string>('');
  readonly placeholder = input<string>('');
  readonly ariaLabel = input<string>('');
  readonly controlId = input<string>('');
  readonly valueChange = output<string>();

  protected readonly open = signal(false);
  protected readonly closing = signal(false);
  protected readonly selectedDate = signal('');
  protected readonly hourText = signal('09');
  protected readonly minuteText = signal('00');
  protected readonly viewYear = signal(new Date().getFullYear());
  protected readonly viewMonth = signal(new Date().getMonth());

  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel =
    viewChild<ElementRef<HTMLElement & { showPopover?: () => void; hidePopover?: () => void }>>(
      'panel',
    );
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly hasValue = computed(() => Boolean(this.value()));
  protected readonly displayValue = computed(() =>
    this.value() ? this.i18n.formatLocalDateTimeField(this.value()) : this.placeholder(),
  );
  protected readonly monthTitle = computed(() =>
    this.i18n.formatMonthYear(this.viewYear(), this.viewMonth()),
  );
  protected readonly weekdayHeaders = computed(() =>
    [1, 2, 3, 4, 5, 6, 0].map((day) => this.i18n.weekdayShort(day)),
  );
  protected readonly calendarCells = computed<CalendarCell[]>(() => {
    const year = this.viewYear();
    const month = this.viewMonth();
    const first = new Date(year, month, 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(year, month, 1 - offset);
    const now = new Date();
    const todayIso = isoDate(now);
    const cells: CalendarCell[] = [];
    for (let i = 0; i < 42; i += 1) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const iso = isoDate(date);
      cells.push({
        iso,
        day: date.getDate(),
        inMonth: date.getMonth() === month && date.getFullYear() === year,
        isToday: iso === todayIso,
      });
    }
    return cells;
  });

  ngOnDestroy(): void {
    if (this.openTimer !== null) clearTimeout(this.openTimer);
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.hidePanel();
  }

  protected toggle(): void {
    if (this.open()) this.closePanel(true);
    else this.openPanel();
  }

  protected shiftMonth(delta: number): void {
    let month = this.viewMonth() + delta;
    let year = this.viewYear();
    while (month < 0) {
      month += 12;
      year -= 1;
    }
    while (month > 11) {
      month -= 12;
      year += 1;
    }
    this.viewYear.set(year);
    this.viewMonth.set(month);
  }

  protected selectDate(iso: string): void {
    this.selectedDate.set(iso);
    const [year, month] = iso.split('-').map(Number);
    this.viewYear.set(year);
    this.viewMonth.set(month - 1);
    this.emitValue();
  }

  protected onHourInput(event: Event): void {
    const raw = (event.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 2);
    this.hourText.set(raw);
    this.emitValue();
  }

  protected onMinuteInput(event: Event): void {
    const raw = (event.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 2);
    this.minuteText.set(raw);
    this.emitValue();
  }

  protected normalizeTime(): void {
    const hour = clampNumber(this.hourText(), 23);
    const minute = clampNumber(this.minuteText(), 59);
    this.hourText.set(pad(hour));
    this.minuteText.set(pad(minute));
  }

  protected setToday(): void {
    const now = new Date();
    this.selectedDate.set(isoDate(now));
    this.viewYear.set(now.getFullYear());
    this.viewMonth.set(now.getMonth());
    if (!this.value()) {
      this.hourText.set(pad(now.getHours()));
      this.minuteText.set(pad(now.getMinutes()));
    }
    this.emitValue();
  }

  protected clear(): void {
    this.selectedDate.set('');
    this.valueChange.emit('');
    this.closePanel(true);
  }

  protected done(): void {
    this.normalizeTime();
    this.emitValue();
    this.closePanel(true);
  }

  protected onTriggerKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.open()) {
      event.preventDefault();
      event.stopPropagation();
      this.closePanel(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!this.open()) this.openPanel();
    }
  }

  protected onPanelKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closePanel(true);
    }
  }

  @HostListener('document:pointerdown', ['$event'])
  protected onDocumentPointerDown(event: PointerEvent): void {
    if (!this.open()) return;
    const target = event.target as Node | null;
    if (!target) return;
    if (this.trigger()?.nativeElement.contains(target)) return;
    if (this.panel()?.nativeElement.contains(target)) return;
    this.closePanel(false);
  }

  @HostListener('window:resize')
  @HostListener('window:scroll')
  protected onViewportChange(): void {
    if (this.open()) this.closePanel(false);
  }

  private openPanel(): void {
    if (this.open()) return;
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    this.closing.set(false);
    const parsed = parseLocalValue(this.value());
    const now = new Date();
    if (parsed) {
      this.selectedDate.set(parsed.date);
      this.hourText.set(pad(parsed.hour));
      this.minuteText.set(pad(parsed.minute));
      const [year, month] = parsed.date.split('-').map(Number);
      this.viewYear.set(year);
      this.viewMonth.set(month - 1);
    } else {
      this.selectedDate.set('');
      this.hourText.set(pad(now.getHours()));
      this.minuteText.set(pad(now.getMinutes()));
      this.viewYear.set(now.getFullYear());
      this.viewMonth.set(now.getMonth());
    }
    this.open.set(true);
    if (this.openTimer !== null) clearTimeout(this.openTimer);
    this.openTimer = setTimeout(() => {
      this.openTimer = null;
      const panel = this.panel()?.nativeElement;
      if (!panel) return;
      if (typeof panel.showPopover === 'function') {
        try {
          if (!panel.matches(':popover-open')) panel.showPopover();
        } catch {
          panel.dataset['open'] = 'true';
        }
      } else {
        panel.dataset['open'] = 'true';
      }
      this.positionPanel();
      panel
        .querySelector<HTMLElement>('.calendar-day-selected, .calendar-day-today, .calendar-day')
        ?.focus({ preventScroll: true });
    }, 0);
  }

  private closePanel(focusTrigger: boolean): void {
    if (this.openTimer !== null) {
      clearTimeout(this.openTimer);
      this.openTimer = null;
    }
    if (!this.open()) {
      if (focusTrigger) this.trigger()?.nativeElement.focus();
      return;
    }
    this.open.set(false);
    this.closing.set(true);
    if (focusTrigger) this.trigger()?.nativeElement.focus();
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    const delay = exitDelay(POPOVER_EXIT_MS);
    if (delay === 0) {
      this.finishClose();
    } else {
      this.closeTimer = setTimeout(() => {
        this.closeTimer = null;
        this.hidePanel();
        this.closing.set(false);
      }, delay);
    }
  }

  private finishClose(): void {
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    this.hidePanel();
    this.closing.set(false);
  }

  private hidePanel(): void {
    const panel = this.panel()?.nativeElement;
    if (!panel) return;
    if (typeof panel.hidePopover === 'function') {
      try {
        if (panel.matches(':popover-open')) panel.hidePopover();
      } catch {
        // Ignore browsers without popover state APIs.
      }
    }
    delete panel.dataset['open'];
  }

  private positionPanel(): void {
    const trigger = this.trigger()?.nativeElement;
    const panel = this.panel()?.nativeElement;
    if (!trigger || !panel) return;
    const rect = trigger.getBoundingClientRect();
    const viewportPadding = 8;
    const width = Math.min(320, Math.max(240, window.innerWidth - 8));
    panel.style.width = `${width}px`;
    const height = panel.getBoundingClientRect().height;
    const left = Math.min(
      Math.max(viewportPadding, rect.left),
      Math.max(viewportPadding, window.innerWidth - width - viewportPadding),
    );
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow >= height + viewportPadding
        ? rect.bottom + 4
        : Math.max(viewportPadding, rect.top - height - 4);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  private emitValue(): void {
    const date = this.selectedDate();
    if (!date) {
      this.valueChange.emit('');
      return;
    }
    const hour = clampNumber(this.hourText(), 23);
    const minute = clampNumber(this.minuteText(), 59);
    this.valueChange.emit(`${date}T${pad(hour)}:${pad(minute)}`);
  }
}
