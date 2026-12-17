import { TestBed } from '@angular/core/testing';

import { ApiClient } from './api.client';
import type { UserSettings } from './api.models';
import { KernoteDb } from './kernote-db';
import { KernoteStore } from './kernote-store';
import { SettingsSyncService } from './settings-sync.service';
import { ThemeService } from './theme.service';

const SERVER_TIME = '2026-12-17T10:00:00.000Z';

function settingsResponse(settings: UserSettings, cursor = 1) {
  return {
    cursor,
    server_time: SERVER_TIME,
    items: [],
    rules: [],
    notifications: [],
    settings,
    results: [],
  };
}

describe('SettingsSyncService', () => {
  let store: KernoteStore;
  let theme: ThemeService;
  let settingsSync: SettingsSyncService;

  beforeEach(async () => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
    const fakeDb = {
      init: vi.fn().mockResolvedValue(false),
      loadAll: vi.fn(),
      write: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: KernoteDb, useValue: fakeDb },
        { provide: ApiClient, useValue: { getToken: vi.fn(() => null) } },
      ],
    });
    theme = TestBed.inject(ThemeService);
    store = TestBed.inject(KernoteStore);
    await store.init();
    settingsSync = TestBed.inject(SettingsSyncService);
    settingsSync.start();
  });

  it('applies account settings and keeps subsequent local changes', async () => {
    await store.applySync(
      settingsResponse({
        theme: 'dark',
        accent: 'rose',
        version: 1,
        updated_at: SERVER_TIME,
      }),
      [],
    );
    TestBed.flushEffects();
    expect(theme.preference()).toBe('dark');
    expect(theme.accent()).toBe('rose');

    theme.setPreference('light');
    expect(store.settings()).toMatchObject({ theme: 'light', accent: 'rose', version: 1 });
    TestBed.flushEffects();
    expect(theme.preference()).toBe('light');
    expect(store.outboxSnapshot()[0].mutation).toEqual({
      op: 'upsert_settings',
      base_version: 1,
      settings: { theme: 'light', accent: 'rose' },
    });
  });
});
