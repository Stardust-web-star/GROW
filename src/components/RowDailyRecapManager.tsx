import React, { useState, useMemo } from 'react';
import {
  ClipboardCheck,
  Calendar,
  Search,
  Download,
  TreePine,
  CheckCircle2,
  Clock,
  Camera,
  MapPin,
  Eye,
  ExternalLink,
  X,
  ChevronLeft,
  ChevronRight,
  Users,
  Zap,
  Filter
} from 'lucide-react';
import { RowTreeInspection } from '../types';
import { WhatsAppIcon } from './WhatsAppReportModal';
import {
  getTodayDateKey,
  getRowTreeDateKey,
  getRowTreeTimeLabel,
  formatDateKeyIndonesian,
  formatShortDateKey,
  getRowTreePhotos,
  filterRowTreesForRecap,
  computeRowRecapSummary
} from '../utils/rowRecapUtils';

interface RowDailyRecapManagerProps {
  rowTrees: RowTreeInspection[];
  canAccessRowTreeMenu?: boolean;
  onOpenRowTreeForm?: () => void;
  onFocusTreeOnMap: (tree: RowTreeInspection) => void;
  onEditTree?: (tree: RowTreeInspection) => void;
  onOpenWhatsAppRecap: (options: {
    dateKey: string;
    feederFilter: string;
    eksekutorFilter: string;
  }) => void;
  onOpenWhatsAppSingleTree?: (tree: RowTreeInspection) => void;
}

export const RowDailyRecapManager: React.FC<RowDailyRecapManagerProps> = ({
  rowTrees,
  canAccessRowTreeMenu = false,
  onOpenRowTreeForm,
  onFocusTreeOnMap,
  onEditTree,
  onOpenWhatsAppRecap,
  onOpenWhatsAppSingleTree
}) => {
  const todayKey = useMemo(() => getTodayDateKey(), []);

  // Available dates sorted newest first
  const availableDates = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of rowTrees) {
      const key = getRowTreeDateKey(t);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([dateKey, count]) => ({ dateKey, count }))
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [rowTrees]);

  // Default to today's date if records exist today; otherwise ALL so data is immediately visible
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const hasToday = rowTrees.some((t) => getRowTreeDateKey(t) === getTodayDateKey());
    return hasToday ? getTodayDateKey() : 'ALL';
  });
  const [feederFilter, setFeederFilter] = useState<string>('ALL');
  const [eksekutorFilter, setEksekutorFilter] = useState<string>('ALL');
  const [inspektorFilter, setInspektorFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Belum Eksekusi' | 'Sudah Eksekusi'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Photo lightbox state
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    urls: string[];
    activeIndex: number;
    title: string;
    subtitle?: string;
  } | null>(null);

  const feederOptions = useMemo(() => {
    const set = new Set<string>();
    rowTrees.forEach((t) => {
      if (t.penyulang) set.add(t.penyulang.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rowTrees]);

  const eksekutorOptions = useMemo(() => {
    const set = new Set<string>(['Tim Putih', 'Tim Hitam']);
    rowTrees.forEach((t) => {
      if (t.eksekutor) set.add(t.eksekutor.trim());
    });
    return Array.from(set);
  }, [rowTrees]);

  const inspektorOptions = useMemo(() => {
    const set = new Set<string>(['Inspektor 1', 'Inspektor 2']);
    rowTrees.forEach((t) => {
      if (t.inspektor) set.add(t.inspektor.trim());
    });
    return Array.from(set);
  }, [rowTrees]);

  const filteredTrees = useMemo(() => {
    return filterRowTreesForRecap(rowTrees, {
      dateKey: selectedDate,
      feeder: feederFilter,
      eksekutor: eksekutorFilter,
      inspektor: inspektorFilter,
      status: statusFilter,
      search: searchQuery
    });
  }, [rowTrees, selectedDate, feederFilter, eksekutorFilter, inspektorFilter, statusFilter, searchQuery]);

  const summary = useMemo(() => computeRowRecapSummary(filteredTrees), [filteredTrees]);

  const handleResetFilters = () => {
    setSelectedDate('ALL');
    setFeederFilter('ALL');
    setEksekutorFilter('ALL');
    setInspektorFilter('ALL');
    setStatusFilter('ALL');
    setSearchQuery('');
  };

  const handleExportCsv = () => {
    if (filteredTrees.length === 0) return;
    const headers = [
      'No',
      'Tanggal',
      'Waktu',
      'Penyulang',
      'Section',
      'Jenis Pohon',
      'Status Eksekusi',
      'Inspektor',
      'Eksekutor',
      'Foto Sebelum',
      'Foto Sesudah',
      'Latitude',
      'Longitude',
      'Catatan'
    ];

    const escapeCsv = (val: string | number) => {
      const s = String(val ?? '').replace(/"/g, '""');
      return `"${s}"`;
    };

    const rows = filteredTrees.map((t, idx) => {
      const photos = getRowTreePhotos(t);
      return [
        idx + 1,
        getRowTreeDateKey(t),
        getRowTreeTimeLabel(t),
        t.penyulang,
        t.section,
        t.pohon,
        t.keteranganEksekusi,
        t.inspektor,
        t.eksekutor,
        photos.beforeCount,
        photos.afterCount,
        Number(t.lat).toFixed(6),
        Number(t.lng).toFixed(6),
        t.catatan || ''
      ]
        .map(escapeCsv)
        .join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const dateSuffix = selectedDate === 'ALL' ? 'semua-periode' : selectedDate;
    link.download = `rekapan-harian-inspeksi-row-${dateSuffix}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const hasActiveFilter =
    selectedDate !== 'ALL' ||
    feederFilter !== 'ALL' ||
    eksekutorFilter !== 'ALL' ||
    inspektorFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    searchQuery.trim() !== '';

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5 text-slate-900 dark:text-slate-100">
      {/* Header Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                Rekapan Pelaksanaan Pekerjaan Harian
              </h1>
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                · Inspeksi ROW
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Periode aktif: <span className="font-semibold text-slate-700 dark:text-slate-200">{formatDateKeyIndonesian(selectedDate)}</span> · PT PLN (Persero)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canAccessRowTreeMenu && onOpenRowTreeForm && (
            <button
              type="button"
              onClick={onOpenRowTreeForm}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <TreePine className="w-4 h-4 text-emerald-500" />
              <span>Input Form Pohon</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredTrees.length === 0}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            title="Unduh rekapan harian sebagai file CSV"
          >
            <Download className="w-4 h-4 text-cyan-500" />
            <span>Ekspor CSV</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onOpenWhatsAppRecap({
                dateKey: selectedDate,
                feederFilter,
                eksekutorFilter
              })
            }
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors shadow-sm btn-tactile"
          >
            <WhatsAppIcon className="w-4 h-4 text-white shrink-0" />
            <span>Kirim Rekap ke WhatsApp</span>
          </button>
        </div>
      </div>

      {/* 4-Column Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium">
            <span>Total Titik Diinspeksi</span>
            <TreePine className="w-4 h-4 text-emerald-500 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums">
            {summary.total}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {summary.byFeeder.length} penyulang terdampak
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-400 font-medium">
            <span>Sudah Eksekusi (Rabas)</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          </div>
          <div className="flex items-baseline gap-2 mt-1.5">
            <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {summary.sudah}
            </span>
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
              ({summary.completionPercent}%)
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full mt-2 overflow-hidden">
            <div
              className="h-full bg-emerald-500 rounded-full transition-all duration-300"
              style={{ width: `${summary.completionPercent}%` }}
            />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-400 font-medium">
            <span>Belum Eksekusi (Pending)</span>
            <Clock className="w-4 h-4 text-amber-500 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1.5 tabular-nums">
            {summary.belum}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Antrian tim rabas ROW
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-cyan-700 dark:text-cyan-400 font-medium">
            <span>Eviden Foto Lapangan</span>
            <Camera className="w-4 h-4 text-cyan-500 shrink-0" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums">
            {summary.totalBeforePhotos + summary.totalAfterPhotos}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {summary.totalBeforePhotos} Sebelum · {summary.totalAfterPhotos} Sesudah
          </div>
        </div>
      </div>

      {/* Filter Toolbar (Date & Attributes) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mr-1">
              <Calendar className="w-4 h-4 text-emerald-500" />
              <span>Tanggal:</span>
            </div>

            <button
              type="button"
              onClick={() => setSelectedDate(todayKey)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap ${
                selectedDate === todayKey
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500'
              }`}
            >
              Hari Ini ({rowTrees.filter((t) => getRowTreeDateKey(t) === todayKey).length})
            </button>

            <button
              type="button"
              onClick={() => setSelectedDate('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors whitespace-nowrap ${
                selectedDate === 'ALL'
                  ? 'bg-emerald-600 text-white border-emerald-500'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500'
              }`}
            >
              Semua Tanggal ({rowTrees.length})
            </button>

            <input
              type="date"
              value={selectedDate === 'ALL' ? '' : selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || 'ALL')}
              className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              aria-label="Pilih tanggal pelaksanaan"
            />
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer self-start md:self-auto"
            >
              Reset Filter
            </button>
          )}
        </div>

        {/* Quick Chips for Active Inspection Dates */}
        {availableDates.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">
              Tanggal Terdata:
            </span>
            {availableDates.slice(0, 6).map(({ dateKey, count }) => (
              <button
                key={dateKey}
                type="button"
                onClick={() => setSelectedDate(dateKey)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors tabular-nums ${
                  selectedDate === dateKey
                    ? 'bg-teal-600 text-white border-teal-500 font-semibold'
                    : 'bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-teal-500'
                }`}
              >
                {formatShortDateKey(dateKey)} ({count})
              </button>
            ))}
          </div>
        )}

        {/* Search + Dropdown Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari jenis pohon, section, penyulang, catatan..."
              className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <select
            value={feederFilter}
            onChange={(e) => setFeederFilter(e.target.value)}
            className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
          >
            <option value="ALL">Semua Penyulang</option>
            {feederOptions.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>

          <select
            value={eksekutorFilter}
            onChange={(e) => setEksekutorFilter(e.target.value)}
            className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
          >
            <option value="ALL">Semua Eksekutor</option>
            {eksekutorOptions.map((e) => (
              <option key={e} value={e}>{e}</option>
            ))}
          </select>

          <div className="flex gap-2">
            <select
              value={inspektorFilter}
              onChange={(e) => setInspektorFilter(e.target.value)}
              className="flex-1 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
            >
              <option value="ALL">Semua Inspektor</option>
              {inspektorOptions.map((i) => (
                <option key={i} value={i}>{i}</option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="flex-1 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
            >
              <option value="ALL">Semua Status</option>
              <option value="Sudah Eksekusi">Sudah Eksekusi</option>
              <option value="Belum Eksekusi">Belum Eksekusi</option>
            </select>
          </div>
        </div>
      </div>

      {/* Breakdown Section (Per Penyulang & Per Tim) */}
      {filteredTrees.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Feeder Breakdown */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Rekapitulasi Per Penyulang
                </h2>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.byFeeder.length} penyulang
              </span>
            </div>

            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
              {summary.byFeeder.map((item) => (
                <div key={item.feeder} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {item.feeder}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{item.sudah}</span> / {item.total} selesai ({item.completionPercent}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                      style={{ width: `${item.completionPercent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Team Breakdown */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-cyan-500" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Kinerja Tim Eksekutor &amp; Inspektor
                </h2>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {summary.completeEvidenceCount} eviden lengkap
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                    <th className="py-1.5 font-semibold">Regu / Petugas</th>
                    <th className="py-1.5 font-semibold text-right">Total</th>
                    <th className="py-1.5 font-semibold text-right">Selesai</th>
                    <th className="py-1.5 font-semibold text-right">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                  {summary.byEksekutor.map((row) => (
                    <tr key={`eks-${row.name}`}>
                      <td className="py-2 font-semibold text-slate-800 dark:text-slate-200">
                        {row.name} <span className="text-[11px] font-normal text-slate-400">· Eksekutor</span>
                      </td>
                      <td className="py-2 text-right font-semibold">{row.total}</td>
                      <td className="py-2 text-right text-emerald-600 dark:text-emerald-400 font-semibold">{row.sudah}</td>
                      <td className="py-2 text-right text-amber-600 dark:text-amber-400 font-semibold">{row.belum}</td>
                    </tr>
                  ))}
                  {summary.byInspektor.map((row) => (
                    <tr key={`ins-${row.name}`}>
                      <td className="py-2 font-medium text-slate-700 dark:text-slate-300">
                        {row.name} <span className="text-[11px] font-normal text-slate-400">· Inspektor</span>
                      </td>
                      <td className="py-2 text-right font-semibold">{row.total}</td>
                      <td className="py-2 text-right text-emerald-600 dark:text-emerald-400">{row.sudah}</td>
                      <td className="py-2 text-right text-amber-600 dark:text-amber-400">{row.belum}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Detail Execution Table / Empty State */}
      {filteredTrees.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
            <Filter className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {rowTrees.length === 0
              ? 'Belum Ada Data Pelaksanaan Inspeksi ROW'
              : 'Tidak Ada Pekerjaan ROW pada Tanggal / Filter Ini'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {rowTrees.length === 0
              ? 'Tambahkan inspeksi melalui Form Peta Pohon atau unggah file KMZ/KML bertarget Titik Lokasi Pohon.'
              : 'Pilih tombol "Semua Tanggal" atau klik salah satu tanggal terdata di atas untuk melihat daftar pelaksanaan pekerjaan.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {rowTrees.length > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Tampilkan Semua Tanggal ({rowTrees.length})
              </button>
            )}
            {canAccessRowTreeMenu && onOpenRowTreeForm && (
              <button
                type="button"
                onClick={onOpenRowTreeForm}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer transition-colors"
              >
                Input Form Peta Pohon
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Daftar Pelaksanaan Pekerjaan Harian ROW
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Menampilkan {filteredTrees.length} titik pekerjaan inspeksi &amp; perabasan pohon
              </p>
            </div>
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-semibold w-10">No</th>
                  <th className="px-3 py-2.5 font-semibold">Waktu</th>
                  <th className="px-3 py-2.5 font-semibold">Penyulang &amp; Section</th>
                  <th className="px-3 py-2.5 font-semibold">Temuan Pohon</th>
                  <th className="px-3 py-2.5 font-semibold">Tim Lapangan</th>
                  <th className="px-3 py-2.5 font-semibold">Eviden Foto</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredTrees.map((tree, idx) => {
                  const isDone = tree.keteranganEksekusi === 'Sudah Eksekusi';
                  const photos = getRowTreePhotos(tree);
                  const dateKey = getRowTreeDateKey(tree);
                  const timeLabel = getRowTreeTimeLabel(tree);

                  return (
                    <tr
                      key={tree.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400 tabular-nums align-top">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {formatShortDateKey(dateKey)}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {timeLabel} WIT
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top max-w-[220px]">
                        <div className="font-semibold text-teal-700 dark:text-teal-400 truncate">
                          {tree.penyulang}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                          {tree.section}
                        </div>
                        <div className="text-[10.5px] font-mono text-slate-400 tabular-nums mt-0.5">
                          {Number(tree.lat).toFixed(5)}, {Number(tree.lng).toFixed(5)}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top max-w-[220px]">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {tree.pohon}
                        </div>
                        {tree.catatan && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                            {tree.catatan}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {tree.eksekutor}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {tree.inspektor}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top">
                        <div className="flex items-center gap-2">
                          {photos.beforeCount > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxPhoto({
                                  urls: photos.beforeUrls,
                                  activeIndex: 0,
                                  title: `Eviden Sebelum - ${tree.pohon}`,
                                  subtitle: `${tree.penyulang} · ${tree.section}`
                                })
                              }
                              className="relative w-11 h-9 rounded-lg overflow-hidden border border-amber-400/50 cursor-pointer group shrink-0"
                              title={`Lihat ${photos.beforeCount} foto sebelum`}
                            >
                              <img
                                src={photos.beforeUrls[0]}
                                alt={`Sebelum ${tree.pohon}`}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                              />
                              <span className="absolute bottom-0 right-0 px-1 bg-slate-950/85 text-amber-300 text-[9px] font-bold tabular-nums">
                                Sbl:{photos.beforeCount}
                              </span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400 tabular-nums">Sbl: 0</span>
                          )}

                          {photos.afterCount > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxPhoto({
                                  urls: photos.afterUrls,
                                  activeIndex: 0,
                                  title: `Eviden Sesudah - ${tree.pohon}`,
                                  subtitle: `${tree.penyulang} · ${tree.section}`
                                })
                              }
                              className="relative w-11 h-9 rounded-lg overflow-hidden border border-emerald-400/50 cursor-pointer group shrink-0"
                              title={`Lihat ${photos.afterCount} foto sesudah`}
                            >
                              <img
                                src={photos.afterUrls[0]}
                                alt={`Sesudah ${tree.pohon}`}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                              />
                              <span className="absolute bottom-0 right-0 px-1 bg-slate-950/85 text-emerald-300 text-[9px] font-bold tabular-nums">
                                Ssd:{photos.afterCount}
                              </span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400 tabular-nums">Ssd: 0</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            isDone
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {isDone ? '✓ Sudah Eksekusi' : '⏳ Belum Eksekusi'}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onFocusTreeOnMap(tree)}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                            title="Lihat di Peta GIS"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <a
                            href={`https://maps.google.com/?q=${Number(tree.lat).toFixed(6)},${Number(tree.lng).toFixed(6)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-cyan-600 hover:text-white text-slate-600 dark:text-slate-300 transition-colors"
                            title="Buka di Google Maps"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>

                          {onOpenWhatsAppSingleTree && (
                            <button
                              type="button"
                              onClick={() => onOpenWhatsAppSingleTree(tree)}
                              className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-600 text-emerald-600 dark:text-emerald-400 hover:text-white transition-colors cursor-pointer"
                              title="Kirim laporan titik pohon ini ke WhatsApp"
                            >
                              <WhatsAppIcon className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canAccessRowTreeMenu && onEditTree && (
                            <button
                              type="button"
                              onClick={() => onEditTree(tree)}
                              className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500 text-amber-700 dark:text-amber-300 hover:text-slate-950 text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              Update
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

          {/* Mobile Responsive List */}
          <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
            {filteredTrees.map((tree, idx) => {
              const isDone = tree.keteranganEksekusi === 'Sudah Eksekusi';
              const photos = getRowTreePhotos(tree);
              const dateKey = getRowTreeDateKey(tree);
              const timeLabel = getRowTreeTimeLabel(tree);

              return (
                <div key={tree.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {idx + 1}. {tree.pohon}
                      </div>
                      <div className="text-[11px] text-teal-600 dark:text-teal-400 font-semibold truncate">
                        {tree.penyulang} · {tree.section}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        isDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {isDone ? '✓ Selesai' : '⏳ Pending'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>{formatShortDateKey(dateKey)} {timeLabel}</span>
                    <span>·</span>
                    <span>{tree.eksekutor} ({tree.inspektor})</span>
                    <span>·</span>
                    <span>Eviden: Sbl {photos.beforeCount} / Ssd {photos.afterCount}</span>
                  </div>

                  {(photos.beforeCount > 0 || photos.afterCount > 0) && (
                    <div className="flex items-center gap-2">
                      {photos.beforeCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxPhoto({
                              urls: photos.beforeUrls,
                              activeIndex: 0,
                              title: `Eviden Sebelum - ${tree.pohon}`,
                              subtitle: `${tree.penyulang} · ${tree.section}`
                            })
                          }
                          className="relative w-16 h-12 rounded-lg overflow-hidden border border-amber-400/50 cursor-pointer"
                        >
                          <img src={photos.beforeUrls[0]} alt="Sebelum" className="w-full h-full object-cover" />
                          <span className="absolute bottom-0 inset-x-0 bg-slate-950/80 text-amber-300 text-[9px] text-center font-semibold">
                            Sebelum ({photos.beforeCount})
                          </span>
                        </button>
                      )}
                      {photos.afterCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setLightboxPhoto({
                              urls: photos.afterUrls,
                              activeIndex: 0,
                              title: `Eviden Sesudah - ${tree.pohon}`,
                              subtitle: `${tree.penyulang} · ${tree.section}`
                            })
                          }
                          className="relative w-16 h-12 rounded-lg overflow-hidden border border-emerald-400/50 cursor-pointer"
                        >
                          <img src={photos.afterUrls[0]} alt="Sesudah" className="w-full h-full object-cover" />
                          <span className="absolute bottom-0 inset-x-0 bg-slate-950/80 text-emerald-300 text-[9px] text-center font-semibold">
                            Sesudah ({photos.afterCount})
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onFocusTreeOnMap(tree)}
                      className="flex-1 py-1.5 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Lihat di Peta</span>
                    </button>
                    {onOpenWhatsAppSingleTree && (
                      <button
                        type="button"
                        onClick={() => onOpenWhatsAppSingleTree(tree)}
                        className="py-1.5 px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <WhatsAppIcon className="w-3.5 h-3.5" />
                        <span>Kirim WA</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Multi-Photo Lightbox Modal */}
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
                    <span className="text-xs text-emerald-400 font-normal tabular-nums">
                      ({lightboxPhoto.activeIndex + 1}/{lightboxPhoto.urls.length})
                    </span>
                  )}
                </h4>
                {lightboxPhoto.subtitle && (
                  <p className="text-xs text-slate-400">{lightboxPhoto.subtitle}</p>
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
                  title="Foto sebelumnya"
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
                  title="Foto berikutnya"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            {lightboxPhoto.urls.length > 1 && (
              <div className="px-4 py-2.5 bg-slate-950 border-t border-slate-800 flex items-center gap-2 overflow-x-auto no-scrollbar">
                {lightboxPhoto.urls.map((u, i) => (
                  <button
                    key={`recap-thumb-${i}`}
                    type="button"
                    onClick={() => setLightboxPhoto((prev) => (prev ? { ...prev, activeIndex: i } : null))}
                    className={`w-12 h-10 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                      i === lightboxPhoto.activeIndex
                        ? 'border-emerald-400 scale-105'
                        : 'border-slate-700 opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img src={u} alt={`Thumb ${i + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default RowDailyRecapManager;
