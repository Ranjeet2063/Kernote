import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';

import type { ChecklistEntry, ItemWrite, LabelColor, ReminderWeekday } from '../../core/api.models';
import { I18nService } from '../../core/i18n.service';
import {
  MAX_CHECKLIST_ENTRIES,
  MAX_LABELS,
  alignReminderWeekday,
  cleanSingleLine,
  fromLocalInput,
  itemWriteHasContent,
  localUtcOffsetMinutes,
  newId,
  nextLocalReminderForWeekdays,
  normalizeItemWrite,
  parseLabels,
  toLocalInput,
} from '../../core/item-utils';
import { KernoStore } from '../../core/kerno-store';
import { DateTimeFieldComponent } from '../../ui/date-time-field';
import { IconComponent } from '../../ui/icon';
import { LabelColorPickerComponent } from '../../ui/label-color-picker';
import { WeekdayPickerComponent } from '../../ui/weekday-picker';

/**
 * One-tap capture in Keep style: type and press Save (or Ctrl/Cmd+Enter).
 * Task, Reminder, Checklist, and Labels are compact Material chips that expand
 * inline panels only when needed. On narrow screens the chips form a 2x2 grid
 * above a full-width Save button; from `sm` up they share one row with Save.
 */
@Component({
  selector: 'app-quick-capture',
  imports: [
    IconComponent,
    DateTimeFieldComponent,
    LabelColorPickerComponent,
    WeekdayPickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section
      class="card rounded-3xl p-4 focus-within:ring-2 focus-within:ring-primary/20 sm:p-5"
      [attr.aria-label]="i18n.t('capture.ariaLabel')"
    >
      <label for="quick-capture-body" class="sr-only">{{ i18n.t('capture.bodyLabel') }}</label>
      <textarea
        #bodyInput
        id="quick-capture-body"
        rows="2"
        class="block max-h-60 min-h-12 w-full resize-y bg-transparent p-0 text-base leading-relaxed text-on-surface placeholder:text-on-surface-variant focus:outline-none"
        [placeholder]="i18n.t('capture.placeholder')"
        [value]="body()"
        (input)="onBodyInput($event)"
        (keydown)="onBodyKeydown($event)"
        aria-describedby="quick-capture-hint"
      ></textarea>

      <div class="collapse" [class.collapse-open]="showReminder()">
        <div>
          <div class="pt-3">
            <div class="rounded-2xl bg-surface-low p-3.5">
              <div class="flex items-center justify-between gap-2">
                <label for="quick-reminder" class="text-sm font-medium text-on-surface">
                  {{ i18n.t('capture.reminderLabel') }}
                </label>
                <button
                  type="button"
                  class="icon-btn -my-2 -mr-2"
                  [attr.aria-label]="i18n.t('capture.reminderClear')"
                  (click)="clearReminder()"
                >
                  <app-icon name="close" class="size-4" />
                </button>
              </div>
              <app-date-time-field
                [controlId]="'quick-reminder'"
                class="mt-1"
                [value]="remindLocal()"
                [placeholder]="i18n.t('dateTime.placeholder')"
                [ariaLabel]="i18n.t('capture.reminderLabel')"
                (valueChange)="onReminderValue($event)"
              />
              <div class="mt-3">
                <span class="label-text text-xs">{{ i18n.t('reminder.weekdaysLabel') }}</span>
                <app-weekday-picker
                  [value]="remindWeekdays()"
                  (valueChange)="onReminderWeekdaysChange($event)"
                />
                <p class="hint-text">
                  {{
                    remindWeekdays().length > 0
                      ? i18n.t('reminder.weekdaysHint')
                      : i18n.t('capture.reminderHint')
                  }}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="collapse" [class.collapse-open]="showChecklist()">
        <div>
          <div class="pt-3">
            <div class="rounded-2xl bg-surface-low p-3.5">
              <div class="collapse" [class.collapse-open]="checklist().length > 0">
                <div>
                  <div class="pb-3">
                    <ul class="space-y-1.5" [attr.aria-label]="i18n.t('capture.checklistDraft')">
                      @for (entry of checklist(); track entry.id) {
                        <li class="list-enter flex items-center gap-2 text-sm text-on-surface">
                          <span
                            class="ml-1 size-1.5 shrink-0 rounded-full bg-outline"
                            aria-hidden="true"
                          ></span>
                          <span class="min-w-0 flex-1 break-words">{{ entry.text }}</span>
                          <button
                            type="button"
                            class="icon-btn size-10"
                            [attr.aria-label]="
                              i18n.t('capture.removeChecklistItem', { text: entry.text })
                            "
                            (click)="removeChecklist(entry.id)"
                          >
                            <app-icon name="close" class="size-4" />
                          </button>
                        </li>
                      }
                    </ul>
                  </div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <label for="quick-checklist-item" class="sr-only">
                  {{ i18n.t('capture.checklistPlaceholder') }}
                </label>
                <input
                  #checklistInput
                  id="quick-checklist-item"
                  type="text"
                  class="field min-w-0 flex-1"
                  [placeholder]="i18n.t('capture.checklistPlaceholder')"
                  maxlength="500"
                  [value]="newChecklistText()"
                  (input)="onChecklistDraftInput($event)"
                  (keydown)="onChecklistKeydown($event)"
                />
                <button
                  type="button"
                  class="btn btn-tonal shrink-0 px-4"
                  [disabled]="!newChecklistText().trim()"
                  (click)="addChecklistItem()"
                >
                  <app-icon name="plus" class="size-4" />
                  {{ i18n.t('common.add') }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="collapse" [class.collapse-open]="showLabels()">
        <div>
          <div class="pt-3">
            <div class="rounded-2xl bg-surface-low p-3.5">
              <div class="flex items-center justify-between gap-2">
                <label for="quick-labels" class="text-sm font-medium text-on-surface">
                  {{ i18n.t('capture.labelsLabel') }}
                </label>
                <button
                  type="button"
                  class="icon-btn -my-2 -mr-2"
                  [attr.aria-label]="i18n.t('capture.labelsClose')"
                  (click)="toggleLabels()"
                >
                  <app-icon name="close" class="size-4" />
                </button>
              </div>
              <input
                id="quick-labels"
                type="text"
                class="field mt-1"
                [placeholder]="i18n.t('capture.labelsPlaceholder')"
                autocomplete="off"
                [value]="labelsText()"
                (input)="onLabelsInput($event)"
              />
              <p class="hint-text">{{ i18n.t('capture.labelsHint', { max: maxLabels }) }}</p>
              @if (previewLabels().length > 0) {
                <ul class="mt-3 space-y-2">
                  @for (label of previewLabels(); track label.toLowerCase()) {
                    <li class="list-enter">
                      <app-label-color-picker
                        [label]="label"
                        [value]="labelColor(label)"
                        (valueChange)="setLabelColor(label, $event)"
                      />
                    </li>
                  }
                </ul>
              }
            </div>
          </div>
        </div>
      </div>

      <div class="collapse" [class.collapse-open]="!!error()">
        <div>
          <div class="pt-3">
            <p
              role="alert"
              class="rounded-2xl bg-error-container px-3.5 py-2.5 text-sm font-medium text-on-error-container"
            >
              {{ error() }}
            </p>
          </div>
        </div>
      </div>

      <div class="mt-3 border-t border-outline-variant/50 pt-3">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div
            class="no-scrollbar grid grid-cols-2 gap-2 sm:flex sm:min-w-0 sm:flex-1 sm:flex-nowrap sm:items-center sm:overflow-x-auto"
          >
            <button
              type="button"
              class="chip min-h-10 justify-center sm:justify-start"
              [class.chip-active]="effectiveTask()"
              [class.chip-idle]="!effectiveTask()"
              [attr.aria-pressed]="effectiveTask()"
              (click)="toggleTask()"
            >
              <app-icon name="checklist" class="size-4" />
              {{ i18n.t('capture.task') }}
            </button>
            <button
              type="button"
              class="chip min-h-10 justify-center sm:justify-start"
              [class.chip-active]="showReminder()"
              [class.chip-idle]="!showReminder()"
              [attr.aria-pressed]="showReminder()"
              (click)="toggleReminder()"
            >
              <app-icon name="bell" class="size-4" />
              {{ i18n.t('capture.reminder') }}
            </button>
            <button
              type="button"
              class="chip min-h-10 justify-center sm:justify-start"
              [class.chip-active]="showChecklist()"
              [class.chip-idle]="!showChecklist()"
              [attr.aria-pressed]="showChecklist()"
              (click)="toggleChecklist()"
            >
              <app-icon name="note" class="size-4" />
              {{ i18n.t('capture.checklist') }}
              @if (checklist().length > 0) {
                <span class="text-xs font-semibold opacity-75">{{ checklist().length }}</span>
              }
            </button>
            <button
              type="button"
              class="chip min-h-10 justify-center sm:justify-start"
              [class.chip-active]="showLabels()"
              [class.chip-idle]="!showLabels()"
              [attr.aria-pressed]="showLabels()"
              (click)="toggleLabels()"
            >
              <app-icon name="tag" class="size-4" />
              {{ i18n.t('capture.labels') }}
            </button>
          </div>

          <button
            type="button"
            class="btn btn-primary w-full shrink-0 sm:w-auto sm:min-w-[5.5rem]"
            [disabled]="!canSave()"
            (click)="save()"
          >
            {{ i18n.t('capture.save') }}
          </button>
        </div>
      </div>
      <p id="quick-capture-hint" class="sr-only">{{ i18n.t('capture.hint') }}</p>
    </section>
  `,
})
export class QuickCaptureComponent {
  private readonly store = inject(KernoStore);
  protected readonly i18n = inject(I18nService);
  private readonly bodyInput = viewChild<ElementRef<HTMLTextAreaElement>>('bodyInput');

  protected readonly maxLabels = MAX_LABELS;

  protected readonly body = signal('');
  protected readonly task = signal(false);
  protected readonly showReminder = signal(false);
  protected readonly remindLocal = signal('');
  protected readonly remindWeekdays = signal<ReminderWeekday[]>([]);
  protected readonly showChecklist = signal(false);
  protected readonly checklist = signal<ChecklistEntry[]>([]);
  protected readonly newChecklistText = signal('');
  protected readonly showLabels = signal(false);
  protected readonly labelsText = signal('');
  protected readonly labelColors = signal<Record<string, LabelColor | null>>({});
  protected readonly error = signal<string | null>(null);

  private readonly touchedLabelColors = new Set<string>();

  protected readonly previewLabels = computed(() => parseLabels(this.labelsText()));

  protected readonly effectiveTask = computed(() => this.task() || this.remindLocal().length > 0);
  protected readonly canSave = computed(() => {
    if (this.body().trim().length > 0) return true;
    if (this.checklist().length > 0) return true;
    return this.showChecklist() && this.newChecklistText().trim().length > 0;
  });

  protected onBodyInput(event: Event): void {
    this.body.set((event.target as HTMLTextAreaElement).value);
    if (this.error()) this.error.set(null);
  }

  protected onBodyKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      this.save();
    }
  }

  protected toggleTask(): void {
    this.task.update((value) => !value);
  }

  protected toggleReminder(): void {
    if (this.showReminder()) {
      this.showReminder.set(false);
      this.remindLocal.set('');
      this.remindWeekdays.set([]);
    } else {
      this.showReminder.set(true);
    }
  }

  protected onReminderValue(value: string): void {
    if (!value) {
      this.remindLocal.set('');
      this.remindWeekdays.set([]);
      return;
    }
    let next = value;
    const weekdays = this.remindWeekdays();
    const iso = fromLocalInput(value);
    if (iso && weekdays.length > 0) {
      const offset = localUtcOffsetMinutes(new Date(value));
      next = toLocalInput(alignReminderWeekday(iso, weekdays, offset));
    }
    this.remindLocal.set(next);
    this.task.set(true);
    if (this.error()) this.error.set(null);
  }

  protected onReminderWeekdaysChange(weekdays: ReminderWeekday[]): void {
    this.remindWeekdays.set(weekdays);
    if (weekdays.length === 0) return;
    const current = this.remindLocal();
    if (!current) {
      this.remindLocal.set(nextLocalReminderForWeekdays(weekdays));
      this.task.set(true);
      return;
    }
    const iso = fromLocalInput(current);
    if (!iso) return;
    const offset = localUtcOffsetMinutes(new Date(current));
    this.remindLocal.set(toLocalInput(alignReminderWeekday(iso, weekdays, offset)));
  }

  protected clearReminder(): void {
    this.remindLocal.set('');
    this.remindWeekdays.set([]);
  }

  protected labelColor(label: string): LabelColor | null {
    const key = label.toLowerCase();
    const draft = this.labelColors();
    if (Object.prototype.hasOwnProperty.call(draft, key)) return draft[key] ?? null;
    return this.store.labelColors()[key] ?? null;
  }

  protected setLabelColor(label: string, color: LabelColor | null): void {
    const key = label.toLowerCase();
    this.touchedLabelColors.add(key);
    this.labelColors.update((colors) => ({ ...colors, [key]: color }));
  }

  protected toggleChecklist(): void {
    this.showChecklist.update((value) => !value);
  }

  protected onChecklistDraftInput(event: Event): void {
    this.newChecklistText.set((event.target as HTMLInputElement).value);
    if (this.error()) this.error.set(null);
  }

  protected onChecklistKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.addChecklistItem();
    }
  }

  protected addChecklistItem(): void {
    const text = cleanSingleLine(this.newChecklistText()).slice(0, 500);
    if (!text) return;
    if (this.checklist().length >= MAX_CHECKLIST_ENTRIES) {
      this.error.set(this.i18n.t('capture.errorChecklistMax', { max: MAX_CHECKLIST_ENTRIES }));
      return;
    }
    this.checklist.update((entries) => [...entries, { id: newId(), text, done: false }]);
    this.newChecklistText.set('');
    this.error.set(null);
  }

  protected removeChecklist(id: string): void {
    this.checklist.update((entries) => entries.filter((entry) => entry.id !== id));
  }

  protected toggleLabels(): void {
    if (this.showLabels()) {
      this.showLabels.set(false);
      this.labelsText.set('');
    } else {
      this.showLabels.set(true);
    }
  }

  protected onLabelsInput(event: Event): void {
    this.labelsText.set((event.target as HTMLInputElement).value);
  }

  protected save(): void {
    const checklistDraft = [...this.checklist()];
    if (this.showChecklist()) {
      const pending = cleanSingleLine(this.newChecklistText()).slice(0, 500);
      if (pending) {
        if (checklistDraft.length >= MAX_CHECKLIST_ENTRIES) {
          this.error.set(this.i18n.t('capture.errorChecklistMax', { max: MAX_CHECKLIST_ENTRIES }));
          return;
        }
        checklistDraft.push({ id: newId(), text: pending, done: false });
      }
    }

    const labels = parseLabels(this.showLabels() ? this.labelsText() : '');
    if (labels.length > MAX_LABELS) {
      this.error.set(this.i18n.t('capture.errorLabelsMax', { max: MAX_LABELS }));
      return;
    }
    const labelColors: Record<string, LabelColor> = {};
    for (const label of labels) {
      const color = this.labelColor(label);
      if (color) labelColors[label.toLowerCase()] = color;
    }
    const remindLocal = this.showReminder() ? this.remindLocal() : '';
    const remindAt = fromLocalInput(remindLocal);
    const weekdays = remindAt ? this.remindWeekdays() : [];
    const remindOffset =
      remindAt && weekdays.length > 0 && remindLocal
        ? localUtcOffsetMinutes(new Date(remindLocal))
        : null;

    const write: ItemWrite = {
      title: null,
      body: this.body().trim() || null,
      status: this.effectiveTask() ? 'todo' : 'note',
      pinned: false,
      archived: false,
      labels,
      label_colors: labelColors,
      checklist: checklistDraft,
      due_at: null,
      remind_at: remindAt,
      remind_weekdays: weekdays,
      remind_utc_offset_minutes: remindOffset,
      recurrence: 'none',
    };

    const normalized = normalizeItemWrite(write);
    if (!itemWriteHasContent(normalized)) {
      this.error.set(this.i18n.t('capture.errorContent'));
      return;
    }
    const id = this.store.createItem(write);
    if (!id) {
      this.error.set(this.i18n.t('capture.errorSave'));
      return;
    }
    for (const key of this.touchedLabelColors) {
      const label = labels.find((item) => item.toLowerCase() === key);
      if (label) {
        const key2 = label.toLowerCase();
        const draft = this.labelColors();
        const color = Object.prototype.hasOwnProperty.call(draft, key2)
          ? draft[key2]
          : (this.store.labelColors()[key2] ?? null);
        this.store.applyLabelColor(label, color);
      }
    }
    this.reset();
  }

  private reset(): void {
    this.body.set('');
    this.task.set(false);
    this.showReminder.set(false);
    this.remindLocal.set('');
    this.remindWeekdays.set([]);
    this.showChecklist.set(false);
    this.checklist.set([]);
    this.newChecklistText.set('');
    this.showLabels.set(false);
    this.labelsText.set('');
    this.labelColors.set({});
    this.touchedLabelColors.clear();
    this.error.set(null);
    this.bodyInput()?.nativeElement.focus();
  }
}
