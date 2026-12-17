import { Injectable, effect, inject, untracked } from '@angular/core';

import { AuthService } from './auth.service';
import { KernoteStore } from './kernote-store';
import { ThemeService } from './theme.service';

/**
 * Bridges appearance preferences (theme/accent) with the synced account store.
 *
 * Local changes are written optimistically to IndexedDB and queued in the
 * outbox; account settings arriving through `/api/sync` are applied to the UI
 * and localStorage without queueing another mutation. Guests keep local
 * preferences on-device and adopt them when they sign in.
 */
@Injectable({ providedIn: 'root' })
export class SettingsSyncService {
  private readonly theme = inject(ThemeService);
  private readonly store = inject(KernoteStore);
  private readonly auth = inject(AuthService);
  private started = false;

  constructor() {
    this.theme.onChange(() => {
      this.store.setSettings(this.theme.preference(), this.theme.accent());
    });

    effect(() => {
      const settings = this.store.settings();
      if (settings) {
        untracked(() => this.theme.applySynced(settings.theme, settings.accent));
      }
    });
  }

  /** Called after IndexedDB hydration to apply stored/account preferences. */
  start(): void {
    if (this.started) return;
    this.started = true;
    const settings = this.store.settings();
    if (settings) {
      this.theme.applySynced(settings.theme, settings.accent);
      return;
    }
    // Migrate a pre-sync local appearance choice into the account on first
    // authenticated launch. Strict settings conflict resolution means an
    // existing account value still wins over this local seed.
    if (
      this.auth.isAuthenticated() &&
      (this.theme.preference() !== 'system' || this.theme.accent() !== 'emerald')
    ) {
      this.store.setSettings(this.theme.preference(), this.theme.accent());
    }
  }
}
