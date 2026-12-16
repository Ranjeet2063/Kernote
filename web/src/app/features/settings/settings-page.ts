import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';

import { AuthService } from '../../core/auth.service';
import { BrowserNotificationService } from '../../core/browser-notification.service';
import { I18nService, type MessageKey } from '../../core/i18n.service';
import { KernoteStore } from '../../core/kernote-store';
import { SyncService } from '../../core/sync.service';
import { ThemeService, type AccentColor, type ThemePreference } from '../../core/theme.service';
import { IconComponent, type IconName } from '../../ui/icon';

type SyncTone = 'ok' | 'pending' | 'syncing' | 'error' | 'offline';

/** Wait before showing transient sync states (Syncing…, errors, pending). */
const SYNC_STATUS_DELAY_MS = 1500;

interface ThemeOption {
  value: ThemePreference;
  labelKey: MessageKey;
  icon: IconName;
}

interface AccentOption {
  value: AccentColor;
  labelKey: MessageKey;
}

interface StatCard {
  labelKey: MessageKey;
  value: number;
}

/**
 * User-facing settings: synchronization, appearance (theme + accent color),
 * browser notifications, and language. Technical details (storage stats,
 * export, OpenAPI contract) live in a collapsed Developer tools disclosure.
 */
@Component({
  selector: 'app-settings-page',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page-enter mx-auto w-full max-w-3xl space-y-5" aria-labelledby="settings-title">
      <header>
        <h1 id="settings-title" class="page-title">{{ i18n.t('settings.title') }}</h1>
      </header>

      <section class="card rounded-3xl p-5 sm:p-6" aria-labelledby="settings-sync-title">
        @if (auth.isAuthenticated()) {
          <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div class="flex items-start gap-3.5">
              <span class="icon-tile-primary">
                <app-icon
                  name="sync"
                  class="size-5"
                  [class.animate-spin]="displayedTone() === 'syncing'"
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
              class="inline-flex items-center gap-2 font-medium transition-colors"
              [class.text-primary]="displayedTone() === 'ok' || displayedTone() === 'syncing'"
              [class.text-error]="displayedTone() === 'error'"
              [class.text-on-surface-variant]="
                displayedTone() === 'offline' || displayedTone() === 'pending'
              "
            >
              <span class="size-2 rounded-full bg-current" aria-hidden="true"></span>
              {{ syncLabel() }}
            </span>
          </div>
        } @else {
          <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex items-center gap-3.5">
              <span class="icon-tile-primary">
                <app-icon name="sync" class="size-5" />
              </span>
              <div class="min-w-0">
                <h2 id="settings-sync-title" class="text-base font-medium text-on-surface">
                  {{ i18n.t('settings.sync.title') }}
                </h2>
                <p class="mt-1 text-sm leading-relaxed text-on-surface-variant">
                  {{ i18n.t('settings.sync.signInToSync') }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="btn btn-primary w-full shrink-0 sm:w-auto"
              (click)="auth.openDialog('login')"
            >
              <app-icon name="user" class="size-4" />
              {{ i18n.t('auth.signIn') }}
            </button>
          </div>
        }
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
            <div class="mt-4">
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

              <div class="mt-5 flex items-center justify-between gap-3">
                <span id="accent-label" class="label-text mb-0">
                  {{ i18n.t('settings.appearance.accentLabel') }}
                </span>
                <span class="text-sm text-on-surface-variant">{{ accentLabel() }}</span>
              </div>
              <div class="mt-2 flex flex-wrap gap-1.5" role="group" aria-labelledby="accent-label">
                @for (option of accentOptions; track option.value) {
                  <button
                    type="button"
                    class="accent-option"
                    [class.accent-option-selected]="theme.accent() === option.value"
                    [attr.aria-label]="i18n.t(option.labelKey)"
                    [attr.aria-pressed]="theme.accent() === option.value"
                    (click)="theme.setAccent(option.value)"
                  >
                    <span
                      class="accent-swatch size-8 rounded-full"
                      [attr.data-accent]="option.value"
                    ></span>
                  </button>
                }
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="card rounded-3xl p-5 sm:p-6" aria-labelledby="settings-notifications-title">
        <div class="flex items-start gap-3.5">
          <span class="icon-tile">
            <app-icon name="bell" class="size-5" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 id="settings-notifications-title" class="text-base font-medium text-on-surface">
                {{ i18n.t('settings.notifications.title') }}
              </h2>
              <span
                class="badge"
                [class.badge-date]="notifications.permission() === 'granted'"
                [class.badge-overdue]="notifications.permission() === 'denied'"
                [class.badge-neutral]="
                  notifications.permission() === 'default' ||
                  notifications.permission() === 'unsupported'
                "
              >
                {{ permissionLabel() }}
              </span>
            </div>

            @if (notifications.permission() === 'default') {
              <button type="button" class="btn btn-tonal mt-4" (click)="notifications.enable()">
                <app-icon name="bell" class="size-4" />
                {{ i18n.t('settings.notifications.enable') }}
              </button>
            } @else if (notifications.permission() === 'granted') {
              <button
                type="button"
                class="btn btn-secondary mt-4"
                (click)="notifications.sendTest()"
              >
                <app-icon name="bell" class="size-4" />
                {{ i18n.t('settings.notifications.test') }}
              </button>
            } @else if (notifications.permission() === 'denied') {
              <p class="mt-2 text-sm leading-relaxed text-on-surface-variant">
                {{ i18n.t('settings.notifications.blockedHint') }}
              </p>
            }
          </div>
        </div>
      </section>

      <section class="card rounded-3xl p-5 sm:p-6" aria-labelledby="settings-language-title">
        <div class="flex items-center gap-3.5">
          <span class="icon-tile">
            <app-icon name="globe" class="size-5" />
          </span>
          <div class="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
            <h2 id="settings-language-title" class="text-base font-medium text-on-surface">
              {{ i18n.t('settings.language.title') }}
            </h2>
            <span class="badge badge-neutral">{{ i18n.t('settings.language.current') }}</span>
          </div>
        </div>
      </section>

      <section class="card rounded-3xl" aria-labelledby="settings-developer-title">
        <button
          type="button"
          class="flex min-h-16 w-full cursor-pointer items-center gap-3.5 rounded-3xl px-5 py-3.5 text-left transition-colors hover:bg-surface-low focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:px-6"
          [attr.aria-expanded]="developerOpen()"
          aria-controls="developer-tools"
          (click)="developerOpen.set(!developerOpen())"
        >
          <span class="icon-tile">
            <app-icon name="storage" class="size-5" />
          </span>
          <span id="settings-developer-title" class="flex-1 text-base font-medium text-on-surface">
            {{ i18n.t('settings.developer.title') }}
          </span>
          <app-icon
            name="chevron-down"
            class="size-5 text-on-surface-variant transition-transform duration-200"
            [class.rotate-180]="developerOpen()"
          />
        </button>

        <div id="developer-tools" class="collapse" [class.collapse-open]="developerOpen()">
          <div>
            <div class="border-t border-outline-variant/40 px-5 py-5 sm:px-6">
              <div class="space-y-4">
                <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
                  class="flex items-start gap-2 rounded-2xl px-3.5 py-3 text-sm"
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

                <div class="flex flex-wrap items-center gap-3">
                  <button type="button" class="btn btn-tonal" (click)="exportData()">
                    <app-icon name="download" class="size-4" />
                    {{ i18n.t('settings.storage.export') }}
                  </button>
                  <a
                    href="/api/openapi.json"
                    target="_blank"
                    rel="noopener"
                    class="btn btn-secondary"
                  >
                    <app-icon name="note" class="size-4" />
                    {{ i18n.t('settings.developer.contract') }}
                  </a>
                  @if (exported()) {
                    <span role="status" class="text-sm font-medium text-primary">
                      {{ i18n.t('settings.storage.exported') }}
                    </span>
                  }
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <p class="px-1 text-xs text-on-surface-variant">
        Kernote · {{ i18n.t('settings.about.version') }}
      </p>
    </section>
  `,
})
export class SettingsPageComponent implements OnDestroy {
  protected readonly i18n = inject(I18nService);
  protected readonly store = inject(KernoteStore);
  protected readonly sync = inject(SyncService);
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly notifications = inject(BrowserNotificationService);

  protected readonly exported = signal(false);
  protected readonly developerOpen = signal(false);

  protected readonly themeOptions: ThemeOption[] = [
    { value: 'system', labelKey: 'settings.appearance.system', icon: 'contrast' },
    { value: 'light', labelKey: 'settings.appearance.light', icon: 'sun' },
    { value: 'dark', labelKey: 'settings.appearance.dark', icon: 'moon' },
  ];

  protected readonly accentOptions: AccentOption[] = [
    { value: 'emerald', labelKey: 'accent.emerald' },
    { value: 'blue', labelKey: 'accent.blue' },
    { value: 'violet', labelKey: 'accent.violet' },
    { value: 'rose', labelKey: 'accent.rose' },
    { value: 'amber', labelKey: 'accent.amber' },
  ];

  private readonly rawTone = computed<SyncTone>(() => {
    if (!this.auth.isAuthenticated()) return 'ok';
    const status = this.sync.status();
    if (!this.sync.online() || status === 'offline') return 'offline';
    if (status === 'syncing') return 'syncing';
    if (status === 'error') return 'error';
    return this.sync.pendingCount() > 0 ? 'pending' : 'ok';
  });

  /**
   * Debounced tone shown in Settings. A normal fast sync never flashes
   * "Syncing…" or a transient error; sustained states appear after the delay.
   */
  protected readonly displayedTone = signal<SyncTone>('ok');
  private toneTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      const target = this.rawTone();
      if (target === this.displayedTone()) {
        if (this.toneTimer !== null) {
          clearTimeout(this.toneTimer);
          this.toneTimer = null;
        }
        return;
      }
      if (this.toneTimer !== null) clearTimeout(this.toneTimer);
      this.toneTimer = setTimeout(() => {
        this.toneTimer = null;
        this.displayedTone.set(target);
      }, SYNC_STATUS_DELAY_MS);
    });
  }

  ngOnDestroy(): void {
    if (this.toneTimer !== null) clearTimeout(this.toneTimer);
  }

  protected readonly accentLabel = computed(() => {
    const active = this.theme.accent();
    const option = this.accentOptions.find((candidate) => candidate.value === active);
    return this.i18n.t(option?.labelKey ?? 'accent.emerald');
  });

  protected readonly syncLabel = computed(() => {
    const pending = this.sync.pendingCount();
    switch (this.displayedTone()) {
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
    if (this.displayedTone() === 'error') {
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

  protected readonly permissionLabel = computed(() => {
    switch (this.notifications.permission()) {
      case 'granted':
        return this.i18n.t('settings.notifications.enabled');
      case 'denied':
        return this.i18n.t('settings.notifications.blocked');
      case 'unsupported':
        return this.i18n.t('settings.notifications.unsupported');
      default:
        return this.i18n.t('settings.notifications.off');
    }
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
    anchor.download = `kernote-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    this.exported.set(true);
  }
}
