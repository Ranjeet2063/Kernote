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

import type { ChecklistEntry, ItemStatus, ItemWrite, Recurrence } from '../../core/api.models';
import { ItemEditorService, type EditorState } from '../../core/editor.service';
import {
  MAX_CHECKLIST_ENTRIES,
  MAX_LABELS,
  cleanSingleLine,
  fromLocalInput,
  itemWriteHasContent,
  newId,
  normalizeItemWrite,
  parseLabels,
  toLocalInput,
  writeFromItem,
} from '../../core/item-utils';
import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';

/**
 * Global item editor rendered as a bottom sheet on mobile and a centered dialog
 * on larger screens. It edits the complete unified item (note, task, reminder,
 * recurrence, labels, checklist, pin/archive) and delegates persistence to the
 * optimistic store.
 */
@Component({
  selector: 'app-item-editor',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/45 sm:items-center sm:p-4"
      (click)="onBackdrop($event)"
    >
      <section
        #dialogPanel
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-editor-title"
        class="flex max-h-[94dvh] w-full flex-col rounded-t-2xl bg-white sm:max-w-2xl sm:rounded-2xl"
        (click)="$event.stopPropagation()"
      >
        <header
          class="flex items-center justify-between gap-3 border-b border-stone-200 px-4 py-2.5"
        >
          <h2 id="item-editor-title" class="text-lg font-bold text-stone-950">
            {{ heading() }}
          </h2>
          <button type="button" class="icon-btn -mr-2" aria-label="Close editor" (click)="close()">
            <app-icon name="close" class="size-5" />
          </button>
        </header>

        <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div>
            <label for="editor-title" class="label-text">Title</label>
            <input
              id="editor-title"
              data-autofocus
              type="text"
              class="field"
              placeholder="Optional title"
              maxlength="200"
              autocomplete="off"
              [value]="title()"
              (input)="onTitleInput($event)"
            />
          </div>

          <div>
            <label for="editor-body" class="label-text">Note</label>
            <textarea
              id="editor-body"
              rows="4"
              class="field resize-y leading-relaxed"
              placeholder="Write something…"
              maxlength="20000"
              [value]="body()"
              (input)="onBodyInput($event)"
            ></textarea>
          </div>

          <fieldset>
            <legend class="label-text">Status</legend>
            <div class="grid grid-cols-3 gap-1.5">
              @for (option of statusOptions; track option.value) {
                <button
                  type="button"
                  class="min-h-11 cursor-pointer rounded-lg border px-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
                  [class.border-emerald-700]="status() === option.value"
                  [class.bg-emerald-700]="status() === option.value"
                  [class.text-white]="status() === option.value"
                  [class.border-stone-300]="status() !== option.value"
                  [class.bg-white]="status() !== option.value"
                  [class.text-stone-700]="status() !== option.value"
                  [attr.aria-pressed]="status() === option.value"
                  [disabled]="option.value === 'note' && hasAnyDate() && status() !== 'note'"
                  [title]="
                    option.value === 'note' && hasAnyDate() && status() !== 'note'
                      ? 'Clear the due date and reminder to switch to Note'
                      : ''
                  "
                  (click)="setStatus(option.value)"
                >
                  {{ option.label }}
                </button>
              }
            </div>
            @if (hasAnyDate() && status() !== 'note') {
              <p class="hint-text">
                Dated items are tasks. Clear both dates to switch back to a note.
              </p>
            }
          </fieldset>

          <fieldset class="rounded-xl border border-stone-200 p-3">
            <legend class="px-1 text-sm font-semibold text-stone-800">Schedule</legend>
            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label for="editor-due" class="label-text">Due</label>
                <input
                  id="editor-due"
                  type="datetime-local"
                  class="field"
                  [value]="dueLocal()"
                  (input)="onDueInput($event)"
                />
                @if (dueLocal()) {
                  <button
                    type="button"
                    class="mt-1 inline-flex min-h-9 cursor-pointer items-center rounded-md px-1 text-xs font-semibold text-emerald-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                    (click)="clearDue()"
                  >
                    Clear due date
                  </button>
                }
              </div>
              <div>
                <label for="editor-remind" class="label-text">Reminder</label>
                <input
                  id="editor-remind"
                  type="datetime-local"
                  class="field"
                  [value]="remindLocal()"
                  (input)="onRemindInput($event)"
                />
                @if (remindLocal()) {
                  <button
                    type="button"
                    class="mt-1 inline-flex min-h-9 cursor-pointer items-center rounded-md px-1 text-xs font-semibold text-emerald-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                    (click)="clearRemind()"
                  >
                    Clear reminder
                  </button>
                }
              </div>
              <div class="sm:col-span-2">
                <label for="editor-repeat" class="label-text">Repeat</label>
                <select
                  id="editor-repeat"
                  class="field"
                  [disabled]="!hasAnyDate()"
                  [value]="recurrence()"
                  (change)="onRecurrenceChange($event)"
                >
                  @for (option of recurrenceOptions; track option.value) {
                    <option [value]="option.value">{{ option.label }}</option>
                  }
                </select>
                <p class="hint-text">
                  @if (hasAnyDate()) {
                    Completing a repeating task creates its next open occurrence automatically.
                  } @else {
                    Add a due date or reminder to enable repeating.
                  }
                </p>
              </div>
            </div>
          </fieldset>

          <fieldset>
            <legend class="label-text">Labels</legend>
            @if (labels().length > 0) {
              <ul class="mb-2 flex flex-wrap gap-1.5" aria-label="Selected labels">
                @for (label of labels(); track label.toLowerCase()) {
                  <li>
                    <button
                      type="button"
                      class="chip chip-idle min-h-10"
                      [attr.aria-label]="'Remove label ' + label"
                      (click)="removeLabel(label)"
                    >
                      #{{ label }}
                      <app-icon name="close" class="size-3.5" />
                    </button>
                  </li>
                }
              </ul>
            }
            <div class="flex items-center gap-2">
              <label for="editor-label-input" class="sr-only">Add label</label>
              <input
                id="editor-label-input"
                type="text"
                class="field min-w-0 flex-1"
                placeholder="work, errands"
                autocomplete="off"
                [value]="labelDraft()"
                (input)="onLabelDraftInput($event)"
                (keydown)="onLabelKeydown($event)"
              />
              <button
                type="button"
                class="btn btn-secondary px-3"
                [disabled]="!labelDraft().trim()"
                (click)="addLabelsFromDraft()"
              >
                <app-icon name="plus" class="size-4" />
                Add
              </button>
            </div>
            <p class="hint-text">Comma-separate multiple labels. Up to {{ maxLabels }} labels.</p>
          </fieldset>

          <fieldset>
            <legend class="label-text">Checklist</legend>
            @if (checklist().length > 0) {
              <ul class="mb-2 space-y-1.5" aria-label="Checklist entries">
                @for (entry of checklist(); track entry.id) {
                  <li class="flex items-center gap-1">
                    <button
                      type="button"
                      class="icon-btn"
                      [attr.aria-label]="
                        'Mark ' + entry.text + (entry.done ? ' as not done' : ' as done')
                      "
                      [attr.aria-pressed]="!!entry.done"
                      (click)="toggleChecklistEntry(entry.id)"
                    >
                      <span
                        class="flex size-5 items-center justify-center rounded border-2"
                        [class.border-emerald-700]="entry.done"
                        [class.bg-emerald-700]="entry.done"
                        [class.text-white]="entry.done"
                        [class.border-stone-400]="!entry.done"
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
                      aria-label="Checklist item text"
                      [value]="entry.text"
                      (input)="updateChecklistText(entry.id, $event)"
                    />
                    <button
                      type="button"
                      class="icon-btn"
                      [attr.aria-label]="'Remove checklist item ' + entry.text"
                      (click)="removeChecklistEntry(entry.id)"
                    >
                      <app-icon name="trash" class="size-4" />
                    </button>
                  </li>
                }
              </ul>
            }
            <div class="flex items-center gap-2">
              <label for="editor-new-checklist" class="sr-only">New checklist item</label>
              <input
                id="editor-new-checklist"
                type="text"
                class="field min-w-0 flex-1"
                placeholder="Add a checklist item"
                maxlength="500"
                [value]="newChecklistText()"
                (input)="onNewChecklistInput($event)"
                (keydown)="onNewChecklistKeydown($event)"
              />
              <button
                type="button"
                class="btn btn-secondary px-3"
                [disabled]="!newChecklistText().trim()"
                (click)="addChecklistItem()"
              >
                <app-icon name="plus" class="size-4" />
                Add
              </button>
            </div>
          </fieldset>

          <fieldset>
            <legend class="label-text">Organize</legend>
            <div class="grid gap-2 sm:grid-cols-2">
              <label
                class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-stone-200 px-3 text-sm font-medium text-stone-800 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-emerald-700"
              >
                <input
                  type="checkbox"
                  class="size-5 accent-emerald-700"
                  [checked]="pinned()"
                  (change)="onPinnedChange($event)"
                />
                <app-icon name="pin" class="size-4 text-stone-600" />
                Pin to top
              </label>
              <label
                class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-stone-200 px-3 text-sm font-medium text-stone-800 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-emerald-700"
              >
                <input
                  type="checkbox"
                  class="size-5 accent-emerald-700"
                  [checked]="archived()"
                  (change)="onArchivedChange($event)"
                />
                <app-icon name="archive" class="size-4 text-stone-600" />
                Archive
              </label>
            </div>
          </fieldset>

          @if (error()) {
            <p role="alert" class="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
              {{ error() }}
            </p>
          }
        </div>

        @if (confirmDelete()) {
          <div class="border-t border-red-200 bg-red-50 px-4 py-3">
            <p class="text-sm font-semibold text-red-900">
              Delete this item? It will be removed from your synced devices.
            </p>
            <div class="mt-2 flex gap-2">
              <button
                type="button"
                class="btn btn-secondary flex-1"
                (click)="confirmDelete.set(false)"
              >
                Keep item
              </button>
              <button type="button" class="btn btn-danger flex-1" (click)="deleteItem()">
                <app-icon name="trash" class="size-4" />
                Delete
              </button>
            </div>
          </div>
        } @else {
          <footer
            class="flex items-center gap-2 border-t border-stone-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            @if (isEdit()) {
              <button
                type="button"
                class="btn btn-ghost px-2 text-red-700"
                (click)="confirmDelete.set(true)"
              >
                <app-icon name="trash" class="size-4" />
                <span class="hidden sm:inline">Delete</span>
              </button>
            }
            <button type="button" class="btn btn-secondary ml-auto" (click)="close()">
              Cancel
            </button>
            <button type="button" class="btn btn-primary min-w-24" (click)="save()">
              {{ isEdit() ? 'Save' : 'Add item' }}
            </button>
          </footer>
        }
      </section>
    </div>
  `,
})
export class ItemEditorComponent implements OnInit, OnDestroy {
  private readonly store = inject(KernoStore);
  private readonly editor = inject(ItemEditorService);
  private readonly dialogPanel = viewChild<ElementRef<HTMLElement>>('dialogPanel');

  readonly state = input.required<EditorState>();

  protected readonly maxLabels = MAX_LABELS;
  protected readonly statusOptions: Array<{ value: ItemStatus; label: string }> = [
    { value: 'note', label: 'Note' },
    { value: 'todo', label: 'To-do' },
    { value: 'done', label: 'Done' },
  ];
  protected readonly recurrenceOptions: Array<{ value: Recurrence; label: string }> = [
    { value: 'none', label: 'Does not repeat' },
    { value: 'daily', label: 'Daily' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'monthly', label: 'Monthly' },
  ];

  protected readonly title = signal('');
  protected readonly body = signal('');
  protected readonly status = signal<ItemStatus>('note');
  protected readonly pinned = signal(false);
  protected readonly archived = signal(false);
  protected readonly labels = signal<string[]>([]);
  protected readonly labelDraft = signal('');
  protected readonly checklist = signal<ChecklistEntry[]>([]);
  protected readonly newChecklistText = signal('');
  protected readonly dueLocal = signal('');
  protected readonly remindLocal = signal('');
  protected readonly recurrence = signal<Recurrence>('none');
  protected readonly error = signal<string | null>(null);
  protected readonly confirmDelete = signal(false);

  protected readonly isEdit = computed(() => this.state().mode === 'edit');
  protected readonly heading = computed(() => (this.isEdit() ? 'Edit item' : 'New item'));
  protected readonly hasAnyDate = computed(() => Boolean(this.dueLocal() || this.remindLocal()));

  private previousBodyOverflow: string | null = null;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    const state = this.state();
    let write: ItemWrite;
    if (state.mode === 'edit') {
      write = writeFromItem(state.item);
    } else {
      write = { ...(state.prefill ?? {}) };
    }
    this.title.set(write.title ?? '');
    this.body.set(write.body ?? '');
    this.status.set(write.status ?? 'note');
    this.pinned.set(Boolean(write.pinned));
    this.archived.set(Boolean(write.archived));
    this.labels.set(parseLabels('', write.labels ?? []));
    this.checklist.set(
      (write.checklist ?? []).map((entry) => ({
        id: entry.id || newId(),
        text: entry.text,
        done: Boolean(entry.done),
      })),
    );
    this.dueLocal.set(toLocalInput(write.due_at ?? null));
    this.remindLocal.set(toLocalInput(write.remind_at ?? null));
    this.recurrence.set(write.recurrence ?? 'none');

    if (typeof document !== 'undefined') {
      this.previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
  }

  ngAfterViewInit(): void {
    this.focusTimer = setTimeout(() => {
      const root = this.dialogPanel()?.nativeElement;
      const target = root?.querySelector<HTMLElement>('[data-autofocus]');
      target?.focus();
    }, 0);
  }

  ngOnDestroy(): void {
    if (this.focusTimer !== null) clearTimeout(this.focusTimer);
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
    this.editor.close();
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

  protected onDueInput(event: Event): void {
    this.onDateChanged((event.target as HTMLInputElement).value, 'due');
  }

  protected onRemindInput(event: Event): void {
    this.onDateChanged((event.target as HTMLInputElement).value, 'remind');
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
    if (!this.hasAnyDate()) this.recurrence.set('none');
  }

  protected onRecurrenceChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as Recurrence;
    this.recurrence.set(value);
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
      this.error.set(`An item can have at most ${MAX_LABELS} labels.`);
      return;
    }
    this.labels.set(next);
    this.labelDraft.set('');
    this.error.set(null);
  }

  protected removeLabel(label: string): void {
    this.labels.update((labels) => labels.filter((item) => item !== label));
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
      this.error.set(`A checklist can have at most ${MAX_CHECKLIST_ENTRIES} items.`);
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
    // Fold any pending label/checklist input into the payload so nothing typed
    // right before pressing Save is silently lost.
    let labels = [...this.labels()];
    const labelDraft = this.labelDraft().trim();
    if (labelDraft) {
      labels = parseLabels(labelDraft, labels);
      if (labels.length > MAX_LABELS) {
        this.error.set(`An item can have at most ${MAX_LABELS} labels.`);
        return;
      }
    }

    let checklist = [...this.checklist()];
    const pendingChecklist = cleanSingleLine(this.newChecklistText()).slice(0, 500);
    if (pendingChecklist) {
      if (checklist.length >= MAX_CHECKLIST_ENTRIES) {
        this.error.set(`A checklist can have at most ${MAX_CHECKLIST_ENTRIES} items.`);
        return;
      }
      checklist = [...checklist, { id: newId(), text: pendingChecklist, done: false }];
    }
    checklist = checklist
      .map((entry) => ({ ...entry, text: cleanSingleLine(entry.text).slice(0, 500) }))
      .filter((entry) => entry.text.length > 0);

    const write: ItemWrite = {
      title: this.title().trim() || null,
      body: this.body(),
      status: this.status(),
      pinned: this.pinned(),
      archived: this.archived(),
      labels,
      checklist,
      due_at: fromLocalInput(this.dueLocal()),
      remind_at: fromLocalInput(this.remindLocal()),
      recurrence: this.recurrence(),
    };

    const normalized = normalizeItemWrite(write);
    if (!itemWriteHasContent(normalized)) {
      this.error.set('Add a title, note text, or checklist item before saving.');
      return;
    }

    const state = this.state();
    if (state.mode === 'edit') {
      const updated = this.store.replaceItem(state.item.id, write);
      if (!updated) {
        this.error.set('This item is no longer available. Close the editor and try again.');
        return;
      }
    } else {
      this.store.createItem(write);
    }
    this.editor.close();
  }

  protected deleteItem(): void {
    const state = this.state();
    if (state.mode === 'edit') {
      this.store.deleteItem(state.item.id);
    }
    this.editor.close();
  }
}
