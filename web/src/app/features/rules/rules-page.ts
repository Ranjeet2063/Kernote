import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import type { Rule } from '../../core/api.models';
import { ruleConfigSummary } from '../../core/item-utils';
import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';
import { RuleEditorComponent } from './rule-editor';

interface RuleView {
  rule: Rule;
  summary: ReturnType<typeof ruleConfigSummary>;
}

/** Manage backend-evaluated automation rules. All changes use the offline outbox. */
@Component({
  selector: 'app-rules-page',
  imports: [IconComponent, RuleEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto max-w-3xl space-y-5" aria-labelledby="rules-title">
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id="rules-title" class="page-title">Automation rules</h1>
          <p class="mt-0.5 text-sm text-stone-600">
            Simple “when this, if that, then do this” rules evaluated by your Kerno server.
          </p>
        </div>
        <button type="button" class="btn btn-primary" (click)="openNew()">
          <app-icon name="plus" class="size-4" />
          New rule
        </button>
      </header>

      <div
        class="flex items-start gap-2.5 rounded-xl border border-stone-200 bg-stone-100 px-3 py-2.5 text-sm text-stone-700"
      >
        <app-icon name="bolt" class="mt-0.5 size-4 text-amber-700" />
        <p>
          Rules run in the background on the server, even when this tab is closed. Results sync back
          to this device automatically.
        </p>
      </div>

      @if (ruleViews().length === 0) {
        <div class="card flex flex-col items-center px-4 py-10 text-center">
          <app-icon name="bolt" class="size-8 text-stone-400" />
          <p class="mt-3 text-base font-semibold text-stone-900">No automation rules yet</p>
          <p class="mt-1 max-w-md text-sm text-stone-600">
            Automate recurring routines, pin items when a label is added, reschedule overdue work,
            or get a notification when a task is completed.
          </p>
          <button type="button" class="btn btn-primary mt-4" (click)="openNew()">
            <app-icon name="plus" class="size-4" />
            Create your first rule
          </button>
        </div>
      } @else {
        <div class="space-y-3">
          @for (view of ruleViews(); track view.rule.id) {
            <article class="card p-4" [attr.aria-label]="'Rule: ' + view.rule.name">
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <h2 class="text-base font-semibold break-words text-stone-950">
                    {{ view.rule.name }}
                  </h2>
                  <p class="mt-0.5 text-xs text-stone-600">
                    {{ view.rule.enabled ? 'Active' : 'Paused' }}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  class="relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                  [class.border-emerald-800]="view.rule.enabled"
                  [class.bg-emerald-700]="view.rule.enabled"
                  [class.border-stone-400]="!view.rule.enabled"
                  [class.bg-stone-300]="!view.rule.enabled"
                  [attr.aria-checked]="view.rule.enabled"
                  [attr.aria-label]="
                    (view.rule.enabled ? 'Disable' : 'Enable') + ' rule ' + view.rule.name
                  "
                  (click)="store.toggleRuleEnabled(view.rule.id)"
                >
                  <span
                    class="inline-block size-5 rounded-full bg-white transition-transform"
                    [class.translate-x-6]="view.rule.enabled"
                    [class.translate-x-1]="!view.rule.enabled"
                  ></span>
                </button>
              </div>

              <dl class="mt-3 space-y-2 rounded-lg bg-stone-50 px-3 py-2.5 text-sm">
                <div class="flex gap-2">
                  <dt
                    class="w-11 shrink-0 pt-0.5 text-xs font-semibold tracking-wide text-stone-600 uppercase"
                  >
                    When
                  </dt>
                  <dd class="min-w-0 break-words text-stone-900">{{ view.summary.when }}</dd>
                </div>
                @if (view.summary.if) {
                  <div class="flex gap-2">
                    <dt
                      class="w-11 shrink-0 pt-0.5 text-xs font-semibold tracking-wide text-stone-600 uppercase"
                    >
                      If
                    </dt>
                    <dd class="min-w-0 break-words text-stone-900">{{ view.summary.if }}</dd>
                  </div>
                }
                <div class="flex gap-2">
                  <dt
                    class="w-11 shrink-0 pt-0.5 text-xs font-semibold tracking-wide text-stone-600 uppercase"
                  >
                    Then
                  </dt>
                  <dd class="min-w-0 break-words text-stone-900">{{ view.summary.then }}</dd>
                </div>
              </dl>

              <div class="mt-2 flex flex-wrap items-center justify-end gap-1">
                <button
                  type="button"
                  class="btn btn-ghost px-3"
                  [attr.aria-label]="'Edit rule ' + view.rule.name"
                  (click)="openEdit(view.rule)"
                >
                  <app-icon name="edit" class="size-4" />
                  Edit
                </button>
                <button
                  type="button"
                  class="btn btn-ghost px-3 text-red-700"
                  [attr.aria-label]="'Delete rule ' + view.rule.name"
                  (click)="confirmingDeleteId.set(view.rule.id)"
                >
                  <app-icon name="trash" class="size-4" />
                  Delete
                </button>
              </div>

              @if (confirmingDeleteId() === view.rule.id) {
                <div
                  class="mt-2 rounded-lg border border-red-200 bg-red-50 p-3"
                  role="group"
                  [attr.aria-label]="'Confirm deleting rule ' + view.rule.name"
                >
                  <p class="text-sm font-medium text-red-900">
                    Delete “{{ view.rule.name }}”? Existing notifications and run history stay on
                    the server.
                  </p>
                  <div class="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      class="btn btn-secondary"
                      (click)="confirmingDeleteId.set(null)"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      class="btn btn-danger"
                      (click)="confirmDelete(view.rule.id)"
                    >
                      Delete rule
                    </button>
                  </div>
                </div>
              }
            </article>
          }
        </div>
      }

      @if (editorOpen()) {
        <app-rule-editor [rule]="editingRule()" (closed)="closeEditor()" />
      }
    </section>
  `,
})
export class RulesPageComponent {
  protected readonly store = inject(KernoStore);

  protected readonly editorOpen = signal(false);
  protected readonly editingRule = signal<Rule | null>(null);
  protected readonly confirmingDeleteId = signal<string | null>(null);

  protected readonly ruleViews = computed<RuleView[]>(() =>
    this.store.rules().map((rule) => ({ rule, summary: ruleConfigSummary(rule.config) })),
  );

  protected openNew(): void {
    this.editingRule.set(null);
    this.editorOpen.set(true);
  }

  protected openEdit(rule: Rule): void {
    this.editingRule.set(rule);
    this.confirmingDeleteId.set(null);
    this.editorOpen.set(true);
  }

  protected closeEditor(): void {
    this.editorOpen.set(false);
    this.editingRule.set(null);
  }

  protected confirmDelete(id: string): void {
    this.store.deleteRule(id);
    this.confirmingDeleteId.set(null);
  }
}
