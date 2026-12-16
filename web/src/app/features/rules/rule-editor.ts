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
import { I18nService, type MessageKey } from '../../core/i18n.service';
import {
  MAX_LABELS,
  actionRequiresSource,
  cleanLabel,
  cleanSingleLine,
  parseLabels,
} from '../../core/item-utils';
import { KernoteStore } from '../../core/kernote-store';
import { IconComponent } from '../../ui/icon';
import { SelectFieldComponent, type SelectOption } from '../../ui/select-field';
import { OVERLAY_EXIT_MS, exitDelay } from '../../ui/motion';

const MAX_DELAY_MINUTES = 5 * 365 * 24 * 60;
const MAX_SCHEDULE_MINUTES = 30 * 24 * 60;

type TriggerSelect = '' | 'true' | 'false';
type StatusSelect = '' | ItemStatus;

interface Option<T extends string> {
  value: T;
  labelKey: MessageKey;
}

/** Create/edit dialog for declarative `trigger -> condition -> action` rules. */
@Component({
  selector: 'app-rule-editor',
  imports: [IconComponent, SelectFieldComponent],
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
        aria-labelledby="rule-editor-title"
        class="flex max-h-[92dvh] w-full flex-col rounded-t-[28px] bg-surface-lowest elevation-3 sm:max-w-2xl sm:rounded-[28px]"
        [class.dialog-enter]="!closing()"
        [class.dialog-exit]="closing()"
        (click)="$event.stopPropagation()"
      >
        <header class="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
          <h2 id="rule-editor-title" class="text-xl font-medium text-on-surface">
            {{ rule() ? i18n.t('ruleEditor.titleEdit') : i18n.t('ruleEditor.titleNew') }}
          </h2>
          <button
            type="button"
            class="icon-btn -mr-2"
            [attr.aria-label]="i18n.t('ruleEditor.close')"
            (click)="close()"
          >
            <app-icon name="close" class="size-5" />
          </button>
        </header>

        <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-3">
          <div>
            <label for="rule-name" class="label-text">{{ i18n.t('ruleEditor.nameLabel') }}</label>
            <input
              id="rule-name"
              data-autofocus
              type="text"
              class="field"
              [placeholder]="i18n.t('ruleEditor.namePlaceholder')"
              maxlength="120"
              autocomplete="off"
              [value]="name()"
              (input)="setText(name, $event)"
            />
          </div>

          <label
            class="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-surface-low px-4 text-sm font-medium text-on-surface transition-colors hover:bg-surface-container has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary"
          >
            <input
              type="checkbox"
              class="size-5"
              [checked]="enabled()"
              (change)="setChecked(enabled, $event)"
            />
            {{ i18n.t('ruleEditor.enabledLabel') }}
          </label>

          <fieldset class="rounded-2xl bg-surface-low p-4">
            <legend class="px-1 text-sm font-medium text-on-surface">
              {{ i18n.t('ruleEditor.triggerLegend') }}
            </legend>
            <label for="rule-trigger" class="label-text">
              {{ i18n.t('ruleEditor.triggerLabel') }}
            </label>
            <app-select-field
              [controlId]="'rule-trigger'"
              [options]="triggerSelectOptions()"
              [value]="triggerType()"
              [ariaLabel]="i18n.t('ruleEditor.triggerLabel')"
              (valueChange)="onTriggerChange($event)"
            />

            @if (triggerType() === 'label_added') {
              <div class="collapse-enter">
                <div>
                  <div class="mt-3.5">
                    <label for="rule-trigger-label" class="label-text">
                      {{ i18n.t('ruleEditor.triggerLabelLabel') }}
                    </label>
                    <input
                      id="rule-trigger-label"
                      type="text"
                      class="field"
                      [placeholder]="i18n.t('ruleEditor.triggerLabelPlaceholder')"
                      maxlength="32"
                      autocomplete="off"
                      [value]="triggerLabel()"
                      (input)="setText(triggerLabel, $event)"
                    />
                    <p class="hint-text">{{ i18n.t('ruleEditor.triggerLabelHint') }}</p>
                  </div>
                </div>
              </div>
            }

            @if (triggerType() === 'schedule') {
              <div class="collapse-enter">
                <div>
                  <div class="mt-3.5">
                    <label for="rule-every" class="label-text">
                      {{ i18n.t('ruleEditor.everyLabel') }}
                    </label>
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
                    <p class="hint-text">{{ i18n.t('ruleEditor.everyHint') }}</p>
                  </div>
                </div>
              </div>
            }
          </fieldset>

          @if (triggerType() !== 'schedule') {
            <div class="collapse-enter">
              <div>
                <fieldset class="rounded-2xl bg-surface-low p-4">
                  <legend class="px-1 text-sm font-medium text-on-surface">
                    {{ i18n.t('ruleEditor.conditionLegend') }}
                  </legend>
                  <p class="mb-3.5 text-xs leading-relaxed text-on-surface-variant">
                    {{ i18n.t('ruleEditor.conditionIntro') }}
                  </p>
                  <div class="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label for="cond-status" class="label-text">
                        {{ i18n.t('ruleEditor.condStatusLabel') }}
                      </label>
                      <app-select-field
                        [controlId]="'cond-status'"
                        [options]="statusSelectOptions()"
                        [value]="condStatus()"
                        [ariaLabel]="i18n.t('ruleEditor.condStatusLabel')"
                        (valueChange)="setCondStatus($event)"
                      />
                    </div>
                    <div>
                      <label for="cond-pinned" class="label-text">
                        {{ i18n.t('ruleEditor.condPinnedLabel') }}
                      </label>
                      <app-select-field
                        [controlId]="'cond-pinned'"
                        [options]="yesNoSelectOptions()"
                        [value]="condPinned()"
                        [ariaLabel]="i18n.t('ruleEditor.condPinnedLabel')"
                        (valueChange)="setTriggerSelect(condPinned, $event)"
                      />
                    </div>
                    <div>
                      <label for="cond-due" class="label-text">
                        {{ i18n.t('ruleEditor.condDueLabel') }}
                      </label>
                      <app-select-field
                        [controlId]="'cond-due'"
                        [options]="yesNoSelectOptions()"
                        [value]="condHasDue()"
                        [ariaLabel]="i18n.t('ruleEditor.condDueLabel')"
                        (valueChange)="setTriggerSelect(condHasDue, $event)"
                      />
                    </div>
                    <div>
                      <label for="cond-reminder" class="label-text">
                        {{ i18n.t('ruleEditor.condReminderLabel') }}
                      </label>
                      <app-select-field
                        [controlId]="'cond-reminder'"
                        [options]="yesNoSelectOptions()"
                        [value]="condHasReminder()"
                        [ariaLabel]="i18n.t('ruleEditor.condReminderLabel')"
                        (valueChange)="setTriggerSelect(condHasReminder, $event)"
                      />
                    </div>
                    <div>
                      <label for="cond-label" class="label-text">
                        {{ i18n.t('ruleEditor.condLabelLabel') }}
                      </label>
                      <input
                        id="cond-label"
                        type="text"
                        class="field"
                        [placeholder]="i18n.t('ruleEditor.condLabelPlaceholder')"
                        maxlength="32"
                        autocomplete="off"
                        [value]="condLabel()"
                        (input)="setText(condLabel, $event)"
                      />
                    </div>
                    <div>
                      <label for="cond-title" class="label-text">
                        {{ i18n.t('ruleEditor.condTitleLabel') }}
                      </label>
                      <input
                        id="cond-title"
                        type="text"
                        class="field"
                        [placeholder]="i18n.t('ruleEditor.condTitlePlaceholder')"
                        maxlength="100"
                        autocomplete="off"
                        [value]="condTitle()"
                        (input)="setText(condTitle, $event)"
                      />
                      <p class="hint-text">{{ i18n.t('ruleEditor.condTitleHint') }}</p>
                    </div>
                  </div>
                </fieldset>
              </div>
            </div>
          }

          <fieldset class="rounded-2xl bg-surface-low p-4">
            <legend class="px-1 text-sm font-medium text-on-surface">
              {{ i18n.t('ruleEditor.actionLegend') }}
            </legend>
            <label for="rule-action" class="label-text">
              {{ i18n.t('ruleEditor.actionLabel') }}
            </label>
            <app-select-field
              [controlId]="'rule-action'"
              [options]="actionSelectOptions()"
              [value]="actionType()"
              [ariaLabel]="i18n.t('ruleEditor.actionLabel')"
              (valueChange)="onActionChange($event)"
            />

            @switch (actionType()) {
              @case ('reschedule') {
                <div class="mt-3.5 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label for="act-due" class="label-text">
                      {{ i18n.t('ruleEditor.dueInLabel') }}
                    </label>
                    <input
                      id="act-due"
                      type="number"
                      class="field"
                      min="1"
                      [max]="maxDelayMinutes"
                      step="1"
                      inputmode="numeric"
                      [placeholder]="i18n.t('ruleEditor.unchangedPlaceholder')"
                      [value]="dueMinutes()"
                      (input)="setText(dueMinutes, $event)"
                    />
                  </div>
                  <div>
                    <label for="act-remind" class="label-text">
                      {{ i18n.t('ruleEditor.remindInLabel') }}
                    </label>
                    <input
                      id="act-remind"
                      type="number"
                      class="field"
                      min="1"
                      [max]="maxDelayMinutes"
                      step="1"
                      inputmode="numeric"
                      [placeholder]="i18n.t('ruleEditor.unchangedPlaceholder')"
                      [value]="remindMinutes()"
                      (input)="setText(remindMinutes, $event)"
                    />
                  </div>
                </div>
                <p class="hint-text">{{ i18n.t('ruleEditor.rescheduleHint') }}</p>
              }

              @case ('clone_item') {
                <div class="mt-3.5">
                  <label for="act-clone-title" class="label-text">
                    {{ i18n.t('ruleEditor.newTitleLabel') }}
                  </label>
                  <input
                    id="act-clone-title"
                    type="text"
                    class="field"
                    [placeholder]="i18n.t('ruleEditor.keepTitlePlaceholder')"
                    maxlength="200"
                    autocomplete="off"
                    [value]="cloneTitle()"
                    (input)="setText(cloneTitle, $event)"
                  />
                </div>
                <div class="mt-3.5 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label for="act-clone-due" class="label-text">
                      {{ i18n.t('ruleEditor.dueInLabel') }}
                    </label>
                    <input
                      id="act-clone-due"
                      type="number"
                      class="field"
                      min="1"
                      [max]="maxDelayMinutes"
                      step="1"
                      inputmode="numeric"
                      [placeholder]="i18n.t('ruleEditor.noDuePlaceholder')"
                      [value]="dueMinutes()"
                      (input)="setText(dueMinutes, $event)"
                    />
                  </div>
                  <div>
                    <label for="act-clone-remind" class="label-text">
                      {{ i18n.t('ruleEditor.remindInLabel') }}
                    </label>
                    <input
                      id="act-clone-remind"
                      type="number"
                      class="field"
                      min="1"
                      [max]="maxDelayMinutes"
                      step="1"
                      inputmode="numeric"
                      [placeholder]="i18n.t('ruleEditor.noReminderPlaceholder')"
                      [value]="remindMinutes()"
                      (input)="setText(remindMinutes, $event)"
                    />
                  </div>
                </div>
                <p class="hint-text">{{ i18n.t('ruleEditor.cloneHint') }}</p>
              }

              @case ('create_item') {
                <div class="mt-3.5 space-y-3.5">
                  <div>
                    <label for="act-create-title" class="label-text">
                      {{ i18n.t('ruleEditor.createTitleLabel') }}
                    </label>
                    <input
                      id="act-create-title"
                      type="text"
                      class="field"
                      [placeholder]="i18n.t('ruleEditor.createTitlePlaceholder')"
                      maxlength="200"
                      autocomplete="off"
                      [value]="createTitle()"
                      (input)="setText(createTitle, $event)"
                    />
                  </div>
                  <div>
                    <label for="act-create-body" class="label-text">
                      {{ i18n.t('ruleEditor.createBodyLabel') }}
                    </label>
                    <textarea
                      id="act-create-body"
                      rows="2"
                      class="field resize-y"
                      maxlength="20000"
                      [value]="createBody()"
                      (input)="setText(createBody, $event)"
                    ></textarea>
                  </div>
                  <div class="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label for="act-create-labels" class="label-text">
                        {{ i18n.t('ruleEditor.createLabelsLabel') }}
                      </label>
                      <input
                        id="act-create-labels"
                        type="text"
                        class="field"
                        [placeholder]="i18n.t('ruleEditor.createLabelsPlaceholder')"
                        autocomplete="off"
                        [value]="createLabelsText()"
                        (input)="setText(createLabelsText, $event)"
                      />
                    </div>
                    <div>
                      <label for="act-create-status" class="label-text">
                        {{ i18n.t('ruleEditor.createStatusLabel') }}
                      </label>
                      <app-select-field
                        [controlId]="'act-create-status'"
                        [options]="createStatusSelectOptions()"
                        [value]="createStatus()"
                        [ariaLabel]="i18n.t('ruleEditor.createStatusLabel')"
                        (valueChange)="setCreateStatus($event)"
                      />
                    </div>
                    <div>
                      <label for="act-create-due" class="label-text">
                        {{ i18n.t('ruleEditor.dueInLabel') }}
                      </label>
                      <input
                        id="act-create-due"
                        type="number"
                        class="field"
                        min="1"
                        [max]="maxDelayMinutes"
                        step="1"
                        inputmode="numeric"
                        [placeholder]="i18n.t('ruleEditor.noDuePlaceholder')"
                        [value]="dueMinutes()"
                        (input)="setText(dueMinutes, $event)"
                      />
                    </div>
                    <div>
                      <label for="act-create-remind" class="label-text">
                        {{ i18n.t('ruleEditor.remindInLabel') }}
                      </label>
                      <input
                        id="act-create-remind"
                        type="number"
                        class="field"
                        min="1"
                        [max]="maxDelayMinutes"
                        step="1"
                        inputmode="numeric"
                        [placeholder]="i18n.t('ruleEditor.noReminderPlaceholder')"
                        [value]="remindMinutes()"
                        (input)="setText(remindMinutes, $event)"
                      />
                    </div>
                  </div>
                  <label
                    class="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl bg-surface-container px-4 text-sm font-medium text-on-surface"
                  >
                    <input
                      type="checkbox"
                      class="size-5"
                      [checked]="createPinned()"
                      (change)="setChecked(createPinned, $event)"
                    />
                    {{ i18n.t('ruleEditor.createPinnedLabel') }}
                  </label>
                  <p class="hint-text">{{ i18n.t('ruleEditor.createHint') }}</p>
                </div>
              }

              @case ('add_label') {
                <div class="mt-3.5">
                  <label for="act-add-label" class="label-text">
                    {{ i18n.t('ruleEditor.addLabelLabel') }}
                  </label>
                  <input
                    id="act-add-label"
                    type="text"
                    class="field"
                    [placeholder]="i18n.t('ruleEditor.addLabelPlaceholder')"
                    maxlength="32"
                    autocomplete="off"
                    [value]="labelName()"
                    (input)="setText(labelName, $event)"
                  />
                </div>
              }

              @case ('remove_label') {
                <div class="mt-3.5">
                  <label for="act-remove-label" class="label-text">
                    {{ i18n.t('ruleEditor.removeLabelLabel') }}
                  </label>
                  <input
                    id="act-remove-label"
                    type="text"
                    class="field"
                    [placeholder]="i18n.t('ruleEditor.removeLabelPlaceholder')"
                    maxlength="32"
                    autocomplete="off"
                    [value]="labelName()"
                    (input)="setText(labelName, $event)"
                  />
                </div>
              }

              @case ('pin') {
                <p class="hint-text">{{ i18n.t('ruleEditor.pinHint') }}</p>
              }

              @case ('notify') {
                <div class="mt-3.5">
                  <label for="act-notify" class="label-text">
                    {{ i18n.t('ruleEditor.notifyMessageLabel') }}
                  </label>
                  <textarea
                    id="act-notify"
                    rows="2"
                    class="field resize-y"
                    maxlength="500"
                    [placeholder]="i18n.t('ruleEditor.notifyMessagePlaceholder')"
                    [value]="notifyMessage()"
                    (input)="setText(notifyMessage, $event)"
                  ></textarea>
                  <p class="hint-text">{{ i18n.t('ruleEditor.notifyHint') }}</p>
                </div>
              }
            }
          </fieldset>

          @if (error()) {
            <div class="collapse-enter">
              <div>
                <p
                  role="alert"
                  class="rounded-2xl bg-error-container px-3.5 py-2.5 text-sm font-medium text-on-error-container"
                >
                  {{ error() }}
                </p>
              </div>
            </div>
          }
        </div>

        <footer
          class="flex items-center justify-end gap-2 border-t border-outline-variant/50 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <button type="button" class="btn btn-ghost" (click)="close()">
            {{ i18n.t('common.cancel') }}
          </button>
          <button type="button" class="btn btn-primary min-w-24" (click)="save()">
            {{ rule() ? i18n.t('ruleEditor.submitEdit') : i18n.t('ruleEditor.submitNew') }}
          </button>
        </footer>
      </section>
    </div>
  `,
})
export class RuleEditorComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly store = inject(KernoteStore);
  protected readonly i18n = inject(I18nService);
  private readonly dialogPanel = viewChild<ElementRef<HTMLElement>>('dialogPanel');

  readonly rule = input<Rule | null>(null);
  readonly closed = output<void>();

  protected readonly maxDelayMinutes = MAX_DELAY_MINUTES;
  protected readonly maxScheduleMinutes = MAX_SCHEDULE_MINUTES;

  protected readonly triggerOptions: Array<Option<RuleTriggerType>> = [
    { value: 'item_completed', labelKey: 'ruleEditor.trigger.completed' },
    { value: 'item_due', labelKey: 'ruleEditor.trigger.due' },
    { value: 'label_added', labelKey: 'ruleEditor.trigger.labelAdded' },
    { value: 'schedule', labelKey: 'ruleEditor.trigger.schedule' },
  ];

  private readonly allActionOptions: Array<Option<RuleActionType>> = [
    { value: 'reschedule', labelKey: 'ruleEditor.action.reschedule' },
    { value: 'clone_item', labelKey: 'ruleEditor.action.clone' },
    { value: 'create_item', labelKey: 'ruleEditor.action.create' },
    { value: 'add_label', labelKey: 'ruleEditor.action.addLabel' },
    { value: 'remove_label', labelKey: 'ruleEditor.action.removeLabel' },
    { value: 'pin', labelKey: 'ruleEditor.action.pin' },
    { value: 'notify', labelKey: 'ruleEditor.action.notify' },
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
  protected readonly closing = signal(false);

  protected readonly actionOptions = computed<Array<Option<RuleActionType>>>(() => {
    if (this.triggerType() !== 'schedule') return this.allActionOptions;
    return this.allActionOptions.filter((option) => !actionRequiresSource(option.value));
  });

  protected readonly triggerSelectOptions = computed<SelectOption[]>(() =>
    this.triggerOptions.map((option) => ({
      value: option.value,
      label: this.i18n.t(option.labelKey),
    })),
  );
  protected readonly statusSelectOptions = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('ruleEditor.any') },
    { value: 'note', label: this.i18n.t('status.note') },
    { value: 'todo', label: this.i18n.t('status.todo') },
    { value: 'done', label: this.i18n.t('status.done') },
  ]);
  protected readonly yesNoSelectOptions = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('ruleEditor.any') },
    { value: 'true', label: this.i18n.t('ruleEditor.yes') },
    { value: 'false', label: this.i18n.t('ruleEditor.no') },
  ]);
  protected readonly actionSelectOptions = computed<SelectOption[]>(() =>
    this.actionOptions().map((option) => ({
      value: option.value,
      label: this.i18n.t(option.labelKey),
    })),
  );
  protected readonly createStatusSelectOptions = computed<SelectOption[]>(() => [
    { value: '', label: this.i18n.t('ruleEditor.statusAuto') },
    { value: 'note', label: this.i18n.t('status.note') },
    { value: 'todo', label: this.i18n.t('status.todo') },
    { value: 'done', label: this.i18n.t('status.done') },
  ]);

  private previousBodyOverflow: string | null = null;
  private focusTimer: ReturnType<typeof setTimeout> | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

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
    const action = () => this.closed.emit();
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

  protected setText(target: WritableSignal<string>, event: Event): void {
    target.set((event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value);
    if (this.error()) this.error.set(null);
  }

  protected setChecked(target: WritableSignal<boolean>, event: Event): void {
    target.set((event.target as HTMLInputElement).checked);
  }

  protected setCondStatus(value: string): void {
    this.condStatus.set(value as StatusSelect);
  }

  protected setTriggerSelect(target: WritableSignal<TriggerSelect>, value: string): void {
    target.set(value as TriggerSelect);
  }

  protected setCreateStatus(value: string): void {
    this.createStatus.set(value as StatusSelect);
  }

  protected onTriggerChange(value: string): void {
    const trigger = value as RuleTriggerType;
    this.triggerType.set(trigger);
    if (trigger === 'schedule' && actionRequiresSource(this.actionType())) {
      this.actionType.set('create_item');
    }
    this.error.set(null);
  }

  protected onActionChange(value: string): void {
    this.actionType.set(value as RuleActionType);
    this.error.set(null);
  }

  protected save(): void {
    try {
      const write = this.buildWrite();
      const existing = this.rule();
      const saved = existing
        ? this.store.updateRule(existing.id, write)
        : this.store.createRule(write);
      if (!saved) {
        throw new Error(this.i18n.t('ruleEditor.errorSave'));
      }
      this.close();
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : this.i18n.t('ruleEditor.errorSave'));
    }
  }

  private buildWrite(): RuleWrite {
    const name = cleanSingleLine(this.name());
    if (!name) throw new Error(this.i18n.t('ruleEditor.errorNameRequired'));
    if (name.length > 120) throw new Error(this.i18n.t('ruleEditor.errorNameMax'));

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
        if (!label) throw new Error(this.i18n.t('ruleEditor.errorTriggerLabel'));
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
        const due = this.parseOptionalDelay(this.dueMinutes(), 'ruleEditor.fieldDueDelay');
        const remind = this.parseOptionalDelay(
          this.remindMinutes(),
          'ruleEditor.fieldReminderDelay',
        );
        if (due === null && remind === null) {
          throw new Error(this.i18n.t('ruleEditor.errorRescheduleDelay'));
        }
        return { type: 'reschedule', due_in_minutes: due, remind_in_minutes: remind };
      }
      case 'clone_item': {
        const title = cleanSingleLine(this.cloneTitle());
        if (title.length > 200) {
          throw new Error(this.i18n.t('ruleEditor.errorCloneTitleMax'));
        }
        return {
          type: 'clone_item',
          title: title || null,
          due_in_minutes: this.parseOptionalDelay(this.dueMinutes(), 'ruleEditor.fieldDueDelay'),
          remind_in_minutes: this.parseOptionalDelay(
            this.remindMinutes(),
            'ruleEditor.fieldReminderDelay',
          ),
        };
      }
      case 'create_item': {
        const title = cleanSingleLine(this.createTitle());
        if (!title) throw new Error(this.i18n.t('ruleEditor.errorCreateTitle'));
        if (title.length > 200) {
          throw new Error(this.i18n.t('ruleEditor.errorCreateTitleMax'));
        }
        const body = this.createBody().trim();
        if (body.length > 20_000) {
          throw new Error(this.i18n.t('ruleEditor.errorCreateBodyMax'));
        }
        const labels = parseLabels(this.createLabelsText());
        if (labels.length > MAX_LABELS) {
          throw new Error(this.i18n.t('ruleEditor.errorCreateLabelsMax', { max: MAX_LABELS }));
        }
        const status = this.createStatus();
        return {
          type: 'create_item',
          title,
          body: body || null,
          labels: labels.length > 0 ? labels : null,
          pinned: this.createPinned(),
          status: status === '' ? null : status,
          due_in_minutes: this.parseOptionalDelay(this.dueMinutes(), 'ruleEditor.fieldDueDelay'),
          remind_in_minutes: this.parseOptionalDelay(
            this.remindMinutes(),
            'ruleEditor.fieldReminderDelay',
          ),
        };
      }
      case 'add_label':
      case 'remove_label': {
        if (trigger === 'schedule') {
          throw new Error(this.i18n.t('ruleEditor.errorScheduleAction'));
        }
        const label = cleanLabel(this.labelName());
        if (!label) throw new Error(this.i18n.t('ruleEditor.errorActionLabel'));
        return { type: this.actionType() as 'add_label' | 'remove_label', label };
      }
      case 'pin':
        if (trigger === 'schedule') {
          throw new Error(this.i18n.t('ruleEditor.errorScheduleAction'));
        }
        return { type: 'pin' };
      case 'notify': {
        const message = this.notifyMessage().trim();
        if (message.length > 500) {
          throw new Error(this.i18n.t('ruleEditor.errorNotifyMax'));
        }
        return { type: 'notify', message: message || null };
      }
    }
  }

  private parseScheduleMinutes(raw: string): number {
    const field = this.i18n.t('ruleEditor.fieldSchedule');
    const value = this.parseWholeNumber(raw, field);
    if (value < 1 || value > MAX_SCHEDULE_MINUTES) {
      throw new Error(this.i18n.t('ruleEditor.errorScheduleRange', { max: MAX_SCHEDULE_MINUTES }));
    }
    return value;
  }

  private parseOptionalDelay(raw: string, fieldKey: MessageKey): number | null {
    if (!raw.trim()) return null;
    const field = this.i18n.t(fieldKey);
    const value = this.parseWholeNumber(raw, field);
    if (value < 1 || value > MAX_DELAY_MINUTES) {
      throw new Error(this.i18n.t('ruleEditor.errorDelayRange', { field, max: MAX_DELAY_MINUTES }));
    }
    return value;
  }

  private parseWholeNumber(raw: string, field: string): number {
    const value = Number(raw.trim());
    if (!raw.trim() || !Number.isInteger(value)) {
      throw new Error(this.i18n.t('ruleEditor.errorWholeNumber', { field }));
    }
    return value;
  }
}
