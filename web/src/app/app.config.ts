import { provideHttpClient } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import {
  TitleStrategy,
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
} from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { routes } from './app.routes';
import { AuthService } from './core/auth.service';
import { BrowserNotificationService } from './core/browser-notification.service';
import { I18nService } from './core/i18n.service';
import { KernoteStore } from './core/kernote-store';
import { SettingsSyncService } from './core/settings-sync.service';
import { SyncService } from './core/sync.service';
import { ThemeService } from './core/theme.service';
import { KernoteTitleStrategy } from './core/title.strategy';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }),
    ),
    { provide: TitleStrategy, useClass: KernoteTitleStrategy },
    // Production builds cache the app shell (including fonts) so Kernote opens
    // offline; IndexedDB remains the source of truth and `/api/**` is never
    // cached by the worker.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    provideAppInitializer(() => {
      // Resolve services synchronously while the injection context is active.
      inject(ThemeService);
      inject(BrowserNotificationService);
      const i18n = inject(I18nService);
      const auth = inject(AuthService);
      const store = inject(KernoteStore);
      const sync = inject(SyncService);
      const settingsSync = inject(SettingsSyncService);
      if (typeof document !== 'undefined') {
        document.documentElement.lang = i18n.locale();
        document
          .querySelector('meta[name="description"]')
          ?.setAttribute('content', i18n.t('meta.description'));
      }
      return store.init().then(() => {
        settingsSync.start();
        sync.start();
        void auth.validateSession();
      });
    }),
  ],
};
