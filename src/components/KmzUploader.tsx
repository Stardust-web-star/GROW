import React, { useState, useMemo, useRef } from 'react';
import { parseKmzOrKmlFile, snapCableRoutesToPoles } from '../utils/kmzParser';
import {
  PoleData,
  CableSpan,
  RowTreeInspection,
  KmzCableRoute,
  KmzUploadTargetType,
  KmzUploadHistoryRecord
} from '../types';
import {
  Upload,
  FileCode,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Zap,
  RefreshCw,
  Layers,
  ShieldCheck,
  TreePine,
  Cable,
  History,
  MapPin,
  Trash2,
  Search,
  Calendar,
  UserCheck,
  FileSpreadsheet,
  Camera,
  X,
  Download,
  Edit3,
  Save,
  RotateCcw
} from 'lucide-react';

interface KmzUploaderProps {
  onImportSuccess: (
    poles: PoleData[],
    spans: CableSpan[],
    replaceExisting: boolean,
    fileMeta?: { fileName: string; fileSizeBytes?: number; photosCount?: number }
  ) => Promise<void> | void;
  onImportTreesSuccess?: (
    trees: RowTreeInspection[],
    fileMeta?: { fileName: string; fileSizeBytes?: number; photosCount?: number }
  ) => Promise<void> | void;
  onImportCablesSuccess?: (
    spans: CableSpan[],
    replaceMatchedFeeders: boolean,
    affectedFeeders: string[],
    connectedPolesCount: number,
    fileMeta?: { fileName: string; fileSizeBytes?: number; photosCount?: number }
  ) => Promise<void> | void;
  existingPoles?: PoleData[];
  existingSpans?: CableSpan[];
  onLoadSampleKmz: () => void;
  onRestoreMasterData?: () => Promise<void> | void;
  onUpdateMasterData?: (newName: string, newNotes?: string) => Promise<void> | void;
  onDeleteMasterData?: () => Promise<void> | void;
  masterName?: string;
  masterNotes?: string;
  isMasterCleared?: boolean;
  totalMasterPoles?: number;
  totalMasterSpans?: number;
  uploadHistory?: KmzUploadHistoryRecord[];
  onUpdateUploadHistory?: (
    historyId: string,
    updates: { fileName: string; notes?: string }
  ) => Promise<void> | void;
  onDeleteUploadHistory?: (historyId: string, deleteMasterToo?: boolean) => Promise<void> | void;
  onOpenMap?: () => void;
  onOpenRowTreeMenu?: () => void;
}

const FEEDER_OVERRIDE_OPTIONS = [
  'AUTO',
  'FEEDER PASSO',
  'FEEDER WAIHERU 1',
  'FEEDER WAIHERU 2',
  'FEEDER WAIHERU 3',
  'FEEDER LATERI 1',
  'FEEDER LATERI 2',
  'FEEDER LATERI 3',
  'FEEDER GALALA 1',
  'FEEDER GALALA 2',
  'FEEDER BANDARA 1',
  'FEEDER BANDARA 2',
  'FEEDER ALLANG',
  'FEEDER HUTUMURI',
  'FEEDER KARPAN 1',
  'FEEDER RIJALI',
  'FEEDER WAYAME 1',
  'FEEDER WAYAME 2'
];

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUploadTimestamp(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export const KmzUploader: React.FC<KmzUploaderProps> = ({
  onImportSuccess,
  onImportTreesSuccess,
  onImportCablesSuccess,
  existingPoles = [],
  existingSpans = [],
  onLoadSampleKmz,
  onRestoreMasterData,
  onUpdateMasterData,
  onDeleteMasterData,
  masterName = 'TITIK TIANG BGL.kml',
  masterNotes = '',
  isMasterCleared = false,
  totalMasterPoles = 2980,
  totalMasterSpans = 0,
  uploadHistory = [],
  onUpdateUploadHistory,
  onDeleteUploadHistory,
  onOpenMap,
  onOpenRowTreeMenu
}) => {
  const uploadSectionRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [uploadTarget, setUploadTarget] = useState<KmzUploadTargetType>('tiang');
  const [parsedData, setParsedData] = useState<{
    fileName: string;
    fileSizeBytes: number;
    poles: PoleData[];
    spans: CableSpan[];
    trees: RowTreeInspection[];
    cableRoutes: KmzCableRoute[];
    photosCount: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{
    urls: string[];
    activeIndex: number;
    title: string;
    subtitle?: string;
  } | null>(null);

  // Tree import optional overrides
  const [treeFeederOverride, setTreeFeederOverride] = useState<string>('AUTO');
  const [treeInspector, setTreeInspector] = useState<string>('Inspektor 1');
  const [treeExecutor, setTreeExecutor] = useState<string>('Tim Putih');
  const [treeStatusMode, setTreeStatusMode] = useState<'AUTO' | 'Belum Eksekusi' | 'Sudah Eksekusi'>('AUTO');

  // Cable route import config options
  const [cableFeederOverride, setCableFeederOverride] = useState<string>('AUTO');
  const [cableSnapTolerance, setCableSnapTolerance] = useState<number>(55);
  const [cableConductorOverride, setCableConductorOverride] = useState<string>('AUTO');

  // Master Data card inline edit & delete confirmation states
  const [isEditingMaster, setIsEditingMaster] = useState(false);
  const [editMasterName, setEditMasterName] = useState('');
  const [editMasterNotes, setEditMasterNotes] = useState('');
  const [isSavingMaster, setIsSavingMaster] = useState(false);
  const [confirmDeleteMaster, setConfirmDeleteMaster] = useState(false);
  const [isDeletingMaster, setIsDeletingMaster] = useState(false);

  // History list filters, inline edit & inline delete confirmation
  const [historyFilter, setHistoryFilter] = useState<'all' | 'tiang' | 'pohon' | 'kabel'>('all');
  const [historySearch, setHistorySearch] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingHistoryId, setDeletingHistoryId] = useState<string | null>(null);
  const [editingHistoryId, setEditingHistoryId] = useState<string | null>(null);
  const [editHistoryFileName, setEditHistoryFileName] = useState<string>('');
  const [editHistoryNotes, setEditHistoryNotes] = useState<string>('');
  const [isSavingHistory, setIsSavingHistory] = useState(false);

  const hasActiveMaster = !isMasterCleared && Boolean(masterName && masterName.trim());

  const scrollToUploadMaster = () => {
    setUploadTarget('tiang');
    uploadSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleFileChange = async (file: File) => {
    setErrorMsg(null);
    setIsParsing(true);
    setParsedData(null);

    try {
      const result = await parseKmzOrKmlFile(file);
      const cableRoutes = result.cableRoutes || [];
      if (result.poles.length === 0 && cableRoutes.length === 0) {
        setErrorMsg(
          'Tidak ditemukan titik koordinat (Placemark) maupun jalur garis kabel (LineString) di dalam file KMZ/KML ini.'
        );
      } else {
        if (result.poles.length === 0 && cableRoutes.length > 0 && uploadTarget !== 'kabel') {
          setUploadTarget('kabel');
        }
        const computedPhotos =
          typeof result.photosCount === 'number'
            ? result.photosCount
            : result.poles.reduce(
                (acc, p) => acc + (Array.isArray(p.photos) && p.photos.length > 0 ? p.photos.length : p.photoUrl ? 1 : 0),
                0
              );
        setParsedData({
          fileName: result.fileName,
          fileSizeBytes: file.size,
          poles: result.poles,
          spans: result.spans,
          trees: result.trees || [],
          cableRoutes,
          photosCount: computedPhotos
        });
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mengekstrak file KMZ. Pastikan file dikirim dari Google Earth Pro.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const preparedTrees = useMemo(() => {
    if (!parsedData) return [];
    return parsedData.trees.map((t) => ({
      ...t,
      penyulang: treeFeederOverride === 'AUTO' ? t.penyulang : treeFeederOverride,
      inspektor: treeInspector,
      eksekutor: treeExecutor,
      keteranganEksekusi: treeStatusMode === 'AUTO' ? t.keteranganEksekusi : treeStatusMode
    }));
  }, [parsedData, treeFeederOverride, treeInspector, treeExecutor, treeStatusMode]);

  const previewSamplePoles = useMemo(() => {
    if (!parsedData) return [];
    const withPhotos = parsedData.poles.filter(
      (p) => Boolean(p.photoUrl) || (Array.isArray(p.photos) && p.photos.length > 0)
    );
    const withoutPhotos = parsedData.poles.filter(
      (p) => !p.photoUrl && (!Array.isArray(p.photos) || p.photos.length === 0)
    );
    return [...withPhotos, ...withoutPhotos].slice(0, 8);
  }, [parsedData]);

  const previewSampleTrees = useMemo(() => {
    const withPhotos = preparedTrees.filter(
      (t) =>
        (Array.isArray(t.evidenSebelumList) && t.evidenSebelumList.length > 0) ||
        Boolean(t.evidenSebelum)
    );
    const withoutPhotos = preparedTrees.filter(
      (t) =>
        (!Array.isArray(t.evidenSebelumList) || t.evidenSebelumList.length === 0) &&
        !t.evidenSebelum
    );
    return [...withPhotos, ...withoutPhotos].slice(0, 8);
  }, [preparedTrees]);

  const candidatePolesForCableSnap = useMemo(() => {
    return existingPoles.length > 0 ? existingPoles : parsedData?.poles || [];
  }, [existingPoles, parsedData?.poles]);

  const cableFeederOptions = useMemo(() => {
    const merged = new Set<string>(FEEDER_OVERRIDE_OPTIONS.filter((f) => f !== 'AUTO'));
    candidatePolesForCableSnap.forEach((p) => {
      if (p.feeder && p.feeder.trim()) merged.add(p.feeder.trim());
    });
    (parsedData?.cableRoutes || []).forEach((r) => {
      if (r.feeder && r.feeder.trim()) merged.add(r.feeder.trim());
    });
    return Array.from(merged);
  }, [candidatePolesForCableSnap, parsedData?.cableRoutes]);

  const poleCodeById = useMemo(() => {
    const map = new Map<string, string>();
    candidatePolesForCableSnap.forEach((p) => {
      if (p.id) map.set(p.id, p.code || p.id);
    });
    return map;
  }, [candidatePolesForCableSnap]);

  const cableSnapResult = useMemo(() => {
    if (!parsedData || parsedData.cableRoutes.length === 0) {
      return {
        spans: [] as CableSpan[],
        connectedPoleIds: [] as string[],
        affectedFeeders: [] as string[],
        routeSummaries: [],
        unmatchedRoutesCount: 0
      };
    }
    return snapCableRoutesToPoles(parsedData.cableRoutes, candidatePolesForCableSnap, {
      feederOverride: cableFeederOverride,
      conductorOverride: cableConductorOverride,
      snapToleranceMeters: cableSnapTolerance,
      existingSpans
    });
  }, [
    parsedData,
    candidatePolesForCableSnap,
    cableFeederOverride,
    cableConductorOverride,
    cableSnapTolerance,
    existingSpans
  ]);

  const applyPolesToMap = async (replace: boolean) => {
    if (!parsedData || isImporting) return;
    setIsImporting(true);
    try {
      await onImportSuccess(parsedData.poles, parsedData.spans, replace, {
        fileName: parsedData.fileName,
        fileSizeBytes: parsedData.fileSizeBytes,
        photosCount: parsedData.photosCount
      });
    } finally {
      setIsImporting(false);
    }
  };

  const applyTreesToMap = async () => {
    if (!parsedData || !onImportTreesSuccess || isImporting) return;
    setIsImporting(true);
    try {
      await onImportTreesSuccess(preparedTrees, {
        fileName: parsedData.fileName,
        fileSizeBytes: parsedData.fileSizeBytes,
        photosCount: parsedData.photosCount
      });
    } finally {
      setIsImporting(false);
    }
  };

  const applyCablesToMap = async (replaceMatchedFeeders: boolean) => {
    if (!parsedData || !onImportCablesSuccess || isImporting || cableSnapResult.spans.length === 0) return;
    setIsImporting(true);
    try {
      await onImportCablesSuccess(
        cableSnapResult.spans,
        replaceMatchedFeeders,
        cableSnapResult.affectedFeeders,
        cableSnapResult.connectedPoleIds.length,
        {
          fileName: parsedData.fileName,
          fileSizeBytes: parsedData.fileSizeBytes,
          photosCount: parsedData.photosCount
        }
      );
    } finally {
      setIsImporting(false);
    }
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return uploadHistory.filter((item) => {
      const matchesFilter = historyFilter === 'all' || item.targetType === historyFilter;
      const matchesSearch =
        !q ||
        item.fileName.toLowerCase().includes(q) ||
        (item.feederSummary || '').toLowerCase().includes(q) ||
        (item.uploadedByName || '').toLowerCase().includes(q) ||
        (item.uploadedByUserId || '').toLowerCase().includes(q);
      return matchesFilter && matchesSearch;
    });
  }, [uploadHistory, historyFilter, historySearch]);

  const tiangHistoryCount = uploadHistory.filter((h) => h.targetType === 'tiang').length;
  const pohonHistoryCount = uploadHistory.filter((h) => h.targetType === 'pohon').length;
  const kabelHistoryCount = uploadHistory.filter((h) => h.targetType === 'kabel').length;

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6 sm:space-y-8 text-slate-900 dark:text-slate-100 transition-colors pb-24 md:pb-8">
      
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-sky-50 via-amber-50/50 to-emerald-50 dark:from-slate-900 dark:via-slate-800 dark:to-amber-950/60 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-700/80 shadow-xl space-y-3 transition-colors">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-400 text-xs font-bold px-3 py-1 rounded-full border border-amber-300 dark:border-amber-500/30">
            <Layers className="w-3.5 h-3.5" />
            <span>Integrasi GIS Google Earth Pro</span>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">Format: .KMZ &amp; .KML</span>
        </div>
        
        <h2 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
          Unggah File Koordinat KMZ / KML
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
          Aplikasi secara otomatis membaca titik koordinat dan jalur garis dari file <code className="bg-slate-200 dark:bg-slate-800 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 rounded font-mono text-xs">.kmz</code> atau <code className="bg-slate-200 dark:bg-slate-800 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 rounded font-mono text-xs">.kml</code> Google Earth Pro. Pilih target sebagai <b>Titik Lokasi Tiang</b>, <b>Titik Lokasi Pohon</b>, atau <b>Jaringan Kabel</b> untuk menyelaraskan tarikan kabel antar tiang sesuai penyulangnya.
        </p>
      </div>

      {/* Dedicated Layout: Master Data & Sinkronisasi Cepat */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-2">
            <span>Aksi Cepat Data Master &amp; Sinkronisasi</span>
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Pilih aksi cepat untuk memperbarui data peta</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Card 1: Master Data Utama (Muat, Ubah, Hapus, Pulihkan) */}
          {(onRestoreMasterData || onUpdateMasterData || onDeleteMasterData) && (
            <div className={`bg-white dark:bg-slate-900/90 border rounded-2xl p-5 shadow-lg flex flex-col justify-between transition-all group ${
              hasActiveMaster
                ? 'border-emerald-200 dark:border-emerald-500/30 hover:border-emerald-400 dark:hover:border-emerald-500/60'
                : 'border-rose-200 dark:border-rose-500/30 hover:border-rose-400 dark:hover:border-rose-500/50'
            }`}>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold ${
                    hasActiveMaster
                      ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                      : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                  }`}>
                    <ShieldCheck className="w-4 h-4" />
                  </div>
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                    hasActiveMaster
                      ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30'
                      : 'bg-rose-500/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-500/30'
                  }`}>
                    {hasActiveMaster ? 'Master Data Utama' : 'Master Data Kosong'}
                  </span>
                </div>
                <div>
                  <h4 className={`text-sm font-black transition-colors ${
                    hasActiveMaster
                      ? 'text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                  }`}>
                    {hasActiveMaster ? masterName : 'Belum Ada Master Data Aktif'}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {hasActiveMaster ? (
                      <>
                        Menampilkan <b>{totalMasterPoles.toLocaleString('id-ID')}</b> titik tiang
                        {totalMasterSpans > 0 ? <> &amp; <b>{totalMasterSpans.toLocaleString('id-ID')}</b> bentangan kabel</> : null} aktif pada Peta GIS.
                        {masterNotes ? <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{masterNotes}</span> : null}
                      </>
                    ) : (
                      'Master data telah dihapus dari dashboard. Pulihkan data bawaan PLN ULP Baguala (TITIK TIANG BGL.kml) atau unggah file .KMZ / .KML baru.'
                    )}
                  </p>
                </div>
              </div>

              {/* Inline Edit Master Form */}
              {isEditingMaster && hasActiveMaster && onUpdateMasterData && (
                <div className="mt-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/80 border border-amber-300 dark:border-amber-500/40 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-black text-amber-700 dark:text-amber-300">
                      Ubah Identitas Master Data
                    </span>
                    <button
                      type="button"
                      onClick={scrollToUploadMaster}
                      className="text-[10px] font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                    >
                      Ganti File .KMZ/.KML
                    </button>
                  </div>
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editMasterName}
                      onChange={(e) => setEditMasterName(e.target.value)}
                      placeholder="Nama Master Data (misal: TITIK TIANG BGL.kml)"
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="text"
                      value={editMasterNotes}
                      onChange={(e) => setEditMasterNotes(e.target.value)}
                      placeholder="Catatan / keterangan master data (opsional)"
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsEditingMaster(false)}
                      disabled={isSavingMaster}
                      className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={isSavingMaster || !editMasterName.trim()}
                      onClick={async () => {
                        if (!editMasterName.trim()) return;
                        setIsSavingMaster(true);
                        try {
                          await onUpdateMasterData(editMasterName, editMasterNotes);
                          setIsEditingMaster(false);
                        } finally {
                          setIsSavingMaster(false);
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-lg text-[11px] font-black bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isSavingMaster ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Inline Delete Master Confirmation */}
              {confirmDeleteMaster && hasActiveMaster && onDeleteMasterData && (
                <div className="mt-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-500/40 space-y-2.5">
                  <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 leading-snug">
                    Hapus master data <b>{masterName}</b> beserta seluruh tiang &amp; kabel aktif dari dashboard?
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteMaster(false)}
                      disabled={isDeletingMaster}
                      className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={isDeletingMaster}
                      onClick={async () => {
                        setIsDeletingMaster(true);
                        try {
                          await onDeleteMasterData();
                        } finally {
                          setIsDeletingMaster(false);
                          setConfirmDeleteMaster(false);
                          setIsEditingMaster(false);
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-lg text-[11px] font-black bg-rose-600 hover:bg-rose-500 text-white shadow-sm cursor-pointer disabled:opacity-60"
                    >
                      {isDeletingMaster ? 'Menghapus...' : 'Ya, Hapus Master'}
                    </button>
                  </div>
                </div>
              )}

              {/* Primary Card Action Buttons */}
              {!isEditingMaster && !confirmDeleteMaster && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {hasActiveMaster ? (
                    <>
                      {onRestoreMasterData && (
                        <button
                          type="button"
                          onClick={onRestoreMasterData}
                          className="flex-1 min-w-[160px] bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold px-3.5 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer btn-tactile"
                          title={`Muat ulang master data ${masterName}`}
                        >
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span className="truncate">Muat Master: {masterName}</span>
                        </button>
                      )}
                      {onUpdateMasterData && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditMasterName(masterName);
                            setEditMasterNotes(masterNotes || '');
                            setConfirmDeleteMaster(false);
                            setIsEditingMaster(true);
                          }}
                          className="px-3 py-2.5 rounded-xl text-xs font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-500/35 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                          title="Ubah nama, catatan, atau ganti file Master Data"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Ubah</span>
                        </button>
                      )}
                      {onDeleteMasterData && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingMaster(false);
                            setConfirmDeleteMaster(true);
                          }}
                          className="px-3 py-2.5 rounded-xl text-xs font-bold bg-rose-500/12 hover:bg-rose-500/22 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-500/35 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                          title="Hapus Master Data dari dashboard"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <>
                      {onRestoreMasterData && (
                        <button
                          type="button"
                          onClick={onRestoreMasterData}
                          className="flex-1 min-w-[180px] bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold px-3.5 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer btn-tactile"
                        >
                          <RotateCcw className="w-4 h-4 shrink-0" />
                          <span>Pulihkan Master Default</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={scrollToUploadMaster}
                        className="px-3.5 py-2.5 rounded-xl text-xs font-bold bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 border border-sky-300 dark:border-sky-500/35 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Unggah Master Baru</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Card 2: Sinkron Ulang Data */}
          <div className="bg-white dark:bg-slate-900/90 border border-amber-200 dark:border-amber-500/30 hover:border-amber-400 dark:hover:border-amber-500/60 rounded-2xl p-5 shadow-lg flex flex-col justify-between transition-all group card-interactive">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
                  <Zap className="w-4 h-4 fill-current" />
                </div>
                <span className="bg-amber-500/15 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-amber-300 dark:border-amber-500/30">
                  Sinkronisasi GIS
                </span>
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                  Sinkron Ulang Data
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  Perbarui dan sinkronkan seluruh koordinat tiang serta bentangan kabel terkini dari server langsung ke peta GIS aktif.
                </p>
              </div>
            </div>
            <button
              onClick={onLoadSampleKmz}
              className="w-full mt-4 bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-bold px-4 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer btn-tactile"
              title="Sinkronkan ulang data jaringan ke peta"
            >
              <Zap className="w-4 h-4 fill-current" />
              <span>Sinkron Ulang Data</span>
            </button>
          </div>
        </div>
      </div>

      {/* Upload Box Section */}
      <div ref={uploadSectionRef} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-2">
            <span>Unggah File Baru dari Komputer</span>
          </h3>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Pilih target lokasi &amp; tarik atau pilih file dari komputer</span>
        </div>

        {/* Target Destination Selector: Tiang vs Pohon vs Kabel */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => setUploadTarget('tiang')}
            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-start gap-3 ${
              uploadTarget === 'tiang'
                ? 'bg-amber-500/12 dark:bg-amber-500/15 border-amber-500/70 shadow-md ring-1 ring-amber-500/30'
                : 'bg-white dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              uploadTarget === 'tiang'
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-100 dark:bg-slate-800 text-amber-600 dark:text-amber-400'
            }`}>
              <Zap className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-900 dark:text-white">Titik Lokasi Tiang</span>
                {uploadTarget === 'tiang' && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500 text-slate-950">Dipilih</span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                Impor koordinat sebagai aset tiang &amp; bentangan kabel 20 kV pada Peta GIS.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setUploadTarget('pohon')}
            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-start gap-3 ${
              uploadTarget === 'pohon'
                ? 'bg-emerald-500/12 dark:bg-emerald-500/15 border-emerald-500/70 shadow-md ring-1 ring-emerald-500/30'
                : 'bg-white dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              uploadTarget === 'pohon'
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400'
            }`}>
              <TreePine className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-900 dark:text-white">Titik Lokasi Pohon</span>
                {uploadTarget === 'pohon' && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500 text-slate-950">Dipilih</span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                Impor koordinat sebagai titik lokasi pohon ROW di Peta GIS &amp; Form Peta Pohon.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setUploadTarget('kabel')}
            className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-start gap-3 ${
              uploadTarget === 'kabel'
                ? 'bg-sky-500/12 dark:bg-sky-500/15 border-sky-500/70 shadow-md ring-1 ring-sky-500/30'
                : 'bg-white dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              uploadTarget === 'kabel'
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-100 dark:bg-slate-800 text-sky-600 dark:text-sky-400'
            }`}>
              <Cable className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-900 dark:text-white">Jaringan Kabel</span>
                {uploadTarget === 'kabel' && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-500 text-slate-950">Dipilih</span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                Sesuaikan tarikan kabel antar tiang secara otomatis sesuai jalur penyulang file KMZ.
              </p>
            </div>
          </button>
        </div>

        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-2xl p-8 sm:p-10 text-center transition-all ${
            isDragging
              ? uploadTarget === 'pohon'
                ? 'border-emerald-500 bg-emerald-500/10'
                : uploadTarget === 'kabel'
                  ? 'border-sky-500 bg-sky-500/10'
                  : 'border-amber-500 bg-amber-500/10'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 hover:border-slate-400 dark:hover:border-slate-500 shadow-md'
          }`}
        >
          <div className="max-w-md mx-auto space-y-4">
            <div className={`w-16 h-16 bg-slate-100 dark:bg-slate-800 rounded-2xl flex items-center justify-center mx-auto shadow-md ${
              uploadTarget === 'pohon'
                ? 'text-emerald-600 dark:text-emerald-400'
                : uploadTarget === 'kabel'
                  ? 'text-sky-600 dark:text-sky-400'
                  : 'text-amber-600 dark:text-amber-400'
            }`}>
              <Upload className="w-8 h-8" />
            </div>

            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Tarik &amp; Lepas File KMZ di Sini
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Mendukung format <b>.kmz</b> dan <b>.kml</b> hasil ekspor Google Earth Pro ULP Baguala • Target saat ini:{' '}
                <span className={`font-bold ${
                  uploadTarget === 'pohon'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : uploadTarget === 'kabel'
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-amber-600 dark:text-amber-400'
                }`}>
                  {uploadTarget === 'pohon'
                    ? 'Titik Lokasi Pohon'
                    : uploadTarget === 'kabel'
                      ? 'Jaringan Kabel'
                      : 'Titik Lokasi Tiang'}
                </span>
              </p>
            </div>

            <div className="pt-2">
              <label className="cursor-pointer inline-flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-white font-semibold text-xs px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 shadow-sm transition-all active:scale-95">
                <FileCode className={`w-4 h-4 ${
                  uploadTarget === 'pohon'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : uploadTarget === 'kabel'
                      ? 'text-sky-600 dark:text-sky-400'
                      : 'text-amber-600 dark:text-amber-400'
                }`} />
                <span>Pilih File Dari Komputer</span>
                <input
                  type="file"
                  accept=".kmz,.kml"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      handleFileChange(e.target.files[0]);
                      e.target.value = '';
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Parsing Status & Error */}
      {isParsing && (
        <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 p-6 rounded-xl flex items-center gap-4 text-amber-700 dark:text-amber-300 shadow-md">
          <RefreshCw className="w-6 h-6 animate-spin text-amber-500 dark:text-amber-400" />
          <div>
            <div className="font-bold text-sm text-slate-900 dark:text-white">Sedang Mengekstrak File KMZ...</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Membaca doc.kml, mengurai koordinat GPS, jalur kabel LineString, foto eviden, dan menyiapkan pratinjau.</div>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-300 dark:border-rose-500/40 p-4 rounded-xl flex items-center gap-3 text-rose-700 dark:text-rose-300 text-xs shadow-md">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Parsed Preview & Import Action Card */}
      {parsedData && (
        <div className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-500/40 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xl transition-colors">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-base">Berhasil Mengurai File Koordinat</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Nama File: <span className="font-semibold text-slate-700 dark:text-slate-200">{parsedData.fileName}</span> • {formatFileSize(parsedData.fileSizeBytes)}
                </p>
              </div>
            </div>

            {/* Target Switcher Inside Preview */}
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setUploadTarget('tiang')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  uploadTarget === 'tiang'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Titik Lokasi Tiang</span>
              </button>
              <button
                type="button"
                onClick={() => setUploadTarget('pohon')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  uploadTarget === 'pohon'
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <TreePine className="w-3.5 h-3.5" />
                <span>Titik Lokasi Pohon</span>
              </button>
              <button
                type="button"
                onClick={() => setUploadTarget('kabel')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  uploadTarget === 'kabel'
                    ? 'bg-sky-500 text-slate-950 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Cable className="w-3.5 h-3.5" />
                <span>Jaringan Kabel</span>
              </button>
            </div>
          </div>

          {uploadTarget === 'tiang' ? (
            <>
              {/* Pole Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Titik akan disimpan sebagai <b className="text-amber-600 dark:text-amber-400">Titik Lokasi Tiang &amp; Kabel GIS</b>.
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => applyPolesToMap(false)}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-semibold px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 transition-all cursor-pointer disabled:opacity-50"
                  >
                    {isImporting ? 'Menyimpan...' : 'Gabungkan Dengan Data Lama'}
                  </button>
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={() => applyPolesToMap(true)}
                    className="bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold text-xs px-5 py-2.5 rounded-xl flex items-center gap-2 shadow-lg transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                    title="Terapkan dan simpan secara permanen sebagai Master Data Utama sistem"
                  >
                    <ShieldCheck className="w-4 h-4 text-slate-950" />
                    <span>{isImporting ? 'Menyimpan...' : 'Simpan Sebagai Master Data Utama'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Pole Stats Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Total Tiang Terdeteksi</span>
                  <div className="text-2xl font-black text-amber-600 dark:text-amber-400">{parsedData.poles.length} Titik</div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Jaringan / Span Kabel</span>
                  <div className="text-2xl font-black text-blue-600 dark:text-blue-400">{parsedData.spans.length} Bentangan</div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Potensi Bahaya ROW (&lt;3m)</span>
                  <div className="text-2xl font-black text-rose-600 dark:text-rose-400">
                    {parsedData.poles.filter(p => p.clearanceDistanceMeters < 3.0).length} Lokasi
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Foto Eviden Terdeteksi</span>
                  <div className="text-2xl font-black text-sky-600 dark:text-sky-400">
                    {parsedData.photosCount} Foto
                  </div>
                </div>
              </div>

              {/* Pole Table Preview */}
              <div className="space-y-2">
                <h4 className="font-bold text-xs text-slate-700 dark:text-slate-300">Pratinjau Sampel Titik Tiang Terurai:</h4>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="p-3">ID Tiang</th>
                        <th className="p-3">Koordinat GPS</th>
                        <th className="p-3">Tipe</th>
                        <th className="p-3">Foto Eviden</th>
                        <th className="p-3">Jarak ROW Kabel</th>
                        <th className="p-3">Status ROW</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                      {previewSamplePoles.map((p) => {
                        const photos = (
                          Array.isArray(p.photos) && p.photos.length > 0
                            ? p.photos
                            : p.photoUrl
                              ? [p.photoUrl]
                              : []
                        ).filter(Boolean);
                        return (
                          <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3 font-bold text-slate-900 dark:text-white">{p.id}</td>
                            <td className="p-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                            </td>
                            <td className="p-3">
                              <span className="bg-slate-100 dark:bg-slate-800 text-amber-700 dark:text-amber-400 px-2 py-0.5 rounded font-mono text-[10px] font-bold">
                                {p.type}
                              </span>
                            </td>
                            <td className="p-3">
                              {photos.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewPhoto({
                                      urls: photos,
                                      activeIndex: 0,
                                      title: `Foto Eviden - ${p.code || p.id}`,
                                      subtitle: `${p.feeder} • ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`
                                    })
                                  }
                                  className="relative inline-flex items-center gap-1.5 group cursor-pointer"
                                  title="Klik untuk memperbesar foto eviden"
                                >
                                  <img
                                    src={photos[0]}
                                    alt={p.code || p.id}
                                    className="w-11 h-8 rounded-md object-cover border border-slate-300 dark:border-slate-700 group-hover:scale-105 transition-transform"
                                  />
                                  <span className="text-[10px] font-bold text-sky-600 dark:text-sky-400 group-hover:underline">
                                    {photos.length} Foto
                                  </span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-400">-</span>
                              )}
                            </td>
                            <td className="p-3 font-bold text-slate-900 dark:text-white">{p.clearanceDistanceMeters}m</td>
                            <td className="p-3">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                p.clearanceDistanceMeters < 3.0
                                  ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-500/30'
                                  : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30'
                              }`}>
                                {p.clearanceStatus}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : uploadTarget === 'pohon' ? (
            <>
              {/* Tree Import Config Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-emerald-50/70 dark:bg-emerald-950/20 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 text-xs">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">Penyulang Tujuan</label>
                  <select
                    value={treeFeederOverride}
                    onChange={(e) => setTreeFeederOverride(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="AUTO">Otomatis dari KML/KMZ</option>
                    {FEEDER_OVERRIDE_OPTIONS.filter((f) => f !== 'AUTO').map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">Inspektor</label>
                  <select
                    value={treeInspector}
                    onChange={(e) => setTreeInspector(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="Inspektor 1">Inspektor 1</option>
                    <option value="Inspektor 2">Inspektor 2</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">Eksekutor</label>
                  <select
                    value={treeExecutor}
                    onChange={(e) => setTreeExecutor(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="Tim Putih">Tim Putih</option>
                    <option value="Tim Hitam">Tim Hitam</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">Status Awal Eksekusi</label>
                  <select
                    value={treeStatusMode}
                    onChange={(e) => setTreeStatusMode(e.target.value as any)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="AUTO">Sesuai Deteksi File</option>
                    <option value="Belum Eksekusi">Belum Eksekusi</option>
                    <option value="Sudah Eksekusi">Sudah Eksekusi</option>
                  </select>
                </div>
              </div>

              {/* Tree Action Row */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Seluruh titik koordinat akan disimpan sebagai <b className="text-emerald-600 dark:text-emerald-400">Titik Lokasi Pohon ROW</b> &amp; langsung tampil dengan ikon pohon di Peta GIS.
                </div>
                <button
                  type="button"
                  disabled={isImporting || !onImportTreesSuccess || preparedTrees.length === 0}
                  onClick={applyTreesToMap}
                  className="bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-bold text-xs px-5 py-2.5 rounded-xl flex items-center gap-2 shadow-lg transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  <TreePine className="w-4 h-4 text-slate-950" />
                  <span>{isImporting ? 'Menyimpan Titik Pohon...' : `Simpan ${preparedTrees.length} Titik Lokasi Pohon`}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              {/* Tree Stats Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Total Titik Pohon Terdeteksi</span>
                  <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{preparedTrees.length} Titik</div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Penyulang Terdeteksi</span>
                  <div className="text-2xl font-black text-sky-600 dark:text-sky-400">
                    {new Set(preparedTrees.map((t) => t.penyulang)).size} Penyulang
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Belum Eksekusi</span>
                  <div className="text-2xl font-black text-amber-600 dark:text-amber-400">
                    {preparedTrees.filter((t) => t.keteranganEksekusi === 'Belum Eksekusi').length} Titik
                  </div>
                </div>

                <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">Foto Eviden Terdeteksi</span>
                  <div className="text-2xl font-black text-sky-600 dark:text-sky-400">
                    {parsedData.photosCount} Foto
                  </div>
                </div>
              </div>

              {/* Tree Table Preview */}
              <div className="space-y-2">
                <h4 className="font-bold text-xs text-slate-700 dark:text-slate-300">Pratinjau Sampel Titik Pohon Terurai:</h4>
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="p-3">Nama / Jenis Pohon</th>
                        <th className="p-3">Penyulang</th>
                        <th className="p-3">Section / Lokasi</th>
                        <th className="p-3">Foto Eviden</th>
                        <th className="p-3">Koordinat GPS</th>
                        <th className="p-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                      {previewSampleTrees.map((t) => {
                        const photos = (
                          Array.isArray(t.evidenSebelumList) && t.evidenSebelumList.length > 0
                            ? t.evidenSebelumList
                            : t.evidenSebelum
                              ? [t.evidenSebelum]
                              : []
                        ).filter(Boolean);
                        return (
                          <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3 font-bold text-slate-900 dark:text-white">{t.pohon}</td>
                            <td className="p-3 text-slate-700 dark:text-slate-300 font-medium">{t.penyulang}</td>
                            <td className="p-3 text-slate-500 dark:text-slate-400 max-w-[200px] truncate">{t.section}</td>
                            <td className="p-3">
                              {photos.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewPhoto({
                                      urls: photos,
                                      activeIndex: 0,
                                      title: `Foto Eviden - ${t.pohon}`,
                                      subtitle: `${t.penyulang} • ${t.lat.toFixed(5)}, ${t.lng.toFixed(5)}`
                                    })
                                  }
                                  className="relative inline-flex items-center gap-1.5 group cursor-pointer"
                                  title="Klik untuk memperbesar foto eviden"
                                >
                                  <img
                                    src={photos[0]}
                                    alt={t.pohon}
                                    className="w-11 h-8 rounded-md object-cover border border-slate-300 dark:border-slate-700 group-hover:scale-105 transition-transform"
                                  />
                                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 group-hover:underline">
                                    {photos.length} Foto
                                  </span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-400">-</span>
                              )}
                            </td>
                            <td className="p-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {t.lat.toFixed(5)}, {t.lng.toFixed(5)}
                            </td>
                            <td className="p-3">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                t.keteranganEksekusi === 'Sudah Eksekusi'
                                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30'
                                  : 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30'
                              }`}>
                                {t.keteranganEksekusi}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Cable Route Import Config Options */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-sky-50/70 dark:bg-sky-950/20 p-3.5 rounded-xl border border-sky-200 dark:border-sky-500/30 text-xs">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                    Penyulang Target
                  </label>
                  <select
                    value={cableFeederOverride}
                    onChange={(e) => setCableFeederOverride(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                  >
                    <option value="AUTO">Otomatis Sesuai Penyulang File KMZ</option>
                    {cableFeederOptions.map((f) => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                    Radius Pencocokan Tiang (Snap)
                  </label>
                  <select
                    value={cableSnapTolerance}
                    onChange={(e) => setCableSnapTolerance(Number(e.target.value))}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                  >
                    <option value={30}>30 meter (Presisi Ketat)</option>
                    <option value={55}>55 meter (Standar - Disarankan)</option>
                    <option value={90}>90 meter (Toleransi Lebar)</option>
                    <option value={140}>140 meter (Jalur Offset Jauh)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
                    Jenis Konduktor Kabel
                  </label>
                  <select
                    value={cableConductorOverride}
                    onChange={(e) => setCableConductorOverride(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                  >
                    <option value="AUTO">Otomatis (Sesuai File / Tipe Tiang)</option>
                    <option value="AACS 150 mm²">AACS 150 mm² (SUTM 20 kV)</option>
                    <option value="MVTIC 3x150 mm²">MVTIC 3x150 mm²</option>
                    <option value="TIC 3x70+1x50">TIC 3x70+1x50 (SUTR)</option>
                  </select>
                </div>
              </div>

              {parsedData.cableRoutes.length === 0 ? (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-500/40 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div>
                      <div className="font-bold">File ini tidak berisi jalur garis kabel (&lt;LineString&gt; Path).</div>
                      <p className="text-[11px] opacity-90 mt-0.5">
                        Untuk menyesuaikan tarikan kabel, unggah file KMZ/KML dari Google Earth yang memuat objek <b>Path / LineString</b> jalur jaringan.
                      </p>
                    </div>
                  </div>
                  {parsedData.poles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setUploadTarget('tiang')}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-[11px] cursor-pointer hover:bg-amber-400"
                    >
                      Beralih ke Titik Tiang ({parsedData.poles.length})
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Cable Action Row */}
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                    <div className="text-xs text-slate-600 dark:text-slate-300 max-w-md">
                      Sistem mencocokkan jalur garis KMZ dengan <b className="text-sky-600 dark:text-sky-400">{candidatePolesForCableSnap.length.toLocaleString('id-ID')} titik tiang</b> aktif sesuai penyulangnya dan menyambungkan kabel antar tiang secara berurutan.
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isImporting || !onImportCablesSuccess || cableSnapResult.spans.length === 0}
                        onClick={() => applyCablesToMap(false)}
                        className="bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-semibold px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 transition-all cursor-pointer disabled:opacity-50"
                      >
                        {isImporting ? 'Menyimpan...' : 'Gabungkan Bentangan Baru'}
                      </button>
                      <button
                        type="button"
                        disabled={isImporting || !onImportCablesSuccess || cableSnapResult.spans.length === 0}
                        onClick={() => applyCablesToMap(true)}
                        className="bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-slate-950 font-bold text-xs px-5 py-2.5 rounded-xl flex items-center gap-2 shadow-lg transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                        title="Perbarui seluruh tarikan kabel pada penyulang terkait sesuai jalur KMZ ini"
                      >
                        <Cable className="w-4 h-4 text-slate-950" />
                        <span>
                          {isImporting
                            ? 'Menyesuaikan Kabel...'
                            : `Sesuaikan ${cableSnapResult.spans.length} Bentangan Kabel`}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Cable Stats Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                    <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">Jalur LineString KMZ</span>
                      <div className="text-2xl font-black text-sky-600 dark:text-sky-400">
                        {parsedData.cableRoutes.length} Jalur
                      </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">Bentangan Terbentuk</span>
                      <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                        {cableSnapResult.spans.length} Span
                      </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">Tiang Terhubung</span>
                      <div className="text-2xl font-black text-amber-600 dark:text-amber-400">
                        {cableSnapResult.connectedPoleIds.length} Tiang
                      </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-slate-500 dark:text-slate-400 font-medium">Penyulang Terkait</span>
                      <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400">
                        {cableSnapResult.affectedFeeders.length} Penyulang
                      </div>
                    </div>
                  </div>

                  {cableSnapResult.spans.length === 0 && (
                    <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-500/40 rounded-xl p-3.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <span>
                        Belum ada pasangan tiang yang cocok dengan jalur kabel pada radius <b>{cableSnapTolerance}m</b>. Coba perlebar <b>Radius Pencocokan Tiang</b> atau pilih <b>Penyulang Target</b> secara manual di atas.
                      </span>
                    </div>
                  )}

                  {/* Route Matching Summary */}
                  {cableSnapResult.routeSummaries.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="font-bold text-xs text-slate-700 dark:text-slate-300">
                        Ringkasan Jalur Kabel &amp; Penyulang ({cableSnapResult.routeSummaries.length} Jalur):
                      </h4>
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl max-h-56 overflow-y-auto">
                        <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                          <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 sticky top-0">
                            <tr>
                              <th className="p-2.5">Nama Jalur KMZ</th>
                              <th className="p-2.5">Penyulang</th>
                              <th className="p-2.5">Panjang Jalur</th>
                              <th className="p-2.5">Tiang Cocok</th>
                              <th className="p-2.5">Bentangan Kabel</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                            {cableSnapResult.routeSummaries.slice(0, 12).map((rs) => (
                              <tr key={rs.routeId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="p-2.5 font-bold text-slate-900 dark:text-white">{rs.routeName}</td>
                                <td className="p-2.5 font-medium text-sky-700 dark:text-sky-300">{rs.feeder}</td>
                                <td className="p-2.5 font-mono text-[11px]">{rs.totalRouteMeters.toLocaleString('id-ID')} m</td>
                                <td className="p-2.5 font-bold">{rs.matchedPolesCount} Tiang</td>
                                <td className="p-2.5">
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    rs.generatedSpansCount > 0
                                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30'
                                      : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                                  }`}>
                                    {rs.generatedSpansCount} Span
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Sample Snapped Spans Preview */}
                  {cableSnapResult.spans.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="font-bold text-xs text-slate-700 dark:text-slate-300">
                        Pratinjau Sampel Tarikan Kabel Antar Tiang:
                      </h4>
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                        <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
                          <thead className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800">
                            <tr>
                              <th className="p-3">Dari Tiang</th>
                              <th className="p-3">Ke Tiang</th>
                              <th className="p-3">Penyulang</th>
                              <th className="p-3">Konduktor</th>
                              <th className="p-3">Panjang Span</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                            {cableSnapResult.spans.slice(0, 8).map((sp) => (
                              <tr key={sp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="p-3 font-bold text-slate-900 dark:text-white">
                                  {poleCodeById.get(sp.fromPoleId) || sp.fromPoleId}
                                </td>
                                <td className="p-3 font-bold text-slate-900 dark:text-white">
                                  {poleCodeById.get(sp.toPoleId) || sp.toPoleId}
                                </td>
                                <td className="p-3 text-sky-700 dark:text-sky-300 font-medium">{sp.feeder || '-'}</td>
                                <td className="p-3 font-mono text-[11px]">{sp.conductorType}</td>
                                <td className="p-3 font-bold">{sp.lengthMeters} m</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

        </div>
      )}

      {/* Upload History Section */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-xl space-y-4 transition-colors">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 border border-sky-500/25">
              <History className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                  Riwayat File yang Diunggah
                </h3>
                <span className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700">
                  {uploadHistory.length} File
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Catatan file .KMZ / .KML yang diimpor sebagai Titik Tiang, Titik Pohon, maupun Jaringan Kabel.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter Pills */}
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setHistoryFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  historyFilter === 'all'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Semua ({uploadHistory.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter('tiang')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  historyFilter === 'tiang'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Tiang ({tiangHistoryCount})
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter('pohon')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  historyFilter === 'pohon'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Pohon ({pohonHistoryCount})
              </button>
              <button
                type="button"
                onClick={() => setHistoryFilter('kabel')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  historyFilter === 'kabel'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Kabel ({kabelHistoryCount})
              </button>
            </div>
          </div>
        </div>

        {/* Search Input */}
        {uploadHistory.length > 0 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Cari nama file, penyulang, atau pengunggah..."
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-amber-500/70"
            />
          </div>
        )}

        {/* History Items */}
        {filteredHistory.length === 0 ? (
          <div className="bg-slate-50 dark:bg-slate-950/70 border border-dashed border-slate-300 dark:border-slate-800 rounded-xl p-8 text-center space-y-2">
            <FileSpreadsheet className="w-8 h-8 mx-auto text-slate-400 dark:text-slate-600" />
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {uploadHistory.length === 0 ? 'Belum Ada Riwayat File Diunggah' : 'Tidak Ada Riwayat yang Cocok dengan Filter'}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {uploadHistory.length === 0
                ? 'Setiap file .KMZ atau .KML yang Anda unggah sebagai Titik Lokasi Tiang, Titik Lokasi Pohon, atau Jaringan Kabel akan otomatis tersimpan di sini.'
                : 'Coba ubah filter tipe atau kata kunci pencarian.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
            {filteredHistory.map((item) => {
              const isTree = item.targetType === 'pohon';
              const isCable = item.targetType === 'kabel';
              const isMasterItem = item.importMode === 'master';
              const isGabungTiangItem = item.targetType === 'tiang' && item.importMode === 'gabung';
              const isActiveMasterItem = isMasterItem && hasActiveMaster;
              const isConfirming = confirmDeleteId === item.id;
              const isDeleting = deletingHistoryId === item.id;
              const isEditingThis = editingHistoryId === item.id;
              return (
                <div
                  key={item.id}
                  className={`border rounded-xl p-3.5 sm:p-4 transition-all space-y-2.5 ${
                    isActiveMasterItem
                      ? 'bg-emerald-500/5 dark:bg-emerald-950/20 border-emerald-300/70 dark:border-emerald-500/35'
                      : 'bg-slate-50 dark:bg-slate-950/80 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        isTree
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25'
                          : isCable
                            ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/25'
                            : isMasterItem
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                              : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25'
                      }`}>
                        {isTree ? (
                          <TreePine className="w-4 h-4" />
                        ) : isCable ? (
                          <Cable className="w-4 h-4" />
                        ) : isMasterItem ? (
                          <ShieldCheck className="w-4 h-4" />
                        ) : (
                          <Zap className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate max-w-[260px] sm:max-w-[360px]">
                            {item.fileName}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                            isTree
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30'
                              : isCable
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-300 dark:border-sky-500/30'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-500/30'
                          }`}>
                            {isTree ? 'Titik Lokasi Pohon' : isCable ? 'Jaringan Kabel' : 'Titik Lokasi Tiang'}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                            isMasterItem
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-400/30'
                              : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}>
                            {item.importMode === 'master'
                              ? 'Master Data'
                              : item.importMode === 'pohon'
                                ? 'Peta Pohon ROW'
                                : item.importMode === 'kabel'
                                  ? 'Penyesuaian Kabel'
                                  : 'Gabung Data'}
                          </span>
                          {isActiveMasterItem && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-600 text-white">
                              Aktif
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {isCable ? (
                              <>
                                {item.spansCount.toLocaleString('id-ID')} Bentangan Kabel
                                {item.pointsCount > 0 ? ` • ${item.pointsCount.toLocaleString('id-ID')} Tiang Terhubung` : ''}
                              </>
                            ) : (
                              <>
                                {item.pointsCount.toLocaleString('id-ID')} Titik
                                {!isTree && item.spansCount > 0 ? ` • ${item.spansCount.toLocaleString('id-ID')} Bentangan` : ''}
                              </>
                            )}
                          </span>
                          {item.photosCount && item.photosCount > 0 ? (
                            <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 font-bold">
                              <Camera className="w-3 h-3" />
                              {item.photosCount.toLocaleString('id-ID')} Foto Eviden
                            </span>
                          ) : null}
                          {item.fileSizeBytes ? <span>• {formatFileSize(item.fileSizeBytes)}</span> : null}
                          {item.feederSummary ? <span className="truncate max-w-[260px]">• {item.feederSummary}</span> : null}
                          {item.notes ? <span className="truncate max-w-[260px] italic">• {item.notes}</span> : null}
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {onOpenMap && (
                        <button
                          type="button"
                          onClick={onOpenMap}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-sky-500/12 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-300 dark:border-sky-500/30 flex items-center gap-1 transition-all cursor-pointer active:scale-95"
                        >
                          <MapPin className="w-3 h-3" />
                          <span>Lihat di Peta</span>
                        </button>
                      )}
                      {isTree && onOpenRowTreeMenu && (
                        <button
                          type="button"
                          onClick={onOpenRowTreeMenu}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30 flex items-center gap-1 transition-all cursor-pointer active:scale-95"
                        >
                          <TreePine className="w-3 h-3" />
                          <span>Form Pohon</span>
                        </button>
                      )}
                      {onUpdateUploadHistory && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingThis) {
                              setEditingHistoryId(null);
                            } else {
                              setConfirmDeleteId(null);
                              setEditingHistoryId(item.id);
                              setEditHistoryFileName(item.fileName);
                              setEditHistoryNotes(item.notes || '');
                            }
                          }}
                          title="Ubah Nama / Catatan File"
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1 transition-all cursor-pointer active:scale-95 ${
                            isEditingThis
                              ? 'bg-amber-500 text-slate-950 border-amber-400'
                              : 'bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-500/30'
                          }`}
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Ubah</span>
                        </button>
                      )}
                      {onDeleteUploadHistory && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingHistoryId(null);
                            setConfirmDeleteId(isConfirming ? null : item.id);
                          }}
                          disabled={isDeleting}
                          title={isActiveMasterItem ? 'Hapus Master Data & Riwayat' : 'Hapus File & Datanya dari Dashboard'}
                          className={`p-1.5 rounded-lg border transition-all cursor-pointer active:scale-95 ${
                            isConfirming
                              ? 'bg-rose-500/25 text-rose-600 dark:text-rose-300 border-rose-500/50'
                              : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/20'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Metadata Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="flex items-center gap-1">
                      <UserCheck className="w-3 h-3 text-slate-400" />
                      <span>
                        Diunggah oleh: <b className="text-slate-700 dark:text-slate-300">{item.uploadedByName || item.uploadedByUserId || 'Administrator'}</b>
                      </span>
                    </span>
                    <span className="flex items-center gap-1 font-mono">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      <span>{formatUploadTimestamp(item.uploadedAt)}</span>
                    </span>
                  </div>

                  {/* Inline Edit Form */}
                  {isEditingThis && onUpdateUploadHistory && (
                    <div className="pt-2.5 border-t border-amber-500/25 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={editHistoryFileName}
                          onChange={(e) => setEditHistoryFileName(e.target.value)}
                          placeholder="Nama file..."
                          className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                        />
                        <input
                          type="text"
                          value={editHistoryNotes}
                          onChange={(e) => setEditHistoryNotes(e.target.value)}
                          placeholder="Catatan / keterangan (opsional)"
                          className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {isMasterItem && (
                          <button
                            type="button"
                            onClick={scrollToUploadMaster}
                            className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            Ganti dengan file Master .KMZ / .KML baru
                          </button>
                        )}
                        <div className="flex items-center gap-1.5 ml-auto">
                          <button
                            type="button"
                            onClick={() => setEditingHistoryId(null)}
                            disabled={isSavingHistory}
                            className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={isSavingHistory || !editHistoryFileName.trim()}
                            onClick={async () => {
                              if (!editHistoryFileName.trim()) return;
                              setIsSavingHistory(true);
                              try {
                                await onUpdateUploadHistory(item.id, {
                                  fileName: editHistoryFileName,
                                  notes: editHistoryNotes
                                });
                                setEditingHistoryId(null);
                              } finally {
                                setIsSavingHistory(false);
                              }
                            }}
                            className="px-3 py-1 rounded-lg text-[11px] font-black bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                          >
                            <Save className="w-3 h-3" />
                            <span>{isSavingHistory ? 'Menyimpan...' : 'Simpan'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Inline Delete Confirmation */}
                  {isConfirming && onDeleteUploadHistory && (
                    <div className="pt-2 border-t border-rose-500/25 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-rose-600 dark:text-rose-300">
                        {isActiveMasterItem
                          ? `Hapus master data "${item.fileName}"? Data titik tiang & kabel aktif di dashboard juga akan dihapus.`
                          : isTree
                            ? `Hapus file "${item.fileName}" beserta ${item.pointsCount.toLocaleString('id-ID')} titik pohonnya dari peta & form dashboard?`
                            : isCable
                              ? `Hapus file "${item.fileName}" beserta ${item.spansCount.toLocaleString('id-ID')} bentangan kabel hasil impornya dari dashboard?`
                              : isGabungTiangItem
                                ? `Hapus file "${item.fileName}" beserta seluruh titik tiang & kabel hasil gabungannya dari dashboard?`
                                : 'Hapus file ini beserta data terkaitnya?'}
                      </span>
                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isDeleting}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setDeletingHistoryId(item.id);
                            try {
                              await onDeleteUploadHistory(item.id, isActiveMasterItem);
                            } finally {
                              setDeletingHistoryId(null);
                              setConfirmDeleteId(null);
                            }
                          }}
                          disabled={isDeleting}
                          className="px-3 py-1 rounded-lg text-[11px] font-black bg-rose-600 hover:bg-rose-500 text-white shadow-sm transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {isDeleting
                            ? 'Menghapus...'
                            : isActiveMasterItem
                              ? 'Ya, Hapus Master & Riwayat'
                              : 'Ya, Hapus Data & Riwayat'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Lightbox Modal for Extracted KMZ/KML Photos */}
      {previewPhoto && (() => {
        const urls = previewPhoto.urls;
        const currentIndex = Math.min(Math.max(previewPhoto.activeIndex, 0), urls.length - 1);
        const currentUrl = urls[currentIndex];
        return (
          <div
            className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-[9999] flex items-center justify-center p-4"
            onClick={() => setPreviewPhoto(null)}
          >
            <div
              className="bg-slate-900 border border-slate-700 rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-950/80">
                <div>
                  <h3 className="font-black text-white text-sm sm:text-base flex items-center gap-2">
                    <Camera className="w-4 h-4 text-sky-400" />
                    <span>{previewPhoto.title}</span>
                    {urls.length > 1 && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        Foto {currentIndex + 1} / {urls.length}
                      </span>
                    )}
                  </h3>
                  {previewPhoto.subtitle && (
                    <p className="text-xs text-slate-400 mt-0.5">{previewPhoto.subtitle}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={currentUrl}
                    download={`eviden-kmz-${currentIndex + 1}.jpg`}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setPreviewPhoto(null)}
                    className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="relative p-4 bg-slate-950/50 flex items-center justify-center max-h-[70vh] overflow-auto">
                {urls.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewPhoto((prev) =>
                        prev ? { ...prev, activeIndex: (currentIndex - 1 + urls.length) % urls.length } : null
                      )
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-900/85 hover:bg-slate-800 text-white border border-slate-700 flex items-center justify-center shadow-lg cursor-pointer font-bold"
                  >
                    ‹
                  </button>
                )}
                <img
                  src={currentUrl}
                  alt={previewPhoto.title}
                  className="max-h-[65vh] w-auto max-w-full rounded-xl object-contain shadow-lg border border-slate-800"
                />
                {urls.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewPhoto((prev) =>
                        prev ? { ...prev, activeIndex: (currentIndex + 1) % urls.length } : null
                      )
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-900/85 hover:bg-slate-800 text-white border border-slate-700 flex items-center justify-center shadow-lg cursor-pointer font-bold"
                  >
                    ›
                  </button>
                )}
              </div>
              {urls.length > 1 && (
                <div className="px-4 py-2.5 bg-slate-950 border-t border-slate-800 flex items-center gap-2 overflow-x-auto">
                  {urls.map((u, i) => (
                    <button
                      key={`kmz-thumb-${i}`}
                      type="button"
                      onClick={() => setPreviewPhoto((prev) => (prev ? { ...prev, activeIndex: i } : null))}
                      className={`w-12 h-10 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                        i === currentIndex ? 'border-emerald-400 scale-105' : 'border-slate-700 opacity-60 hover:opacity-100'
                      }`}
                    >
                      <img src={u} alt={`Thumb ${i + 1}`} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

    </div>
  );
};
