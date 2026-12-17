import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import type { Rule } from '../../core/api.models';
import { I18nService } from '../../core/i18n.service';
import { KernoteStore } from '../../core/kernote-store';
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
  templateUrl: './rules-page.html',
})
export class RulesPageComponent {
  protected readonly store = inject(KernoteStore);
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
