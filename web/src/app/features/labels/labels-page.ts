import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import type { LabelColor } from '../../core/api.models';
import { I18nService } from '../../core/i18n.service';
import { KernoteStore } from '../../core/kernote-store';
import { IconComponent } from '../../ui/icon';

interface LabelEntry {
  key: string;
  name: string;
  count: number;
}

/** Directory of labels derived from active (non-archived) notes. */
@Component({
  selector: 'app-labels-page',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './labels-page.html',
})
export class LabelsPageComponent {
  protected readonly i18n = inject(I18nService);
  private readonly store = inject(KernoteStore);

  protected labelColor(key: string): LabelColor | null {
    return this.store.labelColors()[key] ?? null;
  }

  protected readonly labels = computed<LabelEntry[]>(() => {
    const counts = new Map<string, LabelEntry>();
    for (const item of this.store.items()) {
      if (item.archived) continue;
      for (const label of item.labels ?? []) {
        const key = label.toLowerCase();
        const existing = counts.get(key);
        if (existing) existing.count += 1;
        else counts.set(key, { key, name: label, count: 1 });
      }
    }
    return [...counts.values()].sort(
      (a, b) => b.count - a.count || a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );
  });
}
