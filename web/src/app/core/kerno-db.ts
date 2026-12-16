import { Injectable } from '@angular/core';

import type { Item, Notification, Rule, SyncMutation } from './api.models';

export type EntityKind = 'item' | 'rule' | 'notification';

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
}

const DB_NAME = 'kerno';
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

/**
 * Minimal IndexedDB wrapper. IndexedDB is the immediate local source of truth:
 * UI signals are hydrated from it at boot and every local mutation/outbox change
 * is written here before any network call happens.
 *
 * If IndexedDB is unavailable (for example a restricted test environment), the
 * app keeps working in memory and simply skips persistence.
 */
@Injectable({ providedIn: 'root' })
export class KernoDb {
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
      return true;
    } catch (error) {
      console.warn('Kerno: IndexedDB unavailable; continuing with in-memory persistence.', error);
      this.db = null;
      return false;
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
    const [itemRows, ruleRows, notificationRows, outboxRows, cursor, lastSync] = await Promise.all([
      items,
      rules,
      notifications,
      outbox,
      cursorRecord,
      syncRecord,
    ]);
    await done;
    return {
      items: itemRows,
      rules: ruleRows,
      notifications: notificationRows,
      outbox: outboxRows,
      cursor: typeof cursor?.value === 'number' ? cursor.value : 0,
      lastSyncedAt: typeof lastSync?.value === 'string' ? lastSync.value : null,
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
