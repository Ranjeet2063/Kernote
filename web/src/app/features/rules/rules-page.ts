import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import type { Rule } from '../../core/api.models';
import { I18nService } from '../../core/i18n.service';
import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';
import { RuleEditorComponent } from './rule-editor';

interface RuleView {
  rule: Rule;
  summary: ReturnType<I18nService['ruleConfigSummary']>;
}

/** Manage backend-evaluated automation rules. All changes use the offline outbox. */
@Component({
  selector: 'app-rules-page',
  imports: [IconComponent, RuleEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="w-full max-w-3xl space-y-5" aria-labelledby="rules-title">
      <header class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 id="rules-title" class="page-title">{{ i18n.t('rules.title') }}</h1>
          <p class="page-subtitle">{{ i18n.t('rules.subtitle') }}</p>
        </div>
        <button type="button" class="btn btn-primary w-full shrink-0 sm:w-auto" (click)="openNew()">
          <app-icon name="plus" class="size-4" />
          {{ i18n.t('rules.new') }}
        </button>
      </header>

      <div
        class="flex items-start gap-3 rounded-2xl bg-surface-low px-4 py-3.5 text-sm leading-relaxed text-on-surface-variant"
      >
        <span
          class="flex size-9 shrink-0 items-center justify-center rounded-full bg-tertiary-container text-on-tertiary-container"
        >
          <app-icon name="bolt" class="size-4" />
        </span>
        <p class="pt-1">{{ i18n.t('rules.banner') }}</p>
      </div>

      @if (ruleViews().length === 0) {
        <div class="flex flex-col items-center rounded-3xl bg-surface-low px-6 py-14 text-center">
          <app-icon name="bolt" class="size-10 text-on-surface-variant/70" />
          <p class="mt-4 text-lg font-medium text-on-surface">{{ i18n.t('rules.emptyTitle') }}</p>
          <p class="mt-1.5 max-w-md text-sm leading-relaxed text-on-surface-variant">
            {{ i18n.t('rules.emptyBody') }}
          </p>
          <button type="button" class="btn btn-primary mt-5" (click)="openNew()">
            <app-icon name="plus" class="size-4" />
            {{ i18n.t('rules.createFirst') }}
          </button>
        </div>
      } @else {
        <div class="space-y-4">
          @for (view of ruleViews(); track view.rule.id) {
            <article
              class="card rounded-3xl p-5"
              [attr.aria-label]="i18n.t('rules.ruleAria', { name: view.rule.name })"
            >
              <div class="flex items-start justify-between gap-3">
                <div class="min-w-0">
                  <h2 class="text-base font-medium break-words text-on-surface">
                    {{ view.rule.name }}
                  </h2>
                  <p class="mt-0.5 text-xs text-on-surface-variant">
                    {{ view.rule.enabled ? i18n.t('rules.active') : i18n.t('rules.paused') }}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  class="relative inline-flex h-8 w-[52px] shrink-0 cursor-pointer items-center rounded-full border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  [class.border-primary]="view.rule.enabled"
                  [class.bg-primary]="view.rule.enabled"
                  [class.border-outline]="!view.rule.enabled"
                  [class.bg-surface-highest]="!view.rule.enabled"
                  [attr.aria-checked]="view.rule.enabled"
                  [attr.aria-label]="
                    view.rule.enabled
                      ? i18n.t('rules.disableAria', { name: view.rule.name })
                      : i18n.t('rules.enableAria', { name: view.rule.name })
                  "
                  (click)="store.toggleRuleEnabled(view.rule.id)"
                >
                  <span
                    class="inline-block size-6 rounded-full transition-transform"
                    [class.translate-x-[22px]]="view.rule.enabled"
                    [class.translate-x-0.5]="!view.rule.enabled"
                    [class.bg-on-primary]="view.rule.enabled"
                    [class.bg-outline]="!view.rule.enabled"
                  ></span>
                </button>
              </div>

              <dl class="mt-4 space-y-2.5 rounded-2xl bg-surface-low px-4 py-3.5 text-sm">
                <div class="flex gap-3">
                  <dt class="w-12 shrink-0 pt-0.5 text-xs font-medium text-on-surface-variant">
                    {{ i18n.t('rules.when') }}
                  </dt>
                  <dd class="min-w-0 break-words text-on-surface">{{ view.summary.when }}</dd>
                </div>
                @if (view.summary.if) {
                  <div class="flex gap-3">
                    <dt class="w-12 shrink-0 pt-0.5 text-xs font-medium text-on-surface-variant">
                      {{ i18n.t('rules.if') }}
                    </dt>
                    <dd class="min-w-0 break-words text-on-surface">{{ view.summary.if }}</dd>
                  </div>
                }
                <div class="flex gap-3">
                  <dt class="w-12 shrink-0 pt-0.5 text-xs font-medium text-on-surface-variant">
                    {{ i18n.t('rules.then') }}
                  </dt>
                  <dd class="min-w-0 break-words text-on-surface">{{ view.summary.then }}</dd>
                </div>
              </dl>

              <div class="mt-2 flex flex-wrap items-center justify-end gap-1">
                <button
                  type="button"
                  class="btn btn-ghost px-3.5 text-primary"
                  [attr.aria-label]="i18n.t('rules.editAria', { name: view.rule.name })"
                  (click)="openEdit(view.rule)"
                >
                  <app-icon name="edit" class="size-4" />
                  {{ i18n.t('common.edit') }}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost px-3.5 text-error"
                  [attr.aria-label]="i18n.t('rules.deleteAria', { name: view.rule.name })"
                  (click)="confirmingDeleteId.set(view.rule.id)"
                >
                  <app-icon name="trash" class="size-4" />
                  {{ i18n.t('common.delete') }}
                </button>
              </div>

              @if (confirmingDeleteId() === view.rule.id) {
                <div
                  class="mt-2 rounded-2xl bg-error-container p-4"
                  role="group"
                  [attr.aria-label]="i18n.t('rules.confirmDeleteAria', { name: view.rule.name })"
                >
                  <p class="text-sm font-medium text-on-error-container">
                    {{ i18n.t('rules.deleteConfirm', { name: view.rule.name }) }}
                  </p>
                  <div class="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <button
                      type="button"
                      class="btn btn-secondary"
                      (click)="confirmingDeleteId.set(null)"
                    >
                      {{ i18n.t('common.cancel') }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-danger"
                      (click)="confirmDelete(view.rule.id)"
                    >
                      {{ i18n.t('rules.deleteButton') }}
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
  protected readonly i18n = inject(I18nService);

  protected readonly editorOpen = signal(false);
  protected readonly editingRule = signal<Rule | null>(null);
  protected readonly confirmingDeleteId = signal<string | null>(null);

  protected readonly ruleViews = computed<RuleView[]>(() =>
    this.store.rules().map((rule) => ({ rule, summary: this.i18n.ruleConfigSummary(rule.config) })),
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
