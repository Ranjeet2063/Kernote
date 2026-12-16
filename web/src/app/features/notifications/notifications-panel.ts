import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
  output,
  signal,
} from '@angular/core';

import { I18nService } from '../../core/i18n.service';
import { KernoteStore } from '../../core/kernote-store';
import { IconComponent } from '../../ui/icon';
import { SHEET_EXIT_MS, exitDelay } from '../../ui/motion';

/** Material side-sheet with notification history and read-state toggles. */
@Component({
  selector: 'app-notifications-panel',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="fixed inset-0 z-50 bg-scrim"
      [class.backdrop-enter]="!closing()"
      [class.backdrop-exit]="closing()"
      (click)="close()"
    >
      <aside
        class="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-surface-lowest elevation-3 sm:rounded-l-[28px]"
        [class.sheet-enter]="!closing()"
        [class.sheet-exit]="closing()"
        role="dialog"
        aria-modal="true"
        aria-labelledby="notifications-title"
        (click)="$event.stopPropagation()"
      >
        <header class="flex items-center justify-between gap-2 px-5 pt-4 pb-3">
          <h2 id="notifications-title" class="text-xl font-medium text-on-surface">
            {{ i18n.t('notifications.title') }}
          </h2>
          <div class="flex items-center gap-1">
            @if (store.unreadNotifications() > 0) {
              <button
                type="button"
                class="btn btn-text text-sm"
                (click)="store.markAllNotificationsRead()"
              >
                {{ i18n.t('notifications.markAllRead') }}
              </button>
            }
            <button
              type="button"
              class="icon-btn -mr-2"
              [attr.aria-label]="i18n.t('notifications.close')"
              (click)="close()"
            >
              <app-icon name="close" class="size-5" />
            </button>
          </div>
        </header>

        <div class="min-h-0 flex-1 overflow-y-auto">
          @if (store.notifications().length === 0) {
            <div class="flex flex-col items-center px-6 py-14 text-center">
              <app-icon name="bell" class="size-10 text-on-surface-variant/70" />
              <p class="mt-4 text-lg font-medium text-on-surface">
                {{ i18n.t('notifications.emptyTitle') }}
              </p>
              <p class="mt-1.5 max-w-xs text-sm leading-relaxed text-on-surface-variant">
                {{ i18n.t('notifications.emptyBody') }}
              </p>
            </div>
          } @else {
            <ul
              class="divide-y divide-outline-variant/40"
              [attr.aria-label]="i18n.t('notifications.listLabel')"
            >
              @for (notification of store.notifications(); track notification.id) {
                <li
                  class="flex items-start gap-2.5 px-5 py-4"
                  [class.bg-surface-low]="!notification.read_at"
                >
                  <span
                    class="mt-1.5 size-2.5 shrink-0 rounded-full"
                    [class.bg-primary]="!notification.read_at"
                    [class.bg-transparent]="notification.read_at"
                    aria-hidden="true"
                  ></span>
                  <div class="min-w-0 flex-1">
                    <p class="text-sm font-medium break-words text-on-surface">
                      {{ notification.title }}
                    </p>
                    @if (notification.body) {
                      <p
                        class="mt-0.5 line-clamp-4 text-sm break-words whitespace-pre-line text-on-surface-variant"
                      >
                        {{ notification.body }}
                      </p>
                    }
                    <p class="mt-1.5 text-xs text-on-surface-variant">
                      {{ formatTime(notification.created_at) }}
                      @if (!notification.read_at) {
                        <span class="font-medium text-primary">
                          · {{ i18n.t('notifications.unread') }}
                        </span>
                      }
                    </p>
                  </div>
                  <button
                    type="button"
                    class="btn btn-ghost min-h-10 shrink-0 px-2.5 text-xs text-primary"
                    [attr.aria-label]="
                      notification.read_at
                        ? i18n.t('notifications.markUnreadAria', { title: notification.title })
                        : i18n.t('notifications.markReadAria', { title: notification.title })
                    "
                    (click)="store.setNotificationRead(notification.id, !notification.read_at)"
                  >
                    {{
                      notification.read_at
                        ? i18n.t('notifications.markUnread')
                        : i18n.t('notifications.markRead')
                    }}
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
  protected readonly store = inject(KernoteStore);
  protected readonly i18n = inject(I18nService);
  readonly closed = output<void>();

  protected readonly closing = signal(false);
  private previousBodyOverflow: string | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    if (typeof document !== 'undefined') {
      this.previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
  }

  ngOnDestroy(): void {
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    if (typeof document !== 'undefined' && this.previousBodyOverflow !== null) {
      document.body.style.overflow = this.previousBodyOverflow;
    }
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.close();
  }

  protected close(): void {
    if (this.closing()) return;
    this.closing.set(true);
    const action = () => this.closed.emit();
    const delay = exitDelay(SHEET_EXIT_MS);
    if (delay === 0) {
      action();
      return;
    }
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      action();
    }, delay);
  }

  protected formatTime(iso: string): string {
    return this.i18n.formatCompactDateTime(iso);
  }
}
