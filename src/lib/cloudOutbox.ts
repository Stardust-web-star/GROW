import {
  PoleData,
  CableSpan,
  MaintenanceWorkOrder,
  UserAccount,
  RowTreeInspection,
  KmzUploadHistoryRecord
} from '../types';
import {
  AppSyncState,
  saveRowTreeToCloud,
  saveRowTreesBatchToCloud,
  deleteRowTreeFromCloud,
  deleteRowTreesBatchFromCloud,
  savePoleToCloud,
  savePolesBatchToCloud,
  deletePoleFromCloud,
  deletePolesBatchFromCloud,
  saveSpanToCloud,
  saveSpansBatchToCloud,
  deleteSpanFromCloud,
  deleteSpansBatchFromCloud,
  saveSpkToCloud,
  deleteSpkFromCloud,
  saveUserToCloud,
  deleteUserFromCloud,
  saveKmzUploadHistoryToCloud,
  deleteKmzUploadHistoryFromCloud,
  saveAppStateToCloud,
  saveMasterSnapshotChunksToCloud,
  publishMasterSnapshotToCloud,
  clearAllCollectionDocsFromCloud,
  isQuotaExceededError
} from './firebase';
import { idbGet, idbSet } from './localDb';
import { safeLocalGet, safeLocalSet } from './safeStorage';

const OUTBOX_STORAGE_KEY = 'grow_cloud_sync_outbox_v1';

export type OutboxOp =
  | { key: string; type: 'saveRowTree'; payload: RowTreeInspection; createdAt: number; attempts: number }
  | { key: string; type: 'saveRowTreesBatch'; payload: RowTreeInspection[]; createdAt: number; attempts: number }
  | { key: string; type: 'deleteRowTree'; payload: { id: string }; createdAt: number; attempts: number }
  | { key: string; type: 'deleteRowTreesBatch'; payload: string[]; createdAt: number; attempts: number }
  | { key: string; type: 'savePole'; payload: PoleData; createdAt: number; attempts: number }
  | { key: string; type: 'savePolesBatch'; payload: PoleData[]; createdAt: number; attempts: number }
  | { key: string; type: 'deletePole'; payload: { id: string }; createdAt: number; attempts: number }
  | { key: string; type: 'deletePolesBatch'; payload: string[]; createdAt: number; attempts: number }
  | { key: string; type: 'saveSpan'; payload: CableSpan; createdAt: number; attempts: number }
  | { key: string; type: 'saveSpansBatch'; payload: CableSpan[]; createdAt: number; attempts: number }
  | { key: string; type: 'deleteSpan'; payload: { id: string }; createdAt: number; attempts: number }
  | { key: string; type: 'deleteSpansBatch'; payload: string[]; createdAt: number; attempts: number }
  | { key: string; type: 'saveSpk'; payload: MaintenanceWorkOrder; createdAt: number; attempts: number }
  | { key: string; type: 'deleteSpk'; payload: { id: string }; createdAt: number; attempts: number }
  | { key: string; type: 'saveUser'; payload: UserAccount; createdAt: number; attempts: number }
  | { key: string; type: 'deleteUser'; payload: { id: string }; createdAt: number; attempts: number }
  | { key: string; type: 'saveKmzHistory'; payload: KmzUploadHistoryRecord; createdAt: number; attempts: number }
  | { key: string; type: 'deleteKmzHistory'; payload: { id: string }; createdAt: number; attempts: number }
  | { key: string; type: 'saveAppState'; payload: Partial<AppSyncState>; createdAt: number; attempts: number }
  | {
      key: string;
      type: 'saveMasterSnapshot';
      payload: { version: string; poles: PoleData[]; spans: CableSpan[] };
      createdAt: number;
      attempts: number;
    }
  | {
      key: string;
      type: 'publishMasterSnapshot';
      payload: {
        masterSnapshot: { version: string; poles: PoleData[]; spans: CableSpan[] };
        appState: Partial<AppSyncState>;
      };
      createdAt: number;
      attempts: number;
    }
  | {
      key: string;
      type: 'clearCollection';
      payload: { collectionName: 'poles' | 'spans' | 'spks' | 'master_chunks' };
      createdAt: number;
      attempts: number;
    };

export type NewOutboxOp =
  | { key: string; type: 'saveRowTree'; payload: RowTreeInspection }
  | { key: string; type: 'saveRowTreesBatch'; payload: RowTreeInspection[] }
  | { key: string; type: 'deleteRowTree'; payload: { id: string } }
  | { key: string; type: 'deleteRowTreesBatch'; payload: string[] }
  | { key: string; type: 'savePole'; payload: PoleData }
  | { key: string; type: 'savePolesBatch'; payload: PoleData[] }
  | { key: string; type: 'deletePole'; payload: { id: string } }
  | { key: string; type: 'deletePolesBatch'; payload: string[] }
  | { key: string; type: 'saveSpan'; payload: CableSpan }
  | { key: string; type: 'saveSpansBatch'; payload: CableSpan[] }
  | { key: string; type: 'deleteSpan'; payload: { id: string } }
  | { key: string; type: 'deleteSpansBatch'; payload: string[] }
  | { key: string; type: 'saveSpk'; payload: MaintenanceWorkOrder }
  | { key: string; type: 'deleteSpk'; payload: { id: string } }
  | { key: string; type: 'saveUser'; payload: UserAccount }
  | { key: string; type: 'deleteUser'; payload: { id: string } }
  | { key: string; type: 'saveKmzHistory'; payload: KmzUploadHistoryRecord }
  | { key: string; type: 'deleteKmzHistory'; payload: { id: string } }
  | { key: string; type: 'saveAppState'; payload: Partial<AppSyncState> }
  | {
      key: string;
      type: 'saveMasterSnapshot';
      payload: { version: string; poles: PoleData[]; spans: CableSpan[] };
    }
  | {
      key: string;
      type: 'publishMasterSnapshot';
      payload: {
        masterSnapshot: { version: string; poles: PoleData[]; spans: CableSpan[] };
        appState: Partial<AppSyncState>;
      };
    }
  | {
      key: string;
      type: 'clearCollection';
      payload: { collectionName: 'poles' | 'spans' | 'spks' | 'master_chunks' };
    };

export interface OutboxStatus {
  pendingCount: number;
  isFlushing: boolean;
  lastFlushError: string | null;
  quotaBlocked: boolean;
}

const QUOTA_COOLDOWN_MS = 60_000;

let queue: OutboxOp[] = [];
let hydrated = false;
let isFlushing = false;
let lastFlushError: string | null = null;
let quotaBlocked = false;
let lastQuotaBlockedAt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let initializedListeners = false;

const statusListeners = new Set<(status: OutboxStatus) => void>();

function getStatus(): OutboxStatus {
  return {
    pendingCount: queue.length,
    isFlushing,
    lastFlushError,
    quotaBlocked
  };
}

function notifyStatusListeners() {
  const s = getStatus();
  statusListeners.forEach((cb) => {
    try {
      cb(s);
    } catch {}
  });
}

async function persistQueue() {
  try {
    await idbSet(OUTBOX_STORAGE_KEY, queue);
  } catch {}
  try {
    // Keep lightweight fallback snapshot in localStorage when small enough
    const serialized = JSON.stringify(queue);
    if (serialized.length <= 1_500_000) {
      safeLocalSet(OUTBOX_STORAGE_KEY, serialized);
    }
  } catch {}
  notifyStatusListeners();
}

export async function hydrateOutbox(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  try {
    const idbList = await idbGet<OutboxOp[]>(OUTBOX_STORAGE_KEY);
    if (Array.isArray(idbList) && idbList.length > 0) {
      queue = mergeOutboxLists(queue, idbList);
      notifyStatusListeners();
      return;
    }
  } catch {}
  try {
    const raw = safeLocalGet(OUTBOX_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        queue = mergeOutboxLists(queue, parsed);
        notifyStatusListeners();
      }
    }
  } catch {}
}

function mergeOutboxLists(a: OutboxOp[], b: OutboxOp[]): OutboxOp[] {
  const map = new Map<string, OutboxOp>();
  for (const item of [...b, ...a]) {
    if (!item?.key) continue;
    const prev = map.get(item.key);
    if (!prev) {
      map.set(item.key, item);
    } else if (item.type === 'saveAppState' && prev.type === 'saveAppState') {
      map.set(item.key, {
        ...item,
        payload: { ...prev.payload, ...item.payload },
        createdAt: Math.max(prev.createdAt, item.createdAt)
      });
    } else {
      map.set(item.key, item.createdAt >= prev.createdAt ? item : prev);
    }
  }
  return Array.from(map.values()).sort((x, y) => x.createdAt - y.createdAt);
}

function upsertQueueItem(op: NewOutboxOp): Promise<void> {
  const now = Date.now();
  const nextItem: OutboxOp = { ...(op as any), createdAt: now, attempts: 0 };
  const idx = queue.findIndex((q) => q.key === op.key);

  if (idx >= 0) {
    const prev = queue[idx];
    if (op.type === 'saveAppState' && prev.type === 'saveAppState') {
      queue[idx] = {
        key: op.key,
        type: 'saveAppState',
        payload: { ...prev.payload, ...op.payload },
        createdAt: now,
        attempts: 0
      };
    } else {
      queue[idx] = nextItem;
    }
  } else {
    queue.push(nextItem);
  }
  const persistPromise = persistQueue();
  scheduleRetry(quotaBlocked ? QUOTA_COOLDOWN_MS : 15_000);
  return persistPromise;
}

function removeQueueKey(key: string) {
  const prevLen = queue.length;
  if (prevLen === 0) return;
  queue = queue.filter((q) => q.key !== key);
  if (queue.length !== prevLen) {
    void persistQueue();
  }
}

async function executeOutboxOp(op: OutboxOp): Promise<void> {
  switch (op.type) {
    case 'saveRowTree':
      await saveRowTreeToCloud(op.payload);
      return;
    case 'saveRowTreesBatch':
      await saveRowTreesBatchToCloud(op.payload);
      return;
    case 'deleteRowTree':
      await deleteRowTreeFromCloud(op.payload.id);
      return;
    case 'deleteRowTreesBatch':
      await deleteRowTreesBatchFromCloud(op.payload);
      return;
    case 'savePole':
      await savePoleToCloud(op.payload);
      return;
    case 'savePolesBatch':
      await savePolesBatchToCloud(op.payload);
      return;
    case 'deletePole':
      await deletePoleFromCloud(op.payload.id);
      return;
    case 'deletePolesBatch':
      await deletePolesBatchFromCloud(op.payload);
      return;
    case 'saveSpan':
      await saveSpanToCloud(op.payload);
      return;
    case 'saveSpansBatch':
      await saveSpansBatchToCloud(op.payload);
      return;
    case 'deleteSpan':
      await deleteSpanFromCloud(op.payload.id);
      return;
    case 'deleteSpansBatch':
      await deleteSpansBatchFromCloud(op.payload);
      return;
    case 'saveSpk':
      await saveSpkToCloud(op.payload);
      return;
    case 'deleteSpk':
      await deleteSpkFromCloud(op.payload.id);
      return;
    case 'saveUser':
      await saveUserToCloud(op.payload);
      return;
    case 'deleteUser':
      await deleteUserFromCloud(op.payload.id);
      return;
    case 'saveKmzHistory':
      await saveKmzUploadHistoryToCloud(op.payload);
      return;
    case 'deleteKmzHistory':
      await deleteKmzUploadHistoryFromCloud(op.payload.id);
      return;
    case 'saveAppState':
      await saveAppStateToCloud(op.payload);
      return;
    case 'saveMasterSnapshot':
      await saveMasterSnapshotChunksToCloud(op.payload.version, op.payload.poles, op.payload.spans);
      return;
    case 'publishMasterSnapshot':
      await publishMasterSnapshotToCloud(op.payload.masterSnapshot, op.payload.appState);
      return;
    case 'clearCollection':
      await clearAllCollectionDocsFromCloud(op.payload.collectionName);
      return;
  }
}

function scheduleRetry(delayMs: number) {
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (queue.length === 0) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      void flushCloudOutbox();
    } else {
      scheduleRetry(30_000);
    }
  }, delayMs);
}

/**
 * Write-ahead durable outbox: records the operation to persistent local storage BEFORE
 * attempting the Firestore write so closing/refreshing the browser or switching apps mid-flight
 * never loses mutations across PC/laptop/mobile devices.
 */
export async function executeWithOutbox(op: NewOutboxOp): Promise<boolean> {
  ensureOutboxAutoFlushListeners();
  await hydrateOutbox();
  const fullOp: OutboxOp = { ...(op as any), createdAt: Date.now(), attempts: 0 };

  // Write-ahead persist first so mid-flight page close or 1.5s race cutoff never drops an update
  await upsertQueueItem(op);

  // If browser already reports offline or daily quota cooldown is active, keep safely queued
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  if (quotaBlocked && Date.now() - lastQuotaBlockedAt < QUOTA_COOLDOWN_MS) {
    return false;
  }

  try {
    await executeOutboxOp(fullOp);
    removeQueueKey(op.key);
    lastFlushError = null;
    quotaBlocked = false;
    lastQuotaBlockedAt = 0;
    notifyStatusListeners();
    return true;
  } catch (err) {
    lastFlushError = err instanceof Error ? err.message : String(err);
    quotaBlocked = isQuotaExceededError(err);
    if (quotaBlocked) {
      lastQuotaBlockedAt = Date.now();
    }
    const target = queue.find((q) => q.key === op.key);
    if (target) {
      target.attempts += 1;
    }
    scheduleRetry(quotaBlocked ? QUOTA_COOLDOWN_MS : 10_000);
    notifyStatusListeners();
    return false;
  }
}

export async function flushCloudOutbox(forceIgnoreQuotaCooldown = false): Promise<{
  flushed: number;
  remaining: number;
  quotaBlocked: boolean;
}> {
  await hydrateOutbox();
  if (isFlushing || queue.length === 0) {
    return { flushed: 0, remaining: queue.length, quotaBlocked };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { flushed: 0, remaining: queue.length, quotaBlocked };
  }
  if (quotaBlocked && !forceIgnoreQuotaCooldown && Date.now() - lastQuotaBlockedAt < QUOTA_COOLDOWN_MS) {
    return { flushed: 0, remaining: queue.length, quotaBlocked };
  }

  isFlushing = true;
  if (forceIgnoreQuotaCooldown) {
    quotaBlocked = false;
    lastQuotaBlockedAt = 0;
  }
  notifyStatusListeners();

  let flushed = 0;
  try {
    const snapshot = [...queue];
    for (const item of snapshot) {
      try {
        await executeOutboxOp(item);
        removeQueueKey(item.key);
        flushed++;
        lastFlushError = null;
        quotaBlocked = false;
        lastQuotaBlockedAt = 0;
      } catch (err) {
        lastFlushError = err instanceof Error ? err.message : String(err);
        if (isQuotaExceededError(err)) {
          quotaBlocked = true;
          lastQuotaBlockedAt = Date.now();
          break;
        }
        const target = queue.find((q) => q.key === item.key);
        if (target) {
          target.attempts += 1;
        }
        // Stop early if network went down mid-flush
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          break;
        }
      }
    }
    await persistQueue();
  } finally {
    isFlushing = false;
    notifyStatusListeners();
    if (queue.length > 0) {
      scheduleRetry(quotaBlocked ? 120_000 : 25_000);
    }
  }

  return { flushed, remaining: queue.length, quotaBlocked };
}

export function subscribeToOutboxStatus(listener: (status: OutboxStatus) => void): () => void {
  ensureOutboxAutoFlushListeners();
  void hydrateOutbox();
  statusListeners.add(listener);
  listener(getStatus());
  return () => {
    statusListeners.delete(listener);
  };
}

export function getOutboxStatus(): OutboxStatus {
  return getStatus();
}

export function getPendingOutboxIds(): {
  rowTreeSaveIds: Set<string>;
  poleSaveIds: Set<string>;
  spanSaveIds: Set<string>;
  spkSaveIds: Set<string>;
  historySaveIds: Set<string>;
  hasAppState: boolean;
} {
  const rowTreeSaveIds = new Set<string>();
  const poleSaveIds = new Set<string>();
  const spanSaveIds = new Set<string>();
  const spkSaveIds = new Set<string>();
  const historySaveIds = new Set<string>();
  let hasAppState = false;

  for (const op of queue) {
    if (op.type === 'saveAppState' || op.type === 'publishMasterSnapshot') {
      hasAppState = true;
    }
    if (op.type === 'saveRowTree' && op.payload?.id) rowTreeSaveIds.add(op.payload.id);
    if (op.type === 'saveRowTreesBatch') {
      for (const t of op.payload) {
        if (t?.id) rowTreeSaveIds.add(t.id);
      }
    }
    if (op.type === 'savePole' && op.payload?.id) poleSaveIds.add(op.payload.id.toLowerCase());
    if (op.type === 'savePolesBatch') {
      for (const p of op.payload) {
        if (p?.id) poleSaveIds.add(p.id.toLowerCase());
      }
    }
    if (op.type === 'saveSpan' && op.payload?.id) spanSaveIds.add(op.payload.id.toLowerCase());
    if (op.type === 'saveSpansBatch') {
      for (const s of op.payload) {
        if (s?.id) spanSaveIds.add(s.id.toLowerCase());
      }
    }
    if (op.type === 'saveSpk' && op.payload?.id) spkSaveIds.add(op.payload.id);
    if (op.type === 'saveKmzHistory' && op.payload?.id) historySaveIds.add(op.payload.id);
  }

  return { rowTreeSaveIds, poleSaveIds, spanSaveIds, spkSaveIds, historySaveIds, hasAppState };
}

export function ensureOutboxAutoFlushListeners() {
  if (initializedListeners || typeof window === 'undefined') return;
  initializedListeners = true;

  const triggerFlush = () => {
    if (queue.length > 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      void flushCloudOutbox();
    }
  };

  window.addEventListener('online', triggerFlush);
  window.addEventListener('focus', triggerFlush);
  window.addEventListener('pageshow', triggerFlush);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        triggerFlush();
      }
    });
  }

  // Initial hydrate & flush after boot
  void hydrateOutbox().then(() => {
    if (queue.length > 0) {
      scheduleRetry(1500);
    }
  });
}
