import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import type { ChecklistEntry, Item, LabelColor } from '../../core/api.models';
import { ItemEditorService } from '../../core/editor.service';
import { I18nService } from '../../core/i18n.service';
import { hasSchedule, isDone, isOverdue } from '../../core/item-utils';
import { KernoteStore } from '../../core/kernote-store';
import { IconComponent } from '../../ui/icon';

const CHECKLIST_PREVIEW_LIMIT = 4;

/** Keep-style note card for the Notes stream, archive, and Due view. */
@Component({
  selector: 'app-item-card',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <article
      class="note-card card break-inside-avoid rounded-2xl p-4"
      [class.bg-surface-low]="done()"
      [attr.aria-label]="cardLabel()"
    >
      <div class="flex items-start gap-1.5">
        @if (item().status !== 'note') {
          <button
            type="button"
            class="-mt-1.5 -ml-2 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            [attr.aria-label]="done() ? i18n.t('item.markNotDone') : i18n.t('item.markDone')"
            [attr.aria-pressed]="done()"
            (click)="store.toggleDone(item().id)"
          >
            <span
              class="flex size-5 items-center justify-center rounded-md border-2 transition-colors"
              [class.border-primary]="done()"
              [class.bg-primary]="done()"
              [class.text-on-primary]="done()"
              [class.border-outline]="!done()"
            >
              @if (done()) {
                <app-icon name="check" class="check-pop size-3.5" />
              }
            </span>
          </button>
        }

        <div class="min-w-0 flex-1">
          <button
            type="button"
            class="block w-full cursor-pointer rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            [attr.aria-label]="i18n.t('item.editLabel', { title: titleForLabel() })"
            (click)="openEditor()"
          >
            @if (item().title) {
              <h3
                class="text-base leading-snug font-medium break-words text-on-surface"
                [class.line-through]="done()"
                [class.text-on-surface-variant]="done()"
              >
                {{ item().title }}
              </h3>
            }
            @if (item().body) {
              <p
                class="text-[15px] leading-relaxed break-words whitespace-pre-line text-on-surface-variant"
                [class.mt-1]="item().title"
                [class.line-through]="done()"
                [class.line-clamp-6]="!done()"
              >
                {{ item().body }}
              </p>
            }
            @if (!item().title && !item().body) {
              <p class="text-sm text-on-surface-variant">{{ i18n.t('item.checklist') }}</p>
            }
          </button>

          @if (checklist().length > 0) {
            <ul class="mt-2 space-y-0" [attr.aria-label]="i18n.t('item.checklist')">
              @for (entry of checklistPreview(); track entry.id) {
                <li>
                  <button
                    type="button"
                    class="-ml-2 flex min-h-10 w-[calc(100%+0.25rem)] cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left transition-colors hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    [attr.aria-label]="
                      entry.done
                        ? i18n.t('item.uncheckEntry', { text: entry.text })
                        : i18n.t('item.checkEntry', { text: entry.text })
                    "
                    [attr.aria-pressed]="!!entry.done"
                    (click)="store.toggleChecklistEntry(item().id, entry.id)"
                  >
                    <span
                      class="flex size-[18px] shrink-0 items-center justify-center rounded-[5px] border-2"
                      [class.border-primary]="entry.done"
                      [class.bg-primary]="entry.done"
                      [class.text-on-primary]="entry.done"
                      [class.border-outline]="!entry.done"
                    >
                      @if (entry.done) {
                        <app-icon name="check" class="check-pop size-3" />
                      }
                    </span>
                    <span
                      class="min-w-0 flex-1 text-sm leading-snug break-words text-on-surface-variant"
                      [class.line-through]="entry.done"
                    >
                      {{ entry.text }}
                    </span>
                  </button>
                </li>
              }
              @if (hiddenChecklistCount() > 0) {
                <li>
                  <button
                    type="button"
                    class="min-h-9 cursor-pointer rounded-lg px-1.5 text-xs font-medium text-primary hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    (click)="openEditor()"
                  >
                    {{ i18n.t('item.moreChecklist', { count: hiddenChecklistCount() }) }}
                  </button>
                </li>
              }
            </ul>
          }

          @if (hasMeta()) {
            <div class="mt-3 flex flex-wrap items-center gap-1.5">
              @if (item().due_at) {
                <span
                  class="badge"
                  [class.badge-overdue]="dueOverdue()"
                  [class.badge-date]="!dueOverdue()"
                  [attr.title]="i18n.t('item.dueTitle', { date: dueLabel() })"
                >
                  <app-icon name="calendar" class="size-3.5" />
                  <span class="sr-only">{{ i18n.t('item.dueSr') }}</span>
                  {{ dueLabel() }}
                </span>
              }
              @if (item().remind_at) {
                <span
                  class="badge"
                  [class.badge-overdue]="remindOverdue()"
                  [class.badge-date]="!remindOverdue() && !done()"
                  [class.badge-neutral]="done()"
                  [attr.title]="
                    remindDaysLabel()
                      ? i18n.t('item.weekdayReminderTitle', {
                          date: remindLabel(),
                          days: remindDaysLabel(),
                        })
                      : i18n.t('item.reminderTitle', { date: remindLabel() })
                  "
                >
                  <app-icon name="bell" class="size-3.5" />
                  <span class="sr-only">{{ i18n.t('item.reminderSr') }}</span>
                  {{ remindLabel() }}
                  @if (remindDaysLabel()) {
                    <span class="font-semibold">· {{ remindDaysLabel() }}</span>
                  }
                </span>
              }
              @if (recurrenceText()) {
                <span class="badge badge-neutral" [attr.title]="i18n.t('item.repeats')">
                  <app-icon name="repeat" class="size-3.5" />
                  {{ recurrenceText() }}
                </span>
              }
              @for (label of item().labels ?? []; track label.toLowerCase()) {
                <span class="label-chip" [attr.data-label-color]="labelColor(label)"
                  >#{{ label }}</span
                >
              }
            </div>
          }
        </div>

        <button
          type="button"
          class="icon-btn -mt-2 -mr-2"
          [class.text-primary]="item().pinned"
          [attr.aria-label]="item().pinned ? i18n.t('item.unpin') : i18n.t('item.pin')"
          [attr.aria-pressed]="!!item().pinned"
          (click)="store.togglePin(item().id)"
        >
          <app-icon name="pin" class="size-5" />
        </button>
      </div>
    </article>
  `,
})
export class ItemCardComponent {
  protected readonly store = inject(KernoteStore);
  protected readonly i18n = inject(I18nService);
  private readonly editor = inject(ItemEditorService);

  readonly item = input.required<Item>();

  protected readonly done = computed(() => isDone(this.item()));
  protected readonly titleForLabel = computed(() => this.i18n.itemTitle(this.item()));
  protected readonly checklist = computed<ChecklistEntry[]>(() => this.item().checklist ?? []);
  protected readonly checklistPreview = computed(() =>
    this.checklist().slice(0, CHECKLIST_PREVIEW_LIMIT),
  );
  protected readonly hiddenChecklistCount = computed(() =>
    Math.max(0, this.checklist().length - CHECKLIST_PREVIEW_LIMIT),
  );

  protected readonly dueLabel = computed(() => this.i18n.formatCompactDateTime(this.item().due_at));
  protected readonly remindLabel = computed(() =>
    this.i18n.formatCompactDateTime(this.item().remind_at),
  );
  protected readonly recurrenceText = computed(() =>
    this.i18n.recurrenceLabel(this.item().recurrence),
  );
  protected readonly remindDaysLabel = computed(() =>
    this.i18n.formatWeekdayList(this.item().remind_weekdays ?? []),
  );

  protected readonly dueOverdue = computed(() => {
    const due = this.item().due_at;
    return Boolean(due && !this.done() && !this.item().archived && new Date(due) < new Date());
  });
  protected readonly remindOverdue = computed(() => {
    const remind = this.item().remind_at;
    return Boolean(
      remind && !this.done() && !this.item().archived && new Date(remind) < new Date(),
    );
  });
  protected readonly overdue = computed(() => isOverdue(this.item()));
  protected readonly hasMeta = computed(
    () =>
      hasSchedule(this.item()) ||
      Boolean(this.recurrenceText()) ||
      (this.item().labels?.length ?? 0) > 0,
  );
  protected readonly cardLabel = computed(() => {
    const parts = [this.i18n.itemTitle(this.item())];
    if (this.done()) parts.push(this.i18n.t('item.ariaDone'));
    if (this.overdue()) parts.push(this.i18n.t('item.ariaOverdue'));
    return parts.join(', ');
  });

  protected labelColor(label: string): LabelColor | null {
    return this.store.labelColors()[label.toLowerCase()] ?? null;
  }

  protected openEditor(): void {
    this.editor.openEdit(this.item());
  }
}
