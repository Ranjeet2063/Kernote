import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
  output,
} from '@angular/core';

import { formatCompactDateTime } from '../../core/item-utils';
import { KernoStore } from '../../core/kerno-store';
import { IconComponent } from '../../ui/icon';

/** Right-side notification drawer (full-width on mobile). */
@Component({
  selector: 'app-notifications-panel',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="fixed inset-0 z-50 bg-stone-950/45" (click)="close()">
      <aside
        class="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notifications-title"
        (click)="$event.stopPropagation()"
      >
        <header
          class="flex items-center justify-between gap-2 border-b border-stone-200 px-4 py-2.5"
        >
          <h2 id="notifications-title" class="text-lg font-bold text-stone-950">Notifications</h2>
          <div class="flex items-center gap-1">
            @if (store.unreadNotifications() > 0) {
              <button
                type="button"
                class="btn btn-ghost px-3 text-sm"
                (click)="store.markAllNotificationsRead()"
              >
                Mark all read
              </button>
            }
            <button
              type="button"
              class="icon-btn -mr-2"
              aria-label="Close notifications"
              (click)="close()"
            >
              <app-icon name="close" class="size-5" />
            </button>
          </div>
        </header>

        <div class="min-h-0 flex-1 overflow-y-auto">
          @if (store.notifications().length === 0) {
            <div class="flex flex-col items-center px-6 py-12 text-center">
              <app-icon name="bell" class="size-8 text-stone-400" />
              <p class="mt-3 text-base font-semibold text-stone-900">No notifications</p>
              <p class="mt-1 max-w-xs text-sm text-stone-600">
                Reminders and automation notifications will show up here. Unread items stay marked
                until you mark them read.
              </p>
            </div>
          } @else {
            <ul class="divide-y divide-stone-100" aria-label="Notifications list">
              @for (notification of store.notifications(); track notification.id) {
                <li
                  class="flex items-start gap-2 px-4 py-3"
                  [class.bg-emerald-50]="!notification.read_at"
                >
                  <span
                    class="mt-2 size-2.5 shrink-0 rounded-full"
                    [class.bg-emerald-700]="!notification.read_at"
                    [class.bg-transparent]="notification.read_at"
                    aria-hidden="true"
                  ></span>
                  <div class="min-w-0 flex-1">
                    <p class="text-sm font-semibold break-words text-stone-950">
                      {{ notification.title }}
                    </p>
                    @if (notification.body) {
                      <p
                        class="mt-0.5 line-clamp-4 text-sm break-words whitespace-pre-line text-stone-700"
                      >
                        {{ notification.body }}
                      </p>
                    }
                    <p class="mt-1 text-xs text-stone-600">
                      {{ formatTime(notification.created_at) }}
                      @if (!notification.read_at) {
                        <span class="font-semibold text-emerald-800"> · Unread</span>
                      }
                    </p>
                  </div>
                  <button
                    type="button"
                    class="btn btn-ghost min-h-10 shrink-0 px-2 text-xs"
                    [attr.aria-label]="
                      (notification.read_at ? 'Mark unread: ' : 'Mark read: ') + notification.title
                    "
                    (click)="store.setNotificationRead(notification.id, !notification.read_at)"
                  >
                    {{ notification.read_at ? 'Mark unread' : 'Mark read' }}
                  </button>
                </li>
              }
            </ul>
          }
        </div>
      </aside>
    </div>
  `,
})
export class NotificationsPanelComponent implements OnInit, OnDestroy {
  protected readonly store = inject(KernoStore);
  readonly closed = output<void>();

  private previousBodyOverflow: string | null = null;

  ngOnInit(): void {
    if (typeof document !== 'undefined') {
      this.previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
  }

  ngOnDestroy(): void {
    if (typeof document !== 'undefined' && this.previousBodyOverflow !== null) {
      document.body.style.overflow = this.previousBodyOverflow;
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.close();
  }

  protected close(): void {
    this.closed.emit();
  }

  protected formatTime(iso: string): string {
    return formatCompactDateTime(iso);
  }
}
