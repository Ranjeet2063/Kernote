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
  template: `
    <section class="page-enter mx-auto w-full max-w-3xl space-y-6" aria-labelledby="labels-title">
      <header>
        <h1 id="labels-title" class="page-title">{{ i18n.t('labels.title') }}</h1>
        <p class="page-subtitle">{{ i18n.t('labels.subtitle') }}</p>
      </header>

      @if (labels().length === 0) {
        <div class="flex flex-col items-center rounded-3xl bg-surface-low px-6 py-14 text-center">
          <app-icon name="tag" class="size-10 text-on-surface-variant/70" />
          <p class="mt-4 text-lg font-medium text-on-surface">{{ i18n.t('labels.emptyTitle') }}</p>
          <p class="mt-1.5 max-w-md text-sm leading-relaxed text-on-surface-variant">
            {{ i18n.t('labels.emptyBody') }}
          </p>
        </div>
      } @else {
        <ul class="grid gap-2.5 sm:grid-cols-2" [attr.aria-label]="i18n.t('labels.listLabel')">
          @for (entry of labels(); track entry.key) {
            <li>
              <a
                [routerLink]="['/notes']"
                [queryParams]="{ label: entry.name }"
                class="card flex min-h-16 items-center justify-between gap-3 rounded-2xl px-4 py-3 transition-colors hover:bg-surface-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span class="flex min-w-0 items-center gap-3 text-on-surface">
                  <span
                    class="label-chip max-w-full text-sm font-medium break-words"
                    [attr.data-label-color]="labelColor(entry.key)"
                  >
                    #{{ entry.name }}
                  </span>
                </span>
                <span class="flex shrink-0 items-center gap-1.5 text-sm text-on-surface-variant">
                  <span class="rounded-full bg-surface-container px-2.5 py-1 text-xs font-semibold">
                    {{ entry.count }}
                  </span>
                  <app-icon name="chevron-down" class="size-4 -rotate-90" />
                </span>
              </a>
            </li>
          }
        </ul>
      }
    </section>
  `,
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
