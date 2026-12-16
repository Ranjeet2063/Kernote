import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';

import type {
  ChecklistEntry,
  ItemStatus,
  ItemWrite,
  LabelColor,
  Recurrence,
  ReminderWeekday,
} from '../../core/api.models';
import { ItemEditorService, type EditorState } from '../../core/editor.service';
import { I18nService, type MessageKey } from '../../core/i18n.service';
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
  writeFromItem,
} from '../../core/item-utils';
import { KernoteStore } from '../../core/kernote-store';
import { DateTimeFieldComponent } from '../../ui/date-time-field';
import { IconComponent } from '../../ui/icon';
import { LabelColorPickerComponent } from '../../ui/label-color-picker';
import { SelectFieldComponent } from '../../ui/select-field';
import { WeekdayPickerComponent } from '../../ui/weekday-picker';
import { OVERLAY_EXIT_MS, exitDelay } from '../../ui/motion';

/**
 * Global note editor rendered as a Material bottom sheet on mobile and a
 * 28px-radius dialog on larger screens. Edits the complete unified item and
 * delegates persistence to the optimistic store.
 */
@Component({
  selector: 'app-item-editor',
  imports: [
    IconComponent,
    DateTimeFieldComponent,
    LabelColorPickerComponent,
    SelectFieldComponent,
    WeekdayPickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="fixed inset-0 z-50 flex items-end justify-center bg-scrim sm:items-center sm:p-4"
      [class.backdrop-enter]="!closing()"
      [class.backdrop-exit]="closing()"
      (click)="onBackdrop($event)"
    >
      <section
        #dialogPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-editor-title"
        class="flex max-h-[92dvh] w-full flex-col rounded-t-[28px] bg-surface-lowest elevation-3 sm:max-w-2xl sm:rounded-[28px]"
        [class.dialog-enter]="!closing()"
        [class.dialog-exit]="closing()"
        (click)="$event.stopPropagation()"
      >
        <header class="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
          <h2 id="item-editor-title" class="text-xl font-medium text-on-surface">
            {{ isEdit() ? i18n.t('itemEditor.titleEdit') : i18n.t('itemEditor.titleNew') }}
          </h2>
          <button
            type="button"
            class="icon-btn -mr-2"
            [attr.aria-label]="i18n.t('itemEditor.close')"
            (click)="close()"
          >
            <app-icon name="close" class="size-5" />
          </button>
        </header>

        <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-3">
          <div>
            <label for="editor-title" class="label-text">{{
              i18n.t('itemEditor.titleLabel')
            }}</label>
            <input
              id="editor-title"
              data-autofocus
              type="text"
              class="field"
              [placeholder]="i18n.t('itemEditor.titlePlaceholder')"
              maxlength="200"
              autocomplete="off"
              [value]="title()"
              (input)="onTitleInput($event)"
            />
          </div>

          <div>
            <label for="editor-body" class="label-text">{{ i18n.t('itemEditor.noteLabel') }}</label>
            <textarea
              id="editor-body"
              rows="4"
              class="field resize-y leading-relaxed"
              [placeholder]="i18n.t('itemEditor.notePlaceholder')"
              maxlength="20000"
              [value]="body()"
              (input)="onBodyInput($event)"
            ></textarea>
          </div>

          <fieldset>
            <legend class="label-text">{{ i18n.t('itemEditor.statusLegend') }}</legend>
            <div class="grid grid-cols-3 gap-1 rounded-full bg-surface-container p-1">
              @for (option of statusOptions; track option.value) {
                <button
                  type="button"
                  class="min-h-10 cursor-pointer rounded-full px-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45"
                  [class.bg-surface-lowest]="status() === option.value"
                  [class.text-primary]="status() === option.value"
                  [class.elevation-1]="status() === option.value"
                  [class.text-on-surface-variant]="status() !== option.value"
                  [attr.aria-pressed]="status() === option.value"
                  [disabled]="option.value === 'note' && hasAnyDate() && status() !== 'note'"
                  [title]="
                    option.value === 'note' && hasAnyDate() && status() !== 'note'
                      ? i18n.t('itemEditor.noteDisabledHint')
                      : ''
                  "
                  (click)="setStatus(option.value)"
                >
                  {{ i18n.t(option.labelKey) }}
                </button>
              }
            </div>
            @if (hasAnyDate() && status() !== 'note') {
              <p class="hint-text">{{ i18n.t('itemEditor.statusDatedHint') }}</p>
            }
          </fieldset>

          <fieldset class="rounded-2xl bg-surface-low p-4">
            <legend class="px-1 text-sm font-medium text-on-surface">
              {{ i18n.t('itemEditor.scheduleLegend') }}
            </legend>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label for="editor-due" class="label-text">{{
                  i18n.t('itemEditor.dueLabel')
                }}</label>
                <app-date-time-field
                  [controlId]="'editor-due'"
                  [value]="dueLocal()"
                  [placeholder]="i18n.t('dateTime.placeholder')"
                  [ariaLabel]="i18n.t('itemEditor.dueLabel')"
                  (valueChange)="onDueValue($event)"
                />
                @if (dueLocal()) {
                  <button
                    type="button"
                    class="mt-1 inline-flex min-h-9 cursor-pointer items-center rounded-full px-2 text-xs font-medium text-primary hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    (click)="clearDue()"
                  >
                    {{ i18n.t('itemEditor.clearDue') }}
                  </button>
                }
              </div>
              <div>
                <label for="editor-remind" class="label-text">
                  {{ i18n.t('itemEditor.reminderLabel') }}
                </label>
                <app-date-time-field
                  [controlId]="'editor-remind'"
                  [value]="remindLocal()"
                  [placeholder]="i18n.t('dateTime.placeholder')"
                  [ariaLabel]="i18n.t('itemEditor.reminderLabel')"
                  (valueChange)="onRemindValue($event)"
                />
                @if (remindLocal()) {
                  <button
                    type="button"
                    class="mt-1 inline-flex min-h-9 cursor-pointer items-center rounded-full px-2 text-xs font-medium text-primary hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    (click)="clearRemind()"
                  >
                    {{ i18n.t('itemEditor.clearReminder') }}
                  </button>
                }
              </div>
              <div class="sm:col-span-2">
                <span class="label-text">
                  {{ i18n.t('reminder.weekdaysLabel') }}
                </span>
                <app-weekday-picker
                  [value]="remindWeekdays()"
                  (valueChange)="onRemindWeekdaysChange($event)"
                />
                <p class="hint-text">
                  {{
                    remindWeekdays().length > 0
                      ? i18n.t('reminder.weekdaysHint')
                      : i18n.t('reminder.weekdaysOffHint')
                  }}
                </p>
              </div>
              <div class="sm:col-span-2">
                <label for="editor-repeat" class="label-text">
                  {{ i18n.t('itemEditor.repeatLabel') }}
                </label>
                <app-select-field
                  [controlId]="'editor-repeat'"
                  [options]="recurrenceSelectOptions()"
                  [value]="recurrence()"
                  [disabled]="!hasAnyDate()"
                  [ariaLabel]="i18n.t('itemEditor.repeatLabel')"
                  (valueChange)="onRecurrenceValue($event)"
                />
                <p class="hint-text">
                  {{
                    hasAnyDate()
                      ? i18n.t('itemEditor.repeatHintEnabled')
                      : i18n.t('itemEditor.repeatHintDisabled')
                  }}
                </p>
              </div>
            </div>
          </fieldset>

          <fieldset>
            <legend class="label-text">{{ i18n.t('itemEditor.labelsLegend') }}</legend>
            <div class="collapse" [class.collapse-open]="labels().length > 0">
              <div>
                <div class="pb-2.5">
                  <ul class="space-y-2" [attr.aria-label]="i18n.t('itemEditor.labelsSelected')">
                    @for (label of labels(); track label.toLowerCase()) {
                      <li class="list-enter flex items-center gap-1">
                        <div class="min-w-0 flex-1">
                          <app-label-color-picker
                            [label]="label"
                            [value]="labelColor(label)"
                            (valueChange)="setLabelColor(label, $event)"
                          />
                        </div>
                        <button
                          type="button"
                          class="icon-btn size-9 shrink-0"
                          [attr.aria-label]="i18n.t('itemEditor.removeLabel', { label })"
                          (click)="removeLabel(label)"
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
              <label for="editor-label-input" class="sr-only">
                {{ i18n.t('itemEditor.addLabelLabel') }}
              </label>
              <input
                id="editor-label-input"
                type="text"
                class="field min-w-0 flex-1"
                [placeholder]="i18n.t('itemEditor.labelsPlaceholder')"
                autocomplete="off"
                [value]="labelDraft()"
                (input)="onLabelDraftInput($event)"
                (keydown)="onLabelKeydown($event)"
              />
              <button
                type="button"
                class="btn btn-tonal shrink-0 px-4"
                [disabled]="!labelDraft().trim()"
                (click)="addLabelsFromDraft()"
              >
                <app-icon name="plus" class="size-4" />
                {{ i18n.t('common.add') }}
              </button>
            </div>
            <p class="hint-text">{{ i18n.t('itemEditor.labelsHint', { max: maxLabels }) }}</p>
          </fieldset>

          <fieldset>
            <legend class="label-text">{{ i18n.t('itemEditor.checklistLegend') }}</legend>
            <div class="collapse" [class.collapse-open]="checklist().length > 0">
              <div>
                <div class="pb-2">
                  <ul class="space-y-2" [attr.aria-label]="i18n.t('itemEditor.checklistEntries')">
                    @for (entry of checklist(); track entry.id) {
                      <li class="list-enter flex items-center gap-1">
                        <button
                          type="button"
                          class="icon-btn"
                          [attr.aria-label]="
                            entry.done
                              ? i18n.t('itemEditor.markEntryNotDone', { text: entry.text })
                              : i18n.t('itemEditor.markEntryDone', { text: entry.text })
                          "
                          [attr.aria-pressed]="!!entry.done"
                          (click)="toggleChecklistEntry(entry.id)"
                        >
                          <span
                            class="flex size-5 items-center justify-center rounded-md border-2"
                            [class.border-primary]="entry.done"
                            [class.bg-primary]="entry.done"
                            [class.text-on-primary]="entry.done"
                            [class.border-outline]="!entry.done"
                          >
                            @if (entry.done) {
                              <app-icon name="check" class="size-3.5" />
                            }
                          </span>
                        </button>
                        <input
                          type="text"
                          class="field min-w-0 flex-1"
                          maxlength="500"
                          [attr.aria-label]="i18n.t('itemEditor.checklistItemLabel')"
                          [value]="entry.text"
                          (input)="updateChecklistText(entry.id, $event)"
                        />
                        <button
                          type="button"
                          class="icon-btn"
                          [attr.aria-label]="
                            i18n.t('itemEditor.removeChecklistItem', { text: entry.text })
                          "
                          (click)="removeChecklistEntry(entry.id)"
                        >
                          <app-icon name="trash" class="size-4" />
                        </button>
                      </li>
                    }
                  </ul>
                </div>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <label for="editor-new-checklist" class="sr-only">
                {{ i18n.t('itemEditor.newChecklistLabel') }}
              </label>
              <input
                id="editor-new-checklist"
                type="text"
                class="field min-w-0 flex-1"
                [placeholder]="i18n.t('itemEditor.newChecklistPlaceholder')"
                maxlength="500"
                [value]="newChecklistText()"
                (input)="onNewChecklistInput($event)"
                (keydown)="onNewChecklistKeydown($event)"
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
          </fieldset>

          <fieldset>
            <legend class="label-text">{{ i18n.t('itemEditor.organizeLegend') }}</legend>
            <div class="grid gap-2 sm:grid-cols-2">
              <label
                class="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-surface-low px-4 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
              >
                <input
                  type="checkbox"
                  class="size-5"
                  [checked]="pinned()"
                  (change)="onPinnedChange($event)"
                />
                <app-icon name="pin" class="size-4 text-on-surface-variant" />
                {{ i18n.t('itemEditor.pinLabel') }}
              </label>
              <label
                class="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-surface-low px-4 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
              >
                <input
                  type="checkbox"
                  class="size-5"
                  [checked]="archived()"
                  (change)="onArchivedChange($event)"
                />
                <app-icon name="archive" class="size-4 text-on-surface-variant" />
                {{ i18n.t('itemEditor.archiveLabel') }}
              </label>
            </div>
          </fieldset>

          @if (error()) {
            <p
              role="alert"
              class="rounded-2xl bg-error-container px-3.5 py-2.5 text-sm font-medium text-on-error-container"
            >
              {{ error() }}
            </p>
          }
        </div>

        <div class="collapse" [class.collapse-open]="confirmDelete()">
          <div>
            <div
              class="border-t border-outline-variant/50 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            >
              <div class="rounded-2xl bg-error-container p-4">
                <p class="text-sm font-medium text-on-error-container">
                  {{ i18n.t('itemEditor.deleteConfirm') }}
                </p>
                <div class="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <button
                    type="button"
                    class="btn btn-secondary"
                    (click)="confirmDelete.set(false)"
                  >
                    {{ i18n.t('itemEditor.keepItem') }}
                  </button>
                  <button type="button" class="btn btn-danger" (click)="deleteItem()">
                    <app-icon name="trash" class="size-4" />
                    {{ i18n.t('itemEditor.deleteButton') }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="collapse" [class.collapse-open]="!confirmDelete()">
          <div>
            <footer
              class="flex items-center gap-2 border-t border-outline-variant/50 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            >
              @if (isEdit()) {
                <button
                  type="button"
                  class="btn btn-ghost px-3 text-error hover:bg-error-container hover:text-on-error-container"
                  (click)="confirmDelete.set(true)"
                >
                  <app-icon name="trash" class="size-4" />
                  <span class="hidden sm:inline">{{ i18n.t('common.delete') }}</span>
                </button>
              }
              <button type="button" class="btn btn-ghost ml-auto" (click)="close()">
                {{ i18n.t('common.cancel') }}
              </button>
              <button type="button" class="btn btn-primary min-w-24" (click)="save()">
                {{ isEdit() ? i18n.t('itemEditor.submitEdit') : i18n.t('itemEditor.submitNew') }}
              </button>
            </footer>
          </div>
        </div>
      </section>
    </div>
  `,
})
export class ItemEditorComponent implements OnInit, OnDestroy {
  private readonly store = inject(KernoteStore);
  private readonly editor = inject(ItemEditorService);
  protected readonly i18n = inject(I18nService);
  private readonly dialogPanel = viewChild<ElementRef<HTMLElement>>('dialogPanel');

  readonly state = input.required<EditorState>();

  protected readonly maxLabels = MAX_LABELS;
  protected readonly statusOptions: Array<{ value: ItemStatus; labelKey: MessageKey }> = [
    { value: 'note', labelKey: 'status.note' },
    { value: 'todo', labelKey: 'status.todo' },
    { value: 'done', labelKey: 'status.done' },
  ];
  protected readonly recurrenceOptions: Array<{ value: Recurrence; labelKey: MessageKey }> = [
    { value: 'none', labelKey: 'recurrence.none' },
    { value: 'daily', labelKey: 'recurrence.daily' },
    { value: 'weekly', labelKey: 'recurrence.weekly' },
    { value: 'monthly', labelKey: 'recurrence.monthly' },
  ];

  protected readonly title = signal('');
  protected readonly body = signal('');
  protected readonly status = signal<ItemStatus>('note');
  protected readonly pinned = signal(false);
  protected readonly archived = signal(false);
  protected readonly labels = signal<string[]>([]);
  protected readonly labelColors = signal<Record<string, LabelColor | null>>({});
  protected readonly labelDraft = signal('');
  protected readonly checklist = signal<ChecklistEntry[]>([]);
  protected readonly newChecklistText = signal('');
  protected readonly dueLocal = signal('');
  protected readonly remindLocal = signal('');
  protected readonly remindWeekdays = signal<ReminderWeekday[]>([]);
  protected readonly recurrence = signal<Recurrence>('none');
  protected readonly error = signal<string | null>(null);
  protected readonly confirmDelete = signal(false);
  protected readonly closing = signal(false);

  protected readonly isEdit = computed(() => this.state().mode === 'edit');
  protected readonly hasAnyDate = computed(() => Boolean(this.dueLocal() || this.remindLocal()));
  protected readonly recurrenceSelectOptions = computed(() =>
    this.recurrenceOptions.map((option) => ({
      value: option.value,
      label: this.i18n.t(option.labelKey),
    })),
  );

  private readonly touchedLabelColors = new Set<string>();

  private previousBodyOverflow: string | null = null;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    const state = this.state();
    const write: ItemWrite =
      state.mode === 'edit' ? writeFromItem(state.item) : { ...(state.prefill ?? {}) };
    this.title.set(write.title ?? '');
    this.body.set(write.body ?? '');
    this.status.set(write.status ?? 'note');
    this.pinned.set(Boolean(write.pinned));
    this.archived.set(Boolean(write.archived));
    this.labels.set(parseLabels('', write.labels ?? []));
    this.labelColors.set({ ...(write.label_colors ?? {}) });
    this.checklist.set(
      (write.checklist ?? []).map((entry) => ({
        id: entry.id || newId(),
        text: entry.text,
        done: Boolean(entry.done),
      })),
    );
    this.dueLocal.set(toLocalInput(write.due_at ?? null));
    this.remindLocal.set(toLocalInput(write.remind_at ?? null));
    this.remindWeekdays.set([...(write.remind_weekdays ?? [])]);
    this.recurrence.set(write.recurrence ?? 'none');

    if (typeof document !== 'undefined') {
      this.previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
  }

  ngAfterViewInit(): void {
    this.focusTimer = setTimeout(() => {
      const root = this.dialogPanel()?.nativeElement;
      root?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }, 0);
  }

  ngOnDestroy(): void {
    if (this.focusTimer !== null) clearTimeout(this.focusTimer);
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    if (typeof document !== 'undefined' && this.previousBodyOverflow !== null) {
      document.body.style.overflow = this.previousBodyOverflow;
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.close();
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  protected close(): void {
    if (this.closing()) return;
    this.closing.set(true);
    const action = () => this.editor.close();
    const delay = exitDelay(OVERLAY_EXIT_MS);
    if (delay === 0) {
      action();
      return;
    }
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      action();
    }, delay);
  }

  protected onTitleInput(event: Event): void {
    this.title.set((event.target as HTMLInputElement).value);
  }

  protected onBodyInput(event: Event): void {
    this.body.set((event.target as HTMLTextAreaElement).value);
  }

  protected setStatus(value: ItemStatus): void {
    if (value === 'note' && this.hasAnyDate() && this.status() !== 'note') return;
    this.status.set(value);
  }

  protected onDueValue(value: string): void {
    this.onDateChanged(value, 'due');
  }

  protected onRemindValue(value: string): void {
    if (!value) {
      this.remindWeekdays.set([]);
      this.onDateChanged('', 'remind');
      return;
    }
    if (value) {
      const weekdays = this.remindWeekdays();
      const iso = fromLocalInput(value);
      if (iso && weekdays.length > 0) {
        const offset = localUtcOffsetMinutes(new Date(value));
        value = toLocalInput(alignReminderWeekday(iso, weekdays, offset));
      }
    }
    this.onDateChanged(value, 'remind');
  }

  protected onRemindWeekdaysChange(weekdays: ReminderWeekday[]): void {
    this.remindWeekdays.set(weekdays);
    if (weekdays.length > 0) {
      const current = this.remindLocal();
      if (!current) {
        this.remindLocal.set(nextLocalReminderForWeekdays(weekdays));
        if (this.status() === 'note') this.status.set('todo');
        return;
      }
      const iso = fromLocalInput(current);
      if (iso) {
        const offset = localUtcOffsetMinutes(new Date(current));
        this.remindLocal.set(toLocalInput(alignReminderWeekday(iso, weekdays, offset)));
      }
    }
  }

  private onDateChanged(value: string, field: 'due' | 'remind'): void {
    if (field === 'due') this.dueLocal.set(value);
    else this.remindLocal.set(value);
    if (value && this.status() === 'note') this.status.set('todo');
    if (!this.hasAnyDate()) this.recurrence.set('none');
  }

  protected clearDue(): void {
    this.dueLocal.set('');
    if (!this.hasAnyDate()) this.recurrence.set('none');
  }

  protected clearRemind(): void {
    this.remindLocal.set('');
    this.remindWeekdays.set([]);
    if (!this.hasAnyDate()) this.recurrence.set('none');
  }

  protected onRecurrenceValue(value: string): void {
    this.recurrence.set(value as Recurrence);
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

  protected onLabelDraftInput(event: Event): void {
    this.labelDraft.set((event.target as HTMLInputElement).value);
  }

  protected onLabelKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.addLabelsFromDraft();
    }
  }

  protected addLabelsFromDraft(): void {
    const draft = this.labelDraft().trim();
    if (!draft) return;
    const next = parseLabels(draft, this.labels());
    if (next.length > MAX_LABELS) {
      this.error.set(this.i18n.t('itemEditor.errorLabelsMax', { max: MAX_LABELS }));
      return;
    }
    this.labels.set(next);
    this.labelDraft.set('');
    this.error.set(null);
  }

  protected removeLabel(label: string): void {
    this.labels.update((labels) => labels.filter((item) => item !== label));
    const key = label.toLowerCase();
    this.labelColors.update((colors) => {
      const next = { ...colors };
      delete next[key];
      return next;
    });
  }

  protected onNewChecklistInput(event: Event): void {
    this.newChecklistText.set((event.target as HTMLInputElement).value);
  }

  protected onNewChecklistKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.addChecklistItem();
    }
  }

  protected addChecklistItem(): void {
    const text = cleanSingleLine(this.newChecklistText()).slice(0, 500);
    if (!text) return;
    if (this.checklist().length >= MAX_CHECKLIST_ENTRIES) {
      this.error.set(this.i18n.t('itemEditor.errorChecklistMax', { max: MAX_CHECKLIST_ENTRIES }));
      return;
    }
    this.checklist.update((entries) => [...entries, { id: newId(), text, done: false }]);
    this.newChecklistText.set('');
    this.error.set(null);
  }

  protected toggleChecklistEntry(id: string): void {
    this.checklist.update((entries) =>
      entries.map((entry) => (entry.id === id ? { ...entry, done: !entry.done } : entry)),
    );
  }

  protected updateChecklistText(id: string, event: Event): void {
    const text = (event.target as HTMLInputElement).value;
    this.checklist.update((entries) =>
      entries.map((entry) => (entry.id === id ? { ...entry, text } : entry)),
    );
  }

  protected removeChecklistEntry(id: string): void {
    this.checklist.update((entries) => entries.filter((entry) => entry.id !== id));
  }

  protected onPinnedChange(event: Event): void {
    this.pinned.set((event.target as HTMLInputElement).checked);
  }

  protected onArchivedChange(event: Event): void {
    this.archived.set((event.target as HTMLInputElement).checked);
  }

  protected save(): void {
    let labels = [...this.labels()];
    const labelDraft = this.labelDraft().trim();
    if (labelDraft) {
      labels = parseLabels(labelDraft, labels);
      if (labels.length > MAX_LABELS) {
        this.error.set(this.i18n.t('itemEditor.errorLabelsMax', { max: MAX_LABELS }));
        return;
      }
    }

    let checklist = [...this.checklist()];
    const pendingChecklist = cleanSingleLine(this.newChecklistText()).slice(0, 500);
    if (pendingChecklist) {
      if (checklist.length >= MAX_CHECKLIST_ENTRIES) {
        this.error.set(this.i18n.t('itemEditor.errorChecklistMax', { max: MAX_CHECKLIST_ENTRIES }));
        return;
      }
      checklist = [...checklist, { id: newId(), text: pendingChecklist, done: false }];
    }
    checklist = checklist
      .map((entry) => ({ ...entry, text: cleanSingleLine(entry.text).slice(0, 500) }))
      .filter((entry) => entry.text.length > 0);

    const labelColors: Record<string, LabelColor> = {};
    for (const label of labels) {
      const color = this.labelColor(label);
      if (color) labelColors[label.toLowerCase()] = color;
    }
    const remindAt = fromLocalInput(this.remindLocal());
    const weekdays = remindAt ? this.remindWeekdays() : [];
    const remindOffset =
      remindAt && weekdays.length > 0 && this.remindLocal()
        ? localUtcOffsetMinutes(new Date(this.remindLocal()))
        : null;

    const write: ItemWrite = {
      title: this.title().trim() || null,
      body: this.body(),
      status: this.status(),
      pinned: this.pinned(),
      archived: this.archived(),
      labels,
      label_colors: labelColors,
      checklist,
      due_at: fromLocalInput(this.dueLocal()),
      remind_at: remindAt,
      remind_weekdays: weekdays,
      remind_utc_offset_minutes: remindOffset,
      recurrence: this.recurrence(),
    };

    const normalized = normalizeItemWrite(write);
    if (!itemWriteHasContent(normalized)) {
      this.error.set(this.i18n.t('itemEditor.errorContent'));
      return;
    }

    const state = this.state();
    if (state.mode === 'edit') {
      const updated = this.store.replaceItem(state.item.id, write);
      if (!updated) {
        this.error.set(this.i18n.t('itemEditor.errorUnavailable'));
        return;
      }
    } else {
      this.store.createItem(write);
    }
    for (const key of this.touchedLabelColors) {
      const label = labels.find((item) => item.toLowerCase() === key);
      if (!label) continue;
      const draft = this.labelColors();
      const color = Object.prototype.hasOwnProperty.call(draft, key)
        ? draft[key]
        : (this.store.labelColors()[key] ?? null);
      this.store.applyLabelColor(label, color);
    }
    this.close();
  }

  protected deleteItem(): void {
    const state = this.state();
    if (state.mode === 'edit') {
      this.store.deleteItem(state.item.id);
    }
    this.close();
  }
}
