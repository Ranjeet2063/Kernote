import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';

import type { ChecklistEntry, ItemWrite } from '../../core/api.models';
import {
  MAX_CHECKLIST_ENTRIES,
  MAX_LABELS,
  cleanSingleLine,
  fromLocalInput,
  itemWriteHasContent,
  newId,
  normalizeItemWrite,
  parseLabels,
} from '../../core/item-utils';
import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';

/**
 * One-second capture: type and press Save (or Ctrl/Cmd+Enter). Optional Task,
 * Reminder, Checklist, and Labels controls stay tucked behind compact chips and
 * only expand when requested, keeping the default surface quiet.
 */
@Component({
  selector: 'app-quick-capture',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card p-3 focus-within:border-emerald-600 sm:p-4" aria-label="Quick capture">
      <label for="quick-capture-body" class="sr-only">Quick capture</label>
      <textarea
        #bodyInput
        id="quick-capture-body"
        rows="2"
        class="block max-h-60 min-h-14 w-full resize-y bg-transparent p-0 text-base leading-relaxed text-stone-950 placeholder:text-stone-500 focus:outline-none"
        placeholder="Take a note or task…"
        [value]="body()"
        (input)="onBodyInput($event)"
        (keydown)="onBodyKeydown($event)"
        aria-describedby="quick-capture-hint"
      ></textarea>

      @if (showReminder()) {
        <div class="mt-2 rounded-lg bg-stone-50 p-2.5">
          <label for="quick-reminder" class="label-text">Remind me</label>
          <div class="flex items-center gap-2">
            <input
              id="quick-reminder"
              type="datetime-local"
              class="field min-w-0 flex-1"
              [value]="remindLocal()"
              (input)="onReminderInput($event)"
            />
            <button
              type="button"
              class="icon-btn"
              aria-label="Clear reminder"
              (click)="clearReminder()"
            >
              <app-icon name="close" class="size-4" />
            </button>
          </div>
          <p class="hint-text">Adds a task with an in-app reminder when it is due.</p>
        </div>
      }

      @if (showChecklist()) {
        <div class="mt-2 rounded-lg bg-stone-50 p-2.5">
          @if (checklist().length > 0) {
            <ul class="mb-2 space-y-1" aria-label="Checklist draft">
              @for (entry of checklist(); track entry.id) {
                <li class="flex items-center gap-2 text-sm text-stone-800">
                  <span
                    class="size-1.5 shrink-0 rounded-full bg-stone-400"
                    aria-hidden="true"
                  ></span>
                  <span class="min-w-0 flex-1 break-words">{{ entry.text }}</span>
                  <button
                    type="button"
                    class="icon-btn size-9"
                    [attr.aria-label]="'Remove checklist item ' + entry.text"
                    (click)="removeChecklist(entry.id)"
                  >
                    <app-icon name="close" class="size-4" />
                  </button>
                </li>
              }
            </ul>
          }
          <div class="flex items-center gap-2">
            <label for="quick-checklist-item" class="sr-only">Checklist item</label>
            <input
              #checklistInput
              id="quick-checklist-item"
              type="text"
              class="field min-w-0 flex-1"
              placeholder="Add a checklist item"
              maxlength="500"
              [value]="newChecklistText()"
              (input)="onChecklistDraftInput($event)"
              (keydown)="onChecklistKeydown($event)"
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
        </div>
      }

      @if (showLabels()) {
        <div class="mt-2 rounded-lg bg-stone-50 p-2.5">
          <label for="quick-labels" class="label-text">Labels</label>
          <div class="flex items-center gap-2">
            <input
              id="quick-labels"
              type="text"
              class="field min-w-0 flex-1"
              placeholder="work, errands"
              autocomplete="off"
              [value]="labelsText()"
              (input)="onLabelsInput($event)"
            />
            <button
              type="button"
              class="icon-btn"
              aria-label="Hide labels"
              (click)="toggleLabels()"
            >
              <app-icon name="close" class="size-4" />
            </button>
          </div>
          <p class="hint-text">Separate labels with commas. Up to {{ maxLabels }} labels.</p>
        </div>
      }

      @if (error()) {
        <p role="alert" class="mt-2 text-sm font-medium text-red-700">{{ error() }}</p>
      }

      <div class="mt-2 flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-2">
        <button
          type="button"
          class="chip"
          [class.chip-active]="effectiveTask()"
          [class.chip-idle]="!effectiveTask()"
          [attr.aria-pressed]="effectiveTask()"
          (click)="toggleTask()"
        >
          <app-icon name="checklist" class="size-4" />
          Task
        </button>
        <button
          type="button"
          class="chip"
          [class.chip-active]="showReminder()"
          [class.chip-idle]="!showReminder()"
          [attr.aria-pressed]="showReminder()"
          (click)="toggleReminder()"
        >
          <app-icon name="bell" class="size-4" />
          Reminder
        </button>
        <button
          type="button"
          class="chip"
          [class.chip-active]="showChecklist()"
          [class.chip-idle]="!showChecklist()"
          [attr.aria-pressed]="showChecklist()"
          (click)="toggleChecklist()"
        >
          <app-icon name="note" class="size-4" />
          Checklist
          @if (checklist().length > 0) {
            <span
              class="rounded-full px-1.5 text-xs font-bold"
              [class.bg-white]="showChecklist()"
              [class.text-emerald-800]="showChecklist()"
              [class.bg-stone-200]="!showChecklist()"
              [class.text-stone-800]="!showChecklist()"
            >
              {{ checklist().length }}
            </span>
          }
        </button>
        <button
          type="button"
          class="chip"
          [class.chip-active]="showLabels()"
          [class.chip-idle]="!showLabels()"
          [attr.aria-pressed]="showLabels()"
          (click)="toggleLabels()"
        >
          <app-icon name="tag" class="size-4" />
          Labels
        </button>

        <button
          type="button"
          class="btn btn-primary ml-auto min-w-24"
          [disabled]="!canSave()"
          (click)="save()"
        >
          Save
        </button>
      </div>
      <p id="quick-capture-hint" class="sr-only">
        Press Control or Command plus Enter to save. The save button is disabled until there is a
        body or checklist item.
      </p>
    </section>
  `,
})
export class QuickCaptureComponent {
  private readonly store = inject(KernoStore);
  private readonly bodyInput = viewChild<ElementRef<HTMLTextAreaElement>>('bodyInput');

  protected readonly maxLabels = MAX_LABELS;

  protected readonly body = signal('');
  protected readonly task = signal(false);
  protected readonly showReminder = signal(false);
  protected readonly remindLocal = signal('');
  protected readonly showChecklist = signal(false);
  protected readonly checklist = signal<ChecklistEntry[]>([]);
  protected readonly newChecklistText = signal('');
  protected readonly showLabels = signal(false);
  protected readonly labelsText = signal('');
  protected readonly error = signal<string | null>(null);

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
    } else {
      this.showReminder.set(true);
    }
  }

  protected onReminderInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.remindLocal.set(value);
    if (value) this.task.set(true);
    if (this.error()) this.error.set(null);
  }

  protected clearReminder(): void {
    this.remindLocal.set('');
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
      this.error.set(`A checklist can have at most ${MAX_CHECKLIST_ENTRIES} items.`);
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
          this.error.set(`A checklist can have at most ${MAX_CHECKLIST_ENTRIES} items.`);
          return;
        }
        checklistDraft.push({ id: newId(), text: pending, done: false });
      }
    }

    const labels = parseLabels(this.showLabels() ? this.labelsText() : '');
    if (labels.length > MAX_LABELS) {
      this.error.set(`An item can have at most ${MAX_LABELS} labels.`);
      return;
    }

    const write: ItemWrite = {
      title: null,
      body: this.body().trim() || null,
      status: this.effectiveTask() ? 'todo' : 'note',
      pinned: false,
      archived: false,
      labels,
      checklist: checklistDraft,
      due_at: null,
      remind_at: this.showReminder() ? fromLocalInput(this.remindLocal()) : null,
      recurrence: 'none',
    };

    const normalized = normalizeItemWrite(write);
    if (!itemWriteHasContent(normalized)) {
      this.error.set('Write a note or add a checklist item first.');
      return;
    }
    const id = this.store.createItem(write);
    if (!id) {
      this.error.set('Kerno could not save this item. Check it and try again.');
      return;
    }
    this.reset();
  }

  private reset(): void {
    this.body.set('');
    this.task.set(false);
    this.showReminder.set(false);
    this.remindLocal.set('');
    this.showChecklist.set(false);
    this.checklist.set([]);
    this.newChecklistText.set('');
    this.showLabels.set(false);
    this.labelsText.set('');
    this.error.set(null);
    this.bodyInput()?.nativeElement.focus();
  }
}
