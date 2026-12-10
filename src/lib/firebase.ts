import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  persistentSingleTabManager,
  memoryLocalCache,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getCountFromServer,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  setDoc,
  deleteDoc,
  deleteField,
  writeBatch,
  Firestore
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { PoleData, CableSpan, MaintenanceWorkOrder, UserAccount, RowTreeInspection, KmzUploadHistoryRecord } from '../types';
import { safeLocalGet, safeLocalSet } from './safeStorage';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface SyncDiagnostics {
  cloudReachable: boolean;
  quotaExceeded: boolean;
  persistenceMode: 'indexeddb' | 'memory';
  lastSyncSuccessAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
}

const syncDiagnostics: SyncDiagnostics = {
  cloudReachable: true,
  quotaExceeded: false,
  persistenceMode: 'indexeddb',
  lastSyncSuccessAt: null,
  lastError: null,
  lastErrorAt: null,
};

const diagnosticListeners = new Set<(diag: SyncDiagnostics) => void>();

function emitDiagnostics() {
  const snapshot = { ...syncDiagnostics };
  diagnosticListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {}
  });
}

export function getSyncDiagnostics(): SyncDiagnostics {
  return { ...syncDiagnostics };
}

export function subscribeToSyncDiagnostics(listener: (diag: SyncDiagnostics) => void): () => void {
  diagnosticListeners.add(listener);
  listener({ ...syncDiagnostics });
  return () => {
    diagnosticListeners.delete(listener);
  };
}

export function markCloudSyncSuccess() {
  syncDiagnostics.cloudReachable = true;
  syncDiagnostics.quotaExceeded = false;
  syncDiagnostics.lastError = null;
  syncDiagnostics.lastSyncSuccessAt = new Date().toISOString();
  emitDiagnostics();
}

export function markCloudSyncFailure(error: unknown) {
  const msg = error instanceof Error ? error.message : String(error);
  const quota = isQuotaExceededError(error);
  if (quota) {
    syncDiagnostics.quotaExceeded = true;
  }
  if (quota || isNetworkOrOfflineError(error)) {
    syncDiagnostics.cloudReachable = false;
  }
  syncDiagnostics.lastError = msg.slice(0, 220);
  syncDiagnostics.lastErrorAt = new Date().toISOString();
  emitDiagnostics();
}

export function isQuotaExceededError(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  if (code === 'resource-exhausted') return true;
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return msg.includes('quota limit exceeded') || msg.includes('quota exceeded') || msg.includes('resource-exhausted');
}

export function isNetworkOrOfflineError(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'aborted') return true;
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('failed to get document') ||
    msg.includes('network') ||
    msg.includes('unavailable') ||
    msg.includes('transport errored')
  );
}

function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  markCloudSyncFailure(error);
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function handleListenerError(
  error: unknown,
  operationType: OperationType,
  path: string,
  onError?: (err: any) => void
) {
  markCloudSyncFailure(error);
  if (onError) onError(error);
  if (isQuotaExceededError(error)) {
    console.warn(`[Firestore Quota] Subscription paused for "${path}": daily read quota exceeded.`);
    return;
  }
  const code = (error as { code?: string })?.code;
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  if (code === 'permission-denied') {
    throw new Error(JSON.stringify(errInfo));
  }
}

// Initialize Firebase App & Resilient Cross-Device Firestore
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

function createResilientFirestore(): Firestore {
  const dbId = firebaseConfig.firestoreDatabaseId;
  if (typeof window !== 'undefined') {
    const hasIndexedDb = typeof window.indexedDB !== 'undefined';
    const hasBroadcastChannel = typeof (window as any).BroadcastChannel === 'function';

    if (hasIndexedDb) {
      try {
        const tabManager = hasBroadcastChannel
          ? persistentMultipleTabManager()
          : persistentSingleTabManager({ forceOwnership: true });
        const instance = initializeFirestore(
          app,
          {
            experimentalAutoDetectLongPolling: true,
            localCache: persistentLocalCache({ tabManager })
          },
          dbId
        );
        syncDiagnostics.persistenceMode = 'indexeddb';
        return instance;
      } catch (persistErr) {
        console.warn('[Firebase] Persistent IndexedDB cache unavailable, falling back to memory cache:', persistErr);
      }
    }

    syncDiagnostics.persistenceMode = 'memory';
    try {
      return initializeFirestore(
        app,
        {
          experimentalAutoDetectLongPolling: true,
          localCache: memoryLocalCache()
        },
        dbId
      );
    } catch {
      return getFirestore(app, dbId);
    }
  }
  syncDiagnostics.persistenceMode = 'memory';
  return getFirestore(app, dbId);
}

export const db = createResilientFirestore();
export const auth = getAuth(app);

// Test Connection (called after login or manual recovery, avoiding pre-login Firestore quota consumption)
export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    markCloudSyncSuccess();
    console.log('[Firebase] Connected to Firestore database:', firebaseConfig.firestoreDatabaseId);
  } catch (error) {
    if (isQuotaExceededError(error) || isNetworkOrOfflineError(error)) {
      markCloudSyncFailure(error);
      console.warn('[Firebase] Initial server check offline/limited; continuing with cached & auto-retry sync.');
    } else {
      console.log('[Firebase] Connection validated.');
    }
  }
}

export type MasterDatasetMode = 'default' | 'custom' | 'cleared';

// Global App Sync State interface
export interface AppSyncState {
  id: string;
  masterName?: string;
  masterNotes?: string;
  masterMode?: MasterDatasetMode;
  masterCleared?: boolean;
  masterClearedAt?: string;
  masterUpdatedAt?: string;
  masterDatasetReplacedAt?: string;
  masterVersion?: string;
  masterPolesChunkCount?: number;
  masterSpansChunkCount?: number;
  rowTreesUpdatedAt?: string;
  rowTreesCount?: number;
  lastUpdated: string;
  lastAction?: string;
  lastSource?: string;
  totalPolesCount?: number;
  totalSpansCount?: number;
  deletedPoleIds?: string[];
  deletedSpanIds?: string[];
  deletedRowTreeIds?: string[];
  deletedHistoryIds?: string[];
  feederColors?: string;
  baselineAllGreenV1?: boolean;
  petugasRowSeededV1?: boolean;
}

export type SystemMetaState = AppSyncState;

export interface MasterChunkDoc {
  id: string;
  version: string;
  kind: 'poles' | 'spans';
  index: number;
  total: number;
  items: Array<Record<string, any>>;
  updatedAt: string;
}

export function getCurrentEnvironmentTag(): string {
  if (typeof window === 'undefined') return 'Node Server';
  const host = window.location.hostname;
  if (host.includes('vercel.app')) return 'Dashboard Vercel';
  if (host.includes('run.app') || host.includes('aistudio')) return 'Dashboard Google AI Studio';
  if (host.includes('localhost') || host === '127.0.0.1') return 'Localhost / Dev Server';
  return `Host: ${host}`;
}

export async function touchSystemMeta(meta: Partial<SystemMetaState>) {
  return saveAppStateToCloud(meta);
}

export interface SubscriptionMeta {
  fromCache: boolean;
  incremental?: boolean;
}

export interface IncrementalSubscriptionOptions {
  sinceUpdatedAt?: string | null;
  maxDocs?: number;
}

// Real-time synchronization listeners (bounded & incremental to protect daily read quota across devices)
export function subscribeToPoles(
  onUpdate: (poles: PoleData[], meta?: SubscriptionMeta) => void,
  onError?: (err: any) => void,
  options?: IncrementalSubscriptionOptions
) {
  const path = 'poles';
  const isIncremental = Boolean(options?.sinceUpdatedAt);
  const maxDocs = options?.maxDocs ?? 6000;
  const q = isIncremental
    ? query(collection(db, path), where('updatedAt', '>=', options!.sinceUpdatedAt!), limit(maxDocs))
    : query(collection(db, path), limit(maxDocs));

  return onSnapshot(
    q,
    (snapshot) => {
      const poles: PoleData[] = [];
      snapshot.forEach((d) => {
        poles.push(d.data() as PoleData);
      });
      if (!snapshot.metadata.fromCache) {
        markCloudSyncSuccess();
      }
      onUpdate(poles, { fromCache: snapshot.metadata.fromCache, incremental: isIncremental });
    },
    (error) => {
      handleListenerError(error, OperationType.GET, path, onError);
    }
  );
}

export function subscribeToSpans(
  onUpdate: (spans: CableSpan[], meta?: SubscriptionMeta) => void,
  onError?: (err: any) => void,
  options?: IncrementalSubscriptionOptions
) {
  const path = 'spans';
  const isIncremental = Boolean(options?.sinceUpdatedAt);
  const maxDocs = options?.maxDocs ?? 6000;
  const q = isIncremental
    ? query(collection(db, path), where('updatedAt', '>=', options!.sinceUpdatedAt!), limit(maxDocs))
    : query(collection(db, path), limit(maxDocs));

  return onSnapshot(
    q,
    (snapshot) => {
      const spans: CableSpan[] = [];
      snapshot.forEach((d) => {
        spans.push(d.data() as CableSpan);
      });
      if (!snapshot.metadata.fromCache) {
        markCloudSyncSuccess();
      }
      onUpdate(spans, { fromCache: snapshot.metadata.fromCache, incremental: isIncremental });
    },
    (error) => {
      handleListenerError(error, OperationType.GET, path, onError);
    }
  );
}

export function subscribeToSpks(
  onUpdate: (spks: MaintenanceWorkOrder[], meta?: SubscriptionMeta) => void,
  onError?: (err: any) => void,
  options?: { maxDocs?: number }
) {
  const path = 'spks';
  const q = query(collection(db, path), limit(options?.maxDocs ?? 500));
  return onSnapshot(
    q,
    (snapshot) => {
      const spks: MaintenanceWorkOrder[] = [];
      snapshot.forEach((d) => {
        spks.push(d.data() as MaintenanceWorkOrder);
      });
      if (!snapshot.metadata.fromCache) {
        markCloudSyncSuccess();
      }
      onUpdate(spks, { fromCache: snapshot.metadata.fromCache });
    },
    (error) => {
      handleListenerError(error, OperationType.GET, path, onError);
    }
  );
}

export function subscribeToUsers(
  onUpdate: (users: UserAccount[]) => void,
  onError?: (err: any) => void
) {
  const path = 'users';
  const q = query(collection(db, path), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const users: UserAccount[] = [];
      snapshot.forEach((d) => {
        users.push(d.data() as UserAccount);
      });
      if (!snapshot.metadata.fromCache) {
        markCloudSyncSuccess();
      }
      onUpdate(users);
    },
    (error) => {
      handleListenerError(error, OperationType.GET, path, onError);
    }
  );
}

export function subscribeToRowTrees(
  onUpdate: (trees: RowTreeInspection[], meta?: SubscriptionMeta) => void,
  onError?: (err: any) => void,
  options?: IncrementalSubscriptionOptions
) {
  const path = 'row_trees';
  const isIncremental = Boolean(options?.sinceUpdatedAt);
  const maxDocs = options?.maxDocs ?? (isIncremental ? 1200 : 2000);
  const q = isIncremental
    ? query(collection(db, path), where('updatedAt', '>=', options!.sinceUpdatedAt!), limit(maxDocs))
    : query(collection(db, path), limit(maxDocs));

  return onSnapshot(
    q,
    (snapshot) => {
      const trees: RowTreeInspection[] = [];
      snapshot.forEach((d) => {
        trees.push(d.data() as RowTreeInspection);
      });
      trees.sort((a, b) => (b.updatedAt || b.waktu || '').localeCompare(a.updatedAt || a.waktu || ''));
      if (!snapshot.metadata.fromCache) {
        markCloudSyncSuccess();
      }
      onUpdate(trees, { fromCache: snapshot.metadata.fromCache, incremental: isIncremental });
    },
    (error) => {
      handleListenerError(error, OperationType.GET, path, onError);
    }
  );
}

export function subscribeToAppState(
  onUpdate: (state: AppSyncState | null, meta?: SubscriptionMeta) => void,
  onError?: (err: any) => void
) {
  const path = 'app_state/global';
  return onSnapshot(
    doc(db, 'app_state', 'global'),
    (snapshot) => {
      if (!snapshot.metadata.fromCache) {
        markCloudSyncSuccess();
      }
      if (snapshot.exists()) {
        onUpdate(snapshot.data() as AppSyncState, { fromCache: snapshot.metadata.fromCache });
      } else {
        onUpdate(null, { fromCache: snapshot.metadata.fromCache });
      }
    },
    (error) => {
      handleListenerError(error, OperationType.GET, path, onError);
    }
  );
}

export function subscribeToKmzUploadHistory(
  onUpdate: (records: KmzUploadHistoryRecord[], meta?: SubscriptionMeta) => void,
  onError?: (err: any) => void,
  options?: { maxDocs?: number }
) {
  const path = 'kmz_upload_history';
  const q = query(collection(db, path), limit(options?.maxDocs ?? 400));
  return onSnapshot(
    q,
    (snapshot) => {
      const records: KmzUploadHistoryRecord[] = [];
      snapshot.forEach((d) => {
        records.push(d.data() as KmzUploadHistoryRecord);
      });
      records.sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
      if (!snapshot.metadata.fromCache) {
        markCloudSyncSuccess();
      }
      onUpdate(records, { fromCache: snapshot.metadata.fromCache });
    },
    (error) => {
      handleListenerError(error, OperationType.GET, path, onError);
    }
  );
}

export async function countCollectionInCloud(collectionName: string): Promise<number | null> {
  try {
    const snap = await getCountFromServer(collection(db, collectionName));
    markCloudSyncSuccess();
    return snap.data().count;
  } catch (error) {
    markCloudSyncFailure(error);
    return null;
  }
}

export async function fetchAllRowTreesFromCloud(maxDocs = 2000): Promise<RowTreeInspection[] | null> {
  try {
    const snap = await getDocs(query(collection(db, 'row_trees'), limit(maxDocs)));
    const trees: RowTreeInspection[] = [];
    snap.forEach((d) => {
      trees.push(d.data() as RowTreeInspection);
    });
    trees.sort((a, b) => (b.updatedAt || b.waktu || '').localeCompare(a.updatedAt || a.waktu || ''));
    markCloudSyncSuccess();
    return trees;
  } catch (error) {
    markCloudSyncFailure(error);
    return null;
  }
}

export function cleanFirestoreId(rawId: string | undefined, fallbackPrefix = 'DOC'): string {
  const cleaned = String(rawId || `${fallbackPrefix}-${Date.now()}`)
    .trim()
    .replace(/[^a-zA-Z0-9_\-\.]/g, '_')
    .slice(0, 128);
  return cleaned || `${fallbackPrefix}-${Date.now()}`.slice(0, 128);
}

function clampCoord(val: number, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

/**
 * Recursively remove undefined and null properties from objects/arrays so Firestore
 * never stores explicit null values on optional fields or trips strict type rules.
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return null as any;
  }
  if (Array.isArray(data)) {
    return data
      .filter((item) => item !== undefined && item !== null)
      .map((item) => sanitizeForFirestore(item)) as any;
  }
  if (typeof data === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [key, val] of Object.entries(data)) {
      if (val !== undefined && val !== null) {
        cleaned[key] = sanitizeForFirestore(val);
      }
    }
    return cleaned as T;
  }
  return data;
}

function safeFiniteNumber(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

function preparePoleDoc(pole: PoleData, fallbackUpdatedAt: string): { id: string; data: Record<string, any>; bytes: number } {
  const cleanId = cleanFirestoreId(pole.id, 'POLE');
  const cleanPhotos = (Array.isArray(pole.photos) ? pole.photos : [])
    .filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 160000)
    .slice(0, 5);
  const cleanPhotoUrl =
    typeof pole.photoUrl === 'string' && pole.photoUrl.length > 0 && pole.photoUrl.length <= 500000
      ? pole.photoUrl
      : cleanPhotos[0];

  const { autoCriticalByTree: _ignored, ...cleanPole } = pole;
  let dataToSave: Record<string, any> = sanitizeForFirestore({
    ...cleanPole,
    id: cleanId,
    code: String(cleanPole.code || cleanId).slice(0, 128),
    feeder: String(cleanPole.feeder || 'FEEDER PASSO').slice(0, 128),
    lat: clampCoord(cleanPole.lat, -90, 90, -3.6285),
    lng: clampCoord(cleanPole.lng, -180, 180, 128.2321),
    locationName: cleanPole.locationName ? String(cleanPole.locationName).slice(0, 256) : undefined,
    material: cleanPole.material ? String(cleanPole.material).slice(0, 32) : undefined,
    heightMeters: safeFiniteNumber(cleanPole.heightMeters),
    installationYear: safeFiniteNumber(cleanPole.installationYear),
    clearanceDistanceMeters: safeFiniteNumber(cleanPole.clearanceDistanceMeters),
    physicalCondition: cleanPole.physicalCondition ? String(cleanPole.physicalCondition).slice(0, 64) : undefined,
    clearanceStatus: cleanPole.clearanceStatus ? String(cleanPole.clearanceStatus).slice(0, 128) : undefined,
    clearanceObject: cleanPole.clearanceObject ? String(cleanPole.clearanceObject).slice(0, 128) : undefined,
    spkStatus: cleanPole.spkStatus ? String(cleanPole.spkStatus).slice(0, 64) : undefined,
    notes: cleanPole.notes ? String(cleanPole.notes).slice(0, 2000) : undefined,
    photoUrl: cleanPhotoUrl,
    photos: cleanPhotos.length > 0 ? cleanPhotos : undefined,
    updatedAt: String(cleanPole.updatedAt || fallbackUpdatedAt).slice(0, 64)
  });

  let bytes = JSON.stringify(dataToSave).length;
  if (bytes > 820_000 && Array.isArray(dataToSave.inspectionHistory)) {
    dataToSave = {
      ...dataToSave,
      inspectionHistory: dataToSave.inspectionHistory.map((rec: any) =>
        rec && typeof rec === 'object' ? sanitizeForFirestore({ ...rec, photoUrl: undefined }) : rec
      )
    };
    bytes = JSON.stringify(dataToSave).length;
  }
  if (bytes > 820_000 && cleanPhotos.length > 1) {
    for (let keep = cleanPhotos.length - 1; keep >= 1 && bytes > 820_000; keep--) {
      dataToSave = sanitizeForFirestore({
        ...dataToSave,
        photos: cleanPhotos.slice(0, keep),
        photoUrl: cleanPhotos[0]
      });
      bytes = JSON.stringify(dataToSave).length;
    }
  }
  if (bytes > 880_000) {
    dataToSave = sanitizeForFirestore({
      ...dataToSave,
      photos: undefined,
      photoUrl: undefined
    });
    bytes = JSON.stringify(dataToSave).length;
  }

  return { id: cleanId, data: dataToSave, bytes };
}

function prepareSpanDoc(span: CableSpan, fallbackUpdatedAt: string): { id: string; data: Record<string, any>; bytes: number } {
  const cleanId = cleanFirestoreId(span.id, 'SPAN');
  const { autoCriticalByTree: _ignored, ...cleanSpan } = span;
  const dataToSave = sanitizeForFirestore({
    ...cleanSpan,
    id: cleanId,
    fromPoleId: String(cleanSpan.fromPoleId || '').slice(0, 128),
    toPoleId: String(cleanSpan.toPoleId || '').slice(0, 128),
    feeder: cleanSpan.feeder ? String(cleanSpan.feeder).slice(0, 128) : undefined,
    conductorType: cleanSpan.conductorType ? String(cleanSpan.conductorType).slice(0, 128) : undefined,
    cableCondition: cleanSpan.cableCondition ? String(cleanSpan.cableCondition).slice(0, 128) : undefined,
    violationType: cleanSpan.violationType ? String(cleanSpan.violationType).slice(0, 128) : undefined,
    notes: cleanSpan.notes ? String(cleanSpan.notes).slice(0, 2000) : undefined,
    photoUrl: cleanSpan.photoUrl ? String(cleanSpan.photoUrl).slice(0, 500000) : undefined,
    lengthMeters: safeFiniteNumber(cleanSpan.lengthMeters) ?? 0,
    clearanceMeters: safeFiniteNumber(cleanSpan.clearanceMeters) ?? 0,
    treeDistanceMeters: safeFiniteNumber(cleanSpan.treeDistanceMeters),
    buildingDistanceMeters: safeFiniteNumber(cleanSpan.buildingDistanceMeters),
    hasViolation: typeof cleanSpan.hasViolation === 'boolean' ? cleanSpan.hasViolation : Boolean(cleanSpan.hasViolation),
    updatedAt: String(cleanSpan.updatedAt || fallbackUpdatedAt).slice(0, 64)
  });
  return { id: cleanId, data: dataToSave, bytes: JSON.stringify(dataToSave).length };
}

function prepareRowTreeDoc(tree: RowTreeInspection, fallbackNowIso: string): { id: string; data: Record<string, any>; bytes: number } | null {
  const latNum = Number(tree.lat);
  const lngNum = Number(tree.lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null;

  const cleanId = cleanFirestoreId(tree.id, 'TREE-KMZ');
  const rawBefore =
    Array.isArray(tree.evidenSebelumList) && tree.evidenSebelumList.length > 0
      ? tree.evidenSebelumList
      : tree.evidenSebelum
        ? [tree.evidenSebelum]
        : [];
  const rawAfter =
    Array.isArray(tree.evidenSesudahList) && tree.evidenSesudahList.length > 0
      ? tree.evidenSesudahList
      : tree.evidenSesudah
        ? [tree.evidenSesudah]
        : [];

  let beforeList = rawBefore
    .filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 160000)
    .slice(0, 5);
  let afterList = rawAfter
    .filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 160000)
    .slice(0, 5);

  const buildPayload = (bList: string[], aList: string[]) =>
    sanitizeForFirestore({
      id: cleanId,
      itemCategory:
        tree.itemCategory === 'konstruksi'
          ? 'konstruksi'
          : tree.itemCategory === 'pohon'
            ? 'pohon'
            : undefined,
      waktu: String(tree.waktu || fallbackNowIso).slice(0, 64),
      penyulang: String(tree.penyulang || '-').slice(0, 128),
      section: String(tree.section || '-').slice(0, 256),
      pohon: String(tree.pohon || '-').slice(0, 128),
      lat: clampCoord(latNum, -90, 90, -3.6285),
      lng: clampCoord(lngNum, -180, 180, 128.2321),
      evidenSebelumList: bList,
      evidenSesudahList: aList,
      inspektor: String(tree.inspektor || 'Inspektor 1').slice(0, 64),
      eksekutor: String(tree.eksekutor || 'Tim Putih').slice(0, 64),
      keteranganEksekusi:
        tree.keteranganEksekusi === 'Sudah Eksekusi' ? 'Sudah Eksekusi' : 'Belum Eksekusi',
      catatan: tree.catatan ? String(tree.catatan).slice(0, 1000) : undefined,
      createdByUserId: tree.createdByUserId ? String(tree.createdByUserId).slice(0, 64) : undefined,
      createdAt: String(tree.createdAt || fallbackNowIso).slice(0, 64),
      updatedAt: String(tree.updatedAt || fallbackNowIso).slice(0, 64)
    });

  let dataToSave = buildPayload(beforeList, afterList);
  let bytes = JSON.stringify(dataToSave).length;

  // Enforce strict < 840KB safety ceiling so Firestore 1MB limit never rejects 5+5 photo records
  while (bytes > 840_000 && (beforeList.length > 1 || afterList.length > 1)) {
    if (beforeList.length >= afterList.length && beforeList.length > 1) {
      beforeList = beforeList.slice(0, beforeList.length - 1);
    } else if (afterList.length > 1) {
      afterList = afterList.slice(0, afterList.length - 1);
    }
    dataToSave = buildPayload(beforeList, afterList);
    bytes = JSON.stringify(dataToSave).length;
  }

  return { id: cleanId, data: dataToSave, bytes };
}

// Direct cloud mutation methods
export async function savePoleToCloud(pole: PoleData) {
  const prepared = preparePoleDoc(pole, new Date().toISOString());
  const path = `poles/${prepared.id}`;
  try {
    await setDoc(doc(db, 'poles', prepared.id), prepared.data, { merge: true });
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] ✅ Pole ${prepared.id} saved to cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePolesBatchToCloud(poles: PoleData[]) {
  if (!poles || poles.length === 0) return;
  const path = 'poles';
  const MAX_BATCH_DOCS = 100;
  const MAX_BATCH_BYTES = 1_500_000;
  try {
    const nowIso = new Date().toISOString();
    const preparedDocs = poles.map((p) => preparePoleDoc(p, nowIso));

    const chunks: Array<typeof preparedDocs> = [];
    let currentChunk: typeof preparedDocs = [];
    let currentBytes = 0;
    for (const item of preparedDocs) {
      if (
        currentChunk.length > 0 &&
        (currentChunk.length >= MAX_BATCH_DOCS || currentBytes + item.bytes > MAX_BATCH_BYTES)
      ) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentBytes = 0;
      }
      currentChunk.push(item);
      currentBytes += item.bytes;
    }
    if (currentChunk.length > 0) chunks.push(currentChunk);

    for (const chunk of chunks) {
      try {
        const batch = writeBatch(db);
        for (const item of chunk) {
          batch.set(doc(db, 'poles', item.id), item.data, { merge: true });
        }
        await batch.commit();
      } catch (chunkErr) {
        if (isQuotaExceededError(chunkErr)) {
          throw chunkErr;
        }
        let anySucceeded = false;
        let lastErr: unknown = chunkErr;
        for (const item of chunk) {
          try {
            await setDoc(doc(db, 'poles', item.id), item.data, { merge: true });
            anySucceeded = true;
          } catch (docErr) {
            lastErr = docErr;
            if (isQuotaExceededError(docErr)) throw docErr;
          }
        }
        if (!anySucceeded) {
          throw lastErr;
        }
      }
    }
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] ✅ Batch saved ${poles.length} poles to cloud (${chunks.length} chunks).`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSpansBatchToCloud(spans: CableSpan[]) {
  if (!spans || spans.length === 0) return;
  const path = 'spans';
  try {
    const nowIso = new Date().toISOString();
    const BATCH_LIMIT = 250;
    for (let i = 0; i < spans.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      const chunk = spans.slice(i, i + BATCH_LIMIT);
      for (const span of chunk) {
        const prepared = prepareSpanDoc(span, nowIso);
        batch.set(doc(db, 'spans', prepared.id), prepared.data, { merge: true });
      }
      await batch.commit();
    }
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] ✅ Batch saved ${spans.length} spans to cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePoleFromCloud(poleId: string) {
  const cleanId = cleanFirestoreId(poleId, 'POLE');
  const path = `poles/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'poles', cleanId));
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🗑️ Pole ${cleanId} deleted from cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deletePolesBatchFromCloud(poleIds: string[]) {
  if (!poleIds || poleIds.length === 0) return;
  const path = 'poles';
  try {
    const BATCH_LIMIT = 350;
    for (let i = 0; i < poleIds.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      const chunk = poleIds.slice(i, i + BATCH_LIMIT);
      for (const id of chunk) {
        const cleanId = cleanFirestoreId(id, 'POLE');
        if (cleanId) {
          batch.delete(doc(db, 'poles', cleanId));
        }
      }
      await batch.commit();
    }
    markCloudSyncSuccess();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSpanToCloud(span: CableSpan) {
  const prepared = prepareSpanDoc(span, new Date().toISOString());
  const path = `spans/${prepared.id}`;
  try {
    const dataToSave: Record<string, any> = { ...prepared.data };
    if (!span.violationType) {
      dataToSave.violationType = deleteField();
    }
    await setDoc(doc(db, 'spans', prepared.id), dataToSave, { merge: true });
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] ✅ Cable Span ${prepared.id} saved to cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSpanFromCloud(spanId: string) {
  const cleanId = cleanFirestoreId(spanId, 'SPAN');
  const path = `spans/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'spans', cleanId));
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🗑️ Cable Span ${cleanId} deleted from cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteSpansBatchFromCloud(spanIds: string[]) {
  if (!spanIds || spanIds.length === 0) return;
  const path = 'spans';
  try {
    const BATCH_LIMIT = 350;
    for (let i = 0; i < spanIds.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      const chunk = spanIds.slice(i, i + BATCH_LIMIT);
      for (const id of chunk) {
        const cleanId = cleanFirestoreId(id, 'SPAN');
        if (cleanId) {
          batch.delete(doc(db, 'spans', cleanId));
        }
      }
      await batch.commit();
    }
    markCloudSyncSuccess();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSpkToCloud(spk: MaintenanceWorkOrder) {
  const cleanId = cleanFirestoreId(spk.id, 'SPK');
  const path = `spks/${cleanId}`;
  try {
    const dataToSave = sanitizeForFirestore({
      ...spk,
      id: cleanId,
      spkNumber: String(spk.spkNumber || cleanId).slice(0, 128),
      poleId: String(spk.poleId || '-').slice(0, 128),
      status: String(spk.status || 'Disetujui').slice(0, 64),
      locationName: spk.locationName ? String(spk.locationName).slice(0, 256) : undefined,
      issueType: spk.issueType ? String(spk.issueType).slice(0, 128) : undefined,
      priority: spk.priority ? String(spk.priority).slice(0, 64) : undefined,
      assignedTeam: spk.assignedTeam ? String(spk.assignedTeam).slice(0, 128) : undefined,
      aiRecommendation: spk.aiRecommendation ? String(spk.aiRecommendation).slice(0, 2000) : undefined,
      updatedAt: new Date().toISOString().slice(0, 64)
    });
    await setDoc(doc(db, 'spks', cleanId), dataToSave, { merge: true });
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] ✅ SPK ${cleanId} saved to cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSpkFromCloud(spkId: string) {
  const cleanId = cleanFirestoreId(spkId, 'SPK');
  const path = `spks/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'spks', cleanId));
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🗑️ SPK ${cleanId} deleted from cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveUserToCloud(user: UserAccount) {
  const cleanId = cleanFirestoreId(user.id, 'USR');
  const path = `users/${cleanId}`;
  try {
    const dataToSave = sanitizeForFirestore({
      ...user,
      id: cleanId,
      userId: String(user.userId || cleanId).slice(0, 64),
      name: String(user.name || cleanId).slice(0, 128),
      role: String(user.role || 'Petugas Yantek').slice(0, 64),
      status: String(user.status || 'Aktif').slice(0, 32),
      unit: user.unit ? String(user.unit).slice(0, 128) : undefined,
      email: user.email ? String(user.email).slice(0, 128) : undefined,
      password: user.password ? String(user.password).slice(0, 128) : undefined
    });
    await setDoc(doc(db, 'users', cleanId), dataToSave, { merge: true });
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] ✅ User ${cleanId} saved to cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserFromCloud(userId: string) {
  const cleanId = cleanFirestoreId(userId, 'USR');
  const path = `users/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', cleanId));
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🗑️ User ${cleanId} deleted from cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveRowTreeToCloud(tree: RowTreeInspection) {
  const nowIso = new Date().toISOString();
  const prepared = prepareRowTreeDoc(
    { ...tree, updatedAt: tree.updatedAt || nowIso, createdAt: tree.createdAt || nowIso },
    nowIso
  );
  if (!prepared) return;
  const path = `row_trees/${prepared.id}`;
  try {
    const dataToSave: Record<string, any> = {
      ...prepared.data,
      // Explicitly remove cleared optional fields and legacy duplicates
      catatan: prepared.data.catatan ? prepared.data.catatan : deleteField(),
      evidenSebelum: deleteField(),
      evidenSesudah: deleteField()
    };
    await setDoc(doc(db, 'row_trees', prepared.id), dataToSave, { merge: true });
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🌳 RowTree ${prepared.id} saved to cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRowTreeFromCloud(treeId: string) {
  const cleanId = cleanFirestoreId(treeId, 'TREE');
  const path = `row_trees/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'row_trees', cleanId));
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🗑️ RowTree ${cleanId} deleted from cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteRowTreesBatchFromCloud(treeIds: string[]) {
  if (!treeIds || treeIds.length === 0) return;
  const path = 'row_trees';
  try {
    const BATCH_LIMIT = 350;
    for (let i = 0; i < treeIds.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      const chunk = treeIds.slice(i, i + BATCH_LIMIT);
      for (const id of chunk) {
        const cleanId = cleanFirestoreId(id, 'TREE');
        if (cleanId) {
          batch.delete(doc(db, 'row_trees', cleanId));
        }
      }
      await batch.commit();
    }
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🗑️ Batch deleted ${treeIds.length} RowTree points from cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveRowTreesBatchToCloud(trees: RowTreeInspection[]) {
  if (!trees || trees.length === 0) return;
  const path = 'row_trees';
  const MAX_BATCH_DOCS = 100;
  const MAX_BATCH_BYTES = 1_500_000;
  try {
    const nowIso = new Date().toISOString();
    const preparedDocs: Array<{ id: string; data: Record<string, any>; bytes: number }> = [];

    for (const tree of trees) {
      const prepared = prepareRowTreeDoc(tree, nowIso);
      if (prepared) preparedDocs.push(prepared);
    }

    const chunks: Array<typeof preparedDocs> = [];
    let currentChunk: typeof preparedDocs = [];
    let currentBytes = 0;
    for (const item of preparedDocs) {
      if (
        currentChunk.length > 0 &&
        (currentChunk.length >= MAX_BATCH_DOCS || currentBytes + item.bytes > MAX_BATCH_BYTES)
      ) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentBytes = 0;
      }
      currentChunk.push(item);
      currentBytes += item.bytes;
    }
    if (currentChunk.length > 0) chunks.push(currentChunk);

    for (const chunk of chunks) {
      try {
        const batch = writeBatch(db);
        for (const item of chunk) {
          batch.set(doc(db, 'row_trees', item.id), item.data, { merge: true });
        }
        await batch.commit();
      } catch (chunkErr) {
        if (isQuotaExceededError(chunkErr)) {
          throw chunkErr;
        }
        let anySucceeded = false;
        let lastErr: unknown = chunkErr;
        for (const item of chunk) {
          try {
            await setDoc(doc(db, 'row_trees', item.id), item.data, { merge: true });
            anySucceeded = true;
          } catch (docErr) {
            lastErr = docErr;
            if (isQuotaExceededError(docErr)) throw docErr;
          }
        }
        if (!anySucceeded) {
          throw lastErr;
        }
      }
    }
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🌳 Batch saved ${preparedDocs.length} RowTree points to cloud (${chunks.length} chunks).`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveKmzUploadHistoryToCloud(record: KmzUploadHistoryRecord) {
  const cleanId = cleanFirestoreId(record.id, 'UPL');
  const path = `kmz_upload_history/${cleanId}`;
  try {
    const dataToSave = sanitizeForFirestore({
      id: cleanId,
      fileName: String(record.fileName || 'Uploaded.kmz').slice(0, 256),
      fileSizeBytes: typeof record.fileSizeBytes === 'number' ? Math.max(0, record.fileSizeBytes) : undefined,
      targetType:
        record.targetType === 'pohon'
          ? 'pohon'
          : record.targetType === 'konstruksi'
            ? 'konstruksi'
            : record.targetType === 'kabel'
              ? 'kabel'
              : 'tiang',
      importMode:
        record.importMode === 'master'
          ? 'master'
          : record.importMode === 'pohon'
            ? 'pohon'
            : record.importMode === 'konstruksi'
              ? 'konstruksi'
              : record.importMode === 'kabel'
                ? 'kabel'
                : 'gabung',
      pointsCount: Math.max(0, Number(record.pointsCount || 0)),
      spansCount: Math.max(0, Number(record.spansCount || 0)),
      photosCount: typeof record.photosCount === 'number' ? Math.max(0, record.photosCount) : undefined,
      feederSummary: record.feederSummary ? String(record.feederSummary).slice(0, 512) : undefined,
      uploadedByUserId: record.uploadedByUserId ? String(record.uploadedByUserId).slice(0, 64) : undefined,
      uploadedByName: record.uploadedByName ? String(record.uploadedByName).slice(0, 128) : undefined,
      uploadedAt: String(record.uploadedAt || new Date().toISOString()).slice(0, 64),
      notes: record.notes ? String(record.notes).slice(0, 512) : undefined
    });
    await setDoc(doc(db, 'kmz_upload_history', cleanId), dataToSave, { merge: true });
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 📁 Upload history ${cleanId} saved to cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteKmzUploadHistoryFromCloud(historyId: string) {
  const cleanId = cleanFirestoreId(historyId, 'UPL');
  const path = `kmz_upload_history/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'kmz_upload_history', cleanId));
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🗑️ Upload history ${cleanId} deleted from cloud.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAppStateToCloud(state: Partial<AppSyncState>) {
  const path = 'app_state/global';
  try {
    const cleanDeletedPoles = Array.isArray(state.deletedPoleIds)
      ? Array.from(new Set(state.deletedPoleIds.filter(Boolean))).slice(-500)
      : undefined;
    const cleanDeletedSpans = Array.isArray(state.deletedSpanIds)
      ? Array.from(new Set(state.deletedSpanIds.filter(Boolean))).slice(-1000)
      : undefined;
    const cleanDeletedRowTrees = Array.isArray(state.deletedRowTreeIds)
      ? Array.from(new Set(state.deletedRowTreeIds.filter(Boolean))).slice(-1000)
      : undefined;
    const cleanDeletedHistories = Array.isArray(state.deletedHistoryIds)
      ? Array.from(new Set(state.deletedHistoryIds.filter(Boolean))).slice(-500)
      : undefined;

    const dataToSave = sanitizeForFirestore({
      ...state,
      id: 'global',
      masterName: state.masterName !== undefined ? String(state.masterName).slice(0, 128) : undefined,
      masterNotes: state.masterNotes !== undefined ? String(state.masterNotes).slice(0, 1000) : undefined,
      masterClearedAt: state.masterClearedAt !== undefined ? String(state.masterClearedAt).slice(0, 64) : undefined,
      masterUpdatedAt: state.masterUpdatedAt !== undefined ? String(state.masterUpdatedAt).slice(0, 64) : undefined,
      masterVersion: state.masterVersion !== undefined ? String(state.masterVersion).slice(0, 64) : undefined,
      lastAction: state.lastAction !== undefined ? String(state.lastAction).slice(0, 256) : undefined,
      lastSource: state.lastSource !== undefined ? String(state.lastSource).slice(0, 128) : undefined,
      feederColors: state.feederColors !== undefined ? String(state.feederColors).slice(0, 10000) : undefined,
      deletedPoleIds: cleanDeletedPoles,
      deletedSpanIds: cleanDeletedSpans,
      deletedRowTreeIds: cleanDeletedRowTrees,
      deletedHistoryIds: cleanDeletedHistories,
      lastUpdated: (state.lastUpdated || new Date().toISOString()).slice(0, 64)
    });
    await setDoc(doc(db, 'app_state', 'global'), dataToSave, { merge: true });
    markCloudSyncSuccess();
    console.log('[Firestore Sync] 🔄 App state ledger updated in cloud.');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function makeMasterChunkId(version: string, kind: 'poles' | 'spans', index: number): string {
  const safeVer = cleanFirestoreId(version, 'V').slice(0, 64);
  return `m_${safeVer}_${kind}_${index}`.slice(0, 128);
}

function buildCompactMasterChunks(
  version: string,
  kind: 'poles' | 'spans',
  rawItems: Array<PoleData | CableSpan>,
  nowIso: string
): MasterChunkDoc[] {
  const MAX_ITEMS_PER_CHUNK = 400;
  const MAX_BYTES_PER_CHUNK = 580_000;
  const normalizedItems = rawItems.map((item) => {
    if (kind === 'poles') {
      const p = preparePoleDoc(item as PoleData, nowIso).data;
      // Keep chunk compact even if a pole has huge photos
      if (JSON.stringify(p).length > 180_000) {
        const { photos: _ps, photoUrl: _pu, inspectionHistory: _ih, ...compact } = p;
        return compact;
      }
      return p;
    }
    return prepareSpanDoc(item as CableSpan, nowIso).data;
  });

  const groups: Array<Array<Record<string, any>>> = [];
  let current: Array<Record<string, any>> = [];
  let currentBytes = 0;

  for (const item of normalizedItems) {
    const itemBytes = JSON.stringify(item).length + 2;
    if (
      current.length > 0 &&
      (current.length >= MAX_ITEMS_PER_CHUNK || currentBytes + itemBytes > MAX_BYTES_PER_CHUNK)
    ) {
      groups.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(item);
    currentBytes += itemBytes;
  }
  if (current.length > 0) {
    groups.push(current);
  }

  const total = Math.max(1, groups.length);
  return groups.map((items, index) => ({
    id: makeMasterChunkId(version, kind, index),
    version: String(version).slice(0, 64),
    kind,
    index,
    total,
    items,
    updatedAt: nowIso.slice(0, 64)
  }));
}

/**
 * Persists a custom/realigned Master Data snapshot in compact chunks (<600KB/doc)
 * so any PC, laptop, or mobile browser loads the full custom dataset in ~6-12 reads.
 */
export async function saveMasterSnapshotChunksToCloud(
  version: string,
  poles: PoleData[],
  spans: CableSpan[]
): Promise<{ version: string; polesChunkCount: number; spansChunkCount: number }> {
  const nowIso = new Date().toISOString();
  const safeVersion = cleanFirestoreId(version, 'MV').slice(0, 64);
  const poleChunks = buildCompactMasterChunks(safeVersion, 'poles', poles, nowIso);
  const spanChunks = buildCompactMasterChunks(safeVersion, 'spans', spans, nowIso);
  const allChunks = [...poleChunks, ...spanChunks];

  try {
    // Upload chunks with bounded concurrency (5 at a time) so large datasets complete in ~2-3s on mobile/PC
    const CONCURRENCY = 5;
    for (let i = 0; i < allChunks.length; i += CONCURRENCY) {
      const batchSlice = allChunks.slice(i, i + CONCURRENCY);
      await Promise.all(
        batchSlice.map((chunk) =>
          setDoc(doc(db, 'master_chunks', chunk.id), sanitizeForFirestore(chunk))
        )
      );
    }
    markCloudSyncSuccess();
    console.log(
      `[Firestore Sync] 📦 Saved custom Master Data snapshot ${safeVersion} (${poleChunks.length} pole chunks, ${spanChunks.length} span chunks).`
    );
    return {
      version: safeVersion,
      polesChunkCount: poleChunks.length,
      spansChunkCount: spanChunks.length
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'master_chunks');
    return {
      version: safeVersion,
      polesChunkCount: poleChunks.length,
      spansChunkCount: spanChunks.length
    };
  }
}

/**
 * Uploads compact Master Data chunks first and then atomically publishes app_state/global
 * with exact masterPolesChunkCount & masterSpansChunkCount so all devices pull in minimal reads.
 */
export async function publishMasterSnapshotToCloud(
  masterSnapshot: { version: string; poles: PoleData[]; spans: CableSpan[] },
  appState: Partial<AppSyncState>
): Promise<{ version: string; polesChunkCount: number; spansChunkCount: number }> {
  const result = await saveMasterSnapshotChunksToCloud(
    masterSnapshot.version,
    masterSnapshot.poles,
    masterSnapshot.spans
  );
  await saveAppStateToCloud({
    ...appState,
    masterVersion: result.version,
    masterPolesChunkCount: result.polesChunkCount,
    masterSpansChunkCount: result.spansChunkCount
  });
  return result;
}

export async function loadMasterSnapshotChunksFromCloud(
  version: string,
  polesChunkCount?: number,
  spansChunkCount?: number
): Promise<{ poles: PoleData[]; spans: CableSpan[] } | null> {
  const safeVersion = cleanFirestoreId(version, 'MV').slice(0, 64);
  if (!safeVersion) return null;

  try {
    const chunkDocs: MasterChunkDoc[] = [];

    if (
      typeof polesChunkCount === 'number' &&
      typeof spansChunkCount === 'number' &&
      (polesChunkCount > 0 || spansChunkCount > 0)
    ) {
      const reads: Promise<MasterChunkDoc | null>[] = [];
      for (let i = 0; i < polesChunkCount; i++) {
        reads.push(
          getDoc(doc(db, 'master_chunks', makeMasterChunkId(safeVersion, 'poles', i))).then((s) =>
            s.exists() ? (s.data() as MasterChunkDoc) : null
          )
        );
      }
      for (let i = 0; i < spansChunkCount; i++) {
        reads.push(
          getDoc(doc(db, 'master_chunks', makeMasterChunkId(safeVersion, 'spans', i))).then((s) =>
            s.exists() ? (s.data() as MasterChunkDoc) : null
          )
        );
      }
      const results = await Promise.all(reads);
      for (const item of results) {
        if (item) chunkDocs.push(item);
      }
    } else {
      const qSnap = await getDocs(
        query(collection(db, 'master_chunks'), where('version', '==', safeVersion))
      );
      qSnap.forEach((d) => {
        chunkDocs.push(d.data() as MasterChunkDoc);
      });
    }

    if (chunkDocs.length === 0) return null;

    const poleChunks = chunkDocs.filter((c) => c.kind === 'poles').sort((a, b) => a.index - b.index);
    const spanChunks = chunkDocs.filter((c) => c.kind === 'spans').sort((a, b) => a.index - b.index);

    const poles: PoleData[] = [];
    for (const c of poleChunks) {
      if (Array.isArray(c.items)) {
        for (const item of c.items) poles.push(item as PoleData);
      }
    }
    const spans: CableSpan[] = [];
    for (const c of spanChunks) {
      if (Array.isArray(c.items)) {
        for (const item of c.items) spans.push(item as CableSpan);
      }
    }
    markCloudSyncSuccess();
    return { poles, spans };
  } catch (error) {
    markCloudSyncFailure(error);
    console.warn('[Firestore Sync] Failed to load master chunks:', error);
    return null;
  }
}

export async function clearAllCollectionDocsFromCloud(collectionName: 'poles' | 'spans' | 'spks' | 'master_chunks') {
  try {
    const snap = await getDocs(collection(db, collectionName));
    if (snap.empty) return;
    const refs = snap.docs.map((d) => d.ref);
    const BATCH_LIMIT = 350;
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + BATCH_LIMIT)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
    markCloudSyncSuccess();
    console.log(`[Firestore Sync] 🧹 Cleared ${refs.length} docs from ${collectionName}.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, collectionName);
  }
}

/**
 * Passive on normal startup (bundled INITIAL_POLES/SPANS are already all-green,
 * avoiding 6,000+ wasted reads/writes on every new PC/laptop/phone!).
 * Only executes cloud normalization when explicitly triggered via force=true (e.g. Restore Data Bawaan).
 */
export async function ensureAllGreenBaselineInCloud(force: boolean = false): Promise<boolean> {
  if (!force) {
    try {
      if (safeLocalGet('grow_baseline_all_green_v1') !== 'true') {
        safeLocalSet('grow_baseline_all_green_v1', 'true');
      }
    } catch {}
    return false;
  }

  const stateRef = doc(db, 'app_state', 'global');
  const nowIso = new Date().toISOString();
  const [polesSnap, spansSnap, spksSnap] = await Promise.all([
    getDocs(collection(db, 'poles')),
    getDocs(collection(db, 'spans')),
    getDocs(collection(db, 'spks'))
  ]);

  const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  polesSnap.forEach((poleDoc) => {
    ops.push((batch) => {
      batch.delete(poleDoc.ref);
    });
  });

  spansSnap.forEach((spanDoc) => {
    ops.push((batch) => {
      batch.delete(spanDoc.ref);
    });
  });

  spksSnap.forEach((spkDoc) => {
    ops.push((batch) => {
      batch.delete(spkDoc.ref);
    });
  });

  const BATCH_LIMIT = 400;
  for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db);
    const chunk = ops.slice(i, i + BATCH_LIMIT);
    for (const applyOp of chunk) {
      applyOp(batch);
    }
    await batch.commit();
  }

  await setDoc(
    stateRef,
    {
      id: 'global',
      baselineAllGreenV1: true,
      lastUpdated: nowIso,
      lastAction: 'baseline_all_green_v1'
    },
    { merge: true }
  );
  safeLocalSet('grow_baseline_all_green_v1', 'true');
  markCloudSyncSuccess();

  console.log(
    `[Firestore Sync] ✅ Baseline all-green dipulihkan (${polesSnap.size} tiang override, ${spansSnap.size} kabel override, ${spksSnap.size} spk dibersihkan).`
  );
  return true;
}
