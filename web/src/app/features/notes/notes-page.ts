import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import type { Item } from '../../core/api.models';
import { cleanLabel } from '../../core/item-utils';
import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';
import { ItemCardComponent } from './item-card';
import { QuickCaptureComponent } from './quick-capture';

interface LabelCount {
  key: string;
  name: string;
  count: number;
}

/**
 * Main stream: quick capture, search, label/archive filter chips, active items
 * (pinned first), and a collapsed completed section. Filter state lives in URL
 * query params (`?label=Work`, `?archived=1`) so the Labels page and browser
 * back/forward navigation work naturally.
 */
@Component({
  selector: 'app-notes-page',
  imports: [IconComponent, ItemCardComponent, QuickCaptureComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto max-w-3xl space-y-4" aria-labelledby="notes-title">
      <header>
        <h1 id="notes-title" class="page-title">Notes</h1>
        <p class="mt-0.5 text-sm text-stone-600">Capture first, organize later.</p>
      </header>

      <app-quick-capture />

      <div class="space-y-2.5">
        <div class="relative">
          <app-icon
            name="search"
            class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-500"
          />
          <label for="notes-search" class="sr-only">Search items</label>
          <input
            id="notes-search"
            type="search"
            class="field pr-11 pl-9"
            placeholder="Search notes, labels…"
            autocomplete="off"
            [value]="search()"
            (input)="onSearchInput($event)"
          />
          @if (search()) {
            <button
              type="button"
              class="icon-btn absolute top-1/2 right-0.5 -translate-y-1/2"
              aria-label="Clear search"
              (click)="clearSearch()"
            >
              <app-icon name="close" class="size-4" />
            </button>
          }
        </div>

        <div
          class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
          role="group"
          aria-label="Filter notes by label or archive"
        >
          <button
            type="button"
            class="chip"
            [class.chip-active]="!selectedLabel() && !archivedMode()"
            [class.chip-idle]="!!selectedLabel() || archivedMode()"
            [attr.aria-pressed]="!selectedLabel() && !archivedMode()"
            (click)="showAll()"
          >
            All
            <span class="text-xs font-semibold opacity-75">{{ activeCount() }}</span>
          </button>
          @for (entry of labelCounts(); track entry.key) {
            <button
              type="button"
              class="chip"
              [class.chip-active]="selectedLabel()?.toLowerCase() === entry.key"
              [class.chip-idle]="selectedLabel()?.toLowerCase() !== entry.key"
              [attr.aria-pressed]="selectedLabel()?.toLowerCase() === entry.key"
              (click)="selectLabel(entry.name)"
            >
              #{{ entry.name }}
              <span class="text-xs font-semibold opacity-75">{{ entry.count }}</span>
            </button>
          }
          @if (archivedCount() > 0 || archivedMode()) {
            <button
              type="button"
              class="chip"
              [class.chip-active]="archivedMode()"
              [class.chip-idle]="!archivedMode()"
              [attr.aria-pressed]="archivedMode()"
              (click)="toggleArchived()"
            >
              <app-icon name="archive" class="size-3.5" />
              Archived
              <span class="text-xs font-semibold opacity-75">{{ archivedCount() }}</span>
            </button>
          }
        </div>
      </div>

      @if (openItems().length > 0) {
        <div class="space-y-2.5" aria-label="Active items">
          @for (item of openItems(); track item.id) {
            <app-item-card [item]="item" />
          }
        </div>
      }

      @if (completedItems().length > 0) {
        <details class="card group overflow-hidden">
          <summary
            class="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-semibold text-stone-700 hover:bg-stone-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700 sm:px-4"
          >
            <span class="flex items-center gap-2">
              <app-icon name="check" class="size-4 text-stone-500" />
              Completed
              <span class="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-700">
                {{ completedItems().length }}
              </span>
            </span>
            <app-icon
              name="chevron-down"
              class="size-4 transition-transform group-open:rotate-180"
            />
          </summary>
          <div class="space-y-2.5 border-t border-stone-100 p-2.5 sm:p-3">
            @for (item of completedItems(); track item.id) {
              <app-item-card [item]="item" />
            }
          </div>
        </details>
      }

      @if (openItems().length === 0 && completedItems().length === 0) {
        <div class="card flex flex-col items-center px-4 py-10 text-center">
          <app-icon name="inbox" class="size-8 text-stone-400" />
          <p class="mt-3 text-base font-semibold text-stone-900">{{ emptyTitle() }}</p>
          <p class="mt-1 max-w-sm text-sm text-stone-600">{{ emptyBody() }}</p>
          @if (hasActiveFilter()) {
            <button type="button" class="btn btn-secondary mt-4" (click)="clearFilters()">
              Clear filters
            </button>
          }
        </div>
      }
    </section>
  `,
})
export class NotesPageComponent {
  private readonly store = inject(KernoStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly label = input<string | undefined>(undefined);
  readonly archived = input<string | undefined>(undefined);

  protected readonly search = signal('');

  protected readonly selectedLabel = computed(() => {
    const raw = (this.label() ?? '').trim();
    if (!raw) return null;
    const cleaned = cleanLabel(raw);
    return cleaned || null;
  });

  protected readonly archivedMode = computed(() => {
    const value = (this.archived() ?? '').toLowerCase();
    return value === '1' || value === 'true';
  });

  protected readonly labelCounts = computed<LabelCount[]>(() => {
    const counts = new Map<string, LabelCount>();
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

  private readonly nonArchivedItems = computed(() =>
    this.store.items().filter((item) => !item.archived),
  );
  protected readonly activeCount = computed(
    () => this.nonArchivedItems().filter((item) => item.status !== 'done').length,
  );
  protected readonly archivedCount = computed(
    () => this.store.items().filter((item) => item.archived).length,
  );

  private readonly filteredItems = computed<Item[]>(() => {
    const archived = this.archivedMode();
    const wantedLabel = this.selectedLabel()?.toLowerCase() ?? null;
    const query = this.search().trim().toLowerCase();
    return this.store.items().filter((item) => {
      if (Boolean(item.archived) !== archived) return false;
      if (
        wantedLabel &&
        !(item.labels ?? []).some((label) => label.toLowerCase() === wantedLabel)
      ) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        item.title ?? '',
        item.body ?? '',
        ...(item.labels ?? []),
        ...(item.checklist ?? []).map((entry) => entry.text),
      ]
        .join('\n')
        .toLowerCase();
      return haystack.includes(query);
    });
  });

  protected readonly openItems = computed<Item[]>(() => {
    const archived = this.archivedMode();
    return this.filteredItems()
      .filter((item) => archived || item.status !== 'done')
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id);
      });
  });

  protected readonly completedItems = computed<Item[]>(() => {
    if (this.archivedMode()) return [];
    return this.filteredItems()
      .filter((item) => item.status === 'done')
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id));
  });

  protected readonly hasQueryFilter = computed(
    () => Boolean(this.selectedLabel()) || this.search().trim().length > 0,
  );
  protected readonly hasActiveFilter = computed(() => this.hasQueryFilter() || this.archivedMode());

  protected readonly emptyTitle = computed(() => {
    if (this.archivedMode() && !this.hasQueryFilter()) return 'Archive is empty';
    if (this.hasQueryFilter()) return 'No matching items';
    return 'Nothing here yet';
  });

  protected readonly emptyBody = computed(() => {
    if (this.archivedMode() && !this.hasQueryFilter()) {
      return 'Items you archive are kept here and stay in sync across your devices.';
    }
    if (this.hasQueryFilter()) {
      return 'Try a different search, label, or archive view.';
    }
    return 'Capture a thought, task, or reminder above. It saves instantly on this device.';
  });

  protected onSearchInput(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  protected clearSearch(): void {
    this.search.set('');
  }

  protected showAll(): void {
    if (!this.hasActiveFilter()) return;
    this.navigate(null, null);
  }

  protected selectLabel(label: string): void {
    if (!this.archivedMode() && this.selectedLabel()?.toLowerCase() === label.toLowerCase()) {
      this.navigate(null, null);
      return;
    }
    this.navigate(label, null);
  }

  protected toggleArchived(): void {
    this.navigate(null, this.archivedMode() ? null : '1');
  }

  protected clearFilters(): void {
    this.search.set('');
    this.navigate(null, null);
  }

  private navigate(label: string | null, archived: string | null): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { label, archived },
    });
  }
}
