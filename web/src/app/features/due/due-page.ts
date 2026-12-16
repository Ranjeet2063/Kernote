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
import { itemScheduleAnchor, startOfLocalDay } from '../../core/item-utils';
import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';
import { ItemCardComponent } from '../notes/item-card';

interface DueGroup {
  key: 'overdue' | 'today' | 'upcoming';
  title: string;
  items: Item[];
}

/** Open items with a due date or reminder, grouped as Overdue / Today / Upcoming. */
@Component({
  selector: 'app-due-page',
  imports: [IconComponent, ItemCardComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-auto max-w-3xl space-y-5" aria-labelledby="due-title">
      <header>
        <h1 id="due-title" class="page-title">Due &amp; reminders</h1>
        <p class="mt-0.5 text-sm text-stone-600">Everything with a date, earliest first.</p>
      </header>

      @if (totalCount() === 0) {
        <div class="card flex flex-col items-center px-4 py-10 text-center">
          <app-icon name="calendar" class="size-8 text-stone-400" />
          <p class="mt-3 text-base font-semibold text-stone-900">No dated items</p>
          <p class="mt-1 max-w-sm text-sm text-stone-600">
            Add a due date or reminder from any item's editor. When a reminder is reached, Kerno
            creates a notification for you.
          </p>
          <a routerLink="/notes" class="btn btn-secondary mt-4">Go to notes</a>
        </div>
      } @else {
        @for (group of groups(); track group.key) {
          @if (group.items.length > 0) {
            <section [attr.aria-labelledby]="'due-group-' + group.key">
              <div class="mb-2 flex items-center gap-2">
                <h2
                  [id]="'due-group-' + group.key"
                  class="text-sm font-bold tracking-wide uppercase"
                  [class.text-red-800]="group.key === 'overdue'"
                  [class.text-stone-800]="group.key !== 'overdue'"
                >
                  {{ group.title }}
                </h2>
                <span
                  class="badge"
                  [class.badge-overdue]="group.key === 'overdue'"
                  [class.badge-neutral]="group.key !== 'overdue'"
                >
                  {{ group.items.length }}
                </span>
              </div>
              <div class="space-y-2.5">
                @for (item of group.items; track item.id) {
                  <app-item-card [item]="item" />
                }
              </div>
            </section>
          }
        }
      }
    </section>
  `,
})
export class DuePageComponent implements OnDestroy {
  private readonly store = inject(KernoStore);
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
      { key: 'overdue', title: 'Overdue', items: overdue },
      { key: 'today', title: 'Today', items: today },
      { key: 'upcoming', title: 'Upcoming', items: upcoming },
    ];
  });

  protected readonly totalCount = computed(() =>
    this.groups().reduce((total, group) => total + group.items.length, 0),
  );

  ngOnDestroy(): void {
    clearInterval(this.clock);
  }
}
