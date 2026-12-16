import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import type { Notification as KernoteNotification } from './api.models';
import { BrowserNotificationService } from './browser-notification.service';
import { I18nService } from './i18n.service';
import { KernoteStore } from './kernote-store';

class FakeNotification {
  static permission: NotificationPermission = 'default';
  static requestPermission = vi.fn(async (): Promise<NotificationPermission> => {
    FakeNotification.permission = 'granted';
    return 'granted';
  });
  static instances: Array<{ title: string; options?: NotificationOptions }> = [];

  constructor(title: string, options?: NotificationOptions) {
    FakeNotification.instances.push({ title, options });
  }
}

function kernoteNotification(overrides: Partial<KernoteNotification> = {}): KernoteNotification {
  return {
    id: 'b0000000-0000-4000-8000-000000000001',
    title: 'Reminder: Call Ada',
    body: 'About the release',
    created_at: new Date().toISOString(),
    read_at: null,
    deleted_at: null,
    ...overrides,
  };
}

function makeFakeStore(initialReady = true) {
  const ready = signal(initialReady);
  const notifications = signal<KernoteNotification[]>([]);
  const store = {
    ready: ready.asReadonly(),
    notifications: computed(() =>
      notifications()
        .filter((notification) => !notification.deleted_at)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    ),
  };
  return { store, ready, notifications };
}

describe('BrowserNotificationService', () => {
  let service: BrowserNotificationService;

  beforeEach(() => {
    FakeNotification.permission = 'default';
    FakeNotification.instances = [];
    FakeNotification.requestPermission = vi.fn(async () => {
      FakeNotification.permission = 'granted';
      return 'granted';
    });
    vi.stubGlobal('Notification', FakeNotification);
    TestBed.configureTestingModule({
      providers: [
        BrowserNotificationService,
        I18nService,
        { provide: KernoteStore, useValue: makeFakeStore().store },
      ],
    });
    service = TestBed.inject(BrowserNotificationService);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts with the browser permission state and requests access on enable()', async () => {
    expect(service.permission()).toBe('default');
    const result = await service.enable();
    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(result).toBe('granted');
    expect(service.permission()).toBe('granted');
  });

  it('sends a native test notification once permission is granted', async () => {
    FakeNotification.permission = 'granted';
    service.refreshPermission();
    await service.sendTest();
    expect(FakeNotification.instances).toHaveLength(1);
    expect(FakeNotification.instances[0].title).toBe('Kernote');
    expect(FakeNotification.instances[0].options?.body).toBe('Notifications are working.');
    expect(FakeNotification.instances[0].options?.tag).toBe('kernote-test');
  });

  it('does not notify when permission is denied', async () => {
    FakeNotification.permission = 'denied';
    service.refreshPermission();
    expect(service.permission()).toBe('denied');
    await service.sendTest();
    expect(FakeNotification.instances).toHaveLength(0);
  });

  it('fires a native notification for a fresh unread notification arriving from sync', async () => {
    const fake = makeFakeStore();
    FakeNotification.permission = 'granted';
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        BrowserNotificationService,
        I18nService,
        { provide: KernoteStore, useValue: fake.store },
      ],
    });
    const local = TestBed.inject(BrowserNotificationService);
    // First effect run seeds already-known notifications (nothing is shown).
    TestBed.flushEffects();
    expect(FakeNotification.instances).toHaveLength(0);

    fake.notifications.set([kernoteNotification()]);
    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(FakeNotification.instances).toHaveLength(1);
    expect(FakeNotification.instances[0].title).toBe('Reminder: Call Ada');
    expect(FakeNotification.instances[0].options?.tag).toBe('b0000000-0000-4000-8000-000000000001');
    // Re-running the effect for the same notification does not duplicate it.
    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(FakeNotification.instances).toHaveLength(1);
    expect(local.permission()).toBe('granted');
  });

  it('ignores old unread notifications pulled during the first sync', async () => {
    const fake = makeFakeStore();
    FakeNotification.permission = 'granted';
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        BrowserNotificationService,
        I18nService,
        { provide: KernoteStore, useValue: fake.store },
      ],
    });
    TestBed.inject(BrowserNotificationService);
    TestBed.flushEffects();
    fake.notifications.set([
      kernoteNotification({ created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString() }),
    ]);
    TestBed.flushEffects();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(FakeNotification.instances).toHaveLength(0);
  });

  it('reports unsupported browsers safely', () => {
    const original = (globalThis as { Notification?: unknown }).Notification;
    // Simulate a browser without the Notification API.
    delete (globalThis as { Notification?: unknown }).Notification;
    try {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [
          BrowserNotificationService,
          I18nService,
          { provide: KernoteStore, useValue: makeFakeStore().store },
        ],
      });
      const local = TestBed.inject(BrowserNotificationService);
      expect(local.permission()).toBe('unsupported');
    } finally {
      vi.stubGlobal('Notification', original);
    }
  });
});
