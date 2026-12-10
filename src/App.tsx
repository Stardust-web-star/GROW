import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { PoleData, CableSpan, MaintenanceWorkOrder, InspectionRecord, UserAccount, RowTreeInspection, KmzUploadHistoryRecord } from './types';
import { INITIAL_POLES, INITIAL_SPANS, INITIAL_SPKS } from './data/initialPoles';
import { applyPendingTreeCriticality } from './utils/treeProximity';
import { realignCableSpansByFeeder } from './utils/kmzParser';
import { Navbar } from './components/Navbar';
import { MapViewer } from './components/MapViewer';
import { RowTreeInspectionManager } from './components/RowTreeInspectionManager';
import { CableClearanceManager } from './components/CableClearanceManager';
import { AiPredictiveDashboard } from './components/AiPredictiveDashboard';
import { SpkManager } from './components/SpkManager';
import { KmzUploader } from './components/KmzUploader';
import { AddInspectionModal } from './components/AddInspectionModal';
import { FeederManagerDrawer } from './components/FeederManagerDrawer';
import { LoginScreen } from './components/LoginScreen';
import { UserManagement } from './components/UserManagement';
import { OfflineIndicator } from './components/OfflineIndicator';
import { FeederCombobox } from './components/FeederCombobox';
import { GeoLocationPermissionModal } from './components/GeoLocationPermissionModal';
import { WhatsAppReportModal, ReportCategory } from './components/WhatsAppReportModal';
import { Plus, X } from 'lucide-react';
import {
  subscribeToPoles,
  subscribeToSpans,
  subscribeToSpks,
  subscribeToRowTrees,
  subscribeToKmzUploadHistory,
  subscribeToAppState,
  subscribeToOutboxStatus,
  subscribeToSyncDiagnostics,
  getSyncDiagnostics,
  getPendingOutboxIds,
  executeWithOutbox,
  flushCloudOutbox,
  loadMasterSnapshotChunksFromCloud,
  countCollectionInCloud,
  fetchAllRowTreesFromCloud,
  ensureAllGreenBaselineInCloud,
  testConnection,
  mergePolesWithCloud,
  mergeSpansWithCloud,
  OutboxStatus
} from './lib/syncManager';
import { SystemMetaState, SyncDiagnostics } from './lib/firebase';
import { idbGet, idbSet } from './lib/localDb';
import {
  safeLocalGet,
  safeLocalSet,
  safeLocalRemove,
  safeSessionGet,
  safeSessionSet,
  safeSessionRemove,
  safeParseTimestampMs,
  settleAll
} from './lib/safeStorage';

const TAB_ORDER: Array<'map' | 'rowTrees' | 'clearance' | 'ai' | 'spk' | 'kmz' | 'users'> = [
  'map',
  'rowTrees',
  'clearance',
  'ai',
  'spk',
  'kmz',
  'users'
];

export default function App() {
  const [activeTab, setActiveTab] = useState<'map' | 'rowTrees' | 'clearance' | 'ai' | 'spk' | 'kmz' | 'users'>('map');
  const [tabDirection, setTabDirection] = useState<'forward' | 'backward'>('forward');
  const [visitedTabs, setVisitedTabs] = useState<Record<string, boolean>>({ map: true });

  // 7 Menit Inactivity Timeout (7 * 60 * 1000 = 420,000 ms)
  const INACTIVITY_TIMEOUT_MS = 7 * 60 * 1000;

  // Session Expired Message (shown on LoginScreen when timed out)
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);

  // Current Logged-in User Session (Stored in sessionStorage: auto-clears when tab/browser is closed)
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    try {
      // Purge any legacy localStorage persistence to ensure closed-tab logs out
      safeLocalRemove('grow_pln_user');

      const saved = safeSessionGet('grow_pln_user');
      const lastActive = safeSessionGet('grow_last_activity');
      if (saved) {
        if (lastActive) {
          const elapsed = Date.now() - parseInt(lastActive, 10);
          if (elapsed >= 7 * 60 * 1000) {
            safeSessionRemove('grow_pln_user');
            safeSessionRemove('grow_last_activity');
            return null;
          }
        }
        return JSON.parse(saved);
      }
    } catch (e) {
      console.error('Failed to parse saved user:', e);
    }
    return null;
  });

  // Logout Animation state
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // Geographic Location Access Request Modal State (matching user screenshot)
  const [showGeoModal, setShowGeoModal] = useState<boolean>(false);

  useEffect(() => {
    try {
      const disallowed = safeSessionGet('pln_geo_disallowed');
      const granted = safeLocalGet('pln_geo_permission');
      if (disallowed === 'true' || granted === 'granted') return;

      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' as PermissionName })
          .then((status) => {
            if (status.state === 'prompt') {
              setShowGeoModal(true);
            } else if (status.state === 'granted') {
              safeLocalSet('pln_geo_permission', 'granted');
            }
          })
          .catch(() => {
            setShowGeoModal(true);
          });
      } else {
        setShowGeoModal(true);
      }
    } catch {
      // Ignore
    }
  }, []);

  const handleLogout = useCallback((reason?: 'manual' | 'inactivity') => {
    setIsLoggingOut(true);
    setTimeout(() => {
      safeSessionRemove('grow_pln_user');
      safeSessionRemove('grow_last_activity');
      safeLocalRemove('grow_pln_user');
      setCurrentUser(null);
      setIsLoggingOut(false);
      setActiveTab('map');
      if (reason === 'inactivity') {
        setSessionExpiredMessage('Sesi Anda telah berakhir otomatis karena tidak ada interaksi selama 7 menit. Silakan login kembali.');
      } else {
        setSessionExpiredMessage(null);
      }
    }, 280);
  }, []);

  // 7-Minute Inactivity Auto-Logout Tracker
  useEffect(() => {
    if (!currentUser) return;

    // Stamp current interaction timestamp
    safeSessionSet('grow_last_activity', Date.now().toString());

    let timeoutId: any;

    const resetInactivityTimer = () => {
      safeSessionSet('grow_last_activity', Date.now().toString());
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        handleLogout('inactivity');
      }, INACTIVITY_TIMEOUT_MS);
    };

    // Initialize timer
    timeoutId = setTimeout(() => {
      handleLogout('inactivity');
    }, INACTIVITY_TIMEOUT_MS);

    // Track user interactions
    const interactionEvents = [
      'mousedown',
      'mousemove',
      'keydown',
      'scroll',
      'touchstart',
      'click',
      'wheel'
    ];

    let lastInteractionTimestamp = Date.now();
    const onUserInteraction = () => {
      const now = Date.now();
      // Throttle interaction event handling to max once per 2 seconds
      if (now - lastInteractionTimestamp > 2000) {
        lastInteractionTimestamp = now;
        resetInactivityTimer();
      }
    };

    interactionEvents.forEach(evt => {
      window.addEventListener(evt, onUserInteraction, { passive: true });
    });

    // Periodic check interval (handles tab sleep, backgrounding, or tab switching)
    const intervalId = setInterval(() => {
      const lastActive = safeSessionGet('grow_last_activity');
      if (lastActive) {
        const elapsed = Date.now() - parseInt(lastActive, 10);
        if (elapsed >= INACTIVITY_TIMEOUT_MS) {
          handleLogout('inactivity');
        }
      }
    }, 5000); // Check every 5 seconds

    return () => {
      clearTimeout(timeoutId);
      clearInterval(intervalId);
      interactionEvents.forEach(evt => {
        window.removeEventListener(evt, onUserInteraction);
      });
    };
  }, [currentUser, handleLogout]);

  const isPetugasRow = currentUser?.role === 'Petugas ROW';
  const normalizedUserId = (currentUser?.userId || '').trim().toLowerCase();
  const canAccessRowTreeMenu =
    normalizedUserId === 'petugasrow' ||
    normalizedUserId === '9925045zy' ||
    normalizedUserId === '8808008g';

  useEffect(() => {
    if (activeTab === 'rowTrees' && !canAccessRowTreeMenu) {
      setActiveTab('map');
      return;
    }
    if (isPetugasRow && activeTab !== 'map' && !(canAccessRowTreeMenu && activeTab === 'rowTrees')) {
      setActiveTab('map');
    }
  }, [isPetugasRow, canAccessRowTreeMenu, activeTab]);

  const tabPanelRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (activeTab !== 'map') {
      const panel = tabPanelRefs.current[activeTab];
      if (panel) {
        panel.scrollTop = 0;
      }
    }
  }, [activeTab]);

  const handleSelectTab = (tab: 'map' | 'rowTrees' | 'clearance' | 'ai' | 'spk' | 'kmz' | 'users') => {
    if (tab === 'rowTrees' && !canAccessRowTreeMenu) return;
    if (isPetugasRow && tab !== 'map' && !(canAccessRowTreeMenu && tab === 'rowTrees')) return;
    if (tab === activeTab) return;
    const prevIdx = TAB_ORDER.indexOf(activeTab);
    const nextIdx = TAB_ORDER.indexOf(tab);
    setTabDirection(nextIdx >= prevIdx ? 'forward' : 'backward');
    setVisitedTabs(prev => prev[tab] ? prev : { ...prev, [tab]: true });
    setActiveTab(tab);
  };

  const LOCAL_SPANS_STORAGE_KEY = 'grow_local_spans_cache';
  const DELETED_SPANS_STORAGE_KEY = 'grow_deleted_span_ids_cache';
  const LOCAL_POLES_STORAGE_KEY = 'grow_local_poles_cache';
  const DELETED_POLES_STORAGE_KEY = 'grow_deleted_pole_ids_cache';
  const MASTER_NAME_STORAGE_KEY = 'grow_master_name_cache';
  const MASTER_NOTES_STORAGE_KEY = 'grow_master_notes_cache';
  const MASTER_CLEARED_STORAGE_KEY = 'grow_master_cleared_cache';
  const MASTER_CLEARED_AT_STORAGE_KEY = 'grow_master_cleared_at_cache';
  const MASTER_UPDATED_AT_STORAGE_KEY = 'grow_master_updated_at_cache';
  const MASTER_DATASET_REPLACED_AT_STORAGE_KEY = 'grow_master_dataset_replaced_at_cache';
  const DELETED_HISTORY_IDS_STORAGE_KEY = 'grow_deleted_history_ids_cache';
  const DELETED_ROW_TREES_STORAGE_KEY = 'grow_deleted_row_tree_ids_cache';
  const HISTORY_LINKED_ITEMS_STORAGE_KEY = 'grow_history_linked_items_cache';
  const ROW_TREES_STORAGE_KEY = 'grow_row_trees_cache';
  const ROW_TREES_SYNC_CURSOR_KEY = 'grow_row_trees_sync_cursor';
  const KMZ_HISTORY_STORAGE_KEY = 'grow_kmz_upload_history_cache';
  const MASTER_MODE_STORAGE_KEY = 'grow_master_mode_cache';
  const MASTER_VERSION_STORAGE_KEY = 'grow_master_version_cache';
  const MASTER_SNAPSHOT_STORAGE_KEY = 'grow_master_poles_snapshot';
  const MASTER_HISTORY_ID = 'MASTER-DATA-UTAMA';
  const DEFAULT_MASTER_NAME = 'TITIK TIANG BGL.kml';
  const DEFAULT_MASTER_NOTES = 'Data Master Resmi PLN ULP Baguala (Google Earth Pro)';

  type HistoryLinkedItemsRecord = {
    treeIds?: string[];
    poleIds?: string[];
    spanIds?: string[];
    originalFileName?: string;
    uploadedAt?: string;
  };

  type MasterSnapshotRecord = {
    poles: PoleData[];
    spans: CableSpan[];
    masterName: string;
    masterNotes: string;
    masterCleared: boolean;
    masterMode?: 'default' | 'custom' | 'cleared';
    masterVersion?: string;
    updatedAt: string;
    datasetReplacedAt?: string;
  };

  const readJsonCache = <T,>(key: string, fallback: T): T => {
    try {
      const raw = safeLocalGet(key);
      if (raw) {
        return JSON.parse(raw) as T;
      }
    } catch {}
    return fallback;
  };

  const stripHeavyMediaForLocalStorage = (value: unknown): unknown => {
    if (!Array.isArray(value)) return value;
    return value.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const copy: Record<string, any> = { ...item };
      if (typeof copy.evidenSebelum === 'string' && copy.evidenSebelum.startsWith('data:image/')) {
        delete copy.evidenSebelum;
      }
      if (typeof copy.evidenSesudah === 'string' && copy.evidenSesudah.startsWith('data:image/')) {
        delete copy.evidenSesudah;
      }
      if (Array.isArray(copy.evidenSebelumList)) {
        copy.evidenSebelumList = copy.evidenSebelumList.filter(
          (u: unknown) => typeof u === 'string' && !u.startsWith('data:image/')
        );
      }
      if (Array.isArray(copy.evidenSesudahList)) {
        copy.evidenSesudahList = copy.evidenSesudahList.filter(
          (u: unknown) => typeof u === 'string' && !u.startsWith('data:image/')
        );
      }
      if (typeof copy.photoUrl === 'string' && copy.photoUrl.startsWith('data:image/')) {
        delete copy.photoUrl;
      }
      if (Array.isArray(copy.photos)) {
        copy.photos = copy.photos.filter(
          (u: unknown) => typeof u === 'string' && !u.startsWith('data:image/')
        );
      }
      if (Array.isArray(copy.inspectionHistory)) {
        copy.inspectionHistory = copy.inspectionHistory.map((h: any) => {
          if (!h || typeof h !== 'object') return h;
          if (typeof h.photoUrl === 'string' && h.photoUrl.startsWith('data:image/')) {
            const { photoUrl: _p, ...restH } = h;
            return restH;
          }
          return h;
        });
      }
      return copy;
    });
  };

  const writeJsonCache = (key: string, value: unknown) => {
    try {
      const ok = safeLocalSet(key, JSON.stringify(value));
      if (!ok && Array.isArray(value)) {
        safeLocalSet(key, JSON.stringify(stripHeavyMediaForLocalStorage(value)));
      }
    } catch {
      if (Array.isArray(value)) {
        try {
          safeLocalSet(key, JSON.stringify(stripHeavyMediaForLocalStorage(value)));
        } catch {}
      }
    }
  };

  const persistCache = (key: string, value: unknown): Promise<boolean> => {
    writeJsonCache(key, value);
    return idbSet(key, value);
  };

  const mergeRowTreesLists = useCallback(
    (
      primary: RowTreeInspection[],
      secondary: RowTreeInspection[],
      deletedIds: Set<string>
    ): RowTreeInspection[] => {
      const map = new Map<string, RowTreeInspection>();
      const upsert = (t: RowTreeInspection) => {
        if (!t?.id || deletedIds.has(t.id)) return;
        const existing = map.get(t.id);
        if (!existing) {
          map.set(t.id, t);
          return;
        }
        const existingMs = safeParseTimestampMs(existing.updatedAt || existing.createdAt || existing.waktu);
        const incomingMs = safeParseTimestampMs(t.updatedAt || t.createdAt || t.waktu);
        const winner = incomingMs > existingMs ? t : existing;
        const loser = incomingMs > existingMs ? existing : t;

        const winnerBefore =
          Array.isArray(winner.evidenSebelumList) && winner.evidenSebelumList.length > 0
            ? winner.evidenSebelumList
            : winner.evidenSebelum
              ? [winner.evidenSebelum]
              : [];
        const loserBefore =
          Array.isArray(loser.evidenSebelumList) && loser.evidenSebelumList.length > 0
            ? loser.evidenSebelumList
            : loser.evidenSebelum
              ? [loser.evidenSebelum]
              : [];
        const winnerAfter =
          Array.isArray(winner.evidenSesudahList) && winner.evidenSesudahList.length > 0
            ? winner.evidenSesudahList
            : winner.evidenSesudah
              ? [winner.evidenSesudah]
              : [];
        const loserAfter =
          Array.isArray(loser.evidenSesudahList) && loser.evidenSesudahList.length > 0
            ? loser.evidenSesudahList
            : loser.evidenSesudah
              ? [loser.evidenSesudah]
              : [];

        const mergedBefore = winnerBefore.length > 0 ? winnerBefore : loserBefore;
        const mergedAfter = winnerAfter.length > 0 ? winnerAfter : loserAfter;

        map.set(t.id, {
          ...loser,
          ...winner,
          evidenSebelumList: mergedBefore,
          evidenSebelum: winner.evidenSebelum || loser.evidenSebelum || mergedBefore[0],
          evidenSesudahList: mergedAfter,
          evidenSesudah: winner.evidenSesudah || loser.evidenSesudah || mergedAfter[0]
        });
      };

      for (const item of primary) upsert(item);
      for (const item of secondary) upsert(item);

      return Array.from(map.values()).sort((a, b) =>
        (b.updatedAt || b.createdAt || b.waktu || '').localeCompare(
          a.updatedAt || a.createdAt || a.waktu || ''
        )
      );
    },
    []
  );

  const mergePoleLists = useCallback(
    (primary: PoleData[], secondary: PoleData[], deletedIds: Set<string>): PoleData[] => {
      const map = new Map<string, PoleData>();
      const upsert = (p: PoleData) => {
        if (!p?.id) return;
        const idLower = p.id.toLowerCase();
        if (deletedIds.has(p.id) || deletedIds.has(idLower)) return;
        const existing = map.get(idLower);
        if (!existing) {
          map.set(idLower, p);
          return;
        }
        const existingMs = safeParseTimestampMs(existing.updatedAt);
        const incomingMs = safeParseTimestampMs(p.updatedAt);
        const winner = incomingMs >= existingMs ? p : existing;
        const loser = incomingMs >= existingMs ? existing : p;
        const winnerPhotos =
          Array.isArray(winner.photos) && winner.photos.length > 0
            ? winner.photos
            : winner.photoUrl
              ? [winner.photoUrl]
              : [];
        const loserPhotos =
          Array.isArray(loser.photos) && loser.photos.length > 0
            ? loser.photos
            : loser.photoUrl
              ? [loser.photoUrl]
              : [];
        const mergedPhotos = winnerPhotos.length > 0 ? winnerPhotos : loserPhotos;
        map.set(idLower, {
          ...loser,
          ...winner,
          photos: mergedPhotos.length > 0 ? mergedPhotos : undefined,
          photoUrl: winner.photoUrl || loser.photoUrl || mergedPhotos[0]
        });
      };
      for (const item of primary) upsert(item);
      for (const item of secondary) upsert(item);
      return Array.from(map.values());
    },
    []
  );

  const initialMasterCleared = useMemo(() => {
    return safeLocalGet(MASTER_CLEARED_STORAGE_KEY) === 'true';
  }, []);

  const initialMasterMode = useMemo<'default' | 'custom' | 'cleared'>(() => {
    const raw = safeLocalGet(MASTER_MODE_STORAGE_KEY);
    if (raw === 'custom' || raw === 'cleared' || raw === 'default') return raw;
    return initialMasterCleared ? 'cleared' : 'default';
  }, [initialMasterCleared]);

  const initialMasterVersion = useMemo(() => {
    return safeLocalGet(MASTER_VERSION_STORAGE_KEY) || '';
  }, []);

  const initialMasterName = useMemo(() => {
    const stored = safeLocalGet(MASTER_NAME_STORAGE_KEY);
    if (stored !== null) return stored;
    return initialMasterCleared ? '' : DEFAULT_MASTER_NAME;
  }, [initialMasterCleared]);

  const initialMasterNotes = useMemo(() => {
    const stored = safeLocalGet(MASTER_NOTES_STORAGE_KEY);
    if (stored !== null) return stored;
    return initialMasterCleared ? '' : DEFAULT_MASTER_NOTES;
  }, [initialMasterCleared]);

  const initialMasterClearedAt = useMemo(() => {
    return safeLocalGet(MASTER_CLEARED_AT_STORAGE_KEY) || '';
  }, []);

  const initialMasterUpdatedAt = useMemo(() => {
    return safeLocalGet(MASTER_UPDATED_AT_STORAGE_KEY) || '';
  }, []);

  const initialMasterDatasetReplacedAt = useMemo(() => {
    return safeLocalGet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY) || '';
  }, []);

  // Synchronization refs hydrated from localStorage so edits/deletes survive refresh & logout even offline/over quota
  const initialLocalPoles = useMemo(() => {
    const list = readJsonCache<PoleData[]>(LOCAL_POLES_STORAGE_KEY, []);
    return Array.isArray(list) ? list : [];
  }, []);
  const initialLocalSpans = useMemo(() => {
    const list = readJsonCache<CableSpan[]>(LOCAL_SPANS_STORAGE_KEY, []);
    return Array.isArray(list) ? list : [];
  }, []);
  const initialDeletedPoleIds = useMemo(() => {
    const list = readJsonCache<string[]>(DELETED_POLES_STORAGE_KEY, []);
    return new Set(Array.isArray(list) ? list.filter(Boolean) : []);
  }, []);
  const initialDeletedSpanIds = useMemo(() => {
    const list = readJsonCache<string[]>(DELETED_SPANS_STORAGE_KEY, []);
    return new Set(Array.isArray(list) ? list.filter(Boolean) : []);
  }, []);
  const initialDeletedHistoryIds = useMemo(() => {
    const list = readJsonCache<string[]>(DELETED_HISTORY_IDS_STORAGE_KEY, []);
    return new Set(Array.isArray(list) ? list.filter(Boolean) : []);
  }, []);
  const initialDeletedRowTreeIds = useMemo(() => {
    const list = readJsonCache<string[]>(DELETED_ROW_TREES_STORAGE_KEY, []);
    return new Set(Array.isArray(list) ? list.filter(Boolean) : []);
  }, []);
  const initialHistoryLinkedItems = useMemo(() => {
    const obj = readJsonCache<Record<string, HistoryLinkedItemsRecord>>(HISTORY_LINKED_ITEMS_STORAGE_KEY, {});
    return obj && typeof obj === 'object' ? obj : {};
  }, []);

  const basePolesRef = useRef<PoleData[]>(initialMasterCleared ? [] : INITIAL_POLES);
  const baseSpansRef = useRef<CableSpan[]>(initialMasterCleared ? [] : INITIAL_SPANS);
  const cloudPolesRef = useRef<PoleData[]>([]);
  const cloudSpansRef = useRef<CableSpan[]>([]);
  const localPolesRef = useRef<PoleData[]>(initialLocalPoles);
  const localSpansRef = useRef<CableSpan[]>(initialLocalSpans);
  const localDeletedPoleIdsRef = useRef<Set<string>>(new Set(initialDeletedPoleIds));
  const localDeletedSpanIdsRef = useRef<Set<string>>(new Set(initialDeletedSpanIds));
  const deletedPoleIdsRef = useRef<Set<string>>(new Set(initialDeletedPoleIds));
  const deletedSpanIdsRef = useRef<Set<string>>(new Set(initialDeletedSpanIds));
  const deletedHistoryIdsRef = useRef<Set<string>>(new Set(initialDeletedHistoryIds));
  const deletedRowTreeIdsRef = useRef<Set<string>>(new Set(initialDeletedRowTreeIds));
  const historyLinkedItemsRef = useRef<Record<string, HistoryLinkedItemsRecord>>(initialHistoryLinkedItems);
  const masterClearedRef = useRef<boolean>(initialMasterCleared);
  const masterModeRef = useRef<'default' | 'custom' | 'cleared'>(initialMasterMode);
  const loadedMasterVersionRef = useRef<string>(initialMasterVersion);
  const fetchingMasterVersionRef = useRef<string>('');
  const autoHealedMasterRef = useRef<boolean>(false);
  const masterClearedAtRef = useRef<string>(initialMasterClearedAt);
  const masterUpdatedAtRef = useRef<string>(initialMasterUpdatedAt);
  const masterDatasetReplacedAtRef = useRef<string>(initialMasterDatasetReplacedAt);
  const masterNameRef = useRef<string>(initialMasterName);
  const masterNotesRef = useRef<string>(initialMasterNotes);
  const serverMasterLoadedRef = useRef<boolean>(false);
  const cloudAppStateLoadedRef = useRef<boolean>(false);
  const cloudSpksLoadedRef = useRef<boolean>(false);
  const rowTreesSyncCursorRef = useRef<string | null>(safeLocalGet(ROW_TREES_SYNC_CURSOR_KEY));
  const lastRowTreesTokenRef = useRef<string>('');
  const rowTreesReconcilingRef = useRef<boolean>(false);
  const [idbHydrated, setIdbHydrated] = useState<boolean>(false);
  const isAuthenticated = Boolean(currentUser);

  const buildMasterHistoryRecord = useCallback(
    (
      fileName: string,
      polesList: PoleData[],
      spansList: CableSpan[],
      notes?: string,
      existingRecord?: KmzUploadHistoryRecord
    ): KmzUploadHistoryRecord => {
      const uniqueFeeders = Array.from(new Set(polesList.map((p) => p.feeder).filter(Boolean)));
      const photosCount = polesList.reduce(
        (sum, p) => sum + (Array.isArray(p.photos) && p.photos.length > 0 ? p.photos.length : p.photoUrl ? 1 : 0),
        0
      );
      return {
        id: existingRecord?.id || MASTER_HISTORY_ID,
        fileName: fileName || DEFAULT_MASTER_NAME,
        fileSizeBytes: existingRecord?.fileSizeBytes,
        targetType: 'tiang',
        importMode: 'master',
        pointsCount: polesList.length,
        spansCount: spansList.length,
        photosCount,
        feederSummary:
          uniqueFeeders.length > 0
            ? uniqueFeeders.slice(0, 4).join(', ') +
              (uniqueFeeders.length > 4 ? ` (+${uniqueFeeders.length - 4} lainnya)` : '')
            : existingRecord?.feederSummary,
        uploadedByUserId: existingRecord?.uploadedByUserId || currentUser?.userId || '9925045ZY',
        uploadedByName: existingRecord?.uploadedByName || currentUser?.name || 'PLN ULP Baguala (Master)',
        uploadedAt: existingRecord?.uploadedAt || '2026-11-17T09:37:55.101Z',
        notes: notes !== undefined ? notes : existingRecord?.notes ?? DEFAULT_MASTER_NOTES
      };
    },
    [currentUser?.name, currentUser?.userId]
  );

  const mergeHistoryWithActiveMaster = useCallback(
    (
      rawList: KmzUploadHistoryRecord[],
      activeMasterName: string,
      cleared: boolean,
      polesList: PoleData[],
      spansList: CableSpan[],
      notes?: string
    ): KmzUploadHistoryRecord[] => {
      const dedupMap = new Map<string, KmzUploadHistoryRecord>();
      for (const item of rawList) {
        if (!item?.id) continue;
        if (deletedHistoryIdsRef.current.has(item.id)) continue;
        if (cleared && item.importMode === 'master') continue;
        if (!dedupMap.has(item.id)) {
          dedupMap.set(item.id, item);
        }
      }
      const filtered = Array.from(dedupMap.values());

      if (!cleared && activeMasterName && polesList.length > 0) {
        const hasMaster = filtered.some((item) => item.importMode === 'master');
        if (!hasMaster && !deletedHistoryIdsRef.current.has(MASTER_HISTORY_ID)) {
          const seeded = buildMasterHistoryRecord(activeMasterName, polesList, spansList, notes);
          return [...filtered, seeded].sort((a, b) =>
            (b.uploadedAt || '').localeCompare(a.uploadedAt || '')
          );
        }
        return filtered
          .map((item) =>
            item.id === MASTER_HISTORY_ID
              ? buildMasterHistoryRecord(activeMasterName, polesList, spansList, notes, item)
              : item
          )
          .sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
      }

      return filtered.sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
    },
    [buildMasterHistoryRecord]
  );

  const [poles, setPoles] = useState<PoleData[]>(() =>
    mergePolesWithCloud(initialMasterCleared ? [] : INITIAL_POLES, initialLocalPoles, initialDeletedPoleIds)
  );
  const [spans, setSpans] = useState<CableSpan[]>(() =>
    mergeSpansWithCloud(initialMasterCleared ? [] : INITIAL_SPANS, initialLocalSpans, initialDeletedSpanIds)
  );
  const [spks, setSpks] = useState<MaintenanceWorkOrder[]>(() => {
    try {
      const cached = safeLocalGet('grow_spks_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return INITIAL_SPKS;
  });
  const [rowTrees, setRowTrees] = useState<RowTreeInspection[]>(() => {
    try {
      const cached = safeLocalGet(ROW_TREES_STORAGE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          return parsed.filter((t) => t?.id && !initialDeletedRowTreeIds.has(t.id));
        }
      }
    } catch {}
    return [];
  });
  const rowTreesRef = useRef<RowTreeInspection[]>(rowTrees);
  useEffect(() => {
    rowTreesRef.current = rowTrees;
  }, [rowTrees]);

  const [kmzUploadHistory, setKmzUploadHistory] = useState<KmzUploadHistoryRecord[]>(() => {
    const cached = readJsonCache<KmzUploadHistoryRecord[]>(KMZ_HISTORY_STORAGE_KEY, []);
    const baseList = Array.isArray(cached) ? cached : [];
    const next = mergeHistoryWithActiveMaster(
      baseList,
      initialMasterName,
      initialMasterCleared,
      initialMasterCleared ? [] : INITIAL_POLES,
      initialMasterCleared ? [] : INITIAL_SPANS,
      initialMasterNotes
    );
    writeJsonCache(KMZ_HISTORY_STORAGE_KEY, next);
    return next;
  });
  const [focusedTree, setFocusedTree] = useState<RowTreeInspection | null>(null);
  const [editingTreeId, setEditingTreeId] = useState<string | null>(null);
  const [masterName, setMasterName] = useState<string>(initialMasterName);
  const [masterNotes, setMasterNotes] = useState<string>(initialMasterNotes);
  const [isMasterCleared, setIsMasterCleared] = useState<boolean>(initialMasterCleared);
  const [systemMeta, setSystemMeta] = useState<SystemMetaState | null>(null);
  const [outboxStatus, setOutboxStatus] = useState<OutboxStatus>({
    pendingCount: 0,
    isFlushing: false,
    lastFlushError: null,
    quotaBlocked: false
  });
  const [syncDiagnostics, setSyncDiagnostics] = useState<SyncDiagnostics>(() => getSyncDiagnostics());

  const [inspectingPole, setInspectingPole] = useState<PoleData | null>(null);
  const [showAddPoleModal, setShowAddPoleModal] = useState<boolean>(false);
  const [showFeederDrawer, setShowFeederDrawer] = useState<boolean>(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState<boolean>(false);
  const [whatsAppCategory, setWhatsAppCategory] = useState<ReportCategory>('spk');
  const [whatsAppSpkId, setWhatsAppSpkId] = useState<string | undefined>(undefined);
  const [whatsAppPoleId, setWhatsAppPoleId] = useState<string | undefined>(undefined);
  const [whatsAppTreeId, setWhatsAppTreeId] = useState<string | undefined>(undefined);
  const [whatsAppRowDailyDate, setWhatsAppRowDailyDate] = useState<string | undefined>(undefined);

  const handleOpenWhatsAppReport = useCallback(
    (
      cat: ReportCategory = 'spk',
      spkId?: string,
      poleId?: string,
      treeId?: string,
      rowDailyDate?: string
    ) => {
      setWhatsAppCategory(cat);
      if (spkId) setWhatsAppSpkId(spkId);
      if (poleId) setWhatsAppPoleId(poleId);
      if (treeId) setWhatsAppTreeId(treeId);
      if (rowDailyDate !== undefined) setWhatsAppRowDailyDate(rowDailyDate);
      setShowWhatsAppModal(true);
    },
    []
  );

  // Feeder Custom Colors & Visibility state (matching user's reference)
  const [feederColors, setFeederColors] = useState<Record<string, string>>({
    'FEEDER ALLANG': '#EF4444',
    'FEEDER BANDARA 1': '#EAB308',
    'FEEDER BANDARA 2': '#A855F7',
    'FEEDER GALALA 1': '#EAB308',
    'FEEDER GALALA 2': '#06B6D4',
    'FEEDER HUTUMURI': '#84CC16',
    'FEEDER KARPAN 1': '#38BDF8',
    'FEEDER LATERI 1': '#22C55E',
    'FEEDER LATERI 2': '#A855F7',
    'FEEDER LATERI 3': '#EAB308',
    'FEEDER MVTIC 1': '#84CC16',
    'FEEDER MVTIC 2': '#06B6D4',
    'FEEDER PASSO': '#EF4444',
    'FEEDER RIJALI': '#22C55E',
    'FEEDER WAIHERU': '#EF4444',
    'FEEDER WAIHERU 1': '#06B6D4',
    'FEEDER WAIHERU 2': '#EAB308',
    'FEEDER WAIHERU 3': '#A855F7',
    'FEEDER WAYAME 1': '#3B82F6',
    'FEEDER WAYAME 2': '#EAB308',
    'Penyulang Passo': '#22C55E',
    'Penyulang Waiheru': '#EAB308',
    'Penyulang Lateri': '#A855F7',
    'Penyulang Tulehu': '#06B6D4',
    'Penyulang Suli': '#EC4899',
    'Penyulang Liang': '#F97316',
    'Penyulang Kota': '#84CC16'
  });

  const [feederVisibility, setFeederVisibility] = useState<Record<string, boolean>>({});

  const handleUpdateFeederColor = (feederName: string, newColor: string) => {
    setFeederColors(prev => {
      const updated = { ...prev, [feederName]: newColor };
      void executeWithOutbox({
        key: 'appState',
        type: 'saveAppState',
        payload: { feederColors: JSON.stringify(updated) }
      });
      return updated;
    });
  };

  const handleToggleFeederVisibility = (feederName: string) => {
    setFeederVisibility(prev => ({
      ...prev,
      [feederName]: prev[feederName] === undefined ? false : !prev[feederName]
    }));
  };

  const handleToggleAllFeeders = (visible: boolean) => {
    const allFeeders = Array.from(new Set(poles.map(p => p.feeder)));
    const updated: Record<string, boolean> = {};
    allFeeders.forEach(f => { updated[f] = visible; });
    setFeederVisibility(updated);
  };

  const handleDeleteFeeder = async (feederName: string) => {
    const targetPoles = poles.filter(p => p.feeder === feederName);
    for (const pole of targetPoles) {
      await handleDeletePole(pole.id);
    }
  };

  const handleRenameFeeder = async (oldName: string, newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === oldName) return;
    const nowIso = new Date().toISOString();

    // 1. Update all poles belonging to this feeder
    const updatedPoles = poles.map(p => p.feeder === oldName ? { ...p, feeder: trimmed, updatedAt: nowIso } : p);
    setPoles(updatedPoles);

    // 2. Update all spans belonging to this feeder
    const updatedSpans = spans.map(s => s.feeder === oldName ? { ...s, feeder: trimmed, updatedAt: nowIso } : s);
    setSpans(updatedSpans);
    basePolesRef.current = basePolesRef.current.map(p => p.feeder === oldName ? { ...p, feeder: trimmed, updatedAt: nowIso } : p);
    cloudPolesRef.current = cloudPolesRef.current.map(p => p.feeder === oldName ? { ...p, feeder: trimmed, updatedAt: nowIso } : p);
    baseSpansRef.current = baseSpansRef.current.map(s => s.feeder === oldName ? { ...s, feeder: trimmed, updatedAt: nowIso } : s);
    cloudSpansRef.current = cloudSpansRef.current.map(s => s.feeder === oldName ? { ...s, feeder: trimmed, updatedAt: nowIso } : s);

    // 3. Migrate colors & visibility
    const nextColors = { ...feederColors };
    if (nextColors[oldName]) {
      nextColors[trimmed] = nextColors[oldName];
    }
    setFeederColors(nextColors);

    setFeederVisibility(prev => {
      const copy = { ...prev };
      if (copy[oldName] !== undefined) {
        copy[trimmed] = copy[oldName];
      }
      return copy;
    });

    // 4. Persist changed poles & spans reliably via Outbox
    const changedPoles = updatedPoles.filter(p => p.feeder === trimmed);
    const changedSpans = updatedSpans.filter(s => s.feeder === trimmed);
    const cloudTasks: Promise<unknown>[] = [];
    for (let i = 0; i < changedPoles.length; i += 200) {
      cloudTasks.push(
        executeWithOutbox({
          key: `renamePoles:${trimmed}:${i}`,
          type: 'savePolesBatch',
          payload: changedPoles.slice(i, i + 200)
        })
      );
    }
    for (let i = 0; i < changedSpans.length; i += 200) {
      cloudTasks.push(
        executeWithOutbox({
          key: `renameSpans:${trimmed}:${i}`,
          type: 'saveSpansBatch',
          payload: changedSpans.slice(i, i + 200)
        })
      );
    }
    cloudTasks.push(
      executeWithOutbox({
        key: 'appState',
        type: 'saveAppState',
        payload: {
          feederColors: JSON.stringify(nextColors),
          lastAction: `Ubah nama penyulang ${oldName} -> ${trimmed}`
        }
      })
    );
    await settleAll(cloudTasks);
  };

  // New Custom Pole Form
  const [newPoleId, setNewPoleId] = useState('');
  const [newPoleFeeder, setNewPoleFeeder] = useState('Penyulang Passo');
  const [newPoleLat, setNewPoleLat] = useState(-3.6285);
  const [newPoleLng, setNewPoleLng] = useState(128.2321);
  const [newPoleLocation, setNewPoleLocation] = useState('Jl. Syaranualo, Passo, Ambon');
  const [newPoleClearance, setNewPoleClearance] = useState(5);

  const getCombinedPolesOverlay = useCallback((): PoleData[] => {
    const combined = [...cloudPolesRef.current, ...localPolesRef.current];
    if (masterClearedRef.current && masterClearedAtRef.current) {
      const clearedMs = safeParseTimestampMs(masterClearedAtRef.current);
      return combined.filter((p) => {
        const uMs = safeParseTimestampMs(p.updatedAt);
        return uMs > clearedMs;
      });
    }
    if (masterModeRef.current === 'custom' && masterDatasetReplacedAtRef.current) {
      const replacedMs = safeParseTimestampMs(masterDatasetReplacedAtRef.current);
      if (replacedMs > 0) {
        return combined.filter((p) => safeParseTimestampMs(p.updatedAt) >= replacedMs);
      }
    }
    return combined;
  }, []);

  const getCombinedSpansOverlay = useCallback((): CableSpan[] => {
    // Combine cloud and local spans ordered oldest -> newest by updatedAt so the newest mutation always wins in mergeSpansWithCloud
    let combined = [...cloudSpansRef.current, ...localSpansRef.current];
    if (masterClearedRef.current && masterClearedAtRef.current) {
      const clearedMs = safeParseTimestampMs(masterClearedAtRef.current);
      combined = combined.filter((s) => {
        const uMs = safeParseTimestampMs(s.updatedAt);
        return uMs > clearedMs;
      });
    } else if (masterModeRef.current === 'custom' && masterDatasetReplacedAtRef.current) {
      const replacedMs = safeParseTimestampMs(masterDatasetReplacedAtRef.current);
      if (replacedMs > 0) {
        combined = combined.filter((s) => safeParseTimestampMs(s.updatedAt) >= replacedMs);
      }
    }
    return combined.sort((a, b) => (a.updatedAt || '').localeCompare(b.updatedAt || ''));
  }, []);

  const recomputeMergedState = useCallback(() => {
    setPoles(
      mergePolesWithCloud(basePolesRef.current, getCombinedPolesOverlay(), deletedPoleIdsRef.current)
    );
    setSpans(
      mergeSpansWithCloud(baseSpansRef.current, getCombinedSpansOverlay(), deletedSpanIdsRef.current)
    );
  }, [getCombinedPolesOverlay, getCombinedSpansOverlay]);

  const fetchPoles = async () => {
    try {
      const res = await fetch('/api/poles');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        serverMasterLoadedRef.current = true;
        // Never overwrite Cloud Firestore or local IDB custom/cleared master state with ephemeral local dev server data
        if (
          masterModeRef.current === 'custom' ||
          masterModeRef.current === 'cleared' ||
          masterClearedRef.current ||
          Boolean(loadedMasterVersionRef.current) ||
          cloudAppStateLoadedRef.current
        ) {
          return;
        }
        if (data.masterCleared === true) {
          masterClearedRef.current = true;
          masterModeRef.current = 'cleared';
          setIsMasterCleared(true);
          masterNameRef.current = '';
          setMasterName('');
          masterNotesRef.current = '';
          setMasterNotes('');
          basePolesRef.current = [];
          baseSpansRef.current = [];
          safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'true');
          safeLocalSet(MASTER_MODE_STORAGE_KEY, 'cleared');
          safeLocalSet(MASTER_NAME_STORAGE_KEY, '');
          safeLocalSet(MASTER_NOTES_STORAGE_KEY, '');
          setKmzUploadHistory((prev) => {
            const next = mergeHistoryWithActiveMaster(prev, '', true, [], [], '');
            void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
            return next;
          });
        } else {
          masterClearedRef.current = false;
          setIsMasterCleared(false);
          safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'false');
          if (Array.isArray(data.poles)) {
            basePolesRef.current = data.poles;
          }
          if (Array.isArray(data.spans)) {
            baseSpansRef.current = data.spans;
          }
          const resolvedMasterName =
            typeof data.masterName === 'string' && data.masterName.trim()
              ? data.masterName.trim()
              : masterNameRef.current || DEFAULT_MASTER_NAME;
          const resolvedMasterNotes =
            typeof data.masterNotes === 'string' ? data.masterNotes : masterNotesRef.current;

          masterNameRef.current = resolvedMasterName;
          setMasterName(resolvedMasterName);
          masterNotesRef.current = resolvedMasterNotes;
          setMasterNotes(resolvedMasterNotes);
          safeLocalSet(MASTER_NAME_STORAGE_KEY, resolvedMasterName);
          safeLocalSet(MASTER_NOTES_STORAGE_KEY, resolvedMasterNotes);

          setKmzUploadHistory((prev) => {
            const next = mergeHistoryWithActiveMaster(
              prev,
              resolvedMasterName,
              false,
              basePolesRef.current,
              baseSpansRef.current,
              resolvedMasterNotes
            );
            void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
            return next;
          });
        }
        recomputeMergedState();
      }
    } catch (err) {
      // Backend not running (e.g. static on Vercel), handled by bundled data, IndexedDB, localStorage, & Firestore
    }
  };

  const fetchSpks = async () => {
    try {
      const res = await fetch('/api/spk');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (!cloudSpksLoadedRef.current && data.spks && data.spks.length > 0) {
          setSpks(data.spks);
        }
      }
    } catch (err) {}
  };

  const fetchRowTrees = async () => {
    try {
      const res = await fetch('/api/row-trees');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data.trees) && data.trees.length > 0) {
          const merged = mergeRowTreesLists(
            rowTreesRef.current,
            data.trees as RowTreeInspection[],
            deletedRowTreeIdsRef.current
          );
          rowTreesRef.current = merged;
          setRowTrees(merged);
          void persistCache(ROW_TREES_STORAGE_KEY, merged);
        }
      }
    } catch (err) {}
  };

  const fetchKmzHistory = async () => {
    try {
      const res = await fetch('/api/kmz-history');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data.history) && data.history.length > 0) {
          setKmzUploadHistory((prev) => {
            const next = mergeHistoryWithActiveMaster(
              [...(data.history as KmzUploadHistoryRecord[]), ...prev],
              masterNameRef.current,
              masterClearedRef.current,
              basePolesRef.current,
              baseSpansRef.current,
              masterNotesRef.current
            );
            void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
            return next;
          });
        }
      }
    } catch (err) {}
  };

  // 1. Hydrate local IndexedDB & outbox diagnostics immediately on mount (0 Firestore requests before login)
  useEffect(() => {
    let cancelled = false;

    const hydrateFromIndexedDb = async () => {
      try {
        const idbBatch = Promise.all([
          idbGet<string[]>(DELETED_ROW_TREES_STORAGE_KEY),
          idbGet<string[]>(DELETED_HISTORY_IDS_STORAGE_KEY),
          idbGet<string[]>(DELETED_POLES_STORAGE_KEY),
          idbGet<string[]>(DELETED_SPANS_STORAGE_KEY),
          idbGet<Record<string, HistoryLinkedItemsRecord>>(HISTORY_LINKED_ITEMS_STORAGE_KEY),
          idbGet<RowTreeInspection[]>(ROW_TREES_STORAGE_KEY),
          idbGet<string>(ROW_TREES_SYNC_CURSOR_KEY),
          idbGet<PoleData[]>(LOCAL_POLES_STORAGE_KEY),
          idbGet<CableSpan[]>(LOCAL_SPANS_STORAGE_KEY),
          idbGet<MasterSnapshotRecord>(MASTER_SNAPSHOT_STORAGE_KEY),
          idbGet<KmzUploadHistoryRecord[]>(KMZ_HISTORY_STORAGE_KEY)
        ]);

        // Hard 1500ms deadline so hung WebKit/Android WebView IndexedDB never blocks cloud sync
        const results = await Promise.race([
          idbBatch,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500))
        ]);
        if (cancelled || !results) return;

        const [
          idbDeletedTrees,
          idbDeletedHistory,
          idbDeletedPoles,
          idbDeletedSpans,
          idbLinkedItems,
          idbTrees,
          idbRowTreesCursor,
          idbLocalPoles,
          idbLocalSpans,
          idbMasterSnapshot,
          idbHistory
        ] = results;

        if (typeof idbRowTreesCursor === 'string' && idbRowTreesCursor) {
          rowTreesSyncCursorRef.current = idbRowTreesCursor;
          safeLocalSet(ROW_TREES_SYNC_CURSOR_KEY, idbRowTreesCursor);
        }

        if (Array.isArray(idbDeletedTrees)) {
          for (const id of idbDeletedTrees) {
            if (id) deletedRowTreeIdsRef.current.add(id);
          }
          writeJsonCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current));
        }
        if (Array.isArray(idbDeletedHistory)) {
          for (const id of idbDeletedHistory) {
            if (id) deletedHistoryIdsRef.current.add(id);
          }
          writeJsonCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));
        }
        if (Array.isArray(idbDeletedPoles)) {
          for (const id of idbDeletedPoles) {
            if (id) {
              deletedPoleIdsRef.current.add(id);
              deletedPoleIdsRef.current.add(id.toLowerCase());
              localDeletedPoleIdsRef.current.add(id);
              localDeletedPoleIdsRef.current.add(id.toLowerCase());
            }
          }
          writeJsonCache(DELETED_POLES_STORAGE_KEY, Array.from(localDeletedPoleIdsRef.current));
        }
        if (Array.isArray(idbDeletedSpans)) {
          for (const id of idbDeletedSpans) {
            if (id) {
              deletedSpanIdsRef.current.add(id);
              deletedSpanIdsRef.current.add(id.toLowerCase());
              localDeletedSpanIdsRef.current.add(id);
              localDeletedSpanIdsRef.current.add(id.toLowerCase());
            }
          }
          writeJsonCache(DELETED_SPANS_STORAGE_KEY, Array.from(localDeletedSpanIdsRef.current));
        }
        if (idbLinkedItems && typeof idbLinkedItems === 'object') {
          historyLinkedItemsRef.current = {
            ...idbLinkedItems,
            ...historyLinkedItemsRef.current
          };
          writeJsonCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
        }

        if (Array.isArray(idbTrees) && idbTrees.length > 0) {
          const mergedTrees = mergeRowTreesLists(
            rowTreesRef.current,
            idbTrees,
            deletedRowTreeIdsRef.current
          );
          rowTreesRef.current = mergedTrees;
          setRowTrees(mergedTrees);
          writeJsonCache(ROW_TREES_STORAGE_KEY, mergedTrees);
        }

        if (idbMasterSnapshot && !serverMasterLoadedRef.current && !cloudAppStateLoadedRef.current) {
          if (idbMasterSnapshot.masterCleared) {
            masterClearedRef.current = true;
            masterModeRef.current = 'cleared';
            loadedMasterVersionRef.current = '';
            setIsMasterCleared(true);
            masterNameRef.current = '';
            setMasterName('');
            masterNotesRef.current = '';
            setMasterNotes('');
            basePolesRef.current = [];
            baseSpansRef.current = [];
          } else if (Array.isArray(idbMasterSnapshot.poles) && idbMasterSnapshot.poles.length > 0) {
            masterClearedRef.current = false;
            setIsMasterCleared(false);
            if (idbMasterSnapshot.masterMode) {
              masterModeRef.current = idbMasterSnapshot.masterMode;
              safeLocalSet(MASTER_MODE_STORAGE_KEY, idbMasterSnapshot.masterMode);
            }
            if (idbMasterSnapshot.masterVersion) {
              loadedMasterVersionRef.current = idbMasterSnapshot.masterVersion;
              safeLocalSet(MASTER_VERSION_STORAGE_KEY, idbMasterSnapshot.masterVersion);
            }
            if (idbMasterSnapshot.updatedAt) {
              masterUpdatedAtRef.current = idbMasterSnapshot.updatedAt;
              safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, idbMasterSnapshot.updatedAt);
            }
            if (idbMasterSnapshot.datasetReplacedAt) {
              masterDatasetReplacedAtRef.current = idbMasterSnapshot.datasetReplacedAt;
              safeLocalSet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY, idbMasterSnapshot.datasetReplacedAt);
            }
            basePolesRef.current = idbMasterSnapshot.poles;
            baseSpansRef.current = Array.isArray(idbMasterSnapshot.spans)
              ? idbMasterSnapshot.spans
              : [];
            if (idbMasterSnapshot.masterName) {
              masterNameRef.current = idbMasterSnapshot.masterName;
              setMasterName(idbMasterSnapshot.masterName);
            }
            if (idbMasterSnapshot.masterNotes !== undefined) {
              masterNotesRef.current = idbMasterSnapshot.masterNotes;
              setMasterNotes(idbMasterSnapshot.masterNotes);
            }
          }
        }

        if (Array.isArray(idbLocalPoles) && idbLocalPoles.length > 0) {
          localPolesRef.current = mergePoleLists(
            localPolesRef.current,
            idbLocalPoles,
            deletedPoleIdsRef.current
          );
          writeJsonCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current);
        }

        if (Array.isArray(idbLocalSpans) && idbLocalSpans.length > 0) {
          localSpansRef.current = mergeSpansWithCloud(
            idbLocalSpans,
            localSpansRef.current,
            deletedSpanIdsRef.current
          );
          writeJsonCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);
        }

        recomputeMergedState();

        if (Array.isArray(idbHistory) && idbHistory.length > 0) {
          setKmzUploadHistory((prev) => {
            const next = mergeHistoryWithActiveMaster(
              [...prev, ...idbHistory],
              masterNameRef.current,
              masterClearedRef.current,
              basePolesRef.current,
              baseSpansRef.current,
              masterNotesRef.current
            );
            writeJsonCache(KMZ_HISTORY_STORAGE_KEY, next);
            return next;
          });
        }
      } catch (err) {
        console.warn('[IndexedDB Hydration] Fallback skipped:', err);
      } finally {
        if (!cancelled) {
          setIdbHydrated(true);
        }
      }
    };

    const unsubOutbox = subscribeToOutboxStatus(setOutboxStatus);
    const unsubDiagnostics = subscribeToSyncDiagnostics(setSyncDiagnostics);
    void hydrateFromIndexedDb();

    return () => {
      cancelled = true;
      unsubOutbox();
      unsubDiagnostics();
    };
  }, []);

  // 2. Auth-Gated Real-Time Automatic Cloud Synchronization (clock-skew safe & auto-healing)
  useEffect(() => {
    if (!isAuthenticated || !idbHydrated) return;
    let cancelled = false;

    void testConnection();
    void flushCloudOutbox(true);
    ensureAllGreenBaselineInCloud().catch((err) => {
      console.warn('[Baseline] Skip/retry:', err);
    });
    fetchPoles();
    fetchSpks();
    fetchRowTrees();
    fetchKmzHistory();

    const rowTreeCursorMs = safeParseTimestampMs(rowTreesSyncCursorRef.current);
    const cappedRowTreeCursorMs = rowTreeCursorMs > 0 ? Math.min(rowTreeCursorMs, Date.now()) : 0;
    const rowTreesSinceCursor =
      rowTreesRef.current.length > 0 && cappedRowTreeCursorMs > 0
        ? new Date(Math.max(0, cappedRowTreeCursorMs - 24 * 60 * 60 * 1000)).toISOString()
        : null;

    const masterReplacedMs = safeParseTimestampMs(
      masterDatasetReplacedAtRef.current || masterUpdatedAtRef.current
    );
    const cappedMasterReplacedMs = masterReplacedMs > 0 ? Math.min(masterReplacedMs, Date.now()) : 0;
    const masterDeltaCursor =
      (masterModeRef.current === 'custom' || masterModeRef.current === 'cleared') &&
      cappedMasterReplacedMs > 0 &&
      (basePolesRef.current.length > 0 || masterClearedRef.current)
        ? new Date(Math.max(0, cappedMasterReplacedMs - 24 * 60 * 60 * 1000)).toISOString()
        : null;

    const reconcileRowTreesFromCloud = async () => {
      if (cancelled || rowTreesReconcilingRef.current) return;
      rowTreesReconcilingRef.current = true;
      try {
        const allCloudTrees = await fetchAllRowTreesFromCloud();
        if (cancelled || !allCloudTrees) return;
        const pendingIds = getPendingOutboxIds();
        const pendingLocal = rowTreesRef.current.filter(
          (t) => Boolean(t?.id && pendingIds.rowTreeSaveIds.has(t.id))
        );
        const reconciled = mergeRowTreesLists(
          pendingLocal,
          allCloudTrees,
          deletedRowTreeIdsRef.current
        );
        rowTreesRef.current = reconciled;
        setRowTrees(reconciled);
        void persistCache(ROW_TREES_STORAGE_KEY, reconciled);

        let latestMs = 0;
        let latestIso = '';
        for (const t of reconciled) {
          const ts = t.updatedAt || t.createdAt;
          const ms = safeParseTimestampMs(ts);
          if (ts && ms <= Date.now() + 60_000 && ms > latestMs) {
            latestMs = ms;
            latestIso = ts;
          }
        }
        if (latestIso) {
          rowTreesSyncCursorRef.current = latestIso;
          safeLocalSet(ROW_TREES_SYNC_CURSOR_KEY, latestIso);
          void idbSet(ROW_TREES_SYNC_CURSOR_KEY, latestIso);
        }
      } finally {
        rowTreesReconcilingRef.current = false;
      }
    };

    // Detect missed ROW trees due to device clock skew using 1 lightweight server aggregation check
    if (rowTreesSinceCursor) {
      void countCollectionInCloud('row_trees').then((cloudCount) => {
        if (cancelled || cloudCount === null) return;
        const knownIdsCount = rowTreesRef.current.length + deletedRowTreeIdsRef.current.size;
        if (cloudCount > knownIdsCount || (cloudCount > 0 && rowTreesRef.current.length === 0)) {
          void reconcileRowTreesFromCloud();
        }
      });
    }

    // 1. Subscribe to App State (deletion ledger, master snapshot pointer & global settings)
    const unsubAppState = subscribeToAppState(
      (appState, meta) => {
        if (!appState) return;
        cloudAppStateLoadedRef.current = true;
        setSystemMeta(appState);

        if (appState.baselineAllGreenV1 === true) {
          safeLocalSet('grow_baseline_all_green_v1', 'true');
        }

        const pendingIds = getPendingOutboxIds();

        // If another device updated Form Peta Pohon and this incremental listener might be behind due to clock skew, reconcile automatically
        const nextRowTreesToken = `${appState.rowTreesUpdatedAt || ''}|${appState.rowTreesCount ?? ''}`;
        if (
          !meta?.fromCache &&
          rowTreesSinceCursor &&
          appState.rowTreesUpdatedAt &&
          lastRowTreesTokenRef.current !== nextRowTreesToken
        ) {
          const prevToken = lastRowTreesTokenRef.current;
          lastRowTreesTokenRef.current = nextRowTreesToken;
          if (
            prevToken !== '' ||
            (typeof appState.rowTreesCount === 'number' &&
              appState.rowTreesCount > rowTreesRef.current.length)
          ) {
            void reconcileRowTreesFromCloud();
          }
        }

        // Deleted Poles ledger
        const cloudDeletedPoles = Array.isArray(appState.deletedPoleIds)
          ? appState.deletedPoleIds.map((id) => (id || '').toLowerCase()).filter(Boolean)
          : [];
        const nextDeletedPoles = new Set([
          ...cloudDeletedPoles,
          ...Array.from(localDeletedPoleIdsRef.current)
        ]);
        for (const pendingId of pendingIds.poleSaveIds) {
          nextDeletedPoles.delete(pendingId);
        }
        deletedPoleIdsRef.current = nextDeletedPoles;

        // Deleted Spans ledger
        const cloudDeletedSpans = Array.isArray(appState.deletedSpanIds)
          ? appState.deletedSpanIds.map((id) => (id || '').toLowerCase()).filter(Boolean)
          : [];
        const mergedDeletedSpans = new Set([
          ...cloudDeletedSpans,
          ...Array.from(localDeletedSpanIdsRef.current)
        ]);
        for (const pendingId of pendingIds.spanSaveIds) {
          mergedDeletedSpans.delete(pendingId);
        }

        const appUpdatedMs = safeParseTimestampMs(appState.lastUpdated);
        const allPolesForAlias = [...basePolesRef.current, ...cloudPolesRef.current, ...localPolesRef.current];
        for (const ls of localSpansRef.current) {
          const lsUpdatedMs = safeParseTimestampMs(ls.updatedAt);
          if (lsUpdatedMs >= appUpdatedMs) {
            const findAliases = (idOrCode?: string) => {
              const k = (idOrCode || '').trim().toLowerCase();
              if (!k) return [];
              const p = allPolesForAlias.find(
                (item) => item.id.trim().toLowerCase() === k || (item.code && item.code.trim().toLowerCase() === k)
              );
              return Array.from(new Set([k, p?.id?.trim().toLowerCase(), p?.code?.trim().toLowerCase()].filter(Boolean) as string[]));
            };
            const fromA = findAliases(ls.fromPoleId);
            const toA = findAliases(ls.toPoleId);
            if (ls.id) {
              mergedDeletedSpans.delete(ls.id);
              mergedDeletedSpans.delete(ls.id.toLowerCase());
            }
            for (const f of fromA) {
              for (const t of toA) {
                const pair = f < t ? `${f}<->${t}` : `${t}<->${f}`;
                mergedDeletedSpans.delete(pair);
              }
            }
          }
        }
        deletedSpanIdsRef.current = mergedDeletedSpans;

        // Cross-device Deleted Row Trees ledger (Form Peta Pohon / Konstruksi)
        if (Array.isArray(appState.deletedRowTreeIds)) {
          let changedTrees = false;
          for (const id of appState.deletedRowTreeIds) {
            if (id && !pendingIds.rowTreeSaveIds.has(id) && !deletedRowTreeIdsRef.current.has(id)) {
              deletedRowTreeIdsRef.current.add(id);
              changedTrees = true;
            }
          }
          if (changedTrees) {
            void persistCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current));
            const filteredTrees = rowTreesRef.current.filter((t) => t?.id && !deletedRowTreeIdsRef.current.has(t.id));
            if (filteredTrees.length !== rowTreesRef.current.length) {
              rowTreesRef.current = filteredTrees;
              setRowTrees(filteredTrees);
              void persistCache(ROW_TREES_STORAGE_KEY, filteredTrees);
            }
          }
        }

        // Cross-device Deleted KMZ History ledger
        if (Array.isArray(appState.deletedHistoryIds)) {
          let changedHist = false;
          for (const id of appState.deletedHistoryIds) {
            if (id && !pendingIds.historySaveIds.has(id) && !deletedHistoryIdsRef.current.has(id)) {
              deletedHistoryIdsRef.current.add(id);
              changedHist = true;
            }
          }
          if (changedHist) {
            void persistCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));
            setKmzUploadHistory((prev) => {
              const next = prev.filter((item) => !deletedHistoryIdsRef.current.has(item.id));
              void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
              return next;
            });
          }
        }

        // Auto-heal: if this device holds an uploaded custom Master Data locally whose chunks never reached Cloud Firestore, publish them automatically
        const hasLocalCustomDataset =
          !masterClearedRef.current &&
          basePolesRef.current.length > 0 &&
          (masterModeRef.current === 'custom' ||
            basePolesRef.current.length !== INITIAL_POLES.length ||
            (Boolean(masterNameRef.current) && masterNameRef.current !== DEFAULT_MASTER_NAME));
        const cloudMissingMasterChunks =
          !appState.masterVersion || !(appState.masterPolesChunkCount && appState.masterPolesChunkCount > 0);
        if (
          !meta?.fromCache &&
          !autoHealedMasterRef.current &&
          hasLocalCustomDataset &&
          appState.masterMode !== 'cleared' &&
          appState.masterCleared !== true &&
          cloudMissingMasterChunks
        ) {
          autoHealedMasterRef.current = true;
          const healVersion = loadedMasterVersionRef.current || `mv_heal_${Date.now()}`;
          const healNowIso = new Date().toISOString();
          masterModeRef.current = 'custom';
          loadedMasterVersionRef.current = healVersion;
          safeLocalSet(MASTER_MODE_STORAGE_KEY, 'custom');
          safeLocalSet(MASTER_VERSION_STORAGE_KEY, healVersion);
          const mergedHealPoles = mergePoleLists(
            basePolesRef.current,
            getCombinedPolesOverlay(),
            deletedPoleIdsRef.current
          );
          const mergedHealSpans = mergeSpansWithCloud(
            baseSpansRef.current,
            getCombinedSpansOverlay(),
            deletedSpanIdsRef.current
          );
          void executeWithOutbox({
            key: 'publishMasterSnapshot',
            type: 'publishMasterSnapshot',
            payload: {
              masterSnapshot: {
                version: healVersion,
                poles: mergedHealPoles,
                spans: mergedHealSpans
              },
              appState: {
                masterMode: 'custom',
                masterCleared: false,
                masterClearedAt: '',
                masterUpdatedAt: masterUpdatedAtRef.current || healNowIso,
                masterDatasetReplacedAt:
                  masterDatasetReplacedAtRef.current || masterUpdatedAtRef.current || healNowIso,
                masterName: masterNameRef.current || DEFAULT_MASTER_NAME,
                masterNotes: masterNotesRef.current,
                lastAction: `Sinkronisasi Otomatis Master Data (${mergedHealPoles.length} tiang)`
              }
            }
          });
        }

        // Cross-device Master Data reconciliation (name, notes, cleared state, default restore, custom KMZ chunks)
        const cloudMasterUpdatedMs = safeParseTimestampMs(appState.masterUpdatedAt || appState.lastUpdated);
        const localMasterUpdatedMs = safeParseTimestampMs(masterUpdatedAtRef.current);
        const hasCloudMasterMeta =
          appState.masterMode !== undefined ||
          appState.masterCleared !== undefined ||
          appState.masterName !== undefined ||
          appState.masterNotes !== undefined ||
          appState.masterVersion !== undefined;
        const needsChunkRecovery =
          appState.masterMode === 'custom' &&
          Boolean(appState.masterVersion) &&
          appState.masterVersion !== loadedMasterVersionRef.current;

        if (
          hasCloudMasterMeta &&
          (cloudMasterUpdatedMs >= localMasterUpdatedMs ||
            !localMasterUpdatedMs ||
            needsChunkRecovery ||
            (!meta?.fromCache &&
              !pendingIds.hasAppState &&
              (appState.masterName !== masterNameRef.current ||
                appState.masterNotes !== masterNotesRef.current)))
        ) {
          const isCloudCleared =
            appState.masterMode === 'cleared' ||
            appState.masterCleared === true ||
            appState.masterName === '';

          const resolvedUpdatedAt = appState.masterUpdatedAt || appState.lastUpdated || new Date().toISOString();

          if (isCloudCleared) {
            masterClearedRef.current = true;
            masterModeRef.current = 'cleared';
            loadedMasterVersionRef.current = '';
            masterUpdatedAtRef.current = resolvedUpdatedAt;
            masterClearedAtRef.current = appState.masterClearedAt || resolvedUpdatedAt;
            masterDatasetReplacedAtRef.current = appState.masterClearedAt || resolvedUpdatedAt;
            setIsMasterCleared(true);
            masterNameRef.current = '';
            setMasterName('');
            masterNotesRef.current = '';
            setMasterNotes('');
            basePolesRef.current = [];
            baseSpansRef.current = [];
            localPolesRef.current = [];
            localSpansRef.current = [];
            safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'true');
            safeLocalSet(MASTER_MODE_STORAGE_KEY, 'cleared');
            safeLocalSet(MASTER_VERSION_STORAGE_KEY, '');
            safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, resolvedUpdatedAt);
            safeLocalSet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY, masterDatasetReplacedAtRef.current);
            safeLocalSet(MASTER_CLEARED_AT_STORAGE_KEY, masterClearedAtRef.current);
            safeLocalSet(MASTER_NAME_STORAGE_KEY, '');
            safeLocalSet(MASTER_NOTES_STORAGE_KEY, '');
            void idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
              poles: [],
              spans: [],
              masterName: '',
              masterNotes: '',
              masterCleared: true,
              masterMode: 'cleared',
              masterVersion: '',
              updatedAt: resolvedUpdatedAt,
              datasetReplacedAt: masterDatasetReplacedAtRef.current
            } satisfies MasterSnapshotRecord);
            setKmzUploadHistory((prev) => {
              const next = mergeHistoryWithActiveMaster(prev, '', true, [], [], '');
              void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
              return next;
            });
          } else {
            const nextName =
              appState.masterName && appState.masterName.trim()
                ? appState.masterName
                : masterNameRef.current || DEFAULT_MASTER_NAME;
            const nextNotes =
              appState.masterNotes !== undefined ? appState.masterNotes : masterNotesRef.current;

            masterClearedRef.current = false;
            setIsMasterCleared(false);
            masterClearedAtRef.current = '';
            masterUpdatedAtRef.current = resolvedUpdatedAt;
            if (appState.masterDatasetReplacedAt) {
              masterDatasetReplacedAtRef.current = appState.masterDatasetReplacedAt;
              safeLocalSet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY, appState.masterDatasetReplacedAt);
            }
            masterNameRef.current = nextName;
            setMasterName(nextName);
            masterNotesRef.current = nextNotes;
            setMasterNotes(nextNotes);
            safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'false');
            safeLocalSet(MASTER_CLEARED_AT_STORAGE_KEY, '');
            safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, resolvedUpdatedAt);
            safeLocalSet(MASTER_NAME_STORAGE_KEY, nextName);
            safeLocalSet(MASTER_NOTES_STORAGE_KEY, nextNotes);

            if (appState.masterMode === 'custom' && appState.masterVersion) {
              masterModeRef.current = 'custom';
              safeLocalSet(MASTER_MODE_STORAGE_KEY, 'custom');
              const targetVersion = appState.masterVersion;

              if (
                targetVersion !== loadedMasterVersionRef.current &&
                fetchingMasterVersionRef.current !== targetVersion
              ) {
                fetchingMasterVersionRef.current = targetVersion;
                void loadMasterSnapshotChunksFromCloud(
                  targetVersion,
                  appState.masterPolesChunkCount,
                  appState.masterSpansChunkCount
                ).then((chunkData) => {
                  if (fetchingMasterVersionRef.current === targetVersion) {
                    fetchingMasterVersionRef.current = '';
                  }
                  if (cancelled || !chunkData || chunkData.poles.length === 0) return;
                  basePolesRef.current = chunkData.poles;
                  baseSpansRef.current = chunkData.spans;
                  loadedMasterVersionRef.current = targetVersion;
                  safeLocalSet(MASTER_VERSION_STORAGE_KEY, targetVersion);
                  void idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
                    poles: chunkData.poles,
                    spans: chunkData.spans,
                    masterName: masterNameRef.current,
                    masterNotes: masterNotesRef.current,
                    masterCleared: false,
                    masterMode: 'custom',
                    masterVersion: targetVersion,
                    updatedAt: masterUpdatedAtRef.current,
                    datasetReplacedAt: masterDatasetReplacedAtRef.current
                  } satisfies MasterSnapshotRecord);
                  setKmzUploadHistory((prev) => {
                    const next = mergeHistoryWithActiveMaster(
                      prev,
                      masterNameRef.current,
                      false,
                      basePolesRef.current,
                      baseSpansRef.current,
                      masterNotesRef.current
                    );
                    void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
                    return next;
                  });
                  recomputeMergedState();
                });
              }
            } else if (appState.masterMode === 'default') {
              masterModeRef.current = 'default';
              safeLocalSet(MASTER_MODE_STORAGE_KEY, 'default');
              if (loadedMasterVersionRef.current !== '' || basePolesRef.current.length === 0) {
                basePolesRef.current = [...INITIAL_POLES];
                baseSpansRef.current = [...INITIAL_SPANS];
                loadedMasterVersionRef.current = '';
                safeLocalSet(MASTER_VERSION_STORAGE_KEY, '');
                void idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
                  poles: basePolesRef.current,
                  spans: baseSpansRef.current,
                  masterName: nextName,
                  masterNotes: nextNotes,
                  masterCleared: false,
                  masterMode: 'default',
                  masterVersion: '',
                  updatedAt: resolvedUpdatedAt,
                  datasetReplacedAt: masterDatasetReplacedAtRef.current
                } satisfies MasterSnapshotRecord);
              }
            }

            setKmzUploadHistory((prev) => {
              const next = mergeHistoryWithActiveMaster(
                prev,
                nextName,
                false,
                basePolesRef.current,
                baseSpansRef.current,
                nextNotes
              );
              void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
              return next;
            });
          }
        }

        if (appState.feederColors) {
          try {
            const parsed = JSON.parse(appState.feederColors);
            setFeederColors((prev) => ({ ...prev, ...parsed }));
          } catch {}
        }
        recomputeMergedState();
      }
    );

    // 2. Subscribe to Real-Time Cloud Poles (bounded & delta-aware)
    const unsubPoles = subscribeToPoles(
      (cloudPoles, meta) => {
        if (meta?.incremental) {
          cloudPolesRef.current = mergePoleLists(
            cloudPolesRef.current,
            cloudPoles || [],
            deletedPoleIdsRef.current
          );
        } else {
          cloudPolesRef.current = cloudPoles || [];
        }
        recomputeMergedState();
      },
      undefined,
      { sinceUpdatedAt: masterDeltaCursor }
    );

    // 3. Subscribe to Real-Time Cloud Cable Spans (bounded & delta-aware)
    const unsubSpans = subscribeToSpans(
      (cloudSpans, meta) => {
        if (meta?.incremental) {
          cloudSpansRef.current = mergeSpansWithCloud(
            cloudSpansRef.current,
            cloudSpans || [],
            deletedSpanIdsRef.current
          );
        } else {
          cloudSpansRef.current = cloudSpans || [];
        }
        recomputeMergedState();
      },
      undefined,
      { sinceUpdatedAt: masterDeltaCursor }
    );

    // 4. Subscribe to Real-Time Work Orders (SPK)
    const unsubSpks = subscribeToSpks((cloudSpks, meta) => {
      cloudSpksLoadedRef.current = true;
      const incomingList = cloudSpks || [];
      const pendingIds = getPendingOutboxIds();
      setSpks((prev) => {
        if (meta?.fromCache && incomingList.length === 0 && prev.length > 0) {
          return prev;
        }
        const cloudIdSet = new Set(incomingList.map((s) => s.id));
        const pendingLocal = prev.filter((s) => pendingIds.spkSaveIds.has(s.id) && !cloudIdSet.has(s.id));
        const merged = [...pendingLocal, ...incomingList];
        safeLocalSet('grow_spks_cache', JSON.stringify(merged));
        return merged;
      });
    });

    // 5. Subscribe to Real-Time ROW Tree & Konstruksi Inspections (Form Peta Pohon, clock-skew safe)
    const unsubRowTrees = subscribeToRowTrees(
      (cloudTrees, meta) => {
        const incoming = cloudTrees || [];
        const pendingIds = getPendingOutboxIds();
        const baseLocal =
          meta?.fromCache || meta?.incremental
            ? rowTreesRef.current
            : rowTreesRef.current.filter((t) => Boolean(t?.id && pendingIds.rowTreeSaveIds.has(t.id)));
        const merged = mergeRowTreesLists(
          baseLocal,
          incoming,
          deletedRowTreeIdsRef.current
        );
        rowTreesRef.current = merged;
        setRowTrees(merged);
        void persistCache(ROW_TREES_STORAGE_KEY, merged);

        if (!meta?.fromCache) {
          // Only advance cursor from actual server-synced doc timestamps (capped at Date.now) so local clock skew cannot skip docs
          let latestMs = 0;
          let latestIso = '';
          const ceilingMs = Date.now() + 60_000;
          for (const t of merged) {
            const ts = t.updatedAt || t.createdAt;
            const ms = safeParseTimestampMs(ts);
            if (ts && ms <= ceilingMs && ms > latestMs) {
              latestMs = ms;
              latestIso = ts;
            }
          }
          if (latestIso) {
            rowTreesSyncCursorRef.current = latestIso;
            safeLocalSet(ROW_TREES_SYNC_CURSOR_KEY, latestIso);
            void idbSet(ROW_TREES_SYNC_CURSOR_KEY, latestIso);
          }
        }
      },
      undefined,
      { sinceUpdatedAt: rowTreesSinceCursor }
    );

    // 6. Subscribe to Real-Time KMZ/KML Upload History
    const unsubKmzHistory = subscribeToKmzUploadHistory((cloudHistory, meta) => {
      const incoming = cloudHistory || [];
      const pendingIds = getPendingOutboxIds();
      setKmzUploadHistory((prev) => {
        const cloudIds = new Set(incoming.map((c) => c.id));
        const localOnly = prev.filter(
          (item) =>
            !cloudIds.has(item.id) &&
            (meta?.fromCache || pendingIds.historySaveIds.has(item.id) || item.importMode === 'master')
        );
        const combined = [...incoming, ...localOnly];
        const next = mergeHistoryWithActiveMaster(
          combined,
          masterNameRef.current,
          masterClearedRef.current,
          basePolesRef.current,
          baseSpansRef.current,
          masterNotesRef.current
        );
        void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
        return next;
      });
    });

    return () => {
      cancelled = true;
      unsubAppState();
      unsubPoles();
      unsubSpans();
      unsubSpks();
      unsubRowTrees();
      unsubKmzHistory();
    };
  }, [isAuthenticated, idbHydrated]);

  const handleSaveRowTree = async (tree: RowTreeInspection) => {
    const nowIso = new Date().toISOString();
    const stampedTree: RowTreeInspection = {
      ...tree,
      createdAt: tree.createdAt || nowIso,
      updatedAt: nowIso
    };
    let removedFromDeleted = false;
    if (stampedTree.id && deletedRowTreeIdsRef.current.has(stampedTree.id)) {
      deletedRowTreeIdsRef.current.delete(stampedTree.id);
      removedFromDeleted = true;
      void persistCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current));
    }
    const exists = rowTreesRef.current.some((t) => t.id === stampedTree.id);
    const nextTrees = exists
      ? rowTreesRef.current.map((t) => (t.id === stampedTree.id ? stampedTree : t))
      : [stampedTree, ...rowTreesRef.current];
    rowTreesRef.current = nextTrees;
    setRowTrees(nextTrees);
    void persistCache(ROW_TREES_STORAGE_KEY, nextTrees);

    void fetch('/api/row-trees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stampedTree),
      keepalive: true
    }).catch(() => {});

    const appStatePayload: Partial<SystemMetaState> = {
      rowTreesUpdatedAt: nowIso,
      rowTreesCount: nextTrees.length
    };
    if (removedFromDeleted) {
      appStatePayload.deletedRowTreeIds = Array.from(deletedRowTreeIdsRef.current);
    }

    const syncTasks: Promise<unknown>[] = [
      executeWithOutbox({
        key: `tree:${stampedTree.id}`,
        type: 'saveRowTree',
        payload: stampedTree
      }),
      executeWithOutbox({
        key: 'appState',
        type: 'saveAppState',
        payload: appStatePayload
      })
    ];

    await Promise.race([
      settleAll(syncTasks),
      new Promise((resolve) => setTimeout(resolve, 1500))
    ]);
  };

  const handleDeleteRowTree = async (treeId: string) => {
    if (treeId) {
      deletedRowTreeIdsRef.current.add(treeId);
      void persistCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current));
    }
    setFocusedTree((prev) => (prev?.id === treeId ? null : prev));
    setEditingTreeId((prev) => (prev === treeId ? null : prev));
    const nextTrees = rowTreesRef.current.filter((t) => t.id !== treeId);
    rowTreesRef.current = nextTrees;
    setRowTrees(nextTrees);
    void persistCache(ROW_TREES_STORAGE_KEY, nextTrees);

    void fetch(`/api/row-trees/${encodeURIComponent(treeId)}`, {
      method: 'DELETE',
      keepalive: true
    }).catch(() => {});

    await Promise.race([
      settleAll([
        executeWithOutbox({
          key: `treeDel:${treeId}`,
          type: 'deleteRowTree',
          payload: { id: treeId }
        }),
        executeWithOutbox({
          key: 'appState',
          type: 'saveAppState',
          payload: {
            deletedRowTreeIds: Array.from(deletedRowTreeIdsRef.current),
            rowTreesUpdatedAt: new Date().toISOString(),
            rowTreesCount: nextTrees.length,
            lastAction: `Hapus titik ROW/Konstruksi (${treeId})`
          }
        })
      ]),
      new Promise((resolve) => setTimeout(resolve, 1500))
    ]);
  };

  // Handlers with Two-Way Real-time Cloud Synchronization
  const handleRestoreMasterData = async (forceDefault: boolean = false) => {
    try {
      const nowIso = new Date().toISOString();
      const shouldResetDefault = forceDefault || masterClearedRef.current;

      deletedPoleIdsRef.current.clear();
      deletedSpanIdsRef.current.clear();
      localDeletedPoleIdsRef.current.clear();
      localDeletedSpanIdsRef.current.clear();
      localPolesRef.current = [];
      localSpansRef.current = [];
      void persistCache(LOCAL_POLES_STORAGE_KEY, []);
      void persistCache(LOCAL_SPANS_STORAGE_KEY, []);
      void persistCache(DELETED_POLES_STORAGE_KEY, []);
      void persistCache(DELETED_SPANS_STORAGE_KEY, []);

      deletedHistoryIdsRef.current.delete(MASTER_HISTORY_ID);
      void persistCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));

      let restoredPoles = shouldResetDefault || basePolesRef.current.length === 0 ? [...INITIAL_POLES] : [...basePolesRef.current];
      let restoredSpans = shouldResetDefault || baseSpansRef.current.length === 0 ? [...INITIAL_SPANS] : [...baseSpansRef.current];
      let restoredName = shouldResetDefault ? DEFAULT_MASTER_NAME : masterNameRef.current || DEFAULT_MASTER_NAME;
      let restoredNotes = shouldResetDefault ? DEFAULT_MASTER_NOTES : masterNotesRef.current || DEFAULT_MASTER_NOTES;
      const nextMode: 'default' | 'custom' = shouldResetDefault ? 'default' : masterModeRef.current === 'custom' ? 'custom' : 'default';
      const nextVersion = shouldResetDefault ? '' : loadedMasterVersionRef.current;

      masterClearedRef.current = false;
      masterModeRef.current = nextMode;
      loadedMasterVersionRef.current = nextVersion;
      setIsMasterCleared(false);
      masterClearedAtRef.current = '';
      masterUpdatedAtRef.current = nowIso;
      masterDatasetReplacedAtRef.current = nowIso;
      masterNameRef.current = restoredName;
      setMasterName(restoredName);
      masterNotesRef.current = restoredNotes;
      setMasterNotes(restoredNotes);

      safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'false');
      safeLocalSet(MASTER_MODE_STORAGE_KEY, nextMode);
      safeLocalSet(MASTER_VERSION_STORAGE_KEY, nextVersion);
      safeLocalSet(MASTER_CLEARED_AT_STORAGE_KEY, '');
      safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
      safeLocalSet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY, nowIso);
      safeLocalSet(MASTER_NAME_STORAGE_KEY, restoredName);
      safeLocalSet(MASTER_NOTES_STORAGE_KEY, restoredNotes);

      basePolesRef.current = restoredPoles;
      baseSpansRef.current = restoredSpans;
      cloudPolesRef.current = [];
      cloudSpansRef.current = [];

      void idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
        poles: restoredPoles,
        spans: restoredSpans,
        masterName: restoredName,
        masterNotes: restoredNotes,
        masterCleared: false,
        masterMode: nextMode,
        masterVersion: nextVersion,
        updatedAt: nowIso,
        datasetReplacedAt: nowIso
      } satisfies MasterSnapshotRecord);

      setPoles(restoredPoles);
      setSpans(restoredSpans);
      if (shouldResetDefault) {
        setSpks([]);
        safeLocalSet('grow_spks_cache', JSON.stringify([]));
      }

      const masterHistoryRecord = buildMasterHistoryRecord(
        restoredName,
        restoredPoles,
        restoredSpans,
        restoredNotes
      );

      setKmzUploadHistory((prev) => {
        const withoutOldMaster = prev.filter((item) => item.importMode !== 'master');
        const next = [masterHistoryRecord, ...withoutOldMaster].sort((a, b) =>
          (b.uploadedAt || '').localeCompare(a.uploadedAt || '')
        );
        void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
        return next;
      });

      const cloudTasks: Promise<unknown>[] = [
        fetch('/api/master/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ resetToDefault: shouldResetDefault }),
          keepalive: true
        })
          .then(async (res) => {
            if (res.ok) {
              const data = await res.json();
              if (Array.isArray(data.poles) && data.poles.length > 0 && !cloudAppStateLoadedRef.current) {
                basePolesRef.current = data.poles;
                baseSpansRef.current = Array.isArray(data.spans) ? data.spans : [];
                recomputeMergedState();
              }
            }
          })
          .catch(() => {})
      ];

      if (shouldResetDefault) {
        cloudTasks.push(
          executeWithOutbox({
            key: 'clear_poles',
            type: 'clearCollection',
            payload: { collectionName: 'poles' }
          }),
          executeWithOutbox({
            key: 'clear_spans',
            type: 'clearCollection',
            payload: { collectionName: 'spans' }
          }),
          executeWithOutbox({
            key: 'clear_spks',
            type: 'clearCollection',
            payload: { collectionName: 'spks' }
          }),
          executeWithOutbox({
            key: 'clear_master_chunks',
            type: 'clearCollection',
            payload: { collectionName: 'master_chunks' }
          }),
          ensureAllGreenBaselineInCloud(true).catch(() => {})
        );
      }

      cloudTasks.push(
        executeWithOutbox({
          key: 'appState',
          type: 'saveAppState',
          payload: {
            masterMode: nextMode,
            masterVersion: nextVersion,
            masterCleared: false,
            masterClearedAt: '',
            masterUpdatedAt: nowIso,
            masterDatasetReplacedAt: nowIso,
            masterName: restoredName,
            masterNotes: restoredNotes,
            deletedPoleIds: [],
            deletedSpanIds: [],
            deletedHistoryIds: Array.from(deletedHistoryIdsRef.current),
            baselineAllGreenV1: true,
            lastAction: shouldResetDefault ? 'Pulihkan Master Data Bawaan' : `Pulihkan Master Data (${restoredName})`
          }
        }),
        executeWithOutbox({
          key: `hist:${masterHistoryRecord.id}`,
          type: 'saveKmzHistory',
          payload: masterHistoryRecord
        })
      );

      await settleAll(cloudTasks);
      handleSelectTab('map');
    } catch (err) {
      console.error('Error restoring master data:', err);
    }
  };

  const handleUpdateMasterData = async (newName: string, newNotes?: string) => {
    const trimmedName = newName.trim();
    if (!trimmedName) return;
    const trimmedNotes = newNotes !== undefined ? newNotes.trim() : masterNotesRef.current;
    const nowIso = new Date().toISOString();

    const hasCustomLocalDataset =
      basePolesRef.current.length > 0 &&
      (masterModeRef.current === 'custom' ||
        basePolesRef.current.length !== INITIAL_POLES.length ||
        trimmedName !== DEFAULT_MASTER_NAME);
    const cloudMissingChunks =
      !(systemMeta?.masterPolesChunkCount && systemMeta.masterPolesChunkCount > 0) ||
      !loadedMasterVersionRef.current;
    const nextMode: 'default' | 'custom' = hasCustomLocalDataset
      ? 'custom'
      : masterModeRef.current === 'cleared'
        ? 'default'
        : masterModeRef.current;
    const nextVersion =
      hasCustomLocalDataset && cloudMissingChunks
        ? loadedMasterVersionRef.current || `mv_${Date.now()}`
        : loadedMasterVersionRef.current;

    masterClearedRef.current = false;
    masterModeRef.current = nextMode;
    loadedMasterVersionRef.current = nextVersion;
    setIsMasterCleared(false);
    masterUpdatedAtRef.current = nowIso;
    masterNameRef.current = trimmedName;
    setMasterName(trimmedName);
    masterNotesRef.current = trimmedNotes;
    setMasterNotes(trimmedNotes);

    safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'false');
    safeLocalSet(MASTER_MODE_STORAGE_KEY, nextMode);
    safeLocalSet(MASTER_VERSION_STORAGE_KEY, nextVersion);
    safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
    safeLocalSet(MASTER_NAME_STORAGE_KEY, trimmedName);
    safeLocalSet(MASTER_NOTES_STORAGE_KEY, trimmedNotes);

    void idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
      poles: basePolesRef.current,
      spans: baseSpansRef.current,
      masterName: trimmedName,
      masterNotes: trimmedNotes,
      masterCleared: false,
      masterMode: nextMode,
      masterVersion: nextVersion,
      updatedAt: nowIso,
      datasetReplacedAt: masterDatasetReplacedAtRef.current || undefined
    } satisfies MasterSnapshotRecord);

    const existingMasterRecord = kmzUploadHistory.find((item) => item.importMode === 'master');
    const updatedMasterRecord: KmzUploadHistoryRecord = existingMasterRecord
      ? {
          ...existingMasterRecord,
          fileName: trimmedName,
          notes: trimmedNotes
        }
      : buildMasterHistoryRecord(trimmedName, poles, spans, trimmedNotes);

    if (!existingMasterRecord) {
      deletedHistoryIdsRef.current.delete(updatedMasterRecord.id);
      void persistCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));
    }

    setKmzUploadHistory((prev) => {
      const existingMasterIdx = prev.findIndex((item) => item.importMode === 'master');
      const next =
        existingMasterIdx !== -1
          ? prev.map((item, idx) =>
              idx === existingMasterIdx
                ? { ...item, fileName: trimmedName, notes: trimmedNotes }
                : item
            )
          : [updatedMasterRecord, ...prev];
      void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
      return next;
    });

    const cloudMasterTask =
      hasCustomLocalDataset && cloudMissingChunks
        ? executeWithOutbox({
            key: 'publishMasterSnapshot',
            type: 'publishMasterSnapshot',
            payload: {
              masterSnapshot: {
                version: nextVersion,
                poles: mergePoleLists(
                  basePolesRef.current,
                  getCombinedPolesOverlay(),
                  deletedPoleIdsRef.current
                ),
                spans: mergeSpansWithCloud(
                  baseSpansRef.current,
                  getCombinedSpansOverlay(),
                  deletedSpanIdsRef.current
                )
              },
              appState: {
                masterName: trimmedName,
                masterNotes: trimmedNotes,
                masterMode: 'custom',
                masterCleared: false,
                masterUpdatedAt: nowIso,
                masterDatasetReplacedAt: masterDatasetReplacedAtRef.current || nowIso,
                deletedHistoryIds: Array.from(deletedHistoryIdsRef.current),
                lastAction: `Perbarui Master Data (${trimmedName})`
              }
            }
          })
        : executeWithOutbox({
            key: 'appState',
            type: 'saveAppState',
            payload: {
              masterName: trimmedName,
              masterNotes: trimmedNotes,
              masterMode: nextMode,
              masterVersion: nextVersion || undefined,
              masterCleared: false,
              masterUpdatedAt: nowIso,
              deletedHistoryIds: Array.from(deletedHistoryIdsRef.current),
              lastAction: `Perbarui Master Data (${trimmedName})`
            }
          });

    await settleAll([
      fetch('/api/master', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ masterName: trimmedName, masterNotes: trimmedNotes }),
        keepalive: true
      }).catch(() => {}),
      cloudMasterTask,
      executeWithOutbox({
        key: `hist:${updatedMasterRecord.id}`,
        type: 'saveKmzHistory',
        payload: updatedMasterRecord
      })
    ]);
  };

  const handleDeleteMasterData = async () => {
    const nowIso = new Date().toISOString();

    masterClearedRef.current = true;
    masterModeRef.current = 'cleared';
    loadedMasterVersionRef.current = '';
    setIsMasterCleared(true);
    masterClearedAtRef.current = nowIso;
    masterUpdatedAtRef.current = nowIso;
    masterDatasetReplacedAtRef.current = nowIso;
    masterNameRef.current = '';
    setMasterName('');
    masterNotesRef.current = '';
    setMasterNotes('');

    basePolesRef.current = [];
    baseSpansRef.current = [];
    cloudPolesRef.current = [];
    cloudSpansRef.current = [];
    localPolesRef.current = [];
    localSpansRef.current = [];
    deletedPoleIdsRef.current.clear();
    deletedSpanIdsRef.current.clear();
    localDeletedPoleIdsRef.current.clear();
    localDeletedSpanIdsRef.current.clear();

    safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'true');
    safeLocalSet(MASTER_MODE_STORAGE_KEY, 'cleared');
    safeLocalSet(MASTER_VERSION_STORAGE_KEY, '');
    safeLocalSet(MASTER_CLEARED_AT_STORAGE_KEY, nowIso);
    safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
    safeLocalSet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY, nowIso);
    safeLocalSet(MASTER_NAME_STORAGE_KEY, '');
    safeLocalSet(MASTER_NOTES_STORAGE_KEY, '');

    void persistCache(LOCAL_POLES_STORAGE_KEY, []);
    void persistCache(LOCAL_SPANS_STORAGE_KEY, []);
    void persistCache(DELETED_POLES_STORAGE_KEY, []);
    void persistCache(DELETED_SPANS_STORAGE_KEY, []);
    void idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
      poles: [],
      spans: [],
      masterName: '',
      masterNotes: '',
      masterCleared: true,
      masterMode: 'cleared',
      masterVersion: '',
      updatedAt: nowIso,
      datasetReplacedAt: nowIso
    } satisfies MasterSnapshotRecord);

    setInspectingPole(null);
    setPoles([]);
    setSpans([]);

    const masterHistoryIds: string[] = [MASTER_HISTORY_ID];
    setKmzUploadHistory((prev) => {
      for (const item of prev) {
        if (item.importMode === 'master') {
          masterHistoryIds.push(item.id);
        }
      }
      for (const id of masterHistoryIds) {
        deletedHistoryIdsRef.current.add(id);
        delete historyLinkedItemsRef.current[id];
      }
      void persistCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));
      void persistCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
      const next = prev.filter((item) => item.importMode !== 'master');
      void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
      return next;
    });

    await Promise.race([
      fetch('/api/master', {
        method: 'DELETE',
        keepalive: true
      }).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 400))
    ]);

    void settleAll([
      executeWithOutbox({
        key: 'appState',
        type: 'saveAppState',
        payload: {
          masterMode: 'cleared',
          masterVersion: '',
          masterCleared: true,
          masterClearedAt: nowIso,
          masterUpdatedAt: nowIso,
          masterDatasetReplacedAt: nowIso,
          masterName: '',
          masterNotes: '',
          masterPolesChunkCount: 0,
          masterSpansChunkCount: 0,
          deletedPoleIds: [],
          deletedSpanIds: [],
          deletedHistoryIds: Array.from(deletedHistoryIdsRef.current),
          lastAction: 'Hapus Master Data'
        }
      }),
      ...Array.from(new Set(masterHistoryIds)).map((id) =>
        executeWithOutbox({
          key: `histDel:${id}`,
          type: 'deleteKmzHistory',
          payload: { id }
        })
      )
    ]);
  };

  const recordKmzUploadHistory = useCallback(async (record: KmzUploadHistoryRecord) => {
    const wasDeleted = deletedHistoryIdsRef.current.delete(record.id);
    void persistCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));

    setKmzUploadHistory((prev) => {
      const next = [record, ...prev.filter((r) => r.id !== record.id)];
      void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
      return next;
    });

    void fetch('/api/kmz-history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
      keepalive: true
    }).catch(() => {});

    await executeWithOutbox({
      key: `hist:${record.id}`,
      type: 'saveKmzHistory',
      payload: record
    });

    if (wasDeleted) {
      void executeWithOutbox({
        key: 'appState',
        type: 'saveAppState',
        payload: { deletedHistoryIds: Array.from(deletedHistoryIdsRef.current) }
      });
    }
  }, []);

  const handleUpdateKmzUploadHistory = async (
    historyId: string,
    updates: { fileName: string; notes?: string }
  ) => {
    const trimmedFileName = updates.fileName.trim();
    if (!trimmedFileName) return;
    const trimmedNotes = updates.notes !== undefined ? updates.notes.trim() : undefined;

    const targetItem = kmzUploadHistory.find((r) => r.id === historyId);
    if (!targetItem) return;

    if (targetItem.importMode === 'master' && !masterClearedRef.current) {
      await handleUpdateMasterData(trimmedFileName, trimmedNotes);
      return;
    }

    const existingLinked = historyLinkedItemsRef.current[historyId] || {};
    if (!existingLinked.originalFileName) {
      historyLinkedItemsRef.current = {
        ...historyLinkedItemsRef.current,
        [historyId]: {
          ...existingLinked,
          originalFileName: targetItem.fileName,
          uploadedAt: existingLinked.uploadedAt || targetItem.uploadedAt
        }
      };
      void persistCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
    }

    const updatedRecord: KmzUploadHistoryRecord = {
      ...targetItem,
      fileName: trimmedFileName,
      notes: trimmedNotes !== undefined ? trimmedNotes : targetItem.notes
    };

    setKmzUploadHistory((prev) => {
      const next = prev.map((r) => (r.id === historyId ? updatedRecord : r));
      void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
      return next;
    });

    void fetch('/api/kmz-history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedRecord),
      keepalive: true
    }).catch(() => {});

    void executeWithOutbox({
      key: `hist:${updatedRecord.id}`,
      type: 'saveKmzHistory',
      payload: updatedRecord
    });
  };

  const handleDeleteKmzUploadHistory = async (historyId: string, deleteMasterToo?: boolean) => {
    const targetItem = kmzUploadHistory.find((r) => r.id === historyId);
    if (deleteMasterToo || (targetItem?.importMode === 'master' && !masterClearedRef.current)) {
      await handleDeleteMasterData();
      return;
    }

    const linked = historyLinkedItemsRef.current[historyId];
    const candidateNames = Array.from(
      new Set(
        [targetItem?.fileName, linked?.originalFileName]
          .filter((n): n is string => Boolean(n && n.trim()))
          .map((n) => n.trim().toLowerCase())
      )
    );

    // 1. Immediately remove history entry from state & persistent deleted history ledger
    deletedHistoryIdsRef.current.add(historyId);
    void persistCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));

    setKmzUploadHistory((prev) => {
      const next = prev.filter((r) => r.id !== historyId);
      void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
      return next;
    });

    void fetch(`/api/kmz-history/${encodeURIComponent(historyId)}`, {
      method: 'DELETE',
      keepalive: true
    }).catch(() => {});

    // 2. If deleting a Pohon ROW or Titik Lokasi Konstruksi file, immediately remove all imported entries belonging to that file
    if (targetItem?.targetType === 'pohon' || targetItem?.targetType === 'konstruksi') {
      const linkedTreeIdSet = new Set(linked?.treeIds || []);
      const uploadedMs = safeParseTimestampMs(targetItem.uploadedAt) || NaN;
      const feederSummary = targetItem.feederSummary || '';
      const feederTokens = feederSummary
        .split(',')
        .map((f) => f.replace(/\(\+\d+.*\)/g, '').trim().toLowerCase())
        .filter(Boolean);
      const hasTruncatedFeederSummary = /\+\d+\s+lainnya/i.test(feederSummary);

      const matchedTreeIds: string[] = [];
      const nextTrees = rowTreesRef.current.filter((t) => {
        if (!t?.id) return false;
        if (linkedTreeIdSet.has(t.id)) {
          matchedTreeIds.push(t.id);
          return false;
        }
        const catatanLower = (t.catatan || '').toLowerCase();
        const matchesFileNameInNotes = candidateNames.some(
          (nameLower) =>
            catatanLower.includes(`file: ${nameLower}`) ||
            catatanLower.includes(`diimpor dari ${nameLower}`) ||
            catatanLower.includes(nameLower)
        );
        if (matchesFileNameInNotes) {
          matchedTreeIds.push(t.id);
          return false;
        }

        // Fallback matching for older uploaded KMZ files whose notes might have been truncated/edited
        const kmzTsMatch = /^(?:TREE|KONST)-KMZ-(\d+)-/.exec(t.id);
        const treeMs = kmzTsMatch ? Number(kmzTsMatch[1]) : safeParseTimestampMs(t.createdAt || t.waktu);
        const hasDifferentExplicitFile = /(?:file:|diimpor dari)\s+[^\n·]+\.(?:kmz|kml)/i.test(
          t.catatan || ''
        );
        const feederMatches =
          hasTruncatedFeederSummary ||
          feederTokens.length === 0 ||
          feederTokens.some((ft) => (t.penyulang || '').toLowerCase().includes(ft));
        const matchesFallbackTime =
          !hasDifferentExplicitFile &&
          Boolean(kmzTsMatch) &&
          Number.isFinite(uploadedMs) &&
          Number.isFinite(treeMs) &&
          treeMs <= uploadedMs + 15_000 &&
          uploadedMs - treeMs <= 15 * 60_000 &&
          feederMatches;

        if (matchesFallbackTime) {
          matchedTreeIds.push(t.id);
          return false;
        }
        return true;
      });

      rowTreesRef.current = nextTrees;
      setRowTrees(nextTrees);
      void persistCache(ROW_TREES_STORAGE_KEY, nextTrees);

      if (matchedTreeIds.length > 0) {
        for (const id of matchedTreeIds) {
          deletedRowTreeIdsRef.current.add(id);
        }
        void persistCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current));
        const matchedSet = new Set(matchedTreeIds);
        setFocusedTree((prev) => (prev?.id && matchedSet.has(prev.id) ? null : prev));
        setEditingTreeId((prev) => (prev && matchedSet.has(prev) ? null : prev));

        void fetch('/api/row-trees/bulk-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ treeIds: matchedTreeIds }),
          keepalive: true
        }).catch(() => {});
      }

      if (historyLinkedItemsRef.current[historyId]) {
        delete historyLinkedItemsRef.current[historyId];
        void persistCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
      }

      const deleteTasks: Promise<unknown>[] = [
        executeWithOutbox({
          key: `histDel:${historyId}`,
          type: 'deleteKmzHistory',
          payload: { id: historyId }
        }),
        executeWithOutbox({
          key: 'appState',
          type: 'saveAppState',
          payload: {
            deletedHistoryIds: Array.from(deletedHistoryIdsRef.current),
            deletedRowTreeIds: Array.from(deletedRowTreeIdsRef.current),
            rowTreesUpdatedAt: new Date().toISOString(),
            rowTreesCount: nextTrees.length
          }
        })
      ];
      for (let i = 0; i < matchedTreeIds.length; i += 250) {
        deleteTasks.push(
          executeWithOutbox({
            key: `treesDelBatch:${historyId}:${i}`,
            type: 'deleteRowTreesBatch',
            payload: matchedTreeIds.slice(i, i + 250)
          })
        );
      }
      void settleAll(deleteTasks);
      return;
    }

    // 3. If deleting a "Gabung Data" Tiang file, immediately remove its imported poles & spans too
    if (targetItem?.targetType === 'tiang' && targetItem.importMode === 'gabung') {
      const linkedPoleIdSet = new Set((linked?.poleIds || []).map((id) => id.trim().toLowerCase()));
      const linkedSpanIdSet = new Set((linked?.spanIds || []).map((id) => id.trim().toLowerCase()));

      const allKnownPoles = [
        ...poles,
        ...basePolesRef.current,
        ...cloudPolesRef.current,
        ...localPolesRef.current
      ];
      const matchedPoleIdsSet = new Set<string>();
      const matchedPoleKeysSet = new Set<string>();

      for (const p of allKnownPoles) {
        if (!p?.id) continue;
        const pIdLower = p.id.trim().toLowerCase();
        const pCodeLower = (p.code || '').trim().toLowerCase();
        const pSourceLower = (p.kmlSource || '').trim().toLowerCase();
        const firstNoteLower = (p.inspectionHistory?.[0]?.notes || '').toLowerCase();
        const matches =
          linkedPoleIdSet.has(pIdLower) ||
          linkedPoleIdSet.has(pCodeLower) ||
          (pSourceLower && candidateNames.includes(pSourceLower)) ||
          candidateNames.some((n) => firstNoteLower.includes(n));
        if (matches) {
          matchedPoleIdsSet.add(p.id);
          matchedPoleKeysSet.add(pIdLower);
          if (pCodeLower) matchedPoleKeysSet.add(pCodeLower);
        }
      }

      const allKnownSpans = [
        ...spans,
        ...baseSpansRef.current,
        ...cloudSpansRef.current,
        ...localSpansRef.current
      ];
      const matchedSpanIdsSet = new Set<string>();
      for (const s of allKnownSpans) {
        if (!s?.id) continue;
        const sIdLower = s.id.trim().toLowerCase();
        const sFromLower = (s.fromPoleId || '').trim().toLowerCase();
        const sToLower = (s.toPoleId || '').trim().toLowerCase();
        const matches =
          linkedSpanIdSet.has(sIdLower) ||
          matchedPoleKeysSet.has(sFromLower) ||
          matchedPoleKeysSet.has(sToLower);
        if (matches) {
          matchedSpanIdsSet.add(s.id);
        }
      }

      const matchedPoleIds = Array.from(matchedPoleIdsSet);
      const matchedSpanIds = Array.from(matchedSpanIdsSet);

      if (matchedPoleIds.length > 0 || matchedSpanIds.length > 0) {
        for (const id of matchedPoleIds) {
          deletedPoleIdsRef.current.add(id);
          deletedPoleIdsRef.current.add(id.toLowerCase());
          localDeletedPoleIdsRef.current.add(id);
          localDeletedPoleIdsRef.current.add(id.toLowerCase());
        }
        for (const id of matchedSpanIds) {
          deletedSpanIdsRef.current.add(id);
          deletedSpanIdsRef.current.add(id.toLowerCase());
          localDeletedSpanIdsRef.current.add(id);
          localDeletedSpanIdsRef.current.add(id.toLowerCase());
        }
        void persistCache(DELETED_POLES_STORAGE_KEY, Array.from(localDeletedPoleIdsRef.current));
        void persistCache(DELETED_SPANS_STORAGE_KEY, Array.from(localDeletedSpanIdsRef.current));

        const filterPoleOut = (p: PoleData) =>
          !matchedPoleIdsSet.has(p.id) && !matchedPoleKeysSet.has((p.id || '').trim().toLowerCase());
        const filterSpanOut = (s: CableSpan) =>
          !matchedSpanIdsSet.has(s.id) &&
          !matchedPoleKeysSet.has((s.fromPoleId || '').trim().toLowerCase()) &&
          !matchedPoleKeysSet.has((s.toPoleId || '').trim().toLowerCase());

        basePolesRef.current = basePolesRef.current.filter(filterPoleOut);
        cloudPolesRef.current = cloudPolesRef.current.filter(filterPoleOut);
        localPolesRef.current = localPolesRef.current.filter(filterPoleOut);
        baseSpansRef.current = baseSpansRef.current.filter(filterSpanOut);
        cloudSpansRef.current = cloudSpansRef.current.filter(filterSpanOut);
        localSpansRef.current = localSpansRef.current.filter(filterSpanOut);

        void persistCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current);
        void persistCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);

        setInspectingPole((prev) => (prev?.id && matchedPoleIdsSet.has(prev.id) ? null : prev));
        recomputeMergedState();
      }

      if (historyLinkedItemsRef.current[historyId]) {
        delete historyLinkedItemsRef.current[historyId];
        void persistCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
      }

      await Promise.race([
        fetch('/api/poles/bulk-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            poleIds: matchedPoleIds,
            spanIds: matchedSpanIds,
            kmlSource: linked?.originalFileName || targetItem.fileName
          }),
          keepalive: true
        }).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 400))
      ]);

      const gabungDeleteTasks: Promise<unknown>[] = [
        executeWithOutbox({
          key: `histDel:${historyId}`,
          type: 'deleteKmzHistory',
          payload: { id: historyId }
        })
      ];
      if (matchedPoleIds.length > 15 || matchedSpanIds.length > 15) {
        const nowIso = new Date().toISOString();
        const nextVersion = `mv_del_${Date.now()}`;
        const updatedBasePoles = mergePoleLists(basePolesRef.current, getCombinedPolesOverlay(), deletedPoleIdsRef.current);
        const updatedBaseSpans = mergeSpansWithCloud(baseSpansRef.current, getCombinedSpansOverlay(), deletedSpanIdsRef.current);
        masterModeRef.current = 'custom';
        loadedMasterVersionRef.current = nextVersion;
        masterUpdatedAtRef.current = nowIso;
        masterDatasetReplacedAtRef.current = nowIso;
        basePolesRef.current = updatedBasePoles;
        baseSpansRef.current = updatedBaseSpans;
        localPolesRef.current = [];
        localSpansRef.current = [];
        safeLocalSet(MASTER_MODE_STORAGE_KEY, 'custom');
        safeLocalSet(MASTER_VERSION_STORAGE_KEY, nextVersion);
        safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
        safeLocalSet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY, nowIso);
        void persistCache(LOCAL_POLES_STORAGE_KEY, []);
        void persistCache(LOCAL_SPANS_STORAGE_KEY, []);
        void idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
          poles: updatedBasePoles,
          spans: updatedBaseSpans,
          masterName: masterNameRef.current || DEFAULT_MASTER_NAME,
          masterNotes: masterNotesRef.current,
          masterCleared: false,
          masterMode: 'custom',
          masterVersion: nextVersion,
          updatedAt: nowIso,
          datasetReplacedAt: nowIso
        } satisfies MasterSnapshotRecord);
        gabungDeleteTasks.push(
          executeWithOutbox({
            key: 'publishMasterSnapshot',
            type: 'publishMasterSnapshot',
            payload: {
              masterSnapshot: {
                version: nextVersion,
                poles: updatedBasePoles,
                spans: updatedBaseSpans
              },
              appState: {
                masterMode: 'custom',
                masterCleared: false,
                masterUpdatedAt: nowIso,
                masterDatasetReplacedAt: nowIso,
                masterName: masterNameRef.current || DEFAULT_MASTER_NAME,
                masterNotes: masterNotesRef.current,
                deletedHistoryIds: Array.from(deletedHistoryIdsRef.current),
                deletedPoleIds: Array.from(deletedPoleIdsRef.current),
                deletedSpanIds: Array.from(deletedSpanIdsRef.current),
                lastAction: `Hapus file gabungan (${targetItem.fileName})`
              }
            }
          })
        );
      } else {
        gabungDeleteTasks.push(
          executeWithOutbox({
            key: 'appState',
            type: 'saveAppState',
            payload: {
              deletedHistoryIds: Array.from(deletedHistoryIdsRef.current),
              deletedPoleIds: Array.from(deletedPoleIdsRef.current),
              deletedSpanIds: Array.from(deletedSpanIdsRef.current)
            }
          })
        );
        if (matchedPoleIds.length > 0) {
          gabungDeleteTasks.push(
            executeWithOutbox({
              key: `polesDelBatch:${historyId}:0`,
              type: 'deletePolesBatch',
              payload: matchedPoleIds
            })
          );
        }
        if (matchedSpanIds.length > 0) {
          gabungDeleteTasks.push(
            executeWithOutbox({
              key: `spansDelBatch:${historyId}:0`,
              type: 'deleteSpansBatch',
              payload: matchedSpanIds
            })
          );
        }
      }
      void settleAll(gabungDeleteTasks);
      return;
    }

    if (historyLinkedItemsRef.current[historyId]) {
      delete historyLinkedItemsRef.current[historyId];
      void persistCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
    }

    void settleAll([
      executeWithOutbox({
        key: `histDel:${historyId}`,
        type: 'deleteKmzHistory',
        payload: { id: historyId }
      }),
      executeWithOutbox({
        key: 'appState',
        type: 'saveAppState',
        payload: {
          deletedHistoryIds: Array.from(deletedHistoryIdsRef.current)
        }
      })
    ]);
  };

  const handleImportKmzPoles = async (
    importedPoles: PoleData[],
    importedSpans: CableSpan[],
    replaceExisting: boolean,
    fileMeta?: { fileName: string; fileSizeBytes?: number; photosCount?: number }
  ) => {
    try {
      const nowIso = new Date().toISOString();
      const historyId = `UPL-${Date.now()}`;
      const nextMasterFileName =
        fileMeta?.fileName || importedPoles[0]?.kmlSource || 'Uploaded_Tiang.kmz';

      const stampedPoles = importedPoles.map((p) => ({
        ...p,
        updatedAt: p.updatedAt || nowIso
      }));
      const stampedSpans = importedSpans.map((s) => ({
        ...s,
        updatedAt: s.updatedAt || nowIso
      }));

      const storagePromises: Promise<unknown>[] = [];
      const cloudSyncTasks: Promise<unknown>[] = [];

      if (replaceExisting) {
        const nextMasterVersion = `mv_${Date.now()}`;
        const customNotes = 'Master Data Diunggah Manual (.KMZ/.KML)';

        masterClearedRef.current = false;
        masterModeRef.current = 'custom';
        loadedMasterVersionRef.current = nextMasterVersion;
        setIsMasterCleared(false);
        masterClearedAtRef.current = '';
        masterUpdatedAtRef.current = nowIso;
        masterDatasetReplacedAtRef.current = nowIso;
        localPolesRef.current = [];
        localSpansRef.current = [];
        cloudPolesRef.current = [];
        cloudSpansRef.current = [];
        deletedPoleIdsRef.current.clear();
        deletedSpanIdsRef.current.clear();
        localDeletedPoleIdsRef.current.clear();
        localDeletedSpanIdsRef.current.clear();
        storagePromises.push(persistCache(LOCAL_POLES_STORAGE_KEY, []));
        storagePromises.push(persistCache(LOCAL_SPANS_STORAGE_KEY, []));
        storagePromises.push(persistCache(DELETED_POLES_STORAGE_KEY, []));
        storagePromises.push(persistCache(DELETED_SPANS_STORAGE_KEY, []));

        basePolesRef.current = [...stampedPoles];
        baseSpansRef.current = [...stampedSpans];
        setPoles([...stampedPoles]);
        setSpans([...stampedSpans]);

        masterNameRef.current = nextMasterFileName;
        setMasterName(nextMasterFileName);
        masterNotesRef.current = customNotes;
        setMasterNotes(customNotes);

        safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'false');
        safeLocalSet(MASTER_MODE_STORAGE_KEY, 'custom');
        safeLocalSet(MASTER_VERSION_STORAGE_KEY, nextMasterVersion);
        safeLocalSet(MASTER_CLEARED_AT_STORAGE_KEY, '');
        safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
        safeLocalSet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY, nowIso);
        safeLocalSet(MASTER_NAME_STORAGE_KEY, nextMasterFileName);
        safeLocalSet(MASTER_NOTES_STORAGE_KEY, customNotes);

        storagePromises.push(
          idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
            poles: stampedPoles,
            spans: stampedSpans,
            masterName: nextMasterFileName,
            masterNotes: customNotes,
            masterCleared: false,
            masterMode: 'custom',
            masterVersion: nextMasterVersion,
            updatedAt: nowIso,
            datasetReplacedAt: nowIso
          } satisfies MasterSnapshotRecord)
        );

        const oldMasterIds = kmzUploadHistory
          .filter((item) => item.importMode === 'master')
          .map((item) => item.id);
        for (const id of oldMasterIds) {
          deletedHistoryIdsRef.current.add(id);
          cloudSyncTasks.push(
            executeWithOutbox({
              key: `histDel:${id}`,
              type: 'deleteKmzHistory',
              payload: { id }
            })
          );
        }
        storagePromises.push(
          persistCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current))
        );
        setKmzUploadHistory((prev) => {
          const next = prev.filter((item) => item.importMode !== 'master');
          void persistCache(KMZ_HISTORY_STORAGE_KEY, next);
          return next;
        });

        // Publish compact chunked master snapshot first, then update appState atomically with exact chunk counts
        cloudSyncTasks.push(
          executeWithOutbox({
            key: 'publishMasterSnapshot',
            type: 'publishMasterSnapshot',
            payload: {
              masterSnapshot: {
                version: nextMasterVersion,
                poles: stampedPoles,
                spans: stampedSpans
              },
              appState: {
                masterMode: 'custom',
                masterCleared: false,
                masterClearedAt: '',
                masterUpdatedAt: nowIso,
                masterDatasetReplacedAt: nowIso,
                masterName: nextMasterFileName,
                masterNotes: customNotes,
                deletedPoleIds: [],
                deletedSpanIds: [],
                deletedHistoryIds: Array.from(deletedHistoryIdsRef.current),
                lastAction: `Unggah Master KMZ: ${nextMasterFileName} (${stampedPoles.length} tiang)`
              }
            }
          })
        );
      } else {
        if (masterClearedRef.current) {
          masterClearedRef.current = false;
          masterModeRef.current = 'custom';
          setIsMasterCleared(false);
          masterUpdatedAtRef.current = nowIso;
          masterNameRef.current = nextMasterFileName;
          setMasterName(nextMasterFileName);
          safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'false');
          safeLocalSet(MASTER_MODE_STORAGE_KEY, 'custom');
          safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
          safeLocalSet(MASTER_NAME_STORAGE_KEY, nextMasterFileName);
        }
        for (const p of stampedPoles) {
          if (p.id) {
            deletedPoleIdsRef.current.delete(p.id);
            deletedPoleIdsRef.current.delete(p.id.toLowerCase());
            localDeletedPoleIdsRef.current.delete(p.id);
            localDeletedPoleIdsRef.current.delete(p.id.toLowerCase());
          }
        }
        for (const s of stampedSpans) {
          if (s.id) {
            deletedSpanIdsRef.current.delete(s.id);
            deletedSpanIdsRef.current.delete(s.id.toLowerCase());
            localDeletedSpanIdsRef.current.delete(s.id);
            localDeletedSpanIdsRef.current.delete(s.id.toLowerCase());
          }
        }
        storagePromises.push(
          persistCache(DELETED_POLES_STORAGE_KEY, Array.from(localDeletedPoleIdsRef.current))
        );
        storagePromises.push(
          persistCache(DELETED_SPANS_STORAGE_KEY, Array.from(localDeletedSpanIdsRef.current))
        );

        historyLinkedItemsRef.current = {
          ...historyLinkedItemsRef.current,
          [historyId]: {
            poleIds: stampedPoles.map((p) => p.id).filter(Boolean),
            spanIds: stampedSpans.map((s) => s.id).filter(Boolean),
            originalFileName: nextMasterFileName,
            uploadedAt: nowIso
          }
        };
        storagePromises.push(
          persistCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current)
        );

        if (stampedPoles.length > 15 || stampedSpans.length > 15) {
          // Large KMZ merge: publish as compact master chunks instead of flooding poles/spans collections with thousands of docs
          const nextMasterVersion = `mv_gabung_${Date.now()}`;
          const mergedAllPoles = mergePoleLists(poles, stampedPoles, deletedPoleIdsRef.current);
          const mergedAllSpans = mergeSpansWithCloud(spans, stampedSpans, deletedSpanIdsRef.current);

          masterClearedRef.current = false;
          masterModeRef.current = 'custom';
          loadedMasterVersionRef.current = nextMasterVersion;
          setIsMasterCleared(false);
          masterUpdatedAtRef.current = nowIso;
          masterDatasetReplacedAtRef.current = nowIso;
          basePolesRef.current = mergedAllPoles;
          baseSpansRef.current = mergedAllSpans;
          localPolesRef.current = [];
          localSpansRef.current = [];
          cloudPolesRef.current = [];
          cloudSpansRef.current = [];

          safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'false');
          safeLocalSet(MASTER_MODE_STORAGE_KEY, 'custom');
          safeLocalSet(MASTER_VERSION_STORAGE_KEY, nextMasterVersion);
          safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
          safeLocalSet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY, nowIso);
          storagePromises.push(persistCache(LOCAL_POLES_STORAGE_KEY, []));
          storagePromises.push(persistCache(LOCAL_SPANS_STORAGE_KEY, []));
          storagePromises.push(
            idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
              poles: mergedAllPoles,
              spans: mergedAllSpans,
              masterName: masterNameRef.current || nextMasterFileName,
              masterNotes: masterNotesRef.current,
              masterCleared: false,
              masterMode: 'custom',
              masterVersion: nextMasterVersion,
              updatedAt: nowIso,
              datasetReplacedAt: nowIso
            } satisfies MasterSnapshotRecord)
          );

          recomputeMergedState();

          cloudSyncTasks.push(
            executeWithOutbox({
              key: 'publishMasterSnapshot',
              type: 'publishMasterSnapshot',
              payload: {
                masterSnapshot: {
                  version: nextMasterVersion,
                  poles: mergedAllPoles,
                  spans: mergedAllSpans
                },
                appState: {
                  masterMode: 'custom',
                  masterCleared: false,
                  masterUpdatedAt: nowIso,
                  masterDatasetReplacedAt: nowIso,
                  masterName: masterNameRef.current || nextMasterFileName,
                  masterNotes: masterNotesRef.current,
                  deletedPoleIds: Array.from(deletedPoleIdsRef.current),
                  deletedSpanIds: Array.from(deletedSpanIdsRef.current),
                  lastAction: `Gabung KMZ Tiang: ${nextMasterFileName} (+${stampedPoles.length} tiang)`
                }
              }
            })
          );
        } else {
          localPolesRef.current = mergePoleLists(
            stampedPoles,
            localPolesRef.current,
            deletedPoleIdsRef.current
          );
          localSpansRef.current = mergeSpansWithCloud(
            localSpansRef.current,
            stampedSpans,
            deletedSpanIdsRef.current
          );
          storagePromises.push(persistCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current));
          storagePromises.push(persistCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current));

          recomputeMergedState();

          if (stampedPoles.length > 0) {
            cloudSyncTasks.push(
              executeWithOutbox({
                key: `gabungPoles:${historyId}:0`,
                type: 'savePolesBatch',
                payload: stampedPoles
              })
            );
          }
          if (stampedSpans.length > 0) {
            cloudSyncTasks.push(
              executeWithOutbox({
                key: `gabungSpans:${historyId}:0`,
                type: 'saveSpansBatch',
                payload: stampedSpans
              })
            );
          }
          cloudSyncTasks.push(
            executeWithOutbox({
              key: 'appState',
              type: 'saveAppState',
              payload: {
                deletedPoleIds: Array.from(deletedPoleIdsRef.current),
                deletedSpanIds: Array.from(deletedSpanIdsRef.current),
                masterCleared: false,
                lastAction: `Gabung KMZ Tiang: ${nextMasterFileName} (+${stampedPoles.length} tiang)`
              }
            })
          );
        }
      }

      const serverImportPromise = fetch('/api/poles/bulk-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          poles: stampedPoles,
          spans: stampedSpans,
          replaceExisting,
          masterName: replaceExisting ? nextMasterFileName : undefined,
          fileName: nextMasterFileName,
          notes: replaceExisting ? 'Master Data Diunggah Manual (.KMZ/.KML)' : undefined
        }),
        keepalive: true
      }).catch(() => {});

      const detectedPhotosCount =
        fileMeta?.photosCount ??
        stampedPoles.reduce(
          (sum, p) => sum + (Array.isArray(p.photos) && p.photos.length > 0 ? p.photos.length : p.photoUrl ? 1 : 0),
          0
        );

      const uniqueFeeders = Array.from(new Set(stampedPoles.map((p) => p.feeder).filter(Boolean)));
      const historyPromise = recordKmzUploadHistory({
        id: historyId,
        fileName: nextMasterFileName,
        fileSizeBytes: fileMeta?.fileSizeBytes,
        targetType: 'tiang',
        importMode: replaceExisting ? 'master' : 'gabung',
        pointsCount: stampedPoles.length,
        spansCount: stampedSpans.length,
        photosCount: detectedPhotosCount,
        feederSummary: uniqueFeeders.slice(0, 4).join(', ') + (uniqueFeeders.length > 4 ? ` (+${uniqueFeeders.length - 4} lainnya)` : ''),
        uploadedByUserId: currentUser?.userId || '9925045ZY',
        uploadedByName: currentUser?.name || 'Administrator',
        uploadedAt: nowIso,
        notes: replaceExisting ? 'Master Data Diunggah Manual (.KMZ/.KML)' : 'Gabungan Data Tiang (.KMZ/.KML)'
      });

      await settleAll([...storagePromises, serverImportPromise]);
      await Promise.race([
        settleAll([historyPromise, ...cloudSyncTasks]),
        new Promise((resolve) => setTimeout(resolve, 3500))
      ]);

      handleSelectTab('map');
    } catch (err) {
      console.error('Error importing KMZ poles:', err);
    }
  };

  const handleImportKmzTrees = async (
    importedTrees: RowTreeInspection[],
    fileMeta?: { fileName: string; fileSizeBytes?: number; photosCount?: number },
    targetCategory?: 'pohon' | 'konstruksi'
  ) => {
    try {
      const nowIso = new Date().toISOString();
      const historyId = `UPL-${Date.now()}`;
      const inferredCategory: 'pohon' | 'konstruksi' =
        targetCategory ||
        (importedTrees.length > 0 && importedTrees.every((t) => t.itemCategory === 'konstruksi')
          ? 'konstruksi'
          : 'pohon');
      const isConstructionImport = inferredCategory === 'konstruksi';
      const fileName =
        fileMeta?.fileName ||
        (isConstructionImport ? 'Uploaded_Konstruksi.kmz' : 'Uploaded_Pohon.kmz');
      const preparedTrees = importedTrees.map((t) => ({
        ...t,
        itemCategory: isConstructionImport ? ('konstruksi' as const) : (t.itemCategory || ('pohon' as const)),
        createdByUserId: currentUser?.userId || t.createdByUserId || '9925045ZY',
        createdAt: t.createdAt || nowIso,
        updatedAt: nowIso
      }));

      for (const t of preparedTrees) {
        if (t.id) {
          deletedRowTreeIdsRef.current.delete(t.id);
        }
      }

      historyLinkedItemsRef.current = {
        ...historyLinkedItemsRef.current,
        [historyId]: {
          treeIds: preparedTrees.map((t) => t.id).filter(Boolean),
          originalFileName: fileName,
          uploadedAt: nowIso
        }
      };

      const nextTrees = mergeRowTreesLists(
        preparedTrees,
        rowTreesRef.current,
        deletedRowTreeIdsRef.current
      );
      rowTreesRef.current = nextTrees;
      setRowTrees(nextTrees);

      const storageWrites = Promise.all([
        persistCache(ROW_TREES_STORAGE_KEY, nextTrees),
        persistCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current)),
        persistCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current)
      ]);

      const serverImportPromise = fetch('/api/row-trees/bulk-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trees: preparedTrees }),
        keepalive: true
      }).catch(() => {});

      const cloudTreeBatches: Promise<unknown>[] = [];
      for (let i = 0; i < preparedTrees.length; i += 80) {
        cloudTreeBatches.push(
          executeWithOutbox({
            key: `treesBatch:${historyId}:${i}`,
            type: 'saveRowTreesBatch',
            payload: preparedTrees.slice(i, i + 80)
          })
        );
      }
      cloudTreeBatches.push(
        executeWithOutbox({
          key: 'appState',
          type: 'saveAppState',
          payload: {
            deletedRowTreeIds: Array.from(deletedRowTreeIdsRef.current),
            rowTreesUpdatedAt: nowIso,
            rowTreesCount: nextTrees.length,
            lastAction: `Impor ${isConstructionImport ? 'Konstruksi' : 'Pohon'} KMZ (${preparedTrees.length} titik)`
          }
        })
      );

      const detectedPhotosCount =
        fileMeta?.photosCount ??
        preparedTrees.reduce(
          (sum, t) =>
            sum +
            (Array.isArray(t.evidenSebelumList) && t.evidenSebelumList.length > 0
              ? t.evidenSebelumList.length
              : t.evidenSebelum
                ? 1
                : 0),
          0
        );

      const uniqueFeeders = Array.from(new Set(preparedTrees.map((t) => t.penyulang).filter(Boolean)));
      const historyPromise = recordKmzUploadHistory({
        id: historyId,
        fileName,
        fileSizeBytes: fileMeta?.fileSizeBytes,
        targetType: isConstructionImport ? 'konstruksi' : 'pohon',
        importMode: isConstructionImport ? 'konstruksi' : 'pohon',
        pointsCount: preparedTrees.length,
        spansCount: 0,
        photosCount: detectedPhotosCount,
        feederSummary: uniqueFeeders.slice(0, 4).join(', ') + (uniqueFeeders.length > 4 ? ` (+${uniqueFeeders.length - 4} lainnya)` : ''),
        uploadedByUserId: currentUser?.userId || '9925045ZY',
        uploadedByName: currentUser?.name || 'Administrator',
        uploadedAt: nowIso
      });

      await settleAll([storageWrites, serverImportPromise]);
      await Promise.race([
        settleAll([historyPromise, ...cloudTreeBatches]),
        new Promise((resolve) => setTimeout(resolve, 3500))
      ]);

      handleSelectTab('map');
    } catch (err) {
      console.error('Error importing KMZ trees/constructions:', err);
    }
  };

  const handleCreateSpan = async (newSpan: CableSpan) => {
    const stampedSpan: CableSpan = {
      ...newSpan,
      updatedAt: new Date().toISOString()
    };

    // 1. Resolve pole aliases (both ID and code) for both endpoints
    const findPoleObj = (idOrCode?: string) => {
      if (!idOrCode) return undefined;
      const key = String(idOrCode).trim().toLowerCase();
      return poles.find(p => 
        (p.id && p.id.trim().toLowerCase() === key) ||
        (p.code && p.code.trim().toLowerCase() === key)
      );
    };

    const fromObj = findPoleObj(stampedSpan.fromPoleId);
    const toObj = findPoleObj(stampedSpan.toPoleId);

    const fromAliases = Array.from(new Set([
      stampedSpan.fromPoleId,
      fromObj?.id,
      fromObj?.code
    ].filter(Boolean).map(x => String(x).trim().toLowerCase())));

    const toAliases = Array.from(new Set([
      stampedSpan.toPoleId,
      toObj?.id,
      toObj?.code
    ].filter(Boolean).map(x => String(x).trim().toLowerCase())));

    // Helper to check if a span connects these two poles
    const isSpanBetweenThesePoles = (s: CableSpan) => {
      const sFrom = (s.fromPoleId || '').trim().toLowerCase();
      const sTo = (s.toPoleId || '').trim().toLowerCase();
      return (fromAliases.includes(sFrom) && toAliases.includes(sTo)) ||
             (fromAliases.includes(sTo) && toAliases.includes(sFrom));
    };

    // 2. Explicitly UNBLOCK all alias pair combinations from deletion ledger (both memory & localStorage)
    for (const f of fromAliases) {
      for (const t of toAliases) {
        const pair = f < t ? `${f}<->${t}` : `${t}<->${f}`;
        deletedSpanIdsRef.current.delete(pair);
        deletedSpanIdsRef.current.delete(pair.toLowerCase());
        localDeletedSpanIdsRef.current.delete(pair);
        localDeletedSpanIdsRef.current.delete(pair.toLowerCase());
      }
    }
    deletedSpanIdsRef.current.delete(stampedSpan.id);
    deletedSpanIdsRef.current.delete(stampedSpan.id.toLowerCase());
    localDeletedSpanIdsRef.current.delete(stampedSpan.id);
    localDeletedSpanIdsRef.current.delete(stampedSpan.id.toLowerCase());

    // Also unblock any previously recorded span IDs for this connection
    const oldSpansForPair = [
      ...baseSpansRef.current,
      ...cloudSpansRef.current,
      ...localSpansRef.current
    ].filter(isSpanBetweenThesePoles);
    for (const oldS of oldSpansForPair) {
      if (oldS.id) {
        deletedSpanIdsRef.current.delete(oldS.id);
        deletedSpanIdsRef.current.delete(oldS.id.toLowerCase());
        localDeletedSpanIdsRef.current.delete(oldS.id);
        localDeletedSpanIdsRef.current.delete(oldS.id.toLowerCase());
      }
    }
    void persistCache(DELETED_SPANS_STORAGE_KEY, Array.from(localDeletedSpanIdsRef.current));

    // 3. Synchronize localStorage, IndexedDB & in-memory refs immediately
    localSpansRef.current = [
      stampedSpan,
      ...localSpansRef.current.filter(
        s => s.id !== stampedSpan.id && !isSpanBetweenThesePoles(s)
      )
    ];
    void persistCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);

    baseSpansRef.current = [stampedSpan, ...baseSpansRef.current.filter(s => !isSpanBetweenThesePoles(s))];
    cloudSpansRef.current = [stampedSpan, ...cloudSpansRef.current.filter(s => !isSpanBetweenThesePoles(s))];

    // 4. Optimistic state update via merge
    recomputeMergedState();

    // 5. Persist immediately in parallel to local Express server AND Cloud Firestore
    // (Never block server/keepalive persistence behind Firestore retries/quota)
    const serverPromise = fetch('/api/spans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stampedSpan),
      keepalive: true
    }).catch(() => {});

    const cloudPromise = settleAll([
      executeWithOutbox({
        key: `span:${stampedSpan.id}`,
        type: 'saveSpan',
        payload: stampedSpan
      }),
      executeWithOutbox({
        key: 'appState',
        type: 'saveAppState',
        payload: {
          deletedSpanIds: Array.from(deletedSpanIdsRef.current),
          lastAction: `Tambah tarikan kabel ${stampedSpan.fromPoleId} -> ${stampedSpan.toPoleId}`
        }
      }),
      ...oldSpansForPair
        .filter((oldS) => oldS.id && oldS.id !== stampedSpan.id)
        .map((oldS) =>
          executeWithOutbox({
            key: `spanDel:${oldS.id}`,
            type: 'deleteSpan',
            payload: { id: oldS.id }
          })
        )
    ]);

    await settleAll([serverPromise, cloudPromise]);
  };

  const handleUpdateSpan = async (updatedSpan: CableSpan) => {
    const { autoCriticalByTree, ...cleanInput } = updatedSpan;
    const isAutoCriticalSpanCond =
      cleanInput.cableCondition === 'Kritis (Dekat Pohon Belum Eksekusi)' ||
      cleanInput.cableCondition === 'Kritis (Dekat Konstruksi Belum Eksekusi)';
    const isAutoCriticalSpanViolation =
      cleanInput.violationType?.startsWith('Bahaya Kritis (Dekat Pohon') ||
      cleanInput.violationType?.startsWith('Bahaya Kritis (Dekat Konstruksi');
    const sanitizedSpan: CableSpan = {
      ...(autoCriticalByTree
        ? {
            ...cleanInput,
            cableCondition: isAutoCriticalSpanCond
              ? autoCriticalByTree.originalCableCondition || 'Baik'
              : cleanInput.cableCondition,
            treeDistanceMeters: isAutoCriticalSpanViolation
              ? autoCriticalByTree.originalTreeDistanceMeters
              : cleanInput.treeDistanceMeters,
            clearanceMeters: isAutoCriticalSpanViolation
              ? autoCriticalByTree.originalClearanceMeters ?? cleanInput.clearanceMeters
              : cleanInput.clearanceMeters,
            hasViolation: isAutoCriticalSpanViolation
              ? Boolean(autoCriticalByTree.originalHasViolation)
              : cleanInput.hasViolation,
            violationType: isAutoCriticalSpanViolation
              ? autoCriticalByTree.originalViolationType
              : cleanInput.violationType
          }
        : cleanInput),
      updatedAt: new Date().toISOString()
    };

    localSpansRef.current = [
      sanitizedSpan,
      ...localSpansRef.current.filter(s => s.id !== sanitizedSpan.id)
    ];
    void persistCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);

    baseSpansRef.current = baseSpansRef.current.map(s => s.id === sanitizedSpan.id ? sanitizedSpan : s);
    const existsInCloud = cloudSpansRef.current.some(s => s.id === sanitizedSpan.id);
    cloudSpansRef.current = existsInCloud
      ? cloudSpansRef.current.map(s => s.id === sanitizedSpan.id ? sanitizedSpan : s)
      : [sanitizedSpan, ...cloudSpansRef.current];

    recomputeMergedState();

    await settleAll([
      fetch(`/api/spans/${encodeURIComponent(sanitizedSpan.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sanitizedSpan),
        keepalive: true
      }).catch(() => {}),
      executeWithOutbox({
        key: `span:${sanitizedSpan.id}`,
        type: 'saveSpan',
        payload: sanitizedSpan
      })
    ]);
  };

  const handleDeleteSpan = async (spanId: string, fromPoleId?: string, toPoleId?: string) => {
    const targetId = (spanId || '').trim().toLowerCase();

    const findPoleObj = (idOrCode?: string) => {
      if (!idOrCode) return undefined;
      const key = String(idOrCode).trim().toLowerCase();
      return poles.find(p => 
        (p.id && p.id.trim().toLowerCase() === key) ||
        (p.code && p.code.trim().toLowerCase() === key)
      );
    };

    let effectiveFrom = fromPoleId;
    let effectiveTo = toPoleId;
    if (!effectiveFrom || !effectiveTo) {
      const knownSpan = [
        ...localSpansRef.current,
        ...cloudSpansRef.current,
        ...baseSpansRef.current,
        ...spans
      ].find(s => s.id === spanId || (s.id || '').toLowerCase() === targetId);
      if (knownSpan) {
        effectiveFrom = effectiveFrom || knownSpan.fromPoleId;
        effectiveTo = effectiveTo || knownSpan.toPoleId;
      }
    }

    const fromObj = findPoleObj(effectiveFrom);
    const toObj = findPoleObj(effectiveTo);

    const fromAliases = Array.from(new Set([
      effectiveFrom,
      fromObj?.id,
      fromObj?.code
    ].filter(Boolean).map(x => String(x).trim().toLowerCase())));

    const toAliases = Array.from(new Set([
      effectiveTo,
      toObj?.id,
      toObj?.code
    ].filter(Boolean).map(x => String(x).trim().toLowerCase())));

    const isSpanBetweenThesePoles = (s: CableSpan) => {
      const sId = (s.id || '').trim().toLowerCase();
      if (sId === targetId || (spanId && s.id === spanId)) return true;
      if (fromAliases.length > 0 && toAliases.length > 0) {
        const sFrom = (s.fromPoleId || '').trim().toLowerCase();
        const sTo = (s.toPoleId || '').trim().toLowerCase();
        return (fromAliases.includes(sFrom) && toAliases.includes(sTo)) ||
               (fromAliases.includes(sTo) && toAliases.includes(sFrom));
      }
      return false;
    };

    const recordDeletedKey = (k: string) => {
      if (!k) return;
      deletedSpanIdsRef.current.add(k);
      localDeletedSpanIdsRef.current.add(k);
    };
    recordDeletedKey(targetId);
    if (spanId) recordDeletedKey(spanId);

    for (const f of fromAliases) {
      for (const t of toAliases) {
        const pair = f < t ? `${f}<->${t}` : `${t}<->${f}`;
        recordDeletedKey(pair);
        recordDeletedKey(pair.toLowerCase());
      }
    }

    const matchingSpans = [
      ...baseSpansRef.current,
      ...cloudSpansRef.current,
      ...localSpansRef.current
    ].filter(isSpanBetweenThesePoles);
    for (const s of matchingSpans) {
      if (s.id) {
        recordDeletedKey(s.id);
        recordDeletedKey(s.id.toLowerCase());
      }
    }
    void persistCache(DELETED_SPANS_STORAGE_KEY, Array.from(localDeletedSpanIdsRef.current));

    localSpansRef.current = localSpansRef.current.filter(s => !isSpanBetweenThesePoles(s));
    void persistCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);

    baseSpansRef.current = baseSpansRef.current.filter(s => !isSpanBetweenThesePoles(s));
    cloudSpansRef.current = cloudSpansRef.current.filter(s => !isSpanBetweenThesePoles(s));

    recomputeMergedState();

    const deleteUrl = effectiveFrom && effectiveTo
      ? `/api/spans/${encodeURIComponent(spanId)}?from=${encodeURIComponent(effectiveFrom)}&to=${encodeURIComponent(effectiveTo)}`
      : `/api/spans/${encodeURIComponent(spanId)}`;

    const serverDeletePromise = fetch(deleteUrl, {
      method: 'DELETE',
      keepalive: true
    }).catch(() => {});

    const spanIdsToDelete = Array.from(new Set([spanId, ...matchingSpans.map((s) => s.id)].filter(Boolean)));
    const cloudDeletePromise = settleAll([
      ...spanIdsToDelete.map((id) =>
        executeWithOutbox({
          key: `spanDel:${id}`,
          type: 'deleteSpan',
          payload: { id }
        })
      ),
      executeWithOutbox({
        key: 'appState',
        type: 'saveAppState',
        payload: {
          deletedSpanIds: Array.from(deletedSpanIdsRef.current)
        }
      })
    ]);

    await settleAll([serverDeletePromise, cloudDeletePromise]);
  };

  const handleRealignCableSpans = async (): Promise<{ beforeCount: number; afterCount: number }> => {
    const currentPoles = poles;
    const currentSpans = spans;
    const beforeCount = currentSpans.length;
    const nowIso = new Date().toISOString();
    const nextMasterVersion = `mv_realign_${Date.now()}`;

    const realigned = realignCableSpansByFeeder(currentPoles, currentSpans, {
      idPrefix: 'SPAN-AUTO'
    }).map((s) => ({
      ...s,
      updatedAt: nowIso
    }));

    deletedSpanIdsRef.current.clear();
    localDeletedSpanIdsRef.current.clear();
    void persistCache(DELETED_SPANS_STORAGE_KEY, []);

    masterModeRef.current = 'custom';
    loadedMasterVersionRef.current = nextMasterVersion;
    masterClearedRef.current = false;
    masterUpdatedAtRef.current = nowIso;
    masterDatasetReplacedAtRef.current = nowIso;
    setIsMasterCleared(false);

    safeLocalSet(MASTER_MODE_STORAGE_KEY, 'custom');
    safeLocalSet(MASTER_VERSION_STORAGE_KEY, nextMasterVersion);
    safeLocalSet(MASTER_CLEARED_STORAGE_KEY, 'false');
    safeLocalSet(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
    safeLocalSet(MASTER_DATASET_REPLACED_AT_STORAGE_KEY, nowIso);

    basePolesRef.current = [...currentPoles];
    baseSpansRef.current = realigned;
    localSpansRef.current = [];
    cloudSpansRef.current = [];

    void persistCache(LOCAL_SPANS_STORAGE_KEY, []);
    void idbSet(MASTER_SNAPSHOT_STORAGE_KEY, {
      poles: currentPoles,
      spans: realigned,
      masterName: masterNameRef.current || DEFAULT_MASTER_NAME,
      masterNotes: masterNotesRef.current,
      masterCleared: false,
      masterMode: 'custom',
      masterVersion: nextMasterVersion,
      updatedAt: nowIso,
      datasetReplacedAt: nowIso
    } satisfies MasterSnapshotRecord);

    recomputeMergedState();

    const serverPromise = fetch('/api/poles/realign-spans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spans: realigned }),
      keepalive: true
    }).catch(() => {});

    const cloudPromise = executeWithOutbox({
      key: 'publishMasterSnapshot',
      type: 'publishMasterSnapshot',
      payload: {
        masterSnapshot: {
          version: nextMasterVersion,
          poles: currentPoles,
          spans: realigned
        },
        appState: {
          masterMode: 'custom',
          masterCleared: false,
          masterUpdatedAt: nowIso,
          masterDatasetReplacedAt: nowIso,
          masterName: masterNameRef.current || DEFAULT_MASTER_NAME,
          masterNotes: masterNotesRef.current,
          deletedSpanIds: [],
          lastAction: `Penyesuaian tarikan kabel otomatis (${realigned.length} bentangan)`
        }
      }
    });

    await Promise.race([
      settleAll([serverPromise, cloudPromise]),
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);

    return {
      beforeCount,
      afterCount: realigned.length
    };
  };

  const handleDeletePole = async (poleId: string) => {
    const cleanId = poleId.trim().toLowerCase();

    deletedPoleIdsRef.current.add(cleanId);
    deletedPoleIdsRef.current.add(poleId);
    localDeletedPoleIdsRef.current.add(cleanId);
    localDeletedPoleIdsRef.current.add(poleId);
    void persistCache(DELETED_POLES_STORAGE_KEY, Array.from(localDeletedPoleIdsRef.current));

    const notDeletedPole = (p: PoleData) => p.id.toLowerCase() !== cleanId && p.code.toLowerCase() !== cleanId;
    const notDeletedSpan = (s: CableSpan) => s.fromPoleId.toLowerCase() !== cleanId && s.toPoleId.toLowerCase() !== cleanId;

    localPolesRef.current = localPolesRef.current.filter(notDeletedPole);
    basePolesRef.current = basePolesRef.current.filter(notDeletedPole);
    cloudPolesRef.current = cloudPolesRef.current.filter(notDeletedPole);
    localSpansRef.current = localSpansRef.current.filter(notDeletedSpan);
    baseSpansRef.current = baseSpansRef.current.filter(notDeletedSpan);
    cloudSpansRef.current = cloudSpansRef.current.filter(notDeletedSpan);
    void persistCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current);
    void persistCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);

    setPoles(prevPoles => prevPoles.filter(notDeletedPole));
    setSpans(prevSpans => prevSpans.filter(notDeletedSpan));

    await settleAll([
      fetch(`/api/poles/${encodeURIComponent(poleId)}`, {
        method: 'DELETE',
        keepalive: true
      }).catch(() => {}),
      executeWithOutbox({
        key: `poleDel:${poleId}`,
        type: 'deletePole',
        payload: { id: poleId }
      }),
      executeWithOutbox({
        key: 'appState',
        type: 'saveAppState',
        payload: {
          deletedPoleIds: Array.from(deletedPoleIdsRef.current),
          lastAction: `Hapus titik tiang (${poleId})`
        }
      })
    ]);
  };

  const syncPoleInRefs = (updatedPole: PoleData) => {
    const stampedPole: PoleData = {
      ...updatedPole,
      updatedAt: new Date().toISOString()
    };
    localPolesRef.current = [
      stampedPole,
      ...localPolesRef.current.filter(p => p.id !== stampedPole.id)
    ];
    void persistCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current);
    basePolesRef.current = basePolesRef.current.map(p => p.id === stampedPole.id ? stampedPole : p);
    const existsInCloud = cloudPolesRef.current.some(p => p.id === stampedPole.id);
    cloudPolesRef.current = existsInCloud
      ? cloudPolesRef.current.map(p => p.id === stampedPole.id ? stampedPole : p)
      : [stampedPole, ...cloudPolesRef.current];
    return stampedPole;
  };

  const handleUpdatePole = async (updatedPole: PoleData) => {
    const { autoCriticalByTree, ...cleanInput } = updatedPole;
    const isAutoCriticalPoleStatus =
      cleanInput.clearanceStatus === 'Bahaya Kritis (Dekat Pohon Belum Eksekusi)' ||
      cleanInput.clearanceStatus === 'Bahaya Kritis (Dekat Konstruksi Belum Eksekusi)';
    const sanitizedPole: PoleData =
      autoCriticalByTree && isAutoCriticalPoleStatus
        ? {
            ...cleanInput,
            clearanceDistanceMeters:
              autoCriticalByTree.originalClearanceDistanceMeters ?? cleanInput.clearanceDistanceMeters,
            clearanceStatus:
              autoCriticalByTree.originalClearanceStatus ?? 'Aman (≥3.0m)',
            clearanceObject:
              autoCriticalByTree.originalClearanceObject ?? 'Bebas'
          }
        : cleanInput;

    const stampedPole = syncPoleInRefs(sanitizedPole);
    recomputeMergedState();

    await settleAll([
      fetch(`/api/poles/${encodeURIComponent(stampedPole.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(stampedPole),
        keepalive: true
      }).catch(() => {}),
      executeWithOutbox({
        key: `pole:${stampedPole.id}`,
        type: 'savePole',
        payload: stampedPole
      })
    ]);
  };

  const handleUpdateClearance = async (poleId: string, newDistance: number) => {
    const pole = poles.find(p => p.id === poleId);
    if (!pole) return;

    const updatedStatus = newDistance < 1.5
      ? 'Bahaya Kritis (<1.5m)'
      : newDistance < 3.0
        ? 'Pelanggaran ROW Pohon (<3.0m)'
        : 'Aman (≥3.0m)';

    const updatedPole: PoleData = {
      ...pole,
      clearanceDistanceMeters: newDistance,
      clearanceStatus: updatedStatus
    };

    const stampedPole = syncPoleInRefs(updatedPole);
    recomputeMergedState();

    await settleAll([
      fetch(`/api/poles/${encodeURIComponent(poleId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clearanceDistanceMeters: newDistance,
          clearanceStatus: updatedStatus
        }),
        keepalive: true
      }).catch(() => {}),
      executeWithOutbox({
        key: `pole:${stampedPole.id}`,
        type: 'savePole',
        payload: stampedPole
      })
    ]);
  };

  const handleSubmitInspection = async (poleId: string, inspection: InspectionRecord) => {
    const pole = poles.find(p => p.id === poleId);
    if (!pole) return;

    const updatedPole: PoleData = {
      ...pole,
      lastInspectionDate: inspection.date || new Date().toISOString().split('T')[0],
      physicalCondition: inspection.condition || pole.physicalCondition,
      clearanceDistanceMeters: inspection.cableClearanceMeters ?? pole.clearanceDistanceMeters,
      clearanceStatus: inspection.cableClearanceMeters !== undefined
        ? (inspection.cableClearanceMeters < 1.5 ? 'Bahaya Kritis (<1.5m)' : inspection.cableClearanceMeters < 3.0 ? 'Pelanggaran ROW Pohon (<3.0m)' : 'Aman (≥3.0m)')
        : pole.clearanceStatus,
      clearanceObject: inspection.clearanceObject || pole.clearanceObject,
      inspectionHistory: [inspection, ...(pole.inspectionHistory || [])]
    };

    const stampedPole = syncPoleInRefs(updatedPole);
    recomputeMergedState();

    await settleAll([
      fetch(`/api/poles/${encodeURIComponent(poleId)}/inspections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inspection),
        keepalive: true
      }).catch(() => {}),
      executeWithOutbox({
        key: `pole:${stampedPole.id}`,
        type: 'savePole',
        payload: stampedPole
      })
    ]);
  };

  const handleCreateSpk = async (newSpk: MaintenanceWorkOrder) => {
    setSpks(prev => {
      const next = [newSpk, ...prev];
      safeLocalSet('grow_spks_cache', JSON.stringify(next));
      return next;
    });

    if (newSpk.poleId) {
      const targetPole = poles.find(p => p.id === newSpk.poleId);
      if (targetPole) {
        const updated = { ...targetPole, spkStatus: 'SPK Diterbitkan' as const };
        const stampedPole = syncPoleInRefs(updated);
        recomputeMergedState();
        void executeWithOutbox({
          key: `pole:${stampedPole.id}`,
          type: 'savePole',
          payload: stampedPole
        });
      }
    }

    void executeWithOutbox({
      key: `spk:${newSpk.id}`,
      type: 'saveSpk',
      payload: newSpk
    });

    try {
      await fetch('/api/spk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSpk),
        keepalive: true
      });
    } catch (err) {}

    handleSelectTab('spk');
  };

  const handleDeleteSpk = async (spk: MaintenanceWorkOrder) => {
    setSpks(prev => {
      const next = prev.filter(s => s.id !== spk.id);
      safeLocalSet('grow_spks_cache', JSON.stringify(next));
      return next;
    });

    if (spk.poleId) {
      const hasOtherSpk = spks.some(s => s.id !== spk.id && s.poleId === spk.poleId);
      if (!hasOtherSpk) {
        const targetPole = poles.find(p => p.id === spk.poleId);
        if (targetPole && targetPole.spkStatus === 'SPK Diterbitkan') {
          const updated = { ...targetPole, spkStatus: 'Belum SPK' as const };
          const stampedPole = syncPoleInRefs(updated);
          recomputeMergedState();
          void executeWithOutbox({
            key: `pole:${stampedPole.id}`,
            type: 'savePole',
            payload: stampedPole
          });
        }
      }
    }

    void executeWithOutbox({
      key: `spkDel:${spk.id}`,
      type: 'deleteSpk',
      payload: { id: spk.id }
    });

    try {
      await fetch(`/api/spk/${encodeURIComponent(spk.id)}`, {
        method: 'DELETE',
        keepalive: true
      });
    } catch (err) {}
  };

  const handleAutoGenerateSpksFromAi = async (spkDrafts: Partial<MaintenanceWorkOrder>[]) => {
    for (const draft of spkDrafts) {
      if (draft.poleId) {
        const fullSpk: MaintenanceWorkOrder = {
          id: `SPK-${Date.now()}-${Math.random().toString().slice(2, 5)}`,
          spkNumber: `SPK/ULP-BGL/2026/${Math.floor(100 + Math.random() * 899)}`,
          poleId: draft.poleId,
          locationName: draft.locationName || 'Lokasi ULP Baguala',
          issueType: draft.issueType || 'Rabas Pohon (ROW < 3m)',
          priority: (draft.priority as any) || 'Tinggi',
          assignedTeam: draft.assignedTeam || 'Tim Yantek Regu A Passo',
          scheduledDate: new Date().toISOString().split('T')[0],
          status: 'Disetujui',
          aiRecommendation: draft.aiRecommendation,
          createdAt: new Date().toISOString().split('T')[0]
        };
        await handleCreateSpk(fullSpk);
      }
    }
  };

  const handleSaveNewPole = async (e: React.FormEvent) => {
    e.preventDefault();
    const poleId = newPoleId || `BGL-NEW-${String(poles.length + 1).padStart(3, '0')}`;
    const nowIso = new Date().toISOString();
    const newPole: PoleData = {
      id: poleId,
      code: `${newPoleFeeder.substring(10, 13).toUpperCase()}-TM-${String(poles.length + 1).padStart(3, '0')}`,
      feeder: newPoleFeeder,
      type: 'TM',
      lat: newPoleLat,
      lng: newPoleLng,
      locationName: newPoleLocation,
      material: 'Beton',
      heightMeters: 12,
      physicalCondition: 'Baik',
      installationYear: 2026,
      lastInspectionDate: nowIso.split('T')[0],
      clearanceDistanceMeters: newPoleClearance,
      clearanceStatus: newPoleClearance < 3.0 ? 'Pelanggaran ROW Pohon (<3.0m)' : 'Aman (≥3.0m)',
      clearanceObject: newPoleClearance < 3.0 ? 'Pohon Kelapa/Pala' : 'Bebas',
      spkStatus: 'Belum SPK',
      inspectionHistory: [],
      updatedAt: nowIso
    };

    const wasDeleted = deletedPoleIdsRef.current.has(poleId.toLowerCase()) || deletedPoleIdsRef.current.has(poleId);
    deletedPoleIdsRef.current.delete(poleId);
    deletedPoleIdsRef.current.delete(poleId.toLowerCase());
    localDeletedPoleIdsRef.current.delete(poleId);
    localDeletedPoleIdsRef.current.delete(poleId.toLowerCase());
    if (wasDeleted) {
      void persistCache(DELETED_POLES_STORAGE_KEY, Array.from(localDeletedPoleIdsRef.current));
    }

    localPolesRef.current = [newPole, ...localPolesRef.current];
    void persistCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current);
    basePolesRef.current = [newPole, ...basePolesRef.current];
    cloudPolesRef.current = [newPole, ...cloudPolesRef.current];
    recomputeMergedState();

    await settleAll([
      fetch('/api/poles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newPole),
        keepalive: true
      }).catch(() => {}),
      executeWithOutbox({
        key: `pole:${newPole.id}`,
        type: 'savePole',
        payload: newPole
      }),
      wasDeleted
        ? executeWithOutbox({
            key: 'appState',
            type: 'saveAppState',
            payload: { deletedPoleIds: Array.from(deletedPoleIdsRef.current) }
          })
        : Promise.resolve()
    ]);

    setShowAddPoleModal(false);
    handleSelectTab('map');
  };

  const { effectivePoles, effectiveSpans } = useMemo(
    () => applyPendingTreeCriticality(poles, spans, rowTrees),
    [poles, spans, rowTrees]
  );

  const rowViolations = effectivePoles.filter(p => p.clearanceDistanceMeters < 3.0).length;
  const criticalPoles = effectivePoles.filter(p => p.clearanceDistanceMeters < 1.5 || p.physicalCondition === 'Korosi Kritis').length;

  // If not logged in, render the dedicated PLN GROW Login Screen
  if (!currentUser) {
    return (
      <>
        <LoginScreen
          onLoginSuccess={(user) => {
            setSessionExpiredMessage(null);
            setCurrentUser(user);
          }}
          sessionExpiredMessage={sessionExpiredMessage}
        />
        <GeoLocationPermissionModal
          isOpen={showGeoModal}
          onClose={() => setShowGeoModal(false)}
        />
      </>
    );
  }

  return (
    <div className={`fixed inset-0 w-full h-[100dvh] max-h-[100dvh] overflow-hidden bg-slate-100 dark:bg-slate-950 font-sans text-slate-900 dark:text-slate-100 flex flex-col transition-colors duration-200 ${isLoggingOut ? 'animate-dashboard-exit pointer-events-none' : 'animate-dashboard-enter'}`}>
      
      {/* Navbar Header */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={handleSelectTab}
        totalPoles={effectivePoles.length}
        totalSpans={effectiveSpans.length}
        rowViolations={rowViolations}
        criticalPoles={criticalPoles}
        canAccessRowTreeMenu={canAccessRowTreeMenu}
        pendingRowTreesCount={rowTrees.filter(t => t.keteranganEksekusi === 'Belum Eksekusi').length}
        onOpenWhatsAppReport={() => handleOpenWhatsAppReport('spk')}
        masterName={masterName}
        currentUser={currentUser}
        onLogout={handleLogout}
        systemMeta={systemMeta}
        onOpenFeederDrawer={() => setShowFeederDrawer(true)}
        onAddCustomPole={() => setShowAddPoleModal(true)}
      />

      {/* Main Content Area - Locked flex height (min-h-0), directional smooth transitions */}
      <main className="flex-1 min-h-0 w-full relative overflow-hidden">
        {/* Map Tab - Kept mounted to preserve Leaflet instance & prevent reinitialization freeze */}
        <div
          aria-hidden={activeTab !== 'map'}
          className={`absolute inset-0 w-full h-full overflow-hidden ${
            activeTab === 'map'
              ? 'opacity-100 visible pointer-events-auto z-10 animate-tab-map-reveal'
              : 'opacity-0 invisible pointer-events-none z-0 transition-[opacity,visibility] duration-150 ease-out'
          }`}
        >
          <MapViewer
            poles={effectivePoles}
            spans={effectiveSpans}
            rowTrees={rowTrees}
            isActive={activeTab === 'map'}
            currentUser={currentUser}
            canAccessRowTreeMenu={canAccessRowTreeMenu}
            focusedTree={focusedTree}
            onClearFocusedTree={() => setFocusedTree(null)}
            onEditRowTree={(tree) => {
              if (!canAccessRowTreeMenu) return;
              setEditingTreeId(tree.id);
              handleSelectTab('rowTrees');
            }}
            feederColors={feederColors}
            feederVisibility={feederVisibility}
            onSelectPole={(pole) => setInspectingPole(pole)}
            onOpenAddInspection={(pole) => setInspectingPole(pole)}
            onCreateSpkForPole={(pole) => {
              handleCreateSpk({
                id: `SPK-${Date.now()}`,
                spkNumber: `SPK/ULP-BGL/2026/${String(spks.length + 101).padStart(3, '0')}`,
                poleId: pole.id,
                locationName: pole.locationName,
                issueType: `Rabas Pohon & Perbaikan (${pole.clearanceStatus})`,
                priority: pole.clearanceDistanceMeters < 1.5 ? 'Kritis' : 'Tinggi',
                assignedTeam: 'Tim Yantek Regu A Passo',
                scheduledDate: new Date().toISOString().split('T')[0],
                status: 'Disetujui',
                createdAt: new Date().toISOString().split('T')[0]
              });
            }}
            onDeletePole={handleDeletePole}
            onUpdatePole={handleUpdatePole}
            onAddCustomPole={() => setShowAddPoleModal(true)}
            onOpenFeederDrawer={() => setShowFeederDrawer(true)}
            onSaveSpan={handleCreateSpan}
            onUpdateSpan={handleUpdateSpan}
            onDeleteSpan={handleDeleteSpan}
          />
        </div>

        {/* Form Peta Pohon Tab - Strictly accessible ONLY for User ID petugasrow, 9925045ZY & 8808008G */}
        {canAccessRowTreeMenu && visitedTabs['rowTrees'] && (
          <div
            ref={(el) => { tabPanelRefs.current['rowTrees'] = el; }}
            aria-hidden={activeTab !== 'rowTrees'}
            className={`absolute inset-0 w-full h-full overflow-hidden ${
              activeTab === 'rowTrees'
                ? `opacity-100 visible pointer-events-auto z-10 ${tabDirection === 'forward' ? 'animate-tab-enter-forward' : 'animate-tab-enter-backward'}`
                : 'opacity-0 invisible pointer-events-none z-0 transition-[opacity,visibility] duration-150 ease-out'
            }`}
          >
            <RowTreeInspectionManager
              rowTrees={rowTrees}
              poles={poles}
              currentUser={currentUser}
              onSaveTree={handleSaveRowTree}
              onDeleteTree={handleDeleteRowTree}
              onFocusTreeOnMap={(tree) => {
                setFocusedTree(tree);
                handleSelectTab('map');
              }}
              onOpenDailyRecapWhatsApp={(dateKey) =>
                handleOpenWhatsAppReport('rowDaily', undefined, undefined, undefined, dateKey)
              }
              onOpenTreeWhatsApp={(tree) =>
                handleOpenWhatsAppReport('tree', undefined, undefined, tree.id)
              }
              initialEditingTreeId={editingTreeId}
              onClearInitialEdit={() => setEditingTreeId(null)}
            />
          </div>
        )}

        {visitedTabs['clearance'] && (
          <div
            ref={(el) => { tabPanelRefs.current['clearance'] = el; }}
            aria-hidden={activeTab !== 'clearance'}
            className={`absolute inset-0 w-full h-full overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] pb-20 md:pb-6 ${
              activeTab === 'clearance'
                ? `opacity-100 visible pointer-events-auto z-10 ${tabDirection === 'forward' ? 'animate-tab-enter-forward' : 'animate-tab-enter-backward'}`
                : 'opacity-0 invisible pointer-events-none z-0 transition-[opacity,visibility] duration-150 ease-out'
            }`}
          >
            <CableClearanceManager
              poles={effectivePoles}
              spans={effectiveSpans}
              onOpenMapAtPole={(pole) => handleSelectTab('map')}
              onCreateSpkForPole={(pole) => {
                handleCreateSpk({
                  id: `SPK-${Date.now()}`,
                  spkNumber: `SPK/ULP-BGL/2026/${String(spks.length + 101).padStart(3, '0')}`,
                  poleId: pole.id,
                  locationName: pole.locationName,
                  issueType: `Rabas Pohon (Pelanggaran ROW ${pole.clearanceDistanceMeters}m)`,
                  priority: pole.clearanceDistanceMeters < 1.5 ? 'Kritis' : 'Tinggi',
                  assignedTeam: 'Tim Yantek Regu A Passo',
                  scheduledDate: new Date().toISOString().split('T')[0],
                  status: 'Disetujui',
                  createdAt: new Date().toISOString().split('T')[0]
                });
              }}
              onUpdateClearanceDistance={handleUpdateClearance}
              onDeletePole={handleDeletePole}
              onUpdateSpan={handleUpdateSpan}
              onDeleteSpan={handleDeleteSpan}
              onRealignCables={!isPetugasRow ? handleRealignCableSpans : undefined}
            />
          </div>
        )}

        {visitedTabs['ai'] && (
          <div
            ref={(el) => { tabPanelRefs.current['ai'] = el; }}
            aria-hidden={activeTab !== 'ai'}
            className={`absolute inset-0 w-full h-full overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] pb-20 md:pb-6 ${
              activeTab === 'ai'
                ? `opacity-100 visible pointer-events-auto z-10 ${tabDirection === 'forward' ? 'animate-tab-enter-forward' : 'animate-tab-enter-backward'}`
                : 'opacity-0 invisible pointer-events-none z-0 transition-[opacity,visibility] duration-150 ease-out'
            }`}
          >
            <AiPredictiveDashboard
              poles={effectivePoles}
              spans={effectiveSpans}
              onAutoGenerateSpks={handleAutoGenerateSpksFromAi}
            />
          </div>
        )}

        {visitedTabs['spk'] && (
          <div
            ref={(el) => { tabPanelRefs.current['spk'] = el; }}
            aria-hidden={activeTab !== 'spk'}
            className={`absolute inset-0 w-full h-full overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] pb-20 md:pb-6 ${
              activeTab === 'spk'
                ? `opacity-100 visible pointer-events-auto z-10 ${tabDirection === 'forward' ? 'animate-tab-enter-forward' : 'animate-tab-enter-backward'}`
                : 'opacity-0 invisible pointer-events-none z-0 transition-[opacity,visibility] duration-150 ease-out'
            }`}
          >
            <SpkManager
              spks={spks}
              poles={effectivePoles}
              onCreateSpk={handleCreateSpk}
              onDeleteSpk={handleDeleteSpk}
              onOpenWhatsAppReport={(spk) => handleOpenWhatsAppReport('spk', spk?.id, spk?.poleId)}
            />
          </div>
        )}

        {visitedTabs['kmz'] && (
          <div
            ref={(el) => { tabPanelRefs.current['kmz'] = el; }}
            aria-hidden={activeTab !== 'kmz'}
            className={`absolute inset-0 w-full h-full overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] pb-20 md:pb-6 ${
              activeTab === 'kmz'
                ? `opacity-100 visible pointer-events-auto z-10 ${tabDirection === 'forward' ? 'animate-tab-enter-forward' : 'animate-tab-enter-backward'}`
                : 'opacity-0 invisible pointer-events-none z-0 transition-[opacity,visibility] duration-150 ease-out'
            }`}
          >
            <KmzUploader
              onImportSuccess={handleImportKmzPoles}
              onImportTreesSuccess={handleImportKmzTrees}
              onLoadSampleKmz={() => {
                fetchPoles();
                handleSelectTab('map');
              }}
              onRestoreMasterData={() => handleRestoreMasterData(isMasterCleared)}
              onUpdateMasterData={handleUpdateMasterData}
              onDeleteMasterData={handleDeleteMasterData}
              masterName={masterName}
              masterNotes={masterNotes}
              isMasterCleared={isMasterCleared}
              totalMasterPoles={poles.length}
              totalMasterSpans={spans.length}
              uploadHistory={kmzUploadHistory}
              onUpdateUploadHistory={handleUpdateKmzUploadHistory}
              onDeleteUploadHistory={handleDeleteKmzUploadHistory}
              onOpenMap={() => handleSelectTab('map')}
              onOpenRowTreeMenu={canAccessRowTreeMenu ? () => handleSelectTab('rowTrees') : undefined}
            />
          </div>
        )}

        {visitedTabs['users'] && (
          <div
            ref={(el) => { tabPanelRefs.current['users'] = el; }}
            aria-hidden={activeTab !== 'users'}
            className={`absolute inset-0 w-full h-full overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] pb-20 md:pb-6 ${
              activeTab === 'users'
                ? `opacity-100 visible pointer-events-auto z-10 ${tabDirection === 'forward' ? 'animate-tab-enter-forward' : 'animate-tab-enter-backward'}`
                : 'opacity-0 invisible pointer-events-none z-0 transition-[opacity,visibility] duration-150 ease-out'
            }`}
          >
            <UserManagement currentUser={currentUser} />
          </div>
        )}
      </main>

      {/* Inspection Modal */}
      {inspectingPole && (
        <AddInspectionModal
          pole={inspectingPole}
          onClose={() => setInspectingPole(null)}
          onSubmitInspection={handleSubmitInspection}
        />
      )}

      {/* Manual Add Pole Modal */}
      {showAddPoleModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl text-slate-900 dark:text-slate-100 transition-colors animate-modal-pop">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-bold text-base text-slate-900 dark:text-white">Tambah Titik Tiang Listrik Baru</h3>
              <button onClick={() => setShowAddPoleModal(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNewPole} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">ID Tiang Unik</label>
                <input
                  type="text"
                  value={newPoleId}
                  onChange={(e) => setNewPoleId(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl focus:outline-none focus:border-cyan-500"
                  placeholder="Contoh: BGL-PSS-099"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Penyulang</label>
                <FeederCombobox
                  value={newPoleFeeder}
                  onChange={setNewPoleFeeder}
                  options={Array.from(new Set(poles.map(p => p.feeder)))}
                  placeholder="Ketik nama penyulang atau pilih..."
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Latitude GPS</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={newPoleLat}
                    onChange={(e) => setNewPoleLat(parseFloat(e.target.value))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl focus:outline-none focus:border-cyan-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Longitude GPS</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={newPoleLng}
                    onChange={(e) => setNewPoleLng(parseFloat(e.target.value))}
                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl focus:outline-none focus:border-cyan-500"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Nama Lokasi / Jalan</label>
                <input
                  type="text"
                  value={newPoleLocation}
                  onChange={(e) => setNewPoleLocation(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl focus:outline-none focus:border-cyan-500"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1 font-semibold">Jarak Kabel ke Objek Terdekat (m)</label>
                <input
                  type="number"
                  step="0.1"
                  value={newPoleClearance}
                  onChange={(e) => setNewPoleClearance(parseFloat(e.target.value))}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl font-bold focus:outline-none focus:border-cyan-500"
                  required
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddPoleModal(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 font-semibold rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl shadow-md"
                >
                  Simpan Tiang
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Feeder & Cable Color Management Drawer */}
      <FeederManagerDrawer
        isOpen={showFeederDrawer}
        onClose={() => setShowFeederDrawer(false)}
        poles={effectivePoles}
        feederColors={feederColors}
        feederVisibility={feederVisibility}
        onUpdateFeederColor={handleUpdateFeederColor}
        onToggleFeederVisibility={handleToggleFeederVisibility}
        onToggleAllFeeders={handleToggleAllFeeders}
        onFocusFeederOnMap={(feederName) => {
          setActiveTab('map');
          setShowFeederDrawer(false);
        }}
        onDeleteFeeder={handleDeleteFeeder}
        onRenameFeeder={handleRenameFeeder}
        onRealignCables={!isPetugasRow ? handleRealignCableSpans : undefined}
        isPetugasRow={isPetugasRow}
        onOpenKmzUploader={() => {
          if (!isPetugasRow) {
            setShowFeederDrawer(false);
            setActiveTab('kmz');
          }
        }}
      />

      {/* Automatic Network Connectivity & Background Sync Toast */}
      <OfflineIndicator
        pendingSyncCount={outboxStatus.pendingCount}
        isFlushing={outboxStatus.isFlushing}
        quotaExceeded={syncDiagnostics.quotaExceeded || outboxStatus.quotaBlocked}
      />

      {/* In-App Geographic Location Access Request Modal (matching user specification) */}
      <GeoLocationPermissionModal
        isOpen={showGeoModal}
        onClose={() => setShowGeoModal(false)}
      />

      {/* WhatsApp Official Report Modal */}
      <WhatsAppReportModal
        isOpen={showWhatsAppModal}
        onClose={() => setShowWhatsAppModal(false)}
        poles={effectivePoles}
        spans={effectiveSpans}
        spks={spks}
        rowTrees={rowTrees}
        initialCategory={whatsAppCategory}
        initialSpkId={whatsAppSpkId}
        initialPoleId={whatsAppPoleId}
        initialTreeId={whatsAppTreeId}
        initialRowDailyDate={whatsAppRowDailyDate}
      />

    </div>
  );
}
