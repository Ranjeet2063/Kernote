import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { ItemEditorService } from './core/editor.service';
import { formatCompactDateTime } from './core/item-utils';
import { KernoStore } from './core/kerno-store';
import { SyncService } from './core/sync.service';
import { NotificationsPanelComponent } from './features/notifications/notifications-panel';
import { ItemEditorComponent } from './features/notes/item-editor';
import { IconComponent } from './ui/icon';

type SyncTone = 'ok' | 'pending' | 'syncing' | 'error' | 'offline';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    IconComponent,
    ItemEditorComponent,
    NotificationsPanelComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
})
export class App {
  protected readonly store = inject(KernoStore);
  protected readonly sync = inject(SyncService);
  protected readonly editor = inject(ItemEditorService);

  protected readonly notificationsOpen = signal(false);

  protected readonly syncTone = computed<SyncTone>(() => {
    const status = this.sync.status();
    if (!this.sync.online() || status === 'offline') return 'offline';
    if (status === 'syncing') return 'syncing';
    if (status === 'error') return 'error';
    return this.sync.pendingCount() > 0 ? 'pending' : 'ok';
  });

  protected readonly syncLabel = computed(() => {
    const pending = this.sync.pendingCount();
    switch (this.syncTone()) {
      case 'offline':
        return pending > 0 ? `Offline · ${pending}` : 'Offline';
      case 'syncing':
        return 'Syncing…';
      case 'error':
        return pending > 0 ? `Retry · ${pending}` : 'Retry sync';
      case 'pending':
        return `${pending} pending`;
      case 'ok':
        return this.sync.lastSyncedAt() ? 'Synced' : 'Sync now';
    }
  });

  protected readonly lastSyncedLabel = computed(() =>
    formatCompactDateTime(this.sync.lastSyncedAt()),
  );

  protected readonly syncAriaLabel = computed(() => {
    const last = this.sync.lastSyncedAt();
    const lastText = last ? `Last synced ${formatCompactDateTime(last)}.` : 'Not synced yet.';
    const error = this.sync.errorMessage();
    return `Sync now. ${this.syncLabel()}. ${lastText}${error ? ` ${error}.` : ''}`;
  });
}
