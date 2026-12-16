import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';

import { I18nService, type MessageKey } from '../../core/i18n.service';
import { KernoStore } from '../../core/kerno-store';
import { SyncService } from '../../core/sync.service';
import { ThemeService, type ThemePreference } from '../../core/theme.service';
import { IconComponent, type IconName } from '../../ui/icon';

type SyncTone = 'ok' | 'pending' | 'syncing' | 'error' | 'offline';

interface ThemeOption {
  value: ThemePreference;
  labelKey: MessageKey;
  icon: IconName;
}

interface StatCard {
  labelKey: MessageKey;
  value: number;
}

/**
 * Settings hub: synchronization status/details (the only place sync messages
 * are shown), automatic dark-mode preference, language dictionary info, local
 * storage stats/export, and about links.
 */
@Component({
  selector: 'app-settings-page',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="w-full max-w-3xl space-y-5" aria-labelledby="settings-title">
      <header>
        <h1 id="settings-title" class="page-title">{{ i18n.t('settings.title') }}</h1>
        <p class="page-subtitle">{{ i18n.t('settings.subtitle') }}</p>
      </header>

      <section class="card rounded-3xl p-5 sm:p-6" aria-labelledby="settings-sync-title">
        <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div class="flex items-start gap-3.5">
            <span class="icon-tile-primary">
              <app-icon
                name="sync"
                class="size-5"
                [class.animate-spin]="sync.status() === 'syncing'"
              />
            </span>
            <div class="min-w-0">
              <h2 id="settings-sync-title" class="text-base font-medium text-on-surface">
                {{ i18n.t('settings.sync.title') }}
              </h2>
              <p class="mt-1 text-sm leading-relaxed text-on-surface-variant">
                {{ syncDetail() }}
              </p>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-primary w-full shrink-0 sm:w-auto"
            [disabled]="sync.status() === 'syncing'"
            (click)="sync.syncNow()"
          >
            <app-icon name="sync" class="size-4" />
            {{ i18n.t('settings.sync.syncNow') }}
          </button>
        </div>

        <div
          class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl bg-surface-low px-4 py-3 text-sm"
        >
          <span class="text-on-surface-variant">{{ i18n.t('settings.sync.status') }}</span>
          <span
            class="inline-flex items-center gap-2 font-medium"
            [class.text-primary]="syncTone() === 'ok' || syncTone() === 'syncing'"
            [class.text-error]="syncTone() === 'error'"
            [class.text-on-surface-variant]="syncTone() === 'offline' || syncTone() === 'pending'"
          >
            <span class="size-2 rounded-full bg-current" aria-hidden="true"></span>
            {{ syncLabel() }}
          </span>
        </div>

        <p class="mt-3 text-xs leading-relaxed text-on-surface-variant">
          {{ i18n.t('settings.sync.localFirst') }}
        </p>
      </section>

      <section class="card rounded-3xl p-5 sm:p-6" aria-labelledby="settings-appearance-title">
        <div class="flex items-start gap-3.5">
          <span class="icon-tile">
            <app-icon name="palette" class="size-5" />
          </span>
          <div class="min-w-0 flex-1">
            <h2 id="settings-appearance-title" class="text-base font-medium text-on-surface">
              {{ i18n.t('settings.appearance.title') }}
            </h2>

            <div class="mt-4 max-w-md">
              <span id="theme-label" class="label-text">
                {{ i18n.t('settings.appearance.themeLabel') }}
              </span>
              <div
                class="grid grid-cols-3 gap-1 rounded-full bg-surface-container p-1"
                role="group"
                aria-labelledby="theme-label"
              >
                @for (option of themeOptions; track option.value) {
                  <button
                    type="button"
                    class="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full px-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    [class.bg-surface-lowest]="theme.preference() === option.value"
                    [class.text-primary]="theme.preference() === option.value"
                    [class.elevation-1]="theme.preference() === option.value"
                    [class.text-on-surface-variant]="theme.preference() !== option.value"
                    [attr.aria-pressed]="theme.preference() === option.value"
                    (click)="theme.setPreference(option.value)"
                  >
                    <app-icon [name]="option.icon" class="size-4" />
                    <span>{{ i18n.t(option.labelKey) }}</span>
                  </button>
                }
              </div>
              <p class="hint-text">{{ i18n.t('settings.appearance.hint') }}</p>
            </div>

            <div class="mt-6 flex items-start gap-3 border-t border-outline-variant/50 pt-5">
              <span class="icon-tile">
                <app-icon name="globe" class="size-5" />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 class="text-base font-medium text-on-surface">
                    {{ i18n.t('settings.language.title') }}
                  </h3>
                  <span class="badge badge-neutral">{{ i18n.t('settings.language.current') }}</span>
                </div>
                <p class="mt-1 text-sm leading-relaxed text-on-surface-variant">
                  {{ i18n.t('settings.language.hint') }}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="card rounded-3xl p-5 sm:p-6" aria-labelledby="settings-storage-title">
        <div class="flex items-start gap-3.5">
          <span class="icon-tile">
            <app-icon name="storage" class="size-5" />
          </span>
          <div class="min-w-0 flex-1">
            <h2 id="settings-storage-title" class="text-base font-medium text-on-surface">
              {{ i18n.t('settings.storage.title') }}
            </h2>
            <p class="mt-1 text-sm leading-relaxed text-on-surface-variant">
              {{ i18n.t('settings.storage.description') }}
            </p>

            <dl class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              @for (stat of statCards(); track stat.labelKey) {
                <div class="rounded-2xl bg-surface-low px-4 py-3">
                  <dt class="text-xs font-medium text-on-surface-variant">
                    {{ i18n.t(stat.labelKey) }}
                  </dt>
                  <dd class="mt-1 text-2xl font-medium text-on-surface">{{ stat.value }}</dd>
                </div>
              }
            </dl>

            <div
              class="mt-4 flex items-start gap-2 rounded-2xl px-3.5 py-3 text-sm"
              [class.bg-surface-low]="store.persistenceAvailable()"
              [class.text-on-surface-variant]="store.persistenceAvailable()"
              [class.bg-error-container]="!store.persistenceAvailable()"
              [class.text-on-error-container]="!store.persistenceAvailable()"
            >
              <app-icon
                [name]="store.persistenceAvailable() ? 'check' : 'alert'"
                class="mt-0.5 size-4 shrink-0"
              />
              <p>
                {{
                  store.persistenceAvailable()
                    ? i18n.t('settings.storage.persistenceOn')
                    : i18n.t('settings.storage.persistenceOff')
                }}
              </p>
            </div>

            <div class="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" class="btn btn-tonal" (click)="exportData()">
                <app-icon name="download" class="size-4" />
                {{ i18n.t('settings.storage.export') }}
              </button>
              @if (exported()) {
                <span role="status" class="text-sm font-medium text-primary">
                  {{ i18n.t('settings.storage.exported') }}
                </span>
              }
            </div>
          </div>
        </div>
      </section>

      <section class="card rounded-3xl p-5 sm:p-6" aria-labelledby="settings-about-title">
        <div class="flex items-start gap-3.5">
          <span class="icon-tile">
            <app-icon name="info" class="size-5" />
          </span>
          <div class="min-w-0 flex-1">
            <h2 id="settings-about-title" class="text-base font-medium text-on-surface">
              {{ i18n.t('settings.about.title') }}
            </h2>
            <p class="mt-1 text-sm leading-relaxed text-on-surface-variant">
              {{ i18n.t('settings.about.version') }} · {{ i18n.t('settings.about.description') }}
            </p>
            <a
              href="/api/openapi.json"
              target="_blank"
              rel="noopener"
              class="btn btn-secondary mt-4"
            >
              <app-icon name="note" class="size-4" />
              {{ i18n.t('settings.about.contract') }}
            </a>
          </div>
        </div>
      </section>
    </section>
  `,
})
export class SettingsPageComponent {
  protected readonly i18n = inject(I18nService);
  protected readonly store = inject(KernoStore);
  protected readonly sync = inject(SyncService);
  protected readonly theme = inject(ThemeService);

  protected readonly exported = signal(false);

  protected readonly themeOptions: ThemeOption[] = [
    { value: 'system', labelKey: 'settings.appearance.system', icon: 'contrast' },
    { value: 'light', labelKey: 'settings.appearance.light', icon: 'sun' },
    { value: 'dark', labelKey: 'settings.appearance.dark', icon: 'moon' },
  ];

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
        return pending > 0
          ? this.i18n.t('settings.sync.offlinePending', { count: pending })
          : this.i18n.t('settings.sync.offline');
      case 'syncing':
        return this.i18n.t('settings.sync.syncing');
      case 'error':
        return pending > 0
          ? this.i18n.t('settings.sync.syncFailedPending', { count: pending })
          : this.i18n.t('settings.sync.syncFailed');
      case 'pending':
        return this.i18n.t('settings.sync.pending', { count: pending });
      case 'ok':
        return this.sync.lastSyncedAt()
          ? this.i18n.t('settings.sync.synced')
          : this.i18n.t('settings.sync.neverSynced');
    }
  });

  protected readonly syncDetail = computed(() => {
    if (this.syncTone() === 'error') {
      const pending = this.sync.pendingCount();
      return pending > 0
        ? this.i18n.t('settings.sync.syncFailedPending', { count: pending })
        : this.i18n.t('settings.sync.syncFailed');
    }
    const last = this.sync.lastSyncedAt();
    return last
      ? this.i18n.t('settings.sync.lastSynced', {
          time: this.i18n.formatCompactDateTime(last),
        })
      : this.i18n.t('settings.sync.neverSynced');
  });

  protected readonly statCards = computed<StatCard[]>(() => {
    const items = this.store.items();
    const labels = new Set<string>();
    for (const item of items) {
      if (item.archived) continue;
      for (const label of item.labels ?? []) labels.add(label.toLowerCase());
    }
    return [
      { labelKey: 'settings.storage.items', value: items.length },
      { labelKey: 'settings.storage.labels', value: labels.size },
      { labelKey: 'settings.storage.rules', value: this.store.rules().length },
      { labelKey: 'settings.storage.notifications', value: this.store.notifications().length },
    ];
  });

  protected exportData(): void {
    const payload = {
      exported_at: new Date().toISOString(),
      items: this.store.items(),
      rules: this.store.rules(),
      notifications: this.store.notifications(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `kerno-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    this.exported.set(true);
  }
}
