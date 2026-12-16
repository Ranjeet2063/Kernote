import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';

interface LabelEntry {
  key: string;
  name: string;
  count: number;
}

/** Directory of labels derived from active (non-archived) items. */
@Component({
  selector: 'app-labels-page',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto max-w-3xl space-y-5" aria-labelledby="labels-title">
      <header>
        <h1 id="labels-title" class="page-title">Labels</h1>
        <p class="mt-0.5 text-sm text-stone-600">Browse your notes and tasks by label.</p>
      </header>

      @if (labels().length === 0) {
        <div class="card flex flex-col items-center px-4 py-10 text-center">
          <app-icon name="tag" class="size-8 text-stone-400" />
          <p class="mt-3 text-base font-semibold text-stone-900">No labels yet</p>
          <p class="mt-1 max-w-sm text-sm text-stone-600">
            Add a label from quick capture or an item's editor. Labels make it easy to filter your
            stream and can trigger automation rules.
          </p>
        </div>
      } @else {
        <ul class="space-y-2" aria-label="Labels">
          @for (entry of labels(); track entry.key) {
            <li>
              <a
                [routerLink]="['/notes']"
                [queryParams]="{ label: entry.name }"
                class="card flex min-h-14 items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:border-emerald-600 hover:bg-emerald-50/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
              >
                <span class="flex min-w-0 items-center gap-2 text-stone-950">
                  <span class="text-stone-500" aria-hidden="true">#</span>
                  <span class="font-semibold break-words">{{ entry.name }}</span>
                </span>
                <span class="flex shrink-0 items-center gap-2 text-sm text-stone-600">
                  <span
                    class="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-700"
                  >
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
  private readonly store = inject(KernoStore);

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
