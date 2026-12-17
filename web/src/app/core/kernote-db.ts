import { Injectable } from '@angular/core';

import type { Item, Notification, Rule, SyncMutation, UserSettings } from './api.models';

export type EntityKind = 'item' | 'rule' | 'notification' | 'settings';

/** A single coalesced pending mutation waiting to be pushed to `/api/sync`. */
export interface OutboxEntry {
  /** `${entity}:${entityId}` — one pending mutation per entity. */
  key: string;
  /** Random token identifying this exact queued payload (detects in-flight edits). */
  token: string;
  entity: EntityKind;
  entityId: string;
  /** Last server version this mutation is based on, or null for a new entity. */
  baseVersion: number | null;
  mutation: SyncMutation;
  /** Monotonic local enqueue timestamp used for stable push order. */
  queuedAt: number;
}

export interface PersistPlan {
  itemsPut?: Item[];
  itemsDelete?: string[];
  rulesPut?: Rule[];
  rulesDelete?: string[];
  notificationsPut?: Notification[];
  notificationsDelete?: string[];
  outboxPut?: OutboxEntry[];
  outboxDelete?: string[];
  metaPut?: Array<{ key: string; value: unknown }>;
}

export interface LoadedState {
  items: Item[];
  rules: Rule[];
  notifications: Notification[];
  outbox: OutboxEntry[];
  cursor: number;
  lastSyncedAt: string | null;
  settings: UserSettings | null;
}

function isStoredSettings(value: unknown): value is UserSettings {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<UserSettings>;
  return (
    (candidate.theme === 'system' || candidate.theme === 'light' || candidate.theme === 'dark') &&
    (candidate.accent === 'emerald' ||
      candidate.accent === 'blue' ||
      candidate.accent === 'violet' ||
      candidate.accent === 'rose' ||
      candidate.accent === 'amber') &&
    typeof candidate.version === 'number' &&
    Number.isFinite(candidate.version) &&
    typeof candidate.updated_at === 'string'
  );
}

const DB_NAME = 'kernote';
const LEGACY_DB_NAME = 'kerno';
const LEGACY_MIGRATION_KEY = 'legacy_migration_done';
const DB_VERSION = 1;
const STORES = ['items', 'rules', 'notifications', 'outbox', 'meta'] as const;
type StoreName = (typeof STORES)[number];

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction failed'));
  });
}

async function openLegacyDatabase(): Promise<IDBDatabase | null> {
  return new Promise<IDBDatabase | null>((resolve) => {
    const request = indexedDB.open(LEGACY_DB_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

async function readAllStores(db: IDBDatabase): Promise<Record<StoreName, unknown[]>> {
  const tx = db.transaction([...STORES], 'readonly');
  const done = transactionDone(tx);
  const results = await Promise.all(
    STORES.map((name) => requestToPromise(tx.objectStore(name).getAll() as IDBRequest<unknown[]>)),
  );
  await done;
  return Object.fromEntries(STORES.map((name, index) => [name, results[index]])) as Record<
    StoreName,
    unknown[]
  >;
}

async function databaseHasData(db: IDBDatabase): Promise<boolean> {
  const tx = db.transaction([...STORES], 'readonly');
  const done = transactionDone(tx);
  const counts = await Promise.all(
    STORES.map((name) => requestToPromise(tx.objectStore(name).count() as IDBRequest<number>)),
  );
  await done;
  return counts.some((count) => count > 0);
}

async function hasMigrationMarker(db: IDBDatabase): Promise<boolean> {
  const tx = db.transaction('meta', 'readonly');
  const done = transactionDone(tx);
  const record = await requestToPromise(
    tx.objectStore('meta').get(LEGACY_MIGRATION_KEY) as IDBRequest<
      { key: string; value: unknown } | undefined
    >,
  );
  await done;
  return record?.value === true;
}

async function markMigrationDone(db: IDBDatabase): Promise<void> {
  const tx = db.transaction('meta', 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore('meta').put({ key: LEGACY_MIGRATION_KEY, value: true });
  await done;
}

async function writeAllStores(db: IDBDatabase, data: Record<StoreName, unknown[]>): Promise<void> {
  const tx = db.transaction([...STORES], 'readwrite');
  const done = transactionDone(tx);
  for (const name of STORES) {
    const store = tx.objectStore(name);
    for (const record of data[name]) store.put(record);
  }
  tx.objectStore('meta').put({ key: LEGACY_MIGRATION_KEY, value: true });
  await done;
}

/**
 * Minimal IndexedDB wrapper. IndexedDB is the immediate local source of truth:
 * UI signals are hydrated from it at boot and every local mutation/outbox change
 * is written here before any network call happens.
 *
 * If IndexedDB is unavailable (for example a restricted test environment), the
 * app keeps working in memory and simply skips persistence.
 */
@Injectable({ providedIn: 'root' })
export class KernoteDb {
  private db: IDBDatabase | null = null;

  get available(): boolean {
    return this.db !== null;
  }

  async init(): Promise<boolean> {
    if (typeof indexedDB === 'undefined') return false;
    try {
      this.db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          for (const name of ['items', 'rules', 'notifications'] as const) {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, { keyPath: 'id' });
            }
          }
          if (!db.objectStoreNames.contains('outbox')) {
            db.createObjectStore('outbox', { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains('meta')) {
            db.createObjectStore('meta', { keyPath: 'key' });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('Cannot open IndexedDB'));
        request.onblocked = () => reject(new Error('IndexedDB open blocked'));
      });
      await this.migrateLegacyDatabase();
      return true;
    } catch (error) {
      console.warn('Kernote: IndexedDB unavailable; continuing with in-memory persistence.', error);
      this.db = null;
      return false;
    }
  }

  /**
   * One-time copy of the pre-rename `kerno` IndexedDB into `kernote`. The
   * migration marker prevents re-importing old data after sign-out clears the
   * new database. Browsers without `indexedDB.databases()` simply start fresh.
   */
  private async migrateLegacyDatabase(): Promise<void> {
    if (!this.db || typeof indexedDB.databases !== 'function') return;
    try {
      if (await hasMigrationMarker(this.db)) return;
      const databases = await indexedDB.databases();
      if (databases.some((entry) => entry.name === LEGACY_DB_NAME)) {
        const legacy = await openLegacyDatabase();
        if (legacy) {
          const data = await readAllStores(legacy);
          const legacyHasData = STORES.some((name) => data[name].length > 0);
          if (legacyHasData && !(await databaseHasData(this.db))) {
            await writeAllStores(this.db, data);
            console.info('Kernote: migrated local data from the legacy database.');
          }
          legacy.close();
          try {
            const deletion = indexedDB.deleteDatabase(LEGACY_DB_NAME);
            deletion.onerror = () => {};
          } catch {
            // Another tab may still hold the legacy database open; the marker prevents re-import.
          }
        }
      }
      await markMigrationDone(this.db);
    } catch (error) {
      console.warn('Kernote: legacy IndexedDB migration skipped.', error);
    }
  }

  async loadAll(): Promise<LoadedState> {
    const empty: LoadedState = {
      items: [],
      rules: [],
      notifications: [],
      outbox: [],
      cursor: 0,
      lastSyncedAt: null,
      settings: null,
    };
    if (!this.db) return empty;
    const tx = this.db.transaction([...STORES], 'readonly');
    const done = transactionDone(tx);
    const items = requestToPromise(tx.objectStore('items').getAll() as IDBRequest<Item[]>);
    const rules = requestToPromise(tx.objectStore('rules').getAll() as IDBRequest<Rule[]>);
    const notifications = requestToPromise(
      tx.objectStore('notifications').getAll() as IDBRequest<Notification[]>,
    );
    const outbox = requestToPromise(tx.objectStore('outbox').getAll() as IDBRequest<OutboxEntry[]>);
    const metaStore = tx.objectStore('meta');
    const cursorRecord = requestToPromise(
      metaStore.get('cursor') as IDBRequest<{ key: string; value: number } | undefined>,
    );
    const syncRecord = requestToPromise(
      metaStore.get('last_synced_at') as IDBRequest<
        { key: string; value: string | null } | undefined
      >,
    );
    const settingsRecord = requestToPromise(
      metaStore.get('settings') as IDBRequest<{ key: string; value: unknown } | undefined>,
    );
    const [itemRows, ruleRows, notificationRows, outboxRows, cursor, lastSync, storedSettings] =
      await Promise.all([
        items,
        rules,
        notifications,
        outbox,
        cursorRecord,
        syncRecord,
        settingsRecord,
      ]);
    await done;
    return {
      items: itemRows,
      rules: ruleRows,
      notifications: notificationRows,
      outbox: outboxRows,
      cursor: typeof cursor?.value === 'number' ? cursor.value : 0,
      lastSyncedAt: typeof lastSync?.value === 'string' ? lastSync.value : null,
      settings: isStoredSettings(storedSettings?.value) ? storedSettings.value : null,
    };
  }

  /**
   * Persist a set of puts/deletes atomically. All IDB requests are issued
   * synchronously before returning, so callers can update signals immediately
   * and IndexedDB transactions stay ordered with subsequent UI actions.
   */
  write(plan: PersistPlan): Promise<void> {
    return this.applyPlan(plan);
  }

  private async applyPlan(plan: PersistPlan): Promise<void> {
    if (!this.db) return;
    const tx = this.db.transaction([...STORES], 'readwrite');
    const done = transactionDone(tx);
    this.writeStore(tx, 'items', plan.itemsPut, plan.itemsDelete);
    this.writeStore(tx, 'rules', plan.rulesPut, plan.rulesDelete);
    this.writeStore(tx, 'notifications', plan.notificationsPut, plan.notificationsDelete);
    this.writeStore(tx, 'outbox', plan.outboxPut, plan.outboxDelete);
    if (plan.metaPut?.length) {
      const store = tx.objectStore('meta');
      for (const entry of plan.metaPut) {
        store.put(entry);
      }
    }
    await done;
  }

  private writeStore<T>(
    tx: IDBTransaction,
    storeName: StoreName,
    put?: T[],
    remove?: string[],
  ): void {
    const store = tx.objectStore(storeName);
    if (put) {
      for (const value of put) {
        store.put(value);
      }
    }
    if (remove) {
      for (const key of remove) {
        store.delete(key);
      }
    }
  }
}
