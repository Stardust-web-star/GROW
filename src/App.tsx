import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { PoleData, CableSpan, MaintenanceWorkOrder, InspectionRecord, UserAccount, RowTreeInspection, KmzUploadHistoryRecord } from './types';
import { INITIAL_POLES, INITIAL_SPANS, INITIAL_SPKS } from './data/initialPoles';
import { applyPendingTreeCriticality } from './utils/treeProximity';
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
  saveRowTreeToCloud,
  saveRowTreesBatchToCloud,
  deleteRowTreeFromCloud,
  deleteRowTreesBatchFromCloud,
  saveKmzUploadHistoryToCloud,
  deleteKmzUploadHistoryFromCloud,
  saveAppStateToCloud,
  subscribeToPoles,
  subscribeToSpans,
  subscribeToSpks,
  subscribeToRowTrees,
  subscribeToKmzUploadHistory,
  subscribeToAppState,
  ensureAllGreenBaselineInCloud,
  mergePolesWithCloud,
  mergeSpansWithCloud
} from './lib/syncManager';
import { SystemMetaState } from './lib/firebase';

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
      localStorage.removeItem('grow_pln_user');

      const saved = sessionStorage.getItem('grow_pln_user');
      const lastActive = sessionStorage.getItem('grow_last_activity');
      if (saved) {
        if (lastActive) {
          const elapsed = Date.now() - parseInt(lastActive, 10);
          if (elapsed >= 7 * 60 * 1000) {
            sessionStorage.removeItem('grow_pln_user');
            sessionStorage.removeItem('grow_last_activity');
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
      const disallowed = sessionStorage.getItem('pln_geo_disallowed');
      const granted = localStorage.getItem('pln_geo_permission');
      if (disallowed === 'true' || granted === 'granted') return;

      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' as PermissionName })
          .then((status) => {
            if (status.state === 'prompt') {
              setShowGeoModal(true);
            } else if (status.state === 'granted') {
              localStorage.setItem('pln_geo_permission', 'granted');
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
      sessionStorage.removeItem('grow_pln_user');
      sessionStorage.removeItem('grow_last_activity');
      localStorage.removeItem('grow_pln_user');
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
    sessionStorage.setItem('grow_last_activity', Date.now().toString());

    let timeoutId: any;

    const resetInactivityTimer = () => {
      sessionStorage.setItem('grow_last_activity', Date.now().toString());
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
      const lastActive = sessionStorage.getItem('grow_last_activity');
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
  const canAccessRowTreeMenu = normalizedUserId === 'petugasrow' || normalizedUserId === '9925045zy';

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
  const DELETED_HISTORY_IDS_STORAGE_KEY = 'grow_deleted_history_ids_cache';
  const DELETED_ROW_TREES_STORAGE_KEY = 'grow_deleted_row_tree_ids_cache';
  const HISTORY_LINKED_ITEMS_STORAGE_KEY = 'grow_history_linked_items_cache';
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

  const readJsonCache = <T,>(key: string, fallback: T): T => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        return JSON.parse(raw) as T;
      }
    } catch {}
    return fallback;
  };

  const writeJsonCache = (key: string, value: unknown) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  };

  const initialMasterCleared = useMemo(() => {
    try {
      return localStorage.getItem(MASTER_CLEARED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }, []);

  const initialMasterName = useMemo(() => {
    try {
      const stored = localStorage.getItem(MASTER_NAME_STORAGE_KEY);
      if (stored !== null) return stored;
    } catch {}
    return initialMasterCleared ? '' : DEFAULT_MASTER_NAME;
  }, [initialMasterCleared]);

  const initialMasterNotes = useMemo(() => {
    try {
      const stored = localStorage.getItem(MASTER_NOTES_STORAGE_KEY);
      if (stored !== null) return stored;
    } catch {}
    return initialMasterCleared ? '' : DEFAULT_MASTER_NOTES;
  }, [initialMasterCleared]);

  const initialMasterClearedAt = useMemo(() => {
    try {
      return localStorage.getItem(MASTER_CLEARED_AT_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  }, []);

  const initialMasterUpdatedAt = useMemo(() => {
    try {
      return localStorage.getItem(MASTER_UPDATED_AT_STORAGE_KEY) || '';
    } catch {
      return '';
    }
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
  const masterClearedAtRef = useRef<string>(initialMasterClearedAt);
  const masterUpdatedAtRef = useRef<string>(initialMasterUpdatedAt);
  const masterNameRef = useRef<string>(initialMasterName);
  const masterNotesRef = useRef<string>(initialMasterNotes);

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
      const filtered = rawList.filter((item) => {
        if (!item?.id) return false;
        if (deletedHistoryIdsRef.current.has(item.id)) return false;
        if (cleared && item.importMode === 'master') return false;
        return true;
      });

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
      const cached = localStorage.getItem('grow_spks_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return INITIAL_SPKS;
  });
  const [rowTrees, setRowTrees] = useState<RowTreeInspection[]>(() => {
    try {
      const cached = localStorage.getItem('grow_row_trees_cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          return parsed.filter((t) => t?.id && !initialDeletedRowTreeIds.has(t.id));
        }
      }
    } catch {}
    return [];
  });
  const [kmzUploadHistory, setKmzUploadHistory] = useState<KmzUploadHistoryRecord[]>(() => {
    const cached = readJsonCache<KmzUploadHistoryRecord[]>('grow_kmz_upload_history_cache', []);
    const baseList = Array.isArray(cached) ? cached : [];
    const next = mergeHistoryWithActiveMaster(
      baseList,
      initialMasterName,
      initialMasterCleared,
      initialMasterCleared ? [] : INITIAL_POLES,
      initialMasterCleared ? [] : INITIAL_SPANS,
      initialMasterNotes
    );
    writeJsonCache('grow_kmz_upload_history_cache', next);
    return next;
  });
  const [focusedTree, setFocusedTree] = useState<RowTreeInspection | null>(null);
  const [editingTreeId, setEditingTreeId] = useState<string | null>(null);
  const [masterName, setMasterName] = useState<string>(initialMasterName);
  const [masterNotes, setMasterNotes] = useState<string>(initialMasterNotes);
  const [isMasterCleared, setIsMasterCleared] = useState<boolean>(initialMasterCleared);
  const [isCloudSyncing, setIsCloudSyncing] = useState<boolean>(true);
  const [systemMeta, setSystemMeta] = useState<SystemMetaState | null>(null);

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
      saveAppStateToCloud({ feederColors: JSON.stringify(updated) }).catch(() => {});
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

    // 1. Update all poles belonging to this feeder
    const updatedPoles = poles.map(p => p.feeder === oldName ? { ...p, feeder: trimmed } : p);
    setPoles(updatedPoles);

    // 2. Update all spans belonging to this feeder
    const updatedSpans = spans.map(s => s.feeder === oldName ? { ...s, feeder: trimmed } : s);
    setSpans(updatedSpans);
    baseSpansRef.current = baseSpansRef.current.map(s => s.feeder === oldName ? { ...s, feeder: trimmed } : s);
    cloudSpansRef.current = cloudSpansRef.current.map(s => s.feeder === oldName ? { ...s, feeder: trimmed } : s);

    // 3. Migrate colors & visibility
    setFeederColors(prev => {
      const copy = { ...prev };
      if (copy[oldName]) {
        copy[trimmed] = copy[oldName];
      }
      return copy;
    });

    setFeederVisibility(prev => {
      const copy = { ...prev };
      if (copy[oldName] !== undefined) {
        copy[trimmed] = copy[oldName];
      }
      return copy;
    });

    // 4. Persist changed poles & spans to Cloud Firestore
    try {
      const changedPoles = updatedPoles.filter(p => p.feeder === trimmed);
      for (const p of changedPoles) {
        savePoleToCloud(p).catch(() => {});
      }
      const changedSpans = updatedSpans.filter(s => s.feeder === trimmed);
      for (const s of changedSpans) {
        saveSpanToCloud(s).catch(() => {});
      }
      await saveAppStateToCloud({
        feederColors: JSON.stringify({ ...feederColors, [trimmed]: feederColors[oldName] || '#22C55E' })
      });
    } catch (err) {
      console.error('Error persisting renamed feeder:', err);
    }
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
      const clearedMs = Date.parse(masterClearedAtRef.current) || 0;
      return combined.filter((p) => {
        const uMs = p.updatedAt ? Date.parse(p.updatedAt) : 0;
        return uMs > clearedMs;
      });
    }
    return combined;
  }, []);

  const getCombinedSpansOverlay = useCallback((): CableSpan[] => {
    // Combine cloud and local spans ordered oldest -> newest by updatedAt so the newest mutation always wins in mergeSpansWithCloud
    let combined = [...cloudSpansRef.current, ...localSpansRef.current];
    if (masterClearedRef.current && masterClearedAtRef.current) {
      const clearedMs = Date.parse(masterClearedAtRef.current) || 0;
      combined = combined.filter((s) => {
        const uMs = s.updatedAt ? Date.parse(s.updatedAt) : 0;
        return uMs > clearedMs;
      });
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
      if (res.ok) {
        const data = await res.json();
        if (data.masterCleared === true) {
          masterClearedRef.current = true;
          setIsMasterCleared(true);
          masterNameRef.current = '';
          setMasterName('');
          masterNotesRef.current = '';
          setMasterNotes('');
          basePolesRef.current = [];
          baseSpansRef.current = [];
          try {
            localStorage.setItem(MASTER_CLEARED_STORAGE_KEY, 'true');
            localStorage.setItem(MASTER_NAME_STORAGE_KEY, '');
            localStorage.setItem(MASTER_NOTES_STORAGE_KEY, '');
          } catch {}
          setKmzUploadHistory((prev) => {
            const next = mergeHistoryWithActiveMaster(prev, '', true, [], [], '');
            writeJsonCache('grow_kmz_upload_history_cache', next);
            return next;
          });
        } else {
          masterClearedRef.current = false;
          setIsMasterCleared(false);
          try {
            localStorage.setItem(MASTER_CLEARED_STORAGE_KEY, 'false');
          } catch {}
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
          try {
            localStorage.setItem(MASTER_NAME_STORAGE_KEY, resolvedMasterName);
            localStorage.setItem(MASTER_NOTES_STORAGE_KEY, resolvedMasterNotes);
          } catch {}

          setKmzUploadHistory((prev) => {
            const next = mergeHistoryWithActiveMaster(
              prev,
              resolvedMasterName,
              false,
              basePolesRef.current,
              baseSpansRef.current,
              resolvedMasterNotes
            );
            writeJsonCache('grow_kmz_upload_history_cache', next);
            return next;
          });
        }
        recomputeMergedState();
      }
    } catch (err) {
      // Backend not running (e.g. static on Vercel), handled by bundled data, localStorage, & Firestore
    }
  };

  const fetchSpks = async () => {
    try {
      const res = await fetch('/api/spk');
      if (res.ok) {
        const data = await res.json();
        if (data.spks && data.spks.length > 0) setSpks(data.spks);
      }
    } catch (err) {}
  };

  // Two-Way Real-Time Synchronization Listener Setup
  useEffect(() => {
    ensureAllGreenBaselineInCloud().catch((err) => {
      console.warn('[Baseline] Skip/retry:', err);
    });
    fetchPoles();
    fetchSpks();

    // 1. Subscribe to App State (deletion ledger & global settings)
    const unsubAppState = subscribeToAppState(
      (appState) => {
        if (appState) {
          setSystemMeta(appState);
          if (appState.baselineAllGreenV1 === true) {
            try {
              localStorage.setItem('grow_baseline_all_green_v1', 'true');
            } catch {}
          }
          const cloudDeletedPoles = Array.isArray(appState.deletedPoleIds)
            ? appState.deletedPoleIds.map(id => (id || '').toLowerCase()).filter(Boolean)
            : [];
          deletedPoleIdsRef.current = new Set([
            ...cloudDeletedPoles,
            ...Array.from(localDeletedPoleIdsRef.current)
          ]);

          const cloudDeletedSpans = Array.isArray(appState.deletedSpanIds)
            ? appState.deletedSpanIds.map(id => (id || '').toLowerCase()).filter(Boolean)
            : [];
          const mergedDeletedSpans = new Set([
            ...cloudDeletedSpans,
            ...Array.from(localDeletedSpanIdsRef.current)
          ]);

          // Do not let a stale cloud deletion ledger hide a span drawn more recently in localSpansRef
          const appUpdatedMs = appState.lastUpdated ? Date.parse(appState.lastUpdated) : 0;
          const allPolesForAlias = [...basePolesRef.current, ...cloudPolesRef.current, ...localPolesRef.current];
          for (const ls of localSpansRef.current) {
            const lsUpdatedMs = ls.updatedAt ? Date.parse(ls.updatedAt) : 0;
            if (lsUpdatedMs >= appUpdatedMs) {
              const findAliases = (idOrCode?: string) => {
                const k = (idOrCode || '').trim().toLowerCase();
                if (!k) return [];
                const p = allPolesForAlias.find(
                  item => item.id.trim().toLowerCase() === k || (item.code && item.code.trim().toLowerCase() === k)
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

          const localMasterUpdatedMs = masterUpdatedAtRef.current
            ? Date.parse(masterUpdatedAtRef.current) || 0
            : 0;
          if (appState.masterName !== undefined && appUpdatedMs >= localMasterUpdatedMs) {
            if (appState.masterName === '') {
              masterClearedRef.current = true;
              setIsMasterCleared(true);
              masterNameRef.current = '';
              setMasterName('');
              basePolesRef.current = [];
              baseSpansRef.current = [];
              try {
                localStorage.setItem(MASTER_CLEARED_STORAGE_KEY, 'true');
                localStorage.setItem(MASTER_NAME_STORAGE_KEY, '');
              } catch {}
            } else {
              masterClearedRef.current = false;
              setIsMasterCleared(false);
              masterNameRef.current = appState.masterName;
              setMasterName(appState.masterName);
              try {
                localStorage.setItem(MASTER_CLEARED_STORAGE_KEY, 'false');
                localStorage.setItem(MASTER_NAME_STORAGE_KEY, appState.masterName);
              } catch {}
            }
          }

          if (appState.feederColors) {
            try {
              const parsed = JSON.parse(appState.feederColors);
              setFeederColors(prev => ({ ...prev, ...parsed }));
            } catch (e) {}
          }
          recomputeMergedState();
        }
      },
      () => {
        setIsCloudSyncing(false);
      }
    );

    // 2. Subscribe to Real-Time Cloud Poles (updated or created on Vercel or AI Studio)
    const unsubPoles = subscribeToPoles((cloudPoles) => {
      cloudPolesRef.current = cloudPoles || [];
      recomputeMergedState();
      setIsCloudSyncing(true);
    }, () => {
      setIsCloudSyncing(false);
    });

    // 3. Subscribe to Real-Time Cloud Cable Spans (tarik kabel, ubah kondisi di Vercel atau AI Studio)
    const unsubSpans = subscribeToSpans((cloudSpans) => {
      cloudSpansRef.current = cloudSpans || [];
      recomputeMergedState();
      setIsCloudSyncing(true);
    }, () => {
      setIsCloudSyncing(false);
    });

    // 4. Subscribe to Real-Time Work Orders (SPK)
    const unsubSpks = subscribeToSpks(
      (cloudSpks) => {
        const list = cloudSpks || [];
        setSpks(list);
        try {
          localStorage.setItem('grow_spks_cache', JSON.stringify(list));
        } catch {}
      },
      () => {
        setIsCloudSyncing(false);
      }
    );

    // 5. Subscribe to Real-Time ROW Tree Inspections (Form Peta Pohon)
    const unsubRowTrees = subscribeToRowTrees(
      (cloudTrees) => {
        setRowTrees((prev) => {
          const filteredCloud = (cloudTrees || []).filter(
            (t) => t?.id && !deletedRowTreeIdsRef.current.has(t.id)
          );
          const cloudIds = new Set(filteredCloud.map((t) => t.id));
          const localUnsynced = prev.filter(
            (t) => t?.id && !deletedRowTreeIdsRef.current.has(t.id) && !cloudIds.has(t.id)
          );
          const merged = [...filteredCloud, ...localUnsynced];
          try {
            localStorage.setItem('grow_row_trees_cache', JSON.stringify(merged));
          } catch {}
          return merged;
        });
      },
      () => {
        setIsCloudSyncing(false);
      }
    );

    // 6. Subscribe to Real-Time KMZ/KML Upload History
    const unsubKmzHistory = subscribeToKmzUploadHistory(
      (cloudHistory) => {
        setKmzUploadHistory((prev) => {
          const cloudIds = new Set((cloudHistory || []).map((c) => c.id));
          const localOnly = prev.filter((item) => !cloudIds.has(item.id));
          const combined = [...(cloudHistory || []), ...localOnly];
          const next = mergeHistoryWithActiveMaster(
            combined,
            masterNameRef.current,
            masterClearedRef.current,
            basePolesRef.current,
            baseSpansRef.current,
            masterNotesRef.current
          );
          writeJsonCache('grow_kmz_upload_history_cache', next);
          return next;
        });
      },
      () => {
        setIsCloudSyncing(false);
      }
    );

    return () => {
      unsubAppState();
      unsubPoles();
      unsubSpans();
      unsubSpks();
      unsubRowTrees();
      unsubKmzHistory();
    };
  }, []);

  const handleSaveRowTree = async (tree: RowTreeInspection) => {
    if (tree.id && deletedRowTreeIdsRef.current.has(tree.id)) {
      deletedRowTreeIdsRef.current.delete(tree.id);
      writeJsonCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current));
    }
    setRowTrees((prev) => {
      const exists = prev.some((t) => t.id === tree.id);
      const next = exists ? prev.map((t) => (t.id === tree.id ? tree : t)) : [tree, ...prev];
      try {
        localStorage.setItem('grow_row_trees_cache', JSON.stringify(next));
      } catch {}
      return next;
    });
    void saveRowTreeToCloud(tree).catch((err) => {
      console.error('Error saving ROW tree to Cloud Firestore:', err);
    });
  };

  const handleDeleteRowTree = async (treeId: string) => {
    if (treeId) {
      deletedRowTreeIdsRef.current.add(treeId);
      writeJsonCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current));
    }
    setFocusedTree((prev) => (prev?.id === treeId ? null : prev));
    setEditingTreeId((prev) => (prev === treeId ? null : prev));
    setRowTrees((prev) => {
      const next = prev.filter((t) => t.id !== treeId);
      try {
        localStorage.setItem('grow_row_trees_cache', JSON.stringify(next));
      } catch {}
      return next;
    });
    void deleteRowTreeFromCloud(treeId).catch((err) => {
      console.error('Error deleting ROW tree from Cloud Firestore:', err);
    });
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
      writeJsonCache(LOCAL_POLES_STORAGE_KEY, []);
      writeJsonCache(LOCAL_SPANS_STORAGE_KEY, []);
      writeJsonCache(DELETED_POLES_STORAGE_KEY, []);
      writeJsonCache(DELETED_SPANS_STORAGE_KEY, []);

      deletedHistoryIdsRef.current.delete(MASTER_HISTORY_ID);
      writeJsonCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));

      let restoredPoles = shouldResetDefault || basePolesRef.current.length === 0 ? [...INITIAL_POLES] : [...basePolesRef.current];
      let restoredSpans = shouldResetDefault || baseSpansRef.current.length === 0 ? [...INITIAL_SPANS] : [...baseSpansRef.current];
      let restoredName = shouldResetDefault ? DEFAULT_MASTER_NAME : masterNameRef.current || DEFAULT_MASTER_NAME;
      let restoredNotes = shouldResetDefault ? DEFAULT_MASTER_NOTES : masterNotesRef.current || DEFAULT_MASTER_NOTES;

      masterClearedRef.current = false;
      setIsMasterCleared(false);
      masterClearedAtRef.current = '';
      masterUpdatedAtRef.current = nowIso;
      masterNameRef.current = restoredName;
      setMasterName(restoredName);
      masterNotesRef.current = restoredNotes;
      setMasterNotes(restoredNotes);

      try {
        localStorage.setItem(MASTER_CLEARED_STORAGE_KEY, 'false');
        localStorage.setItem(MASTER_CLEARED_AT_STORAGE_KEY, '');
        localStorage.setItem(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
        localStorage.setItem(MASTER_NAME_STORAGE_KEY, restoredName);
        localStorage.setItem(MASTER_NOTES_STORAGE_KEY, restoredNotes);
      } catch {}

      basePolesRef.current = restoredPoles;
      baseSpansRef.current = restoredSpans;
      cloudPolesRef.current = [];
      cloudSpansRef.current = [];

      setPoles(restoredPoles);
      setSpans(restoredSpans);
      setSpks([]);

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
        writeJsonCache('grow_kmz_upload_history_cache', next);
        return next;
      });

      await Promise.allSettled([
        fetch('/api/master/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ resetToDefault: shouldResetDefault }),
          keepalive: true
        })
          .then(async (res) => {
            if (res.ok) {
              const data = await res.json();
              if (Array.isArray(data.poles) && data.poles.length > 0) {
                basePolesRef.current = data.poles;
                baseSpansRef.current = Array.isArray(data.spans) ? data.spans : [];
                recomputeMergedState();
              }
            }
          })
          .catch(() => {}),
        saveAppStateToCloud({
          masterName: restoredName,
          deletedPoleIds: [],
          deletedSpanIds: []
        }).catch(() => {}),
        saveKmzUploadHistoryToCloud(masterHistoryRecord).catch(() => {}),
        ensureAllGreenBaselineInCloud(true).catch(() => {})
      ]);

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

    masterClearedRef.current = false;
    setIsMasterCleared(false);
    masterUpdatedAtRef.current = nowIso;
    masterNameRef.current = trimmedName;
    setMasterName(trimmedName);
    masterNotesRef.current = trimmedNotes;
    setMasterNotes(trimmedNotes);

    try {
      localStorage.setItem(MASTER_CLEARED_STORAGE_KEY, 'false');
      localStorage.setItem(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
      localStorage.setItem(MASTER_NAME_STORAGE_KEY, trimmedName);
      localStorage.setItem(MASTER_NOTES_STORAGE_KEY, trimmedNotes);
    } catch {}

    let updatedMasterRecord: KmzUploadHistoryRecord | null = null;
    setKmzUploadHistory((prev) => {
      const existingMasterIdx = prev.findIndex((item) => item.importMode === 'master');
      let next: KmzUploadHistoryRecord[];
      if (existingMasterIdx !== -1) {
        const updated = {
          ...prev[existingMasterIdx],
          fileName: trimmedName,
          notes: trimmedNotes
        };
        updatedMasterRecord = updated;
        next = prev.map((item, idx) => (idx === existingMasterIdx ? updated : item));
      } else {
        const created = buildMasterHistoryRecord(
          trimmedName,
          poles,
          spans,
          trimmedNotes
        );
        updatedMasterRecord = created;
        deletedHistoryIdsRef.current.delete(created.id);
        writeJsonCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));
        next = [created, ...prev];
      }
      writeJsonCache('grow_kmz_upload_history_cache', next);
      return next;
    });

    await Promise.allSettled([
      fetch('/api/master', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ masterName: trimmedName, masterNotes: trimmedNotes }),
        keepalive: true
      }).catch(() => {}),
      saveAppStateToCloud({
        masterName: trimmedName
      }).catch(() => {}),
      updatedMasterRecord
        ? saveKmzUploadHistoryToCloud(updatedMasterRecord).catch(() => {})
        : Promise.resolve()
    ]);
  };

  const handleDeleteMasterData = async () => {
    const nowIso = new Date().toISOString();
    const knownCloudPoleIds = cloudPolesRef.current.map((p) => p.id).filter(Boolean);
    const knownCloudSpanIds = cloudSpansRef.current.map((s) => s.id).filter(Boolean);

    masterClearedRef.current = true;
    setIsMasterCleared(true);
    masterClearedAtRef.current = nowIso;
    masterUpdatedAtRef.current = nowIso;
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

    try {
      localStorage.setItem(MASTER_CLEARED_STORAGE_KEY, 'true');
      localStorage.setItem(MASTER_CLEARED_AT_STORAGE_KEY, nowIso);
      localStorage.setItem(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
      localStorage.setItem(MASTER_NAME_STORAGE_KEY, '');
      localStorage.setItem(MASTER_NOTES_STORAGE_KEY, '');
    } catch {}
    writeJsonCache(LOCAL_POLES_STORAGE_KEY, []);
    writeJsonCache(LOCAL_SPANS_STORAGE_KEY, []);
    writeJsonCache(DELETED_POLES_STORAGE_KEY, []);
    writeJsonCache(DELETED_SPANS_STORAGE_KEY, []);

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
      writeJsonCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));
      writeJsonCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
      const next = prev.filter((item) => item.importMode !== 'master');
      writeJsonCache('grow_kmz_upload_history_cache', next);
      return next;
    });

    // Wait briefly only for fast localhost Express server persistence; run cloud deletes asynchronously
    await Promise.race([
      fetch('/api/master', {
        method: 'DELETE',
        keepalive: true
      }).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 400))
    ]);

    void Promise.allSettled([
      saveAppStateToCloud({
        masterName: '',
        deletedPoleIds: [],
        deletedSpanIds: []
      }).catch(() => {}),
      deletePolesBatchFromCloud(knownCloudPoleIds).catch(() => {}),
      deleteSpansBatchFromCloud(knownCloudSpanIds).catch(() => {}),
      ...Array.from(new Set(masterHistoryIds)).map((id) =>
        deleteKmzUploadHistoryFromCloud(id).catch(() => {})
      )
    ]);
  };

  const recordKmzUploadHistory = useCallback(async (record: KmzUploadHistoryRecord) => {
    deletedHistoryIdsRef.current.delete(record.id);
    writeJsonCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));

    setKmzUploadHistory((prev) => {
      const next = [record, ...prev.filter((r) => r.id !== record.id)];
      try {
        localStorage.setItem('grow_kmz_upload_history_cache', JSON.stringify(next));
      } catch {}
      return next;
    });
    try {
      await saveKmzUploadHistoryToCloud(record);
    } catch (err) {
      console.error('Error saving KMZ upload history to Cloud Firestore:', err);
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
      writeJsonCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
    }

    const updatedRecord: KmzUploadHistoryRecord = {
      ...targetItem,
      fileName: trimmedFileName,
      notes: trimmedNotes !== undefined ? trimmedNotes : targetItem.notes
    };

    setKmzUploadHistory((prev) => {
      const next = prev.map((r) => (r.id === historyId ? updatedRecord : r));
      writeJsonCache('grow_kmz_upload_history_cache', next);
      return next;
    });

    void saveKmzUploadHistoryToCloud(updatedRecord).catch((err) => {
      console.error('Error updating KMZ upload history in Cloud Firestore:', err);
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
    writeJsonCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));

    setKmzUploadHistory((prev) => {
      const next = prev.filter((r) => r.id !== historyId);
      writeJsonCache('grow_kmz_upload_history_cache', next);
      return next;
    });

    // 2. If deleting a Pohon ROW file, immediately remove all imported ROW trees belonging to that file
    if (targetItem?.targetType === 'pohon') {
      const linkedTreeIdSet = new Set(linked?.treeIds || []);
      const uploadedMs = targetItem.uploadedAt ? Date.parse(targetItem.uploadedAt) : NaN;
      const feederSummary = targetItem.feederSummary || '';
      const feederTokens = feederSummary
        .split(',')
        .map((f) => f.replace(/\(\+\d+.*\)/g, '').trim().toLowerCase())
        .filter(Boolean);
      const hasTruncatedFeederSummary = /\+\d+\s+lainnya/i.test(feederSummary);

      const matchedTreeIds: string[] = [];
      setRowTrees((prev) => {
        const next = prev.filter((t) => {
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
          const kmzTsMatch = /^TREE-KMZ-(\d+)-/.exec(t.id);
          const treeMs = kmzTsMatch ? Number(kmzTsMatch[1]) : Date.parse(t.createdAt || t.waktu || '');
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

        try {
          localStorage.setItem('grow_row_trees_cache', JSON.stringify(next));
        } catch {}
        return next;
      });

      if (matchedTreeIds.length > 0) {
        for (const id of matchedTreeIds) {
          deletedRowTreeIdsRef.current.add(id);
        }
        writeJsonCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current));
        const matchedSet = new Set(matchedTreeIds);
        setFocusedTree((prev) => (prev?.id && matchedSet.has(prev.id) ? null : prev));
        setEditingTreeId((prev) => (prev && matchedSet.has(prev) ? null : prev));
      }

      if (historyLinkedItemsRef.current[historyId]) {
        delete historyLinkedItemsRef.current[historyId];
        writeJsonCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
      }

      void Promise.allSettled([
        deleteKmzUploadHistoryFromCloud(historyId).catch(() => {}),
        matchedTreeIds.length > 0
          ? deleteRowTreesBatchFromCloud(matchedTreeIds).catch(() => {})
          : Promise.resolve()
      ]);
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
        writeJsonCache(DELETED_POLES_STORAGE_KEY, Array.from(localDeletedPoleIdsRef.current));
        writeJsonCache(DELETED_SPANS_STORAGE_KEY, Array.from(localDeletedSpanIdsRef.current));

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

        writeJsonCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current);
        writeJsonCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);

        setInspectingPole((prev) => (prev?.id && matchedPoleIdsSet.has(prev.id) ? null : prev));
        recomputeMergedState();
      }

      if (historyLinkedItemsRef.current[historyId]) {
        delete historyLinkedItemsRef.current[historyId];
        writeJsonCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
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

      void Promise.allSettled([
        deleteKmzUploadHistoryFromCloud(historyId).catch(() => {}),
        matchedPoleIds.length > 0
          ? deletePolesBatchFromCloud(matchedPoleIds).catch(() => {})
          : Promise.resolve(),
        matchedSpanIds.length > 0
          ? deleteSpansBatchFromCloud(matchedSpanIds).catch(() => {})
          : Promise.resolve(),
        matchedPoleIds.length > 0 || matchedSpanIds.length > 0
          ? saveAppStateToCloud({
              deletedPoleIds: Array.from(deletedPoleIdsRef.current),
              deletedSpanIds: Array.from(deletedSpanIdsRef.current)
            }).catch(() => {})
          : Promise.resolve()
      ]);
      return;
    }

    if (historyLinkedItemsRef.current[historyId]) {
      delete historyLinkedItemsRef.current[historyId];
      writeJsonCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);
    }

    void deleteKmzUploadHistoryFromCloud(historyId).catch((err) => {
      console.error('Error deleting KMZ upload history from Cloud Firestore:', err);
    });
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

      if (replaceExisting) {
        masterClearedRef.current = false;
        setIsMasterCleared(false);
        masterClearedAtRef.current = '';
        masterUpdatedAtRef.current = nowIso;
        localPolesRef.current = [];
        localSpansRef.current = [];
        cloudPolesRef.current = [];
        cloudSpansRef.current = [];
        deletedPoleIdsRef.current.clear();
        deletedSpanIdsRef.current.clear();
        localDeletedPoleIdsRef.current.clear();
        localDeletedSpanIdsRef.current.clear();
        writeJsonCache(LOCAL_POLES_STORAGE_KEY, []);
        writeJsonCache(LOCAL_SPANS_STORAGE_KEY, []);
        writeJsonCache(DELETED_POLES_STORAGE_KEY, []);
        writeJsonCache(DELETED_SPANS_STORAGE_KEY, []);

        basePolesRef.current = [...importedPoles];
        baseSpansRef.current = [...importedSpans];
        setPoles([...importedPoles]);
        setSpans([...importedSpans]);

        masterNameRef.current = nextMasterFileName;
        setMasterName(nextMasterFileName);
        masterNotesRef.current = 'Master Data Diunggah Manual (.KMZ/.KML)';
        setMasterNotes('Master Data Diunggah Manual (.KMZ/.KML)');

        try {
          localStorage.setItem(MASTER_CLEARED_STORAGE_KEY, 'false');
          localStorage.setItem(MASTER_CLEARED_AT_STORAGE_KEY, '');
          localStorage.setItem(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
          localStorage.setItem(MASTER_NAME_STORAGE_KEY, nextMasterFileName);
          localStorage.setItem(MASTER_NOTES_STORAGE_KEY, 'Master Data Diunggah Manual (.KMZ/.KML)');
        } catch {}

        // Remove previous master history entry if replacing master data
        const oldMasterIds = kmzUploadHistory
          .filter((item) => item.importMode === 'master')
          .map((item) => item.id);
        for (const id of oldMasterIds) {
          deletedHistoryIdsRef.current.add(id);
          deleteKmzUploadHistoryFromCloud(id).catch(() => {});
        }
        writeJsonCache(DELETED_HISTORY_IDS_STORAGE_KEY, Array.from(deletedHistoryIdsRef.current));
        setKmzUploadHistory((prev) => {
          const next = prev.filter((item) => item.importMode !== 'master');
          writeJsonCache('grow_kmz_upload_history_cache', next);
          return next;
        });
      } else {
        if (masterClearedRef.current) {
          masterClearedRef.current = false;
          setIsMasterCleared(false);
          masterUpdatedAtRef.current = nowIso;
          masterNameRef.current = nextMasterFileName;
          setMasterName(nextMasterFileName);
          try {
            localStorage.setItem(MASTER_CLEARED_STORAGE_KEY, 'false');
            localStorage.setItem(MASTER_UPDATED_AT_STORAGE_KEY, nowIso);
            localStorage.setItem(MASTER_NAME_STORAGE_KEY, nextMasterFileName);
          } catch {}
        }
        for (const p of importedPoles) {
          if (p.id) {
            deletedPoleIdsRef.current.delete(p.id);
            deletedPoleIdsRef.current.delete(p.id.toLowerCase());
            localDeletedPoleIdsRef.current.delete(p.id);
            localDeletedPoleIdsRef.current.delete(p.id.toLowerCase());
          }
        }
        for (const s of importedSpans) {
          if (s.id) {
            deletedSpanIdsRef.current.delete(s.id);
            deletedSpanIdsRef.current.delete(s.id.toLowerCase());
            localDeletedSpanIdsRef.current.delete(s.id);
            localDeletedSpanIdsRef.current.delete(s.id.toLowerCase());
          }
        }
        writeJsonCache(DELETED_POLES_STORAGE_KEY, Array.from(localDeletedPoleIdsRef.current));
        writeJsonCache(DELETED_SPANS_STORAGE_KEY, Array.from(localDeletedSpanIdsRef.current));

        historyLinkedItemsRef.current = {
          ...historyLinkedItemsRef.current,
          [historyId]: {
            poleIds: importedPoles.map((p) => p.id).filter(Boolean),
            spanIds: importedSpans.map((s) => s.id).filter(Boolean),
            originalFileName: nextMasterFileName,
            uploadedAt: nowIso
          }
        };
        writeJsonCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);

        basePolesRef.current = [...importedPoles, ...basePolesRef.current];
        baseSpansRef.current = [...importedSpans, ...baseSpansRef.current];
        recomputeMergedState();
      }

      // Persist all poles carrying evidence photos plus up to 500 poles/spans to Cloud Firestore
      const polesWithPhotos = importedPoles.filter(
        (p) => Boolean(p.photoUrl) || (Array.isArray(p.photos) && p.photos.length > 0)
      );
      const polesWithoutPhotos = importedPoles.filter(
        (p) => !p.photoUrl && (!Array.isArray(p.photos) || p.photos.length === 0)
      );
      const polesToSync = [
        ...polesWithPhotos,
        ...polesWithoutPhotos.slice(0, Math.max(0, 500 - polesWithPhotos.length))
      ];
      if (polesToSync.length > 0) {
        savePolesBatchToCloud(polesToSync).catch((err) => {
          console.error('Error batch saving KMZ poles to Cloud Firestore:', err);
        });
      }
      if (importedSpans.length > 0) {
        saveSpansBatchToCloud(importedSpans.slice(0, 500)).catch((err) => {
          console.error('Error batch saving KMZ spans to Cloud Firestore:', err);
        });
      }

      try {
        await fetch('/api/poles/bulk-import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            poles: importedPoles,
            spans: importedSpans,
            replaceExisting,
            masterName: replaceExisting ? nextMasterFileName : undefined,
            fileName: nextMasterFileName,
            notes: replaceExisting ? 'Master Data Diunggah Manual (.KMZ/.KML)' : undefined
          }),
          keepalive: true
        });
      } catch (e) {}

      if (replaceExisting) {
        saveAppStateToCloud({
          masterName: nextMasterFileName,
          deletedPoleIds: [],
          deletedSpanIds: []
        }).catch(() => {});
      }

      const detectedPhotosCount =
        fileMeta?.photosCount ??
        importedPoles.reduce(
          (sum, p) => sum + (Array.isArray(p.photos) && p.photos.length > 0 ? p.photos.length : p.photoUrl ? 1 : 0),
          0
        );

      const uniqueFeeders = Array.from(new Set(importedPoles.map((p) => p.feeder).filter(Boolean)));
      void recordKmzUploadHistory({
        id: historyId,
        fileName: nextMasterFileName,
        fileSizeBytes: fileMeta?.fileSizeBytes,
        targetType: 'tiang',
        importMode: replaceExisting ? 'master' : 'gabung',
        pointsCount: importedPoles.length,
        spansCount: importedSpans.length,
        photosCount: detectedPhotosCount,
        feederSummary: uniqueFeeders.slice(0, 4).join(', ') + (uniqueFeeders.length > 4 ? ` (+${uniqueFeeders.length - 4} lainnya)` : ''),
        uploadedByUserId: currentUser?.userId || '9925045ZY',
        uploadedByName: currentUser?.name || 'Administrator',
        uploadedAt: nowIso,
        notes: replaceExisting ? 'Master Data Diunggah Manual (.KMZ/.KML)' : 'Gabungan Data Tiang (.KMZ/.KML)'
      });

      handleSelectTab('map');
    } catch (err) {
      console.error('Error importing KMZ poles:', err);
    }
  };

  const handleImportKmzTrees = async (
    importedTrees: RowTreeInspection[],
    fileMeta?: { fileName: string; fileSizeBytes?: number; photosCount?: number }
  ) => {
    try {
      const nowIso = new Date().toISOString();
      const historyId = `UPL-${Date.now()}`;
      const fileName = fileMeta?.fileName || 'Uploaded_Pohon.kmz';
      const preparedTrees = importedTrees.map((t) => ({
        ...t,
        createdByUserId: currentUser?.userId || t.createdByUserId || '9925045ZY'
      }));

      for (const t of preparedTrees) {
        if (t.id) {
          deletedRowTreeIdsRef.current.delete(t.id);
        }
      }
      writeJsonCache(DELETED_ROW_TREES_STORAGE_KEY, Array.from(deletedRowTreeIdsRef.current));

      historyLinkedItemsRef.current = {
        ...historyLinkedItemsRef.current,
        [historyId]: {
          treeIds: preparedTrees.map((t) => t.id).filter(Boolean),
          originalFileName: fileName,
          uploadedAt: nowIso
        }
      };
      writeJsonCache(HISTORY_LINKED_ITEMS_STORAGE_KEY, historyLinkedItemsRef.current);

      setRowTrees((prev) => {
        const existingIds = new Set(preparedTrees.map((t) => t.id));
        const next = [...preparedTrees, ...prev.filter((t) => !existingIds.has(t.id))];
        try {
          localStorage.setItem('grow_row_trees_cache', JSON.stringify(next));
        } catch {}
        return next;
      });

      void saveRowTreesBatchToCloud(preparedTrees).catch((err) => {
        console.error('Error batch saving KMZ trees to Cloud Firestore:', err);
      });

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
      void recordKmzUploadHistory({
        id: historyId,
        fileName,
        fileSizeBytes: fileMeta?.fileSizeBytes,
        targetType: 'pohon',
        importMode: 'pohon',
        pointsCount: preparedTrees.length,
        spansCount: 0,
        photosCount: detectedPhotosCount,
        feederSummary: uniqueFeeders.slice(0, 4).join(', ') + (uniqueFeeders.length > 4 ? ` (+${uniqueFeeders.length - 4} lainnya)` : ''),
        uploadedByUserId: currentUser?.userId || '9925045ZY',
        uploadedByName: currentUser?.name || 'Administrator',
        uploadedAt: nowIso
      });

      handleSelectTab('map');
    } catch (err) {
      console.error('Error importing KMZ trees:', err);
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
    writeJsonCache(DELETED_SPANS_STORAGE_KEY, Array.from(localDeletedSpanIdsRef.current));

    // 3. Synchronize localStorage & in-memory refs immediately
    localSpansRef.current = [
      stampedSpan,
      ...localSpansRef.current.filter(
        s => s.id !== stampedSpan.id && !isSpanBetweenThesePoles(s)
      )
    ];
    writeJsonCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);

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

    const cloudPromise = (async () => {
      try {
        await saveSpanToCloud(stampedSpan);
        await saveAppStateToCloud({
          deletedSpanIds: Array.from(deletedSpanIdsRef.current)
        });
        for (const oldS of oldSpansForPair) {
          if (oldS.id && oldS.id !== stampedSpan.id) {
            deleteSpanFromCloud(oldS.id).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('Cloud Firestore sync deferred for span:', err);
      }
    })();

    await Promise.allSettled([serverPromise, cloudPromise]);
  };

  const handleUpdateSpan = async (updatedSpan: CableSpan) => {
    const { autoCriticalByTree, ...cleanInput } = updatedSpan;
    const sanitizedSpan: CableSpan = {
      ...(autoCriticalByTree
        ? {
            ...cleanInput,
            cableCondition:
              cleanInput.cableCondition === 'Kritis (Dekat Pohon Belum Eksekusi)'
                ? autoCriticalByTree.originalCableCondition || 'Baik'
                : cleanInput.cableCondition,
            treeDistanceMeters:
              cleanInput.violationType?.startsWith('Bahaya Kritis (Dekat Pohon')
                ? autoCriticalByTree.originalTreeDistanceMeters
                : cleanInput.treeDistanceMeters,
            clearanceMeters:
              cleanInput.violationType?.startsWith('Bahaya Kritis (Dekat Pohon')
                ? autoCriticalByTree.originalClearanceMeters ?? cleanInput.clearanceMeters
                : cleanInput.clearanceMeters,
            hasViolation:
              cleanInput.violationType?.startsWith('Bahaya Kritis (Dekat Pohon')
                ? Boolean(autoCriticalByTree.originalHasViolation)
                : cleanInput.hasViolation,
            violationType:
              cleanInput.violationType?.startsWith('Bahaya Kritis (Dekat Pohon')
                ? autoCriticalByTree.originalViolationType
                : cleanInput.violationType
          }
        : cleanInput),
      updatedAt: new Date().toISOString()
    };

    // 1. Persist locally & synchronize in-memory refs immediately
    localSpansRef.current = [
      sanitizedSpan,
      ...localSpansRef.current.filter(s => s.id !== sanitizedSpan.id)
    ];
    writeJsonCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);

    baseSpansRef.current = baseSpansRef.current.map(s => s.id === sanitizedSpan.id ? sanitizedSpan : s);
    const existsInCloud = cloudSpansRef.current.some(s => s.id === sanitizedSpan.id);
    cloudSpansRef.current = existsInCloud
      ? cloudSpansRef.current.map(s => s.id === sanitizedSpan.id ? sanitizedSpan : s)
      : [sanitizedSpan, ...cloudSpansRef.current];

    // 2. Optimistic state update
    recomputeMergedState();

    // 3. Persist in parallel to local backend and Cloud Firestore
    await Promise.allSettled([
      fetch(`/api/spans/${encodeURIComponent(sanitizedSpan.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sanitizedSpan),
        keepalive: true
      }).catch(() => {}),
      saveSpanToCloud(sanitizedSpan).catch((err) => {
        console.warn('Cloud Firestore sync deferred for span update:', err);
      })
    ]);
  };

  const handleDeleteSpan = async (spanId: string, fromPoleId?: string, toPoleId?: string) => {
    const targetId = (spanId || '').trim().toLowerCase();

    // 1. Resolve pole aliases (both ID and code) for both endpoints
    const findPoleObj = (idOrCode?: string) => {
      if (!idOrCode) return undefined;
      const key = String(idOrCode).trim().toLowerCase();
      return poles.find(p => 
        (p.id && p.id.trim().toLowerCase() === key) ||
        (p.code && p.code.trim().toLowerCase() === key)
      );
    };

    // If fromPoleId or toPoleId wasn't passed, look up from known spans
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

    // 2. Add to deletion ledger (both memory & localStorage): all aliases, pairs, and IDs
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

    // Collect all matching spans across base, cloud, & local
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
    writeJsonCache(DELETED_SPANS_STORAGE_KEY, Array.from(localDeletedSpanIdsRef.current));

    // 3. Remove immediately from localStorage & in-memory refs
    localSpansRef.current = localSpansRef.current.filter(s => !isSpanBetweenThesePoles(s));
    writeJsonCache(LOCAL_SPANS_STORAGE_KEY, localSpansRef.current);

    baseSpansRef.current = baseSpansRef.current.filter(s => !isSpanBetweenThesePoles(s));
    cloudSpansRef.current = cloudSpansRef.current.filter(s => !isSpanBetweenThesePoles(s));

    // 4. Optimistic state update via merge
    recomputeMergedState();

    // 5. Persist deletion immediately in parallel to local Express server AND Cloud Firestore
    const deleteUrl = effectiveFrom && effectiveTo
      ? `/api/spans/${encodeURIComponent(spanId)}?from=${encodeURIComponent(effectiveFrom)}&to=${encodeURIComponent(effectiveTo)}`
      : `/api/spans/${encodeURIComponent(spanId)}`;

    const serverDeletePromise = fetch(deleteUrl, {
      method: 'DELETE',
      keepalive: true
    }).catch(() => {});

    const cloudDeletePromise = (async () => {
      try {
        await deleteSpanFromCloud(spanId);
        for (const s of matchingSpans) {
          if (s.id && s.id !== spanId) {
            deleteSpanFromCloud(s.id).catch(() => {});
          }
        }
        await saveAppStateToCloud({
          deletedSpanIds: Array.from(deletedSpanIdsRef.current)
        });
      } catch (err) {
        console.warn('Cloud Firestore sync deferred for span deletion:', err);
      }
    })();

    await Promise.allSettled([serverDeletePromise, cloudDeletePromise]);
  };

  const handleDeletePole = async (poleId: string) => {
    const cleanId = poleId.trim().toLowerCase();

    // 1. Add to deletion ledger (both memory & localStorage)
    deletedPoleIdsRef.current.add(cleanId);
    deletedPoleIdsRef.current.add(poleId);
    localDeletedPoleIdsRef.current.add(cleanId);
    localDeletedPoleIdsRef.current.add(poleId);
    writeJsonCache(DELETED_POLES_STORAGE_KEY, Array.from(localDeletedPoleIdsRef.current));

    localPolesRef.current = localPolesRef.current.filter(
      p => p.id.toLowerCase() !== cleanId && p.code.toLowerCase() !== cleanId
    );
    writeJsonCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current);

    // 2. Optimistically update local state immediately
    setPoles(prevPoles => prevPoles.filter(p => p.id.toLowerCase() !== cleanId && p.code.toLowerCase() !== cleanId));
    setSpans(prevSpans => prevSpans.filter(s => s.fromPoleId.toLowerCase() !== cleanId && s.toPoleId.toLowerCase() !== cleanId));

    // 3. Persist deletion in parallel to local backend and Cloud Firestore
    await Promise.allSettled([
      fetch(`/api/poles/${encodeURIComponent(poleId)}`, {
        method: 'DELETE',
        keepalive: true
      }).catch(() => {}),
      (async () => {
        try {
          await deletePoleFromCloud(poleId);
          await saveAppStateToCloud({
            deletedPoleIds: Array.from(deletedPoleIdsRef.current)
          });
        } catch (err) {
          console.warn('Cloud Firestore sync deferred for pole deletion:', err);
        }
      })()
    ]);
  };

  const syncPoleInRefs = (updatedPole: PoleData) => {
    localPolesRef.current = [
      updatedPole,
      ...localPolesRef.current.filter(p => p.id !== updatedPole.id)
    ];
    writeJsonCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current);
    basePolesRef.current = basePolesRef.current.map(p => p.id === updatedPole.id ? updatedPole : p);
    const existsInCloud = cloudPolesRef.current.some(p => p.id === updatedPole.id);
    cloudPolesRef.current = existsInCloud
      ? cloudPolesRef.current.map(p => p.id === updatedPole.id ? updatedPole : p)
      : [updatedPole, ...cloudPolesRef.current];
  };

  const handleUpdatePole = async (updatedPole: PoleData) => {
    const { autoCriticalByTree, ...cleanInput } = updatedPole;
    const sanitizedPole: PoleData =
      autoCriticalByTree && cleanInput.clearanceStatus === 'Bahaya Kritis (Dekat Pohon Belum Eksekusi)'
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

    // 1. Sync refs & optimistic state update
    syncPoleInRefs(sanitizedPole);
    recomputeMergedState();

    // 2. Persist in parallel to local backend & Cloud Firestore
    await Promise.allSettled([
      fetch(`/api/poles/${encodeURIComponent(sanitizedPole.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sanitizedPole),
        keepalive: true
      }).catch(() => {}),
      savePoleToCloud(sanitizedPole).catch((err) => {
        console.warn('Cloud Firestore sync deferred for pole update:', err);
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

    syncPoleInRefs(updatedPole);
    recomputeMergedState();

    await Promise.allSettled([
      fetch(`/api/poles/${encodeURIComponent(poleId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clearanceDistanceMeters: newDistance,
          clearanceStatus: updatedStatus
        }),
        keepalive: true
      }).catch(() => {}),
      savePoleToCloud(updatedPole).catch((err) => {
        console.warn('Error updating clearance in Cloud Firestore:', err);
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

    syncPoleInRefs(updatedPole);
    recomputeMergedState();

    await Promise.allSettled([
      fetch(`/api/poles/${encodeURIComponent(poleId)}/inspections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inspection),
        keepalive: true
      }).catch(() => {}),
      savePoleToCloud(updatedPole).catch((err) => {
        console.warn('Error submitting inspection to Cloud Firestore:', err);
      })
    ]);
  };

  const handleCreateSpk = async (newSpk: MaintenanceWorkOrder) => {
    setSpks(prev => [newSpk, ...prev]);

    // Update target pole spkStatus
    if (newSpk.poleId) {
      const targetPole = poles.find(p => p.id === newSpk.poleId);
      if (targetPole) {
        const updated = { ...targetPole, spkStatus: 'SPK Diterbitkan' as const };
        syncPoleInRefs(updated);
        setPoles(mergePolesWithCloud(basePolesRef.current, cloudPolesRef.current, deletedPoleIdsRef.current));
        savePoleToCloud(updated).catch(() => {});
      }
    }

    try {
      await saveSpkToCloud(newSpk);
    } catch (err) {
      console.error('Error saving SPK to Cloud Firestore:', err);
    }

    try {
      await fetch('/api/spk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSpk)
      });
    } catch (err) {}

    handleSelectTab('spk');
  };

  const handleDeleteSpk = async (spk: MaintenanceWorkOrder) => {
    setSpks(prev => prev.filter(s => s.id !== spk.id));

    if (spk.poleId) {
      const hasOtherSpk = spks.some(s => s.id !== spk.id && s.poleId === spk.poleId);
      if (!hasOtherSpk) {
        const targetPole = poles.find(p => p.id === spk.poleId);
        if (targetPole && targetPole.spkStatus === 'SPK Diterbitkan') {
          const updated = { ...targetPole, spkStatus: 'Belum SPK' as const };
          syncPoleInRefs(updated);
          setPoles(mergePolesWithCloud(basePolesRef.current, cloudPolesRef.current, deletedPoleIdsRef.current));
          savePoleToCloud(updated).catch(() => {});
        }
      }
    }

    try {
      await deleteSpkFromCloud(spk.id);
    } catch (err) {
      console.error('Error deleting SPK from Cloud Firestore:', err);
    }

    try {
      await fetch(`/api/spk/${encodeURIComponent(spk.id)}`, {
        method: 'DELETE'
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
      lastInspectionDate: new Date().toISOString().split('T')[0],
      clearanceDistanceMeters: newPoleClearance,
      clearanceStatus: newPoleClearance < 3.0 ? 'Pelanggaran ROW Pohon (<3.0m)' : 'Aman (≥3.0m)',
      clearanceObject: newPoleClearance < 3.0 ? 'Pohon Kelapa/Pala' : 'Bebas',
      spkStatus: 'Belum SPK',
      inspectionHistory: []
    };

    localPolesRef.current = [newPole, ...localPolesRef.current];
    writeJsonCache(LOCAL_POLES_STORAGE_KEY, localPolesRef.current);
    basePolesRef.current = [newPole, ...basePolesRef.current];
    cloudPolesRef.current = [newPole, ...cloudPolesRef.current];
    recomputeMergedState();

    await Promise.allSettled([
      fetch('/api/poles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newPole),
        keepalive: true
      }).catch(() => {}),
      savePoleToCloud(newPole).catch((err) => {
        console.warn('Error saving new pole to Cloud Firestore:', err);
      })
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
        isCloudConnected={isCloudSyncing}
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

        {/* Form Peta Pohon Tab - Strictly accessible ONLY for User ID petugasrow & 9925045ZY */}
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
        isPetugasRow={isPetugasRow}
        onOpenKmzUploader={() => {
          if (!isPetugasRow) {
            setShowFeederDrawer(false);
            setActiveTab('kmz');
          }
        }}
      />

      {/* Network Offline / Online Connectivity Toast */}
      <OfflineIndicator />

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
