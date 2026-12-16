import { Injectable, effect, inject, signal } from '@angular/core';

import { I18nService } from './i18n.service';
import { KernoteStore } from './kernote-store';

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';

/** Only notify for reminders created recently; avoids replaying history on a fresh device. */
const RECENT_WINDOW_MS = 5 * 60 * 1000;
const FUTURE_TOLERANCE_MS = 60 * 1000;

/**
 * Opt-in native browser notifications (Web Notifications API) for reminders
 * and rule notifications arriving through sync. Permission is only requested
 * from the explicit button in Settings; the in-app notification panel keeps
 * working regardless.
 */
@Injectable({ providedIn: 'root' })
export class BrowserNotificationService {
  private readonly store = inject(KernoteStore);
  private readonly i18n = inject(I18nService);

  private readonly _permission = signal<BrowserNotificationPermission>(this.readPermission());
  readonly permission = this._permission.asReadonly();

  private readonly seen = new Set<string>();
  private initialized = false;

  constructor() {
    effect(() => {
      const ready = this.store.ready();
      const notifications = this.store.notifications();
      if (!ready) return;

      if (!this.initialized) {
        this.initialized = true;
        for (const notification of notifications) this.seen.add(notification.id);
        return;
      }

      const now = Date.now();
      const fresh = notifications.filter(
        (notification) => !notification.read_at && !this.seen.has(notification.id),
      );
      for (const notification of notifications) this.seen.add(notification.id);

      for (const notification of fresh) {
        const created = new Date(notification.created_at).getTime();
        if (
          Number.isFinite(created) &&
          created >= now - RECENT_WINDOW_MS &&
          created <= now + FUTURE_TOLERANCE_MS
        ) {
          void this.notify(notification.title, notification.body ?? undefined, notification.id);
        }
      }
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', this.refreshPermission);
    }
  }

  readonly refreshPermission = (): void => {
    this._permission.set(this.readPermission());
  };

  async enable(): Promise<BrowserNotificationPermission> {
    if (!this.supported()) {
      this._permission.set('unsupported');
      return 'unsupported';
    }
    if (Notification.permission === 'default') {
      try {
        const result = await Notification.requestPermission();
        this._permission.set(result);
      } catch {
        this.refreshPermission();
      }
    } else {
      this.refreshPermission();
    }
    return this._permission();
  }

  async sendTest(): Promise<void> {
    this.refreshPermission();
    await this.notify(
      this.i18n.t('notifications.testTitle'),
      this.i18n.t('notifications.testBody'),
      'kernote-test',
    );
  }

  /** Show a native notification through the service worker when available. */
  async notify(title: string, body: string | undefined, tag: string): Promise<void> {
    if (!this.supported() || Notification.permission !== 'granted') return;
    const options: NotificationOptions = {
      body,
      tag,
      icon: 'favicon.svg',
      badge: 'favicon.svg',
      lang: this.i18n.locale(),
    };
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      if (registration && 'showNotification' in registration) {
        await registration.showNotification(title, options);
        return;
      }
      new Notification(title, options);
    } catch (error) {
      console.warn('Kernote: could not show browser notification', error);
    }
  }

  private supported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  }

  private readPermission(): BrowserNotificationPermission {
    return this.supported() ? Notification.permission : 'unsupported';
  }
}
