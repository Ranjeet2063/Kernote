import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import type { Item } from '../../core/api.models';
import { I18nService, type MessageKey } from '../../core/i18n.service';
import { itemScheduleAnchor, startOfLocalDay } from '../../core/item-utils';
import { KernoteStore } from '../../core/kernote-store';
import { IconComponent } from '../../ui/icon';
import { ItemCardComponent } from '../notes/item-card';

interface DueGroup {
  key: 'overdue' | 'today' | 'upcoming';
  labelKey: MessageKey;
  items: Item[];
}

/** Open notes with a due date or reminder, grouped as Overdue / Today / Upcoming. */
@Component({
  selector: 'app-due-page',
  imports: [IconComponent, ItemCardComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './due-page.html',
})
export class DuePageComponent implements OnDestroy {
  private readonly store = inject(KernoteStore);
  protected readonly i18n = inject(I18nService);
  private readonly now = signal(new Date());
  private readonly clock = setInterval(() => this.now.set(new Date()), 30_000);

  protected readonly groups = computed<DueGroup[]>(() => {
    const now = this.now();
    const todayStart = startOfLocalDay(now).getTime();
    const tomorrowStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();

    const dated = this.store
      .items()
      .filter(
        (item) =>
          !item.archived && item.status !== 'done' && Boolean(item.due_at || item.remind_at),
      )
      .sort((a, b) => {
        const aTime = new Date(itemScheduleAnchor(a) ?? 0).getTime();
        const bTime = new Date(itemScheduleAnchor(b) ?? 0).getTime();
        return aTime - bTime || a.id.localeCompare(b.id);
      });

    const overdue: Item[] = [];
    const today: Item[] = [];
    const upcoming: Item[] = [];
    for (const item of dated) {
      const next = new Date(itemScheduleAnchor(item) ?? 0).getTime();
      if (next < now.getTime()) overdue.push(item);
      else if (next >= todayStart && next < tomorrowStart) today.push(item);
      else upcoming.push(item);
    }
    return [
      { key: 'overdue', labelKey: 'due.group.overdue', items: overdue },
      { key: 'today', labelKey: 'due.group.today', items: today },
      { key: 'upcoming', labelKey: 'due.group.upcoming', items: upcoming },
    ];
  });

  protected readonly totalCount = computed(() =>
    this.groups().reduce((total, group) => total + group.items.length, 0),
  );

  ngOnDestroy(): void {
    clearInterval(this.clock);
  }
}
