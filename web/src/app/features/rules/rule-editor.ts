import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
  type WritableSignal,
} from '@angular/core';

import type {
  ItemStatus,
  Rule,
  RuleAction,
  RuleActionType,
  RuleCondition,
  RuleConfig,
  RuleTrigger,
  RuleTriggerType,
  RuleWrite,
} from '../../core/api.models';
import {
  MAX_LABELS,
  actionRequiresSource,
  cleanLabel,
  cleanSingleLine,
  parseLabels,
} from '../../core/item-utils';
import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';

const MAX_DELAY_MINUTES = 5 * 365 * 24 * 60;
const MAX_SCHEDULE_MINUTES = 30 * 24 * 60;

type TriggerSelect = '' | 'true' | 'false';
type StatusSelect = '' | ItemStatus;

interface Option<T extends string> {
  value: T;
  label: string;
}

/** Create/edit dialog for declarative `trigger -> condition -> action` rules. */
@Component({
  selector: 'app-rule-editor',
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
        aria-labelledby="rule-editor-title"
        class="flex max-h-[94dvh] w-full flex-col rounded-t-2xl bg-white sm:max-w-xl sm:rounded-2xl"
        (click)="$event.stopPropagation()"
      >
        <header
          class="flex items-center justify-between gap-3 border-b border-stone-200 px-4 py-2.5"
        >
          <h2 id="rule-editor-title" class="text-lg font-bold text-stone-950">
            {{ rule() ? 'Edit rule' : 'New rule' }}
          </h2>
          <button
            type="button"
            class="icon-btn -mr-2"
            aria-label="Close rule editor"
            (click)="close()"
          >
            <app-icon name="close" class="size-5" />
          </button>
        </header>

        <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div>
            <label for="rule-name" class="label-text">Name</label>
            <input
              id="rule-name"
              data-autofocus
              type="text"
              class="field"
              placeholder="e.g. Pin urgent items"
              maxlength="120"
              autocomplete="off"
              [value]="name()"
              (input)="setText(name, $event)"
            />
          </div>

          <label
            class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-stone-200 px-3 text-sm font-medium text-stone-800 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-emerald-700"
          >
            <input
              type="checkbox"
              class="size-5 accent-emerald-700"
              [checked]="enabled()"
              (change)="setChecked(enabled, $event)"
            />
            Rule is enabled
          </label>

          <fieldset class="rounded-xl border border-stone-200 p-3">
            <legend class="px-1 text-sm font-semibold text-stone-800">When</legend>
            <label for="rule-trigger" class="label-text">Trigger</label>
            <select
              id="rule-trigger"
              class="field"
              [value]="triggerType()"
              (change)="onTriggerChange($event)"
            >
              @for (option of triggerOptions; track option.value) {
                <option [value]="option.value">{{ option.label }}</option>
              }
            </select>

            @if (triggerType() === 'label_added') {
              <div class="mt-3">
                <label for="rule-trigger-label" class="label-text">Label</label>
                <input
                  id="rule-trigger-label"
                  type="text"
                  class="field"
                  placeholder="urgent"
                  maxlength="32"
                  autocomplete="off"
                  [value]="triggerLabel()"
                  (input)="setText(triggerLabel, $event)"
                />
                <p class="hint-text">
                  Fires when this label is added by a direct edit or a new item.
                </p>
              </div>
            }

            @if (triggerType() === 'schedule') {
              <div class="mt-3">
                <label for="rule-every" class="label-text">Every (minutes)</label>
                <input
                  id="rule-every"
                  type="number"
                  class="field"
                  min="1"
                  [max]="maxScheduleMinutes"
                  step="1"
                  inputmode="numeric"
                  [value]="everyMinutes()"
                  (input)="setText(everyMinutes, $event)"
                />
                <p class="hint-text">
                  Fires at most once per interval while enabled. 60 = hourly, 1440 = daily.
                </p>
              </div>
            }
          </fieldset>

          @if (triggerType() !== 'schedule') {
            <fieldset class="rounded-xl border border-stone-200 p-3">
              <legend class="px-1 text-sm font-semibold text-stone-800">Only if</legend>
              <p class="mb-3 text-xs text-stone-600">
                All chosen conditions must match. Leave fields unset to match every item.
              </p>
              <div class="grid gap-3 sm:grid-cols-2">
                <div>
                  <label for="cond-status" class="label-text">Status</label>
                  <select
                    id="cond-status"
                    class="field"
                    [value]="condStatus()"
                    (change)="onCondStatusChange($event)"
                  >
                    <option value="">Any</option>
                    <option value="note">Note</option>
                    <option value="todo">To-do</option>
                    <option value="done">Done</option>
                  </select>
                </div>
                <div>
                  <label for="cond-pinned" class="label-text">Pinned</label>
                  <select
                    id="cond-pinned"
                    class="field"
                    [value]="condPinned()"
                    (change)="setText(condPinned, $event)"
                  >
                    <option value="">Any</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                </div>
                <div>
                  <label for="cond-due" class="label-text">Has due date</label>
                  <select
                    id="cond-due"
                    class="field"
                    [value]="condHasDue()"
                    (change)="setText(condHasDue, $event)"
                  >
                    <option value="">Any</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                </div>
                <div>
                  <label for="cond-reminder" class="label-text">Has reminder</label>
                  <select
                    id="cond-reminder"
                    class="field"
                    [value]="condHasReminder()"
                    (change)="setText(condHasReminder, $event)"
                  >
                    <option value="">Any</option>
                    <option value="true">Yes</option>
                    <option value="false">No</option>
                  </select>
                </div>
                <div>
                  <label for="cond-label" class="label-text">Has label</label>
                  <input
                    id="cond-label"
                    type="text"
                    class="field"
                    placeholder="work"
                    maxlength="32"
                    autocomplete="off"
                    [value]="condLabel()"
                    (input)="setText(condLabel, $event)"
                  />
                </div>
                <div>
                  <label for="cond-title" class="label-text">Text contains</label>
                  <input
                    id="cond-title"
                    type="text"
                    class="field"
                    placeholder="invoice"
                    maxlength="100"
                    autocomplete="off"
                    [value]="condTitle()"
                    (input)="setText(condTitle, $event)"
                  />
                  <p class="hint-text">Searches the title and body.</p>
                </div>
              </div>
            </fieldset>
          }

          <fieldset class="rounded-xl border border-stone-200 p-3">
            <legend class="px-1 text-sm font-semibold text-stone-800">Then</legend>
            <label for="rule-action" class="label-text">Action</label>
            <select
              id="rule-action"
              class="field"
              [value]="actionType()"
              (change)="onActionChange($event)"
            >
              @for (option of actionOptions(); track option.value) {
                <option [value]="option.value">{{ option.label }}</option>
              }
            </select>

            @switch (actionType()) {
              @case ('reschedule') {
                <div class="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label for="act-due" class="label-text">Due in (minutes)</label>
                    <input
                      id="act-due"
                      type="number"
                      class="field"
                      min="1"
                      [max]="maxDelayMinutes"
                      step="1"
                      inputmode="numeric"
                      placeholder="Leave unchanged"
                      [value]="dueMinutes()"
                      (input)="setText(dueMinutes, $event)"
                    />
                  </div>
                  <div>
                    <label for="act-remind" class="label-text">Remind in (minutes)</label>
                    <input
                      id="act-remind"
                      type="number"
                      class="field"
                      min="1"
                      [max]="maxDelayMinutes"
                      step="1"
                      inputmode="numeric"
                      placeholder="Leave unchanged"
                      [value]="remindMinutes()"
                      (input)="setText(remindMinutes, $event)"
                    />
                  </div>
                </div>
                <p class="hint-text">
                  At least one delay is required. Delays are relative to when the rule fires; blank
                  fields stay unchanged.
                </p>
              }

              @case ('clone_item') {
                <div class="mt-3">
                  <label for="act-clone-title" class="label-text">New title (optional)</label>
                  <input
                    id="act-clone-title"
                    type="text"
                    class="field"
                    placeholder="Keep the original title"
                    maxlength="200"
                    autocomplete="off"
                    [value]="cloneTitle()"
                    (input)="setText(cloneTitle, $event)"
                  />
                </div>
                <div class="mt-3 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label for="act-clone-due" class="label-text">Due in (minutes)</label>
                    <input
                      id="act-clone-due"
                      type="number"
                      class="field"
                      min="1"
                      [max]="maxDelayMinutes"
                      step="1"
                      inputmode="numeric"
                      placeholder="No due date"
                      [value]="dueMinutes()"
                      (input)="setText(dueMinutes, $event)"
                    />
                  </div>
                  <div>
                    <label for="act-clone-remind" class="label-text">Remind in (minutes)</label>
                    <input
                      id="act-clone-remind"
                      type="number"
                      class="field"
                      min="1"
                      [max]="maxDelayMinutes"
                      step="1"
                      inputmode="numeric"
                      placeholder="No reminder"
                      [value]="remindMinutes()"
                      (input)="setText(remindMinutes, $event)"
                    />
                  </div>
                </div>
                <p class="hint-text">
                  Copies title, body, labels, and checklist (checklist resets to unchecked). The
                  clone starts as an open task when a delay is set, otherwise as a note.
                </p>
              }

              @case ('create_item') {
                <div class="mt-3 space-y-3">
                  <div>
                    <label for="act-create-title" class="label-text">Title</label>
                    <input
                      id="act-create-title"
                      type="text"
                      class="field"
                      placeholder="Weekly review"
                      maxlength="200"
                      autocomplete="off"
                      [value]="createTitle()"
                      (input)="setText(createTitle, $event)"
                    />
                  </div>
                  <div>
                    <label for="act-create-body" class="label-text">Note (optional)</label>
                    <textarea
                      id="act-create-body"
                      rows="2"
                      class="field resize-y"
                      maxlength="20000"
                      [value]="createBody()"
                      (input)="setText(createBody, $event)"
                    ></textarea>
                  </div>
                  <div class="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label for="act-create-labels" class="label-text">Labels (optional)</label>
                      <input
                        id="act-create-labels"
                        type="text"
                        class="field"
                        placeholder="work, review"
                        autocomplete="off"
                        [value]="createLabelsText()"
                        (input)="setText(createLabelsText, $event)"
                      />
                    </div>
                    <div>
                      <label for="act-create-status" class="label-text">Status</label>
                      <select
                        id="act-create-status"
                        class="field"
                        [value]="createStatus()"
                        (change)="onCreateStatusChange($event)"
                      >
                        <option value="">Automatic</option>
                        <option value="note">Note</option>
                        <option value="todo">To-do</option>
                        <option value="done">Done</option>
                      </select>
                    </div>
                    <div>
                      <label for="act-create-due" class="label-text">Due in (minutes)</label>
                      <input
                        id="act-create-due"
                        type="number"
                        class="field"
                        min="1"
                        [max]="maxDelayMinutes"
                        step="1"
                        inputmode="numeric"
                        placeholder="No due date"
                        [value]="dueMinutes()"
                        (input)="setText(dueMinutes, $event)"
                      />
                    </div>
                    <div>
                      <label for="act-create-remind" class="label-text">Remind in (minutes)</label>
                      <input
                        id="act-create-remind"
                        type="number"
                        class="field"
                        min="1"
                        [max]="maxDelayMinutes"
                        step="1"
                        inputmode="numeric"
                        placeholder="No reminder"
                        [value]="remindMinutes()"
                        (input)="setText(remindMinutes, $event)"
                      />
                    </div>
                  </div>
                  <label
                    class="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-stone-200 px-3 text-sm font-medium text-stone-800"
                  >
                    <input
                      type="checkbox"
                      class="size-5 accent-emerald-700"
                      [checked]="createPinned()"
                      (change)="setChecked(createPinned, $event)"
                    />
                    Pin the new item
                  </label>
                  <p class="hint-text">
                    Without a delay or explicit status, created items start as notes. With a delay
                    and Automatic status, they start as to-dos.
                  </p>
                </div>
              }

              @case ('add_label') {
                <div class="mt-3">
                  <label for="act-add-label" class="label-text">Label to add</label>
                  <input
                    id="act-add-label"
                    type="text"
                    class="field"
                    placeholder="follow-up"
                    maxlength="32"
                    autocomplete="off"
                    [value]="labelName()"
                    (input)="setText(labelName, $event)"
                  />
                </div>
              }

              @case ('remove_label') {
                <div class="mt-3">
                  <label for="act-remove-label" class="label-text">Label to remove</label>
                  <input
                    id="act-remove-label"
                    type="text"
                    class="field"
                    placeholder="urgent"
                    maxlength="32"
                    autocomplete="off"
                    [value]="labelName()"
                    (input)="setText(labelName, $event)"
                  />
                </div>
              }

              @case ('pin') {
                <p class="hint-text">Pins the item that triggered the rule.</p>
              }

              @case ('notify') {
                <div class="mt-3">
                  <label for="act-notify" class="label-text">Message (optional)</label>
                  <textarea
                    id="act-notify"
                    rows="2"
                    class="field resize-y"
                    maxlength="500"
                    placeholder="Due: {{ '{{title}}' }}"
                    [value]="notifyMessage()"
                    (input)="setText(notifyMessage, $event)"
                  ></textarea>
                  <p class="hint-text">
                    Creates an in-app notification. Use {{ '{{title}}' }} to insert the item's title
                    (or the rule name for schedule triggers).
                  </p>
                </div>
              }
            }
          </fieldset>

          @if (error()) {
            <p role="alert" class="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
              {{ error() }}
            </p>
          }
        </div>

        <footer
          class="flex items-center justify-end gap-2 border-t border-stone-200 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          <button type="button" class="btn btn-secondary" (click)="close()">Cancel</button>
          <button type="button" class="btn btn-primary min-w-24" (click)="save()">
            {{ rule() ? 'Save rule' : 'Add rule' }}
          </button>
        </footer>
      </section>
    </div>
  `,
})
export class RuleEditorComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly store = inject(KernoStore);
  private readonly dialogPanel = viewChild<ElementRef<HTMLElement>>('dialogPanel');

  readonly rule = input<Rule | null>(null);
  readonly closed = output<void>();

  protected readonly maxDelayMinutes = MAX_DELAY_MINUTES;
  protected readonly maxScheduleMinutes = MAX_SCHEDULE_MINUTES;

  protected readonly triggerOptions: Array<Option<RuleTriggerType>> = [
    { value: 'item_completed', label: 'An item is completed' },
    { value: 'item_due', label: 'An item becomes due' },
    { value: 'label_added', label: 'A label is added' },
    { value: 'schedule', label: 'On a schedule' },
  ];

  private readonly allActionOptions: Array<Option<RuleActionType>> = [
    { value: 'reschedule', label: 'Reschedule the item' },
    { value: 'clone_item', label: 'Clone the item' },
    { value: 'create_item', label: 'Create a new item' },
    { value: 'add_label', label: 'Add a label' },
    { value: 'remove_label', label: 'Remove a label' },
    { value: 'pin', label: 'Pin the item' },
    { value: 'notify', label: 'Send a notification' },
  ];

  protected readonly name = signal('');
  protected readonly enabled = signal(true);
  protected readonly triggerType = signal<RuleTriggerType>('item_completed');
  protected readonly triggerLabel = signal('');
  protected readonly everyMinutes = signal('15');

  protected readonly condStatus = signal<StatusSelect>('');
  protected readonly condPinned = signal<TriggerSelect>('');
  protected readonly condHasDue = signal<TriggerSelect>('');
  protected readonly condHasReminder = signal<TriggerSelect>('');
  protected readonly condLabel = signal('');
  protected readonly condTitle = signal('');

  protected readonly actionType = signal<RuleActionType>('pin');
  protected readonly dueMinutes = signal('');
  protected readonly remindMinutes = signal('');
  protected readonly cloneTitle = signal('');
  protected readonly createTitle = signal('');
  protected readonly createBody = signal('');
  protected readonly createLabelsText = signal('');
  protected readonly createPinned = signal(false);
  protected readonly createStatus = signal<StatusSelect>('');
  protected readonly labelName = signal('');
  protected readonly notifyMessage = signal('');
  protected readonly error = signal<string | null>(null);

  protected readonly actionOptions = computed<Array<Option<RuleActionType>>>(() => {
    if (this.triggerType() !== 'schedule') return this.allActionOptions;
    return this.allActionOptions.filter((option) => !actionRequiresSource(option.value));
  });

  private previousBodyOverflow: string | null = null;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    const rule = this.rule();
    if (!rule) return;
    this.name.set(rule.name);
    this.enabled.set(rule.enabled);

    const trigger = rule.config.trigger;
    this.triggerType.set(trigger.type);
    if (trigger.type === 'label_added') this.triggerLabel.set(trigger.label);
    if (trigger.type === 'schedule') this.everyMinutes.set(String(trigger.every_minutes));

    const condition = rule.config.condition ?? {};
    if (condition.status) this.condStatus.set(condition.status);
    if (condition.pinned != null) this.condPinned.set(condition.pinned ? 'true' : 'false');
    if (condition.has_due != null) this.condHasDue.set(condition.has_due ? 'true' : 'false');
    if (condition.has_reminder != null) {
      this.condHasReminder.set(condition.has_reminder ? 'true' : 'false');
    }
    if (condition.label) this.condLabel.set(condition.label);
    if (condition.title_contains) this.condTitle.set(condition.title_contains);

    const action = rule.config.action;
    this.actionType.set(action.type);
    switch (action.type) {
      case 'reschedule':
        if (action.due_in_minutes != null) this.dueMinutes.set(String(action.due_in_minutes));
        if (action.remind_in_minutes != null) {
          this.remindMinutes.set(String(action.remind_in_minutes));
        }
        break;
      case 'clone_item':
        if (action.title) this.cloneTitle.set(action.title);
        if (action.due_in_minutes != null) this.dueMinutes.set(String(action.due_in_minutes));
        if (action.remind_in_minutes != null) {
          this.remindMinutes.set(String(action.remind_in_minutes));
        }
        break;
      case 'create_item':
        this.createTitle.set(action.title);
        if (action.body) this.createBody.set(action.body);
        if (action.labels?.length) this.createLabelsText.set(action.labels.join(', '));
        this.createPinned.set(Boolean(action.pinned));
        if (action.status) this.createStatus.set(action.status);
        if (action.due_in_minutes != null) this.dueMinutes.set(String(action.due_in_minutes));
        if (action.remind_in_minutes != null) {
          this.remindMinutes.set(String(action.remind_in_minutes));
        }
        break;
      case 'add_label':
      case 'remove_label':
        this.labelName.set(action.label);
        break;
      case 'notify':
        if (action.message) this.notifyMessage.set(action.message);
        break;
      case 'pin':
        break;
    }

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
    this.closed.emit();
  }

  protected setText(target: WritableSignal<string>, event: Event): void {
    target.set((event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value);
    if (this.error()) this.error.set(null);
  }

  protected setChecked(target: WritableSignal<boolean>, event: Event): void {
    target.set((event.target as HTMLInputElement).checked);
  }

  protected onTriggerChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as RuleTriggerType;
    this.triggerType.set(value);
    if (value === 'schedule' && actionRequiresSource(this.actionType())) {
      this.actionType.set('create_item');
    }
    this.error.set(null);
  }

  protected onActionChange(event: Event): void {
    this.actionType.set((event.target as HTMLSelectElement).value as RuleActionType);
    this.error.set(null);
  }

  protected onCondStatusChange(event: Event): void {
    this.condStatus.set((event.target as HTMLSelectElement).value as StatusSelect);
  }

  protected onCreateStatusChange(event: Event): void {
    this.createStatus.set((event.target as HTMLSelectElement).value as StatusSelect);
  }

  protected save(): void {
    try {
      const write = this.buildWrite();
      const existing = this.rule();
      const saved = existing
        ? this.store.updateRule(existing.id, write)
        : this.store.createRule(write);
      if (!saved) {
        throw new Error('Kerno could not save this rule. Check the fields and try again.');
      }
      this.closed.emit();
    } catch (error) {
      this.error.set(
        error instanceof Error ? error.message : 'Check the rule fields and try again.',
      );
    }
  }

  private buildWrite(): RuleWrite {
    const name = cleanSingleLine(this.name());
    if (!name) throw new Error('Give the rule a name.');
    if (name.length > 120) throw new Error('Rule names can be at most 120 characters.');

    const trigger = this.buildTrigger();
    const condition = trigger.type === 'schedule' ? {} : this.buildCondition();
    const action = this.buildAction(trigger.type);

    return {
      name,
      enabled: this.enabled(),
      config: { trigger, condition, action } satisfies RuleConfig,
    };
  }

  private buildTrigger(): RuleTrigger {
    switch (this.triggerType()) {
      case 'item_completed':
        return { type: 'item_completed' };
      case 'item_due':
        return { type: 'item_due' };
      case 'label_added': {
        const label = cleanLabel(this.triggerLabel());
        if (!label) throw new Error('Enter the label that should trigger this rule.');
        return { type: 'label_added', label };
      }
      case 'schedule': {
        const minutes = this.parseScheduleMinutes(this.everyMinutes());
        return { type: 'schedule', every_minutes: minutes };
      }
    }
  }

  private buildCondition(): RuleCondition {
    const condition: RuleCondition = {};
    const status = this.condStatus();
    if (status !== '') condition.status = status;
    const pinned = this.condPinned();
    if (pinned !== '') condition.pinned = pinned === 'true';
    const hasDue = this.condHasDue();
    if (hasDue !== '') condition.has_due = hasDue === 'true';
    const hasReminder = this.condHasReminder();
    if (hasReminder !== '') condition.has_reminder = hasReminder === 'true';
    const label = cleanLabel(this.condLabel());
    if (label) condition.label = label;
    const text = cleanSingleLine(this.condTitle());
    if (text) condition.title_contains = text;
    return condition;
  }

  private buildAction(trigger: RuleTriggerType): RuleAction {
    switch (this.actionType()) {
      case 'reschedule': {
        const due = this.parseOptionalDelay(this.dueMinutes(), 'Due delay');
        const remind = this.parseOptionalDelay(this.remindMinutes(), 'Reminder delay');
        if (due === null && remind === null) {
          throw new Error('Reschedule needs a due delay, a reminder delay, or both.');
        }
        return { type: 'reschedule', due_in_minutes: due, remind_in_minutes: remind };
      }
      case 'clone_item': {
        const title = cleanSingleLine(this.cloneTitle());
        if (title.length > 200) throw new Error('The cloned title can be at most 200 characters.');
        return {
          type: 'clone_item',
          title: title || null,
          due_in_minutes: this.parseOptionalDelay(this.dueMinutes(), 'Due delay'),
          remind_in_minutes: this.parseOptionalDelay(this.remindMinutes(), 'Reminder delay'),
        };
      }
      case 'create_item': {
        const title = cleanSingleLine(this.createTitle());
        if (!title) throw new Error('Enter a title for the item this rule creates.');
        if (title.length > 200)
          throw new Error('The new item title can be at most 200 characters.');
        const body = this.createBody().trim();
        if (body.length > 20_000)
          throw new Error('The note text can be at most 20,000 characters.');
        const labels = parseLabels(this.createLabelsText());
        if (labels.length > MAX_LABELS) {
          throw new Error(`An item can have at most ${MAX_LABELS} labels.`);
        }
        const status = this.createStatus();
        return {
          type: 'create_item',
          title,
          body: body || null,
          labels: labels.length > 0 ? labels : null,
          pinned: this.createPinned(),
          status: status === '' ? null : status,
          due_in_minutes: this.parseOptionalDelay(this.dueMinutes(), 'Due delay'),
          remind_in_minutes: this.parseOptionalDelay(this.remindMinutes(), 'Reminder delay'),
        };
      }
      case 'add_label':
      case 'remove_label': {
        if (trigger === 'schedule') {
          throw new Error('Schedule rules only support create item and notify actions.');
        }
        const label = cleanLabel(this.labelName());
        if (!label) throw new Error('Enter a label for this action.');
        return { type: this.actionType() as 'add_label' | 'remove_label', label };
      }
      case 'pin':
        if (trigger === 'schedule') {
          throw new Error('Schedule rules only support create item and notify actions.');
        }
        return { type: 'pin' };
      case 'notify': {
        const message = this.notifyMessage().trim();
        if (message.length > 500) {
          throw new Error('Notification messages can be at most 500 characters.');
        }
        return { type: 'notify', message: message || null };
      }
    }
  }

  private parseScheduleMinutes(raw: string): number {
    const value = this.parseWholeNumber(raw, 'Schedule interval');
    if (value < 1 || value > MAX_SCHEDULE_MINUTES) {
      throw new Error(`Schedule interval must be between 1 and ${MAX_SCHEDULE_MINUTES} minutes.`);
    }
    return value;
  }

  private parseOptionalDelay(raw: string, label: string): number | null {
    if (!raw.trim()) return null;
    const value = this.parseWholeNumber(raw, label);
    if (value < 1 || value > MAX_DELAY_MINUTES) {
      throw new Error(`${label} must be between 1 and ${MAX_DELAY_MINUTES} minutes.`);
    }
    return value;
  }

  private parseWholeNumber(raw: string, label: string): number {
    const value = Number(raw.trim());
    if (!raw.trim() || !Number.isInteger(value)) {
      throw new Error(`${label} must be a whole number of minutes.`);
    }
    return value;
  }
}
