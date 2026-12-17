import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import type { Item } from '../../core/api.models';
import { I18nService } from '../../core/i18n.service';
import { cleanLabel } from '../../core/item-utils';
import { KernoteStore } from '../../core/kernote-store';
import { SearchService } from '../../core/search.service';
import { IconComponent } from '../../ui/icon';
import { ItemCardComponent } from './item-card';
import { QuickCaptureComponent } from './quick-capture';

interface LabelCount {
  key: string;
  name: string;
  count: number;
}

/**
 * Main Keep-style stream: quick capture, label/archive filter chips, a masonry
 * grid of active notes (pinned first), and a collapsed completed section.
 * Search comes from the global top-bar search field. Label/archive filters live
 * in URL query params (`?label=Work`, `?archived=1`).
 */
@Component({
  selector: 'app-notes-page',
  imports: [IconComponent, ItemCardComponent, QuickCaptureComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notes-page.html',
})
export class NotesPageComponent {
  protected readonly i18n = inject(I18nService);
  private readonly store = inject(KernoteStore);
  private readonly search = inject(SearchService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly label = input<string | undefined>(undefined);
  readonly archived = input<string | undefined>(undefined);

  protected readonly completedOpen = signal(false);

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
    const query = this.search.query().trim().toLowerCase();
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
    () => Boolean(this.selectedLabel()) || this.search.query().trim().length > 0,
  );
  protected readonly hasActiveFilter = computed(() => this.hasQueryFilter() || this.archivedMode());

  protected readonly emptyTitle = computed(() => {
    if (this.archivedMode() && !this.hasQueryFilter()) {
      return this.i18n.t('notes.emptyArchiveTitle');
    }
    if (this.hasQueryFilter()) return this.i18n.t('notes.emptyFilterTitle');
    return this.i18n.t('notes.emptyTitle');
  });

  protected readonly emptyBody = computed(() => {
    if (this.archivedMode() && !this.hasQueryFilter()) {
      return this.i18n.t('notes.emptyArchiveBody');
    }
    if (this.hasQueryFilter()) return this.i18n.t('notes.emptyFilterBody');
    return this.i18n.t('notes.emptyBody');
  });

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
    this.search.clear();
    this.navigate(null, null);
  }

  private navigate(label: string | null, archived: string | null): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { label, archived },
    });
  }
}
