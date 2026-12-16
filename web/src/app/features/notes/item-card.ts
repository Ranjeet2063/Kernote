import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import type { ChecklistEntry, Item } from '../../core/api.models';
import { ItemEditorService } from '../../core/editor.service';
import {
  formatCompactDateTime,
  hasSchedule,
  isDone,
  isOverdue,
  itemTitle,
  recurrenceLabel,
} from '../../core/item-utils';
import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';

const CHECKLIST_PREVIEW_LIMIT = 4;

/** Compact unified item card used by the Notes stream, archive, and Due view. */
@Component({
  selector: 'app-item-card',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article
      class="card p-3 transition-colors sm:p-4"
      [class.bg-stone-50]="done()"
      [attr.aria-label]="cardLabel()"
    >
      <div class="flex items-start gap-1 sm:gap-2">
        @if (item().status !== 'note') {
          <button
            type="button"
            class="-ml-1.5 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            [attr.aria-label]="done() ? 'Mark as not done' : 'Mark as done'"
            [attr.aria-pressed]="done()"
            (click)="store.toggleDone(item().id)"
          >
            <span
              class="flex size-5 items-center justify-center rounded-md border-2 transition-colors"
              [class.border-emerald-700]="done()"
              [class.bg-emerald-700]="done()"
              [class.text-white]="done()"
              [class.border-stone-400]="!done()"
            >
              @if (done()) {
                <app-icon name="check" class="size-3.5" />
              }
            </span>
          </button>
        }

        <div class="min-w-0 flex-1">
          <button
            type="button"
            class="block w-full cursor-pointer rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            [attr.aria-label]="'Edit ' + titleForLabel()"
            (click)="openEditor()"
          >
            @if (item().title) {
              <h3
                class="break-words text-base leading-snug font-semibold text-stone-950"
                [class.line-through]="done()"
                [class.text-stone-500]="done()"
              >
                {{ item().title }}
              </h3>
            }
            @if (item().body) {
              <p
                class="mt-0.5 text-[15px] leading-relaxed break-words whitespace-pre-line text-stone-700"
                [class.mt-1.5]="item().title"
                [class.line-through]="done()"
                [class.text-stone-500]="done()"
                [class.line-clamp-6]="!done()"
              >
                {{ item().body }}
              </p>
            }
            @if (!item().title && !item().body) {
              <p class="text-sm text-stone-600">Checklist</p>
            }
          </button>

          @if (checklist().length > 0) {
            <ul class="mt-1.5 space-y-0" aria-label="Checklist">
              @for (entry of checklistPreview(); track entry.id) {
                <li>
                  <button
                    type="button"
                    class="-ml-1 flex min-h-10 w-[calc(100%+0.25rem)] cursor-pointer items-center gap-2 rounded-md px-1 text-left hover:bg-stone-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                    [attr.aria-label]="(entry.done ? 'Uncheck ' : 'Check ') + entry.text"
                    [attr.aria-pressed]="!!entry.done"
                    (click)="store.toggleChecklistEntry(item().id, entry.id)"
                  >
                    <span
                      class="flex size-[18px] shrink-0 items-center justify-center rounded border-2"
                      [class.border-emerald-700]="entry.done"
                      [class.bg-emerald-700]="entry.done"
                      [class.text-white]="entry.done"
                      [class.border-stone-400]="!entry.done"
                    >
                      @if (entry.done) {
                        <app-icon name="check" class="size-3" />
                      }
                    </span>
                    <span
                      class="min-w-0 flex-1 text-sm leading-snug break-words text-stone-700"
                      [class.line-through]="entry.done"
                      [class.text-stone-500]="entry.done"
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
                    class="min-h-9 cursor-pointer rounded-md px-1 text-xs font-semibold text-emerald-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                    (click)="openEditor()"
                  >
                    +{{ hiddenChecklistCount() }} more
                  </button>
                </li>
              }
            </ul>
          }

          @if (hasMeta()) {
            <div class="mt-2 flex flex-wrap items-center gap-1.5">
              @if (item().due_at) {
                <span
                  class="badge"
                  [class.badge-overdue]="dueOverdue()"
                  [class.badge-date]="!dueOverdue()"
                  [attr.title]="'Due ' + dueLabel()"
                >
                  <app-icon name="calendar" class="size-3.5" />
                  <span class="sr-only">Due:</span>
                  {{ dueLabel() }}
                </span>
              }
              @if (item().remind_at) {
                <span
                  class="badge"
                  [class.badge-overdue]="remindOverdue()"
                  [class.badge-date]="!remindOverdue() && !done()"
                  [class.badge-neutral]="done()"
                  [attr.title]="'Reminder ' + remindLabel()"
                >
                  <app-icon name="bell" class="size-3.5" />
                  <span class="sr-only">Reminder:</span>
                  {{ remindLabel() }}
                </span>
              }
              @if (recurrenceText()) {
                <span class="badge badge-neutral" title="Repeats">
                  <app-icon name="repeat" class="size-3.5" />
                  {{ recurrenceText() }}
                </span>
              }
              @for (label of item().labels ?? []; track label.toLowerCase()) {
                <span class="label-chip">#{{ label }}</span>
              }
            </div>
          }
        </div>

        <button
          type="button"
          class="icon-btn -mt-1 -mr-1.5"
          [class.text-emerald-700]="item().pinned"
          [attr.aria-label]="item().pinned ? 'Unpin item' : 'Pin item'"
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
  protected readonly store = inject(KernoStore);
  private readonly editor = inject(ItemEditorService);

  readonly item = input.required<Item>();

  protected readonly done = computed(() => isDone(this.item()));
  protected readonly titleForLabel = computed(() => itemTitle(this.item()));
  protected readonly checklist = computed<ChecklistEntry[]>(() => this.item().checklist ?? []);
  protected readonly checklistPreview = computed(() =>
    this.checklist().slice(0, CHECKLIST_PREVIEW_LIMIT),
  );
  protected readonly hiddenChecklistCount = computed(() =>
    Math.max(0, this.checklist().length - CHECKLIST_PREVIEW_LIMIT),
  );

  protected readonly dueLabel = computed(() => formatCompactDateTime(this.item().due_at));
  protected readonly remindLabel = computed(() => formatCompactDateTime(this.item().remind_at));
  protected readonly recurrenceText = computed(() => recurrenceLabel(this.item().recurrence));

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
    const parts = [itemTitle(this.item())];
    if (this.done()) parts.push('completed');
    if (this.overdue()) parts.push('overdue');
    return parts.join(', ');
  });

  protected openEditor(): void {
    this.editor.openEdit(this.item());
  }
}
