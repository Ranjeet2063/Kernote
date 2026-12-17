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
  templateUrl: './item-card.html',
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
