import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Edit3,
  Eye,
  FileText,
  MapPin,
  Search,
  TreePine,
  Users,
  Zap,
  X
} from 'lucide-react';
import { MaintenanceWorkOrder, PoleData, RowTreeInspection } from '../types';
import {
  buildDailyWorkRecapWhatsAppMessage,
  collectExecutedWorkItems,
  ExecutedWorkItem,
  formatDateHeadingId,
  formatShortDateId,
  getTodayDateKey
} from '../utils/dailyWorkRecap';
import { WhatsAppIcon } from './WhatsAppReportModal';

interface DailyWorkRecapProps {
  rowTrees: RowTreeInspection[];
  spks: MaintenanceWorkOrder[];
  poles: PoleData[];
  embedded?: boolean;
  onFocusTreeOnMap?: (tree: RowTreeInspection) => void;
  onEditTree?: (tree: RowTreeInspection) => void;
  onOpenFormTree?: () => void;
  onOpenWhatsAppRecap?: (dateKey: string, feeder: string, eksekutor: string) => void;
}

export const DailyWorkRecap: React.FC<DailyWorkRecapProps> = ({
  rowTrees,
  spks,
  poles,
  embedded = false,
  onFocusTreeOnMap,
  onEditTree,
  onOpenFormTree,
  onOpenWhatsAppRecap
}) => {
  const allExecutedItems = useMemo(
    () => collectExecutedWorkItems(rowTrees, spks, poles),
    [rowTrees, spks, poles]
  );

  const availableDates = useMemo(() => {
    const set = new Set<string>();
    allExecutedItems.forEach((item) => {
      if (item.dateKey) set.add(item.dateKey);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [allExecutedItems]);

  const todayKey = getTodayDateKey();

  const [dateMode, setDateMode] = useState<'date' | 'all'>('date');
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    if (availableDates.includes(todayKey)) return todayKey;
    return availableDates[0] || todayKey;
  });

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [feederFilter, setFeederFilter] = useState<string>('ALL');
  const [eksekutorFilter, setEksekutorFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'pohon' | 'spk' | 'tiang'>('ALL');
  const [copiedWa, setCopiedWa] = useState<boolean>(false);

  const [lightboxPhoto, setLightboxPhoto] = useState<{
    urls: string[];
    activeIndex: number;
    title: string;
    subtitle?: string;
  } | null>(null);

  const feederOptions = useMemo(() => {
    const set = new Set<string>();
    allExecutedItems.forEach((item) => {
      if (item.penyulang) set.add(item.penyulang);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allExecutedItems]);

  const eksekutorOptions = useMemo(() => {
    const set = new Set<string>(['Tim Putih', 'Tim Hitam']);
    allExecutedItems.forEach((item) => {
      if (item.eksekutor) set.add(item.eksekutor);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allExecutedItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allExecutedItems.filter((item) => {
      const matchesDate = dateMode === 'all' || item.dateKey === selectedDate;
      const matchesFeeder = feederFilter === 'ALL' || item.penyulang === feederFilter;
      const matchesEksekutor = eksekutorFilter === 'ALL' || item.eksekutor === eksekutorFilter;
      const matchesSource = sourceFilter === 'ALL' || item.source === sourceFilter;
      const matchesQuery =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.penyulang.toLowerCase().includes(q) ||
        item.lokasi.toLowerCase().includes(q) ||
        item.eksekutor.toLowerCase().includes(q) ||
        item.inspektor.toLowerCase().includes(q) ||
        (item.catatan || '').toLowerCase().includes(q);
      return matchesDate && matchesFeeder && matchesEksekutor && matchesSource && matchesQuery;
    });
  }, [allExecutedItems, dateMode, selectedDate, feederFilter, eksekutorFilter, sourceFilter, searchQuery]);

  const recapSummary = useMemo(() => {
    const uniqueFeeders = new Set<string>();
    const teamBreakdown = new Map<string, number>();
    let withEvidence = 0;
    let treeDoneCount = 0;

    filteredItems.forEach((item) => {
      if (item.penyulang) uniqueFeeders.add(item.penyulang);
      const team = item.eksekutor || 'Tim Lapangan';
      teamBreakdown.set(team, (teamBreakdown.get(team) || 0) + 1);
      if (item.beforePhotos.length > 0 || item.afterPhotos.length > 0) withEvidence += 1;
      if (item.source === 'pohon') treeDoneCount += 1;
    });

    return {
      total: filteredItems.length,
      treeDoneCount,
      feederCount: uniqueFeeders.size,
      withEvidence,
      teamEntries: Array.from(teamBreakdown.entries()).sort((a, b) => b[1] - a[1])
    };
  }, [filteredItems]);

  const handleCopyRecapText = async () => {
    const msg = buildDailyWorkRecapWhatsAppMessage({
      items: filteredItems,
      dateMode,
      selectedDate,
      feederFilter,
      eksekutorFilter
    });
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2500);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = msg;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2500);
    }
  };

  const handleSendWaRecap = () => {
    if (onOpenWhatsAppRecap) {
      onOpenWhatsAppRecap(
        dateMode === 'all' ? 'ALL' : selectedDate,
        feederFilter,
        eksekutorFilter
      );
    }
  };

  const renderSourceLabel = (item: ExecutedWorkItem) => {
    if (item.source === 'pohon') return 'Rabas Pohon ROW';
    if (item.source === 'spk') return 'SPK Pemeliharaan';
    return 'Inspeksi Tiang';
  };

  const content = (
    <div className={embedded ? 'space-y-5' : 'p-4 sm:p-6 max-w-7xl mx-auto space-y-5 text-slate-900 dark:text-slate-100'}>
      {/* Top Banner (standalone mode shows full header; embedded shows concise bar) */}
      {!embedded ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                Rekapan Pekerjaan Harian (Telah Dilaksanakan)
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Rekapitulasi realisasi pekerjaan perabasan pohon ROW, SPK selesai, dan inspeksi lapangan PT PLN (Persero) ULP Baguala.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyRecapText}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              {copiedWa ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              <span>{copiedWa ? 'Tersalin' : 'Salin Teks WA'}</span>
            </button>

            {onOpenWhatsAppRecap && (
              <button
                type="button"
                onClick={handleSendWaRecap}
                className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 btn-tactile"
              >
                <WhatsAppIcon className="w-4 h-4 text-white shrink-0" />
                <span>Kirim Rekap ke WA</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Rekapan Pekerjaan Harian yang Telah Dilaksanakan</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {dateMode === 'all' ? 'Menampilkan seluruh tanggal pelaksanaan' : formatDateHeadingId(selectedDate)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyRecapText}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedWa ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedWa ? 'Tersalin' : 'Salin Teks'}</span>
            </button>

            {onOpenWhatsAppRecap && (
              <button
                type="button"
                onClick={handleSendWaRecap}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 btn-tactile"
              >
                <WhatsAppIcon className="w-4 h-4 text-white shrink-0" />
                <span>Kirim Rekap ke WA</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4-Column Tabular KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Pekerjaan Selesai</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {recapSummary.total}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {dateMode === 'all' ? 'Total seluruh tanggal' : formatShortDateId(selectedDate)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Rabas Pohon ROW</span>
            <TreePine className="w-4 h-4 text-teal-500 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {recapSummary.treeDoneCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Titik telah dieksekusi
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Penyulang Ditangani</span>
            <Zap className="w-4 h-4 text-amber-500 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {recapSummary.feederCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Feeder aktif terlayani
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span>Eviden Foto</span>
            <Users className="w-4 h-4 text-sky-500 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {recapSummary.withEvidence}
            <span className="text-sm font-medium text-slate-400">/{recapSummary.total}</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {recapSummary.teamEntries.length > 0
              ? recapSummary.teamEntries.map(([t, c]) => `${t}: ${c}`).join(' · ')
              : 'Belum ada tim bertugas'}
          </div>
        </div>
      </div>

      {/* Filter & Date Selection Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          {/* Date Mode Segmented Switcher + Date Input */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl gap-1">
              <button
                type="button"
                onClick={() => setDateMode('date')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  dateMode === 'date'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Per Tanggal
              </button>
              <button
                type="button"
                onClick={() => setDateMode('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  dateMode === 'all'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Semua Hari ({allExecutedItems.length})
              </button>
            </div>

            {dateMode === 'date' && (
              <div className="relative flex items-center">
                <Calendar className="w-3.5 h-3.5 text-emerald-500 absolute left-3 pointer-events-none" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value || todayKey)}
                  className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl pl-8 pr-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 tabular-nums"
                />
              </div>
            )}
          </div>

          {/* Search & Dropdown Filters */}
          <div className="flex-1 flex flex-col md:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari jenis pekerjaan, pohon, section, penyulang, atau tim..."
                className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-8 py-2 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as any)}
                className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                <option value="ALL">Semua Jenis</option>
                <option value="pohon">Rabas Pohon ROW</option>
                <option value="spk">SPK Selesai</option>
                <option value="tiang">Inspeksi Tiang</option>
              </select>

              <select
                value={feederFilter}
                onChange={(e) => setFeederFilter(e.target.value)}
                className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer max-w-[180px]"
              >
                <option value="ALL">Semua Penyulang</option>
                {feederOptions.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>

              <select
                value={eksekutorFilter}
                onChange={(e) => setEksekutorFilter(e.target.value)}
                className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
              >
                <option value="ALL">Semua Eksekutor</option>
                {eksekutorOptions.map((ek) => (
                  <option key={ek} value={ek}>
                    {ek}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Active Dates Quick Switcher */}
        {availableDates.length > 0 && (
          <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 overflow-x-auto no-scrollbar text-xs">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
              Tanggal Ada Realisasi:
            </span>
            <button
              type="button"
              onClick={() => {
                setDateMode('date');
                setSelectedDate(todayKey);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                dateMode === 'date' && selectedDate === todayKey
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500'
              }`}
            >
              Hari Ini ({formatShortDateId(todayKey)})
            </button>
            {availableDates
              .filter((d) => d !== todayKey)
              .slice(0, 7)
              .map((dateKey) => {
                const countForDate = allExecutedItems.filter((i) => i.dateKey === dateKey).length;
                const active = dateMode === 'date' && selectedDate === dateKey;
                return (
                  <button
                    key={dateKey}
                    type="button"
                    onClick={() => {
                      setDateMode('date');
                      setSelectedDate(dateKey);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                      active
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500'
                    }`}
                  >
                    {formatShortDateId(dateKey)} ({countForDate})
                  </button>
                );
              })}
          </div>
        )}
      </div>

      {/* Main Content: Populated Table / Cards OR Empty State */}
      {filteredItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center border border-emerald-500/25">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {allExecutedItems.length === 0
              ? 'Belum Ada Pekerjaan Berstatus Sudah Eksekusi'
              : `Tidak Ada Pekerjaan Dilaksanakan pada ${dateMode === 'all' ? 'Filter Ini' : formatDateHeadingId(selectedDate)}`}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {allExecutedItems.length === 0
              ? 'Pekerjaan dari Form Peta Pohon yang berstatus "Sudah Eksekusi" serta SPK berstatus "Selesai" akan otomatis tercatat di rekapan harian ini.'
              : 'Pilih tanggal lain yang memiliki realisasi atau tampilkan seluruh tanggal pekerjaan yang telah dilaksanakan.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {allExecutedItems.length > 0 && dateMode === 'date' && (
              <button
                type="button"
                onClick={() => setDateMode('all')}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer btn-tactile"
              >
                Tampilkan Semua Hari ({allExecutedItems.length})
              </button>
            )}
            {allExecutedItems.length === 0 && onOpenFormTree && (
              <button
                type="button"
                onClick={onOpenFormTree}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer btn-tactile"
              >
                Buka Form Peta Pohon
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          {/* Desktop Compact High-Density Table */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4 w-12">No</th>
                  <th className="py-3 px-4">Waktu</th>
                  <th className="py-3 px-4">Pekerjaan &amp; Lokasi</th>
                  <th className="py-3 px-4">Penyulang</th>
                  <th className="py-3 px-4">Pelaksana / Inspektor</th>
                  <th className="py-3 px-4">Eviden Foto</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredItems.map((item, idx) => {
                  const allPhotos = [...item.beforePhotos, ...item.afterPhotos];
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-slate-500 dark:text-slate-400 tabular-nums align-top">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap align-top tabular-nums">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {formatShortDateId(item.dateKey)}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {item.timeLabel}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top max-w-xs">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {renderSourceLabel(item)} · {item.lokasi}
                        </div>
                        {item.catatan && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 italic mt-1 line-clamp-2">
                            "{item.catatan}"
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap font-semibold text-teal-700 dark:text-teal-300">
                        {item.penyulang}
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {item.eksekutor}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Inspektor: {item.inspektor}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        {allPhotos.length > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxPhoto({
                                urls: allPhotos,
                                activeIndex: 0,
                                title: item.title,
                                subtitle: `${item.penyulang} · ${item.lokasi}`
                              })
                            }
                            className="inline-flex items-center gap-2 text-left cursor-pointer group"
                          >
                            <img
                              src={item.afterPhotos[0] || item.beforePhotos[0]}
                              alt={item.title}
                              className="w-10 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 group-hover:scale-105 transition-transform"
                            />
                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 group-hover:underline tabular-nums">
                              Sblm {item.beforePhotos.length} · Ssdh {item.afterPhotos.length}
                            </span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Tanpa foto</span>
                        )}
                      </td>
                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {item.rawTree && onFocusTreeOnMap && (
                            <button
                              type="button"
                              onClick={() => onFocusTreeOnMap(item.rawTree!)}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                              title="Lihat titik di Peta GIS"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Peta</span>
                            </button>
                          )}
                          {item.rawTree && onEditTree && (
                            <button
                              type="button"
                              onClick={() => onEditTree(item.rawTree!)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                              title="Edit detail pekerjaan"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile / Tablet Responsive Cards */}
          <div className="lg:hidden divide-y divide-slate-200 dark:divide-slate-800">
            {filteredItems.map((item, idx) => {
              const allPhotos = [...item.beforePhotos, ...item.afterPhotos];
              return (
                <div key={item.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        #{idx + 1} · {formatShortDateId(item.dateKey)} {item.timeLabel !== '-' ? `· ${item.timeLabel}` : ''}
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {item.title}
                      </h3>
                      <div className="text-xs font-semibold text-teal-600 dark:text-teal-400">
                        {item.penyulang}
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Selesai</span>
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                    <div>
                      {renderSourceLabel(item)} · <span className="font-medium">{item.lokasi}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Eksekutor: <b className="text-slate-700 dark:text-slate-200">{item.eksekutor}</b> · Inspektor: <b className="text-slate-700 dark:text-slate-200">{item.inspektor}</b>
                    </div>
                    {item.lat !== undefined && item.lng !== undefined && (
                      <div className="flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        <MapPin className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span>{Number(item.lat).toFixed(6)}, {Number(item.lng).toFixed(6)}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    {allPhotos.length > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxPhoto({
                            urls: allPhotos,
                            activeIndex: 0,
                            title: item.title,
                            subtitle: `${item.penyulang} · ${item.lokasi}`
                          })
                        }
                        className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Lihat Eviden ({allPhotos.length} foto)</span>
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">Tanpa foto eviden</span>
                    )}

                    <div className="flex items-center gap-1.5">
                      {item.rawTree && onFocusTreeOnMap && (
                        <button
                          type="button"
                          onClick={() => onFocusTreeOnMap(item.rawTree!)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Peta
                        </button>
                      )}
                      {item.rawTree && onEditTree && (
                        <button
                          type="button"
                          onClick={() => onEditTree(item.rawTree!)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Multi-Photo Lightbox */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-[80] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl animate-modal-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <span>{lightboxPhoto.title}</span>
                  {lightboxPhoto.urls.length > 1 && (
                    <span className="text-xs font-semibold text-emerald-300 tabular-nums">
                      ({lightboxPhoto.activeIndex + 1}/{lightboxPhoto.urls.length})
                    </span>
                  )}
                </h4>
                {lightboxPhoto.subtitle && (
                  <p className="text-[11px] text-slate-400">{lightboxPhoto.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative p-4 flex items-center justify-center max-h-[70vh] overflow-auto bg-slate-950/70">
              {lightboxPhoto.urls.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxPhoto((prev) =>
                      prev
                        ? {
                            ...prev,
                            activeIndex: (prev.activeIndex - 1 + prev.urls.length) % prev.urls.length
                          }
                        : null
                    )
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-900/85 hover:bg-slate-800 text-white border border-slate-700 flex items-center justify-center shadow-lg cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}
              <img
                src={lightboxPhoto.urls[lightboxPhoto.activeIndex]}
                alt={lightboxPhoto.title}
                className="max-h-[64vh] w-auto rounded-xl object-contain"
              />
              {lightboxPhoto.urls.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxPhoto((prev) =>
                      prev
                        ? {
                            ...prev,
                            activeIndex: (prev.activeIndex + 1) % prev.urls.length
                          }
                        : null
                    )
                  }
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-slate-900/85 hover:bg-slate-800 text-white border border-slate-700 flex items-center justify-center shadow-lg cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <div className="h-full w-full overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable] pb-20 md:pb-6">
      {content}
    </div>
  );
};

export default DailyWorkRecap;
