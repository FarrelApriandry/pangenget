import type { Task } from "../db/schema";
import { authFetch, getStoredUser } from "./auth";

export interface OfflineMutation {
  queueId?: number;
  method: "POST" | "PATCH" | "DELETE";
  url: string;
  body?: string | undefined;
  tempId?: string | undefined;
  userKey: string;
  createdAt: number;
}

export interface OfflineStatusDetail {
  isOnline: boolean;
  pendingCount: number;
  isSyncing: boolean;
}

export interface ResilientFetchResult<T = unknown> {
  ok: boolean;
  status: number;
  offlineQueued: boolean;
  data?: T;
  error?: string;
}

const DB_NAME = "pangenget_offline_v1";
const DB_VERSION = 1;
const STORE_MUTATIONS = "mutations";
const STORE_SNAPSHOTS = "task_snapshots";

export const OFFLINE_STATE_EVENT = "pangenget:offline_state";
export const TASKS_SYNCED_EVENT = "pangenget:tasks_synced";

let listenersInitialized = false;
let activeFlushPromise: Promise<{
  synced: number;
  failed: number;
  remaining: number;
  idMap: Record<string, string>;
}> | null = null;
let isCurrentlySyncing = false;

function getCurrentUserKey(): string {
  return getStoredUser()?.id || "guest";
}

function isBrowserSupported(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isBrowserSupported()) {
      reject(new Error("IndexedDB is not available in this environment."));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_MUTATIONS)) {
        db.createObjectStore(STORE_MUTATIONS, {
          keyPath: "queueId",
          autoIncrement: true,
        });
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, {
          keyPath: "userKey",
        });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Failed to open IndexedDB."));
  });
}

function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  runner: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return openOfflineDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = runner(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error("IndexedDB transaction failed."));
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      })
  );
}

export async function saveTasksSnapshot(tasks: Task[]): Promise<void> {
  if (!isBrowserSupported()) return;
  try {
    await withStore(STORE_SNAPSHOTS, "readwrite", (store) =>
      store.put({
        userKey: getCurrentUserKey(),
        tasks,
        updatedAt: Date.now(),
      })
    );
  } catch (err) {
    console.warn("Failed to cache task snapshot:", err);
  }
}

export async function loadTasksSnapshot(): Promise<Task[] | null> {
  if (!isBrowserSupported()) return null;
  try {
    const record = await withStore<{ userKey: string; tasks: Task[]; updatedAt: number } | undefined>(
      STORE_SNAPSHOTS,
      "readonly",
      (store) => store.get(getCurrentUserKey())
    );
    return record?.tasks ?? null;
  } catch {
    return null;
  }
}

export async function getAllQueuedMutations(): Promise<OfflineMutation[]> {
  if (!isBrowserSupported()) return [];
  try {
    const items = await withStore<OfflineMutation[]>(STORE_MUTATIONS, "readonly", (store) =>
      store.getAll()
    );
    return (items || []).sort((a, b) => (a.queueId ?? 0) - (b.queueId ?? 0));
  } catch {
    return [];
  }
}

export async function getPendingMutationCount(): Promise<number> {
  const items = await getAllQueuedMutations();
  const userKey = getCurrentUserKey();
  return items.filter((item) => item.userKey === userKey).length;
}

export async function emitOfflineState(): Promise<void> {
  if (typeof window === "undefined") return;
  const pendingCount = await getPendingMutationCount();
  const detail: OfflineStatusDetail = {
    isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
    pendingCount,
    isSyncing: isCurrentlySyncing,
  };
  window.dispatchEvent(new CustomEvent<OfflineStatusDetail>(OFFLINE_STATE_EVENT, { detail }));
}

async function registerBackgroundSync(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const syncManager = (registration as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    }).sync;
    if (syncManager) {
      await syncManager.register("pangenget-sync-tasks");
    }
  } catch {
    // Background Sync API may be unavailable in some browsers; online listener handles sync.
  }
}

export async function enqueueMutation(input: {
  method: "POST" | "PATCH" | "DELETE";
  url: string;
  body?: unknown;
  tempId?: string | undefined;
}): Promise<number> {
  if (!isBrowserSupported()) return 0;

  const entry: OfflineMutation = {
    method: input.method,
    url: input.url,
    body: typeof input.body !== "undefined" ? JSON.stringify(input.body) : undefined,
    tempId: input.tempId,
    userKey: getCurrentUserKey(),
    createdAt: Date.now(),
  };

  await withStore(STORE_MUTATIONS, "readwrite", (store) => store.add(entry));
  await emitOfflineState();
  void registerBackgroundSync();
  return getPendingMutationCount();
}

function replaceTempIdInUrl(url: string, idMap: Record<string, string>): string {
  for (const [tempId, realId] of Object.entries(idMap)) {
    if (url.includes(tempId)) {
      return url.replace(tempId, realId);
    }
  }
  return url;
}

async function removeMutation(queueId: number): Promise<void> {
  await withStore(STORE_MUTATIONS, "readwrite", (store) => store.delete(queueId));
}

async function updateMutation(item: OfflineMutation): Promise<void> {
  await withStore(STORE_MUTATIONS, "readwrite", (store) => store.put(item));
}

/**
 * Flush queued mutations sequentially in FIFO order when online.
 */
export async function flushOfflineQueue(): Promise<{
  synced: number;
  failed: number;
  remaining: number;
  idMap: Record<string, string>;
}> {
  if (activeFlushPromise) return activeFlushPromise;

  activeFlushPromise = (async () => {
    const idMap: Record<string, string> = {};
    let synced = 0;
    let failed = 0;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const remaining = await getPendingMutationCount();
      return { synced, failed, remaining, idMap };
    }

    const userKey = getCurrentUserKey();
    const allItems = await getAllQueuedMutations();
    const userItems = allItems.filter((item) => item.userKey === userKey);

    if (userItems.length === 0) {
      await emitOfflineState();
      return { synced, failed, remaining: 0, idMap };
    }

    isCurrentlySyncing = true;
    await emitOfflineState();

    try {
      for (const item of userItems) {
        if (typeof item.queueId !== "number") continue;

        const targetUrl = replaceTempIdInUrl(item.url, idMap);
        if (targetUrl !== item.url) {
          await updateMutation({ ...item, url: targetUrl });
        }

        try {
          const res = await authFetch(targetUrl, {
            method: item.method,
            headers: item.body ? { "Content-Type": "application/json" } : {},
            ...(item.body ? { body: item.body } : {}),
          });

          if (res.ok) {
            if (item.method === "POST" && item.tempId) {
              try {
                const json = (await res.json()) as { data?: { id?: string } };
                if (json?.data?.id) {
                  idMap[item.tempId] = json.data.id;
                }
              } catch {
                // Ignore JSON parse issues on non-JSON responses
              }
            }
            await removeMutation(item.queueId);
            synced++;
          } else if (res.status === 404 || res.status === 400) {
            // Item no longer exists or permanently invalid; drop to prevent head-of-line blocking
            await removeMutation(item.queueId);
            failed++;
          } else {
            // Transient server error; stop flushing and retry later
            failed++;
            break;
          }
        } catch {
          // Network dropped mid-flush; stop and preserve remaining queue
          failed++;
          break;
        }
      }
    } finally {
      isCurrentlySyncing = false;
      await emitOfflineState();
    }

    const remaining = await getPendingMutationCount();
    if (synced > 0 && typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(TASKS_SYNCED_EVENT, { detail: { synced, idMap } })
      );
    }

    return { synced, failed, remaining, idMap };
  })();

  try {
    return await activeFlushPromise;
  } finally {
    activeFlushPromise = null;
  }
}

/**
 * Perform a task API mutation with automatic IndexedDB queueing when offline
 * or when a network error prevents reaching the server.
 */
export async function resilientTaskMutation<T = unknown>(
  url: string,
  options: {
    method: "POST" | "PATCH" | "DELETE";
    body?: unknown;
    tempId?: string | undefined;
  }
): Promise<ResilientFetchResult<T>> {
  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  if (isOffline) {
    await enqueueMutation({
      method: options.method,
      url,
      body: options.body,
      tempId: options.tempId,
    });
    return { ok: true, status: 202, offlineQueued: true };
  }

  try {
    const res = await authFetch(url, {
      method: options.method,
      headers: typeof options.body !== "undefined" ? { "Content-Type": "application/json" } : {},
      ...(typeof options.body !== "undefined" ? { body: JSON.stringify(options.body) } : {}),
    });

    const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        offlineQueued: false,
        error: json?.error || `Permintaan gagal (${res.status}).`,
      };
    }

    return {
      ok: true,
      status: res.status,
      offlineQueued: false,
      ...(json ? { data: json } : {}),
    };
  } catch {
    // Network unreachable: queue mutation locally so optimistic UI persists
    await enqueueMutation({
      method: options.method,
      url,
      body: options.body,
      tempId: options.tempId,
    });
    return { ok: true, status: 202, offlineQueued: true };
  }
}

/**
 * Fetch tasks from server and cache snapshot; fall back to IndexedDB snapshot when offline.
 */
export async function fetchTasksWithFallback(): Promise<{
  tasks: Task[];
  fromCache: boolean;
} | null> {
  try {
    const res = await authFetch("/api/tasks");
    if (res.ok) {
      const json = (await res.json()) as { success?: boolean; data?: Task[] };
      if (json.success && Array.isArray(json.data)) {
        void saveTasksSnapshot(json.data);
        return { tasks: json.data, fromCache: false };
      }
    }
  } catch {
    // Fall back to cached snapshot below
  }

  const cached = await loadTasksSnapshot();
  return cached ? { tasks: cached, fromCache: true } : null;
}

/**
 * Attach global browser & service-worker listeners once to trigger automatic sync.
 */
export function initOfflineSyncListeners(): void {
  if (typeof window === "undefined" || listenersInitialized) return;
  listenersInitialized = true;

  window.addEventListener("online", () => {
    void emitOfflineState();
    void flushOfflineQueue();
  });

  window.addEventListener("offline", () => {
    void emitOfflineState();
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data?.type === "PANGENGET_TRIGGER_SYNC") {
        void flushOfflineQueue();
      }
    });
  }

  void emitOfflineState();
  if (typeof navigator !== "undefined" && navigator.onLine) {
    void flushOfflineQueue();
  }
}
