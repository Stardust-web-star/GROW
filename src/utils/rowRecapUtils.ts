import { RowTreeInspection } from '../types';

export const MAX_ROW_EVIDENCE_PHOTOS = 5;

export function getTodayDateKey(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function getYesterdayDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function extractTreeDateKey(tree: RowTreeInspection): string {
  const raw = (tree.waktu || tree.createdAt || tree.updatedAt || '').trim();
  if (!raw) return getTodayDateKey();

  // Local datetime-local or YYYY-MM-DD (without UTC 'Z' or timezone offset)
  const localMatch = raw.match(/^(\d{4}-\d{2}-\d{2})(?:$|T\d{2}:\d{2}(?::\d{2})?$|\s+\d{2}:\d{2})/);
  if (localMatch && !raw.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(raw)) {
    return localMatch[1];
  }

  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
  }

  const fallbackMatch = raw.match(/(\d{4}-\d{2}-\d{2})/);
  return fallbackMatch ? fallbackMatch[1] : getTodayDateKey();
}

export function formatDateKeyIndonesian(dateKey: string, includeWeekday = true): string {
  if (dateKey === 'ALL') return 'Semua Tanggal';
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateKey;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day);
  if (Number.isNaN(d.getTime())) return dateKey;
  return d.toLocaleDateString('id-ID', {
    ...(includeWeekday ? { weekday: 'long' } : {}),
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

export function formatDateKeyShort(dateKey: string): string {
  if (dateKey === 'ALL') return 'Semua';
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateKey;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(d.getTime())) return dateKey;
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

export function formatTreeTimeOnly(waktu?: string): string {
  if (!waktu) return '-';
  const localTimeMatch = waktu.match(/T(\d{2}:\d{2})$/);
  if (localTimeMatch) return `${localTimeMatch[1]} WIT`;
  const d = new Date(waktu);
  if (Number.isNaN(d.getTime())) return waktu;
  return `${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIT`;
}

export function getTreeBeforePhotoCount(tree: RowTreeInspection): number {
  if (Array.isArray(tree.evidenSebelumList) && tree.evidenSebelumList.length > 0) {
    return tree.evidenSebelumList.filter(Boolean).slice(0, MAX_ROW_EVIDENCE_PHOTOS).length;
  }
  return tree.evidenSebelum ? 1 : 0;
}

export function getTreeAfterPhotoCount(tree: RowTreeInspection): number {
  if (Array.isArray(tree.evidenSesudahList) && tree.evidenSesudahList.length > 0) {
    return tree.evidenSesudahList.filter(Boolean).slice(0, MAX_ROW_EVIDENCE_PHOTOS).length;
  }
  return tree.evidenSesudah ? 1 : 0;
}

export interface RowDailyDateBucket {
  dateKey: string;
  total: number;
  sudah: number;
  belum: number;
}

export interface RowDailyGroupStat {
  label: string;
  total: number;
  sudah: number;
  belum: number;
}

export interface RowDailyRecapSummary {
  selectedDate: string;
  items: RowTreeInspection[];
  total: number;
  sudahCount: number;
  belumCount: number;
  completionRate: number;
  totalBeforePhotos: number;
  totalAfterPhotos: number;
  byExecutor: RowDailyGroupStat[];
  byFeeder: RowDailyGroupStat[];
  availableDates: RowDailyDateBucket[];
}

export function buildRowDailyRecapSummary(
  rowTrees: RowTreeInspection[],
  selectedDate: string,
  eksekutorFilter = 'ALL',
  feederFilter = 'ALL'
): RowDailyRecapSummary {
  const dateMap = new Map<string, RowDailyDateBucket>();
  rowTrees.forEach((tree) => {
    const key = extractTreeDateKey(tree);
    const existing = dateMap.get(key) || { dateKey: key, total: 0, sudah: 0, belum: 0 };
    existing.total += 1;
    if (tree.keteranganEksekusi === 'Sudah Eksekusi') {
      existing.sudah += 1;
    } else {
      existing.belum += 1;
    }
    dateMap.set(key, existing);
  });

  const availableDates = Array.from(dateMap.values()).sort((a, b) =>
    b.dateKey.localeCompare(a.dateKey)
  );

  const items = rowTrees
    .filter((tree) => {
      const matchesDate = selectedDate === 'ALL' || extractTreeDateKey(tree) === selectedDate;
      const matchesExecutor = eksekutorFilter === 'ALL' || tree.eksekutor === eksekutorFilter;
      const matchesFeeder = feederFilter === 'ALL' || tree.penyulang === feederFilter;
      return matchesDate && matchesExecutor && matchesFeeder;
    })
    .sort((a, b) => (b.waktu || '').localeCompare(a.waktu || ''));

  const total = items.length;
  const sudahCount = items.filter((t) => t.keteranganEksekusi === 'Sudah Eksekusi').length;
  const belumCount = total - sudahCount;
  const completionRate = total > 0 ? Math.round((sudahCount / total) * 100) : 0;

  let totalBeforePhotos = 0;
  let totalAfterPhotos = 0;
  const executorMap = new Map<string, RowDailyGroupStat>();
  const feederMap = new Map<string, RowDailyGroupStat>();

  // Ensure primary teams always show cleanly if present or when unfiltered
  if (eksekutorFilter === 'ALL') {
    executorMap.set('Tim Putih', { label: 'Tim Putih', total: 0, sudah: 0, belum: 0 });
    executorMap.set('Tim Hitam', { label: 'Tim Hitam', total: 0, sudah: 0, belum: 0 });
  }

  items.forEach((tree) => {
    totalBeforePhotos += getTreeBeforePhotoCount(tree);
    totalAfterPhotos += getTreeAfterPhotoCount(tree);

    const execName = (tree.eksekutor || 'Belum Ditentukan').trim();
    const execStat = executorMap.get(execName) || { label: execName, total: 0, sudah: 0, belum: 0 };
    execStat.total += 1;
    if (tree.keteranganEksekusi === 'Sudah Eksekusi') execStat.sudah += 1;
    else execStat.belum += 1;
    executorMap.set(execName, execStat);

    const feederName = (tree.penyulang || 'Penyulang Lainnya').trim();
    const feederStat = feederMap.get(feederName) || { label: feederName, total: 0, sudah: 0, belum: 0 };
    feederStat.total += 1;
    if (tree.keteranganEksekusi === 'Sudah Eksekusi') feederStat.sudah += 1;
    else feederStat.belum += 1;
    feederMap.set(feederName, feederStat);
  });

  const byExecutor = Array.from(executorMap.values()).filter(
    (item) => item.total > 0 || eksekutorFilter === 'ALL'
  );
  const byFeeder = Array.from(feederMap.values()).sort((a, b) => b.total - a.total);

  return {
    selectedDate,
    items,
    total,
    sudahCount,
    belumCount,
    completionRate,
    totalBeforePhotos,
    totalAfterPhotos,
    byExecutor,
    byFeeder,
    availableDates
  };
}

export function generateRowDailyWhatsAppMessage(params: {
  rowTrees: RowTreeInspection[];
  selectedDate: string;
  eksekutorFilter?: string;
  feederFilter?: string;
  customNote?: string;
}): string {
  const {
    rowTrees,
    selectedDate,
    eksekutorFilter = 'ALL',
    feederFilter = 'ALL',
    customNote = ''
  } = params;

  const recap = buildRowDailyRecapSummary(rowTrees, selectedDate, eksekutorFilter, feederFilter);
  const dateLabel = formatDateKeyIndonesian(selectedDate, true);
  const timeNow = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  if (recap.total === 0) {
    return (
      `🌳 *REKAPAN PELAKSANAAN PEKERJAAN HARIAN INSPEKSI ROW* 🌳\n` +
      `*PT PLN (PERSERO)*\n` +
      `📅 *Tanggal:* ${dateLabel}\n` +
      `────────────────────────\n` +
      `Belum ada catatan pekerjaan Inspeksi ROW pada tanggal/filter ini.\n` +
      `Silakan pilih tanggal lain yang memiliki data atau input data melalui menu Form Peta Pohon.`
    );
  }

  const filterLines: string[] = [];
  if (eksekutorFilter !== 'ALL') filterLines.push(`👷 *Filter Eksekutor:* ${eksekutorFilter}`);
  if (feederFilter !== 'ALL') filterLines.push(`⚡ *Filter Penyulang:* ${feederFilter}`);

  const executorBlock = recap.byExecutor
    .filter((e) => e.total > 0)
    .map((e) => `• ${e.label}: *${e.total} titik* (${e.sudah} Selesai, ${e.belum} Belum)`)
    .join('\n');

  const feederBlock = recap.byFeeder
    .slice(0, 8)
    .map((f) => `• ${f.label}: *${f.total} titik* (${f.sudah} Selesai / ${f.belum} Belum)`)
    .join('\n');

  const MAX_ITEMS_IN_WA = 18;
  const detailLines = recap.items.slice(0, MAX_ITEMS_IN_WA).map((tree, index) => {
    const statusIcon = tree.keteranganEksekusi === 'Sudah Eksekusi' ? '✅' : '⏳';
    const beforeCnt = getTreeBeforePhotoCount(tree);
    const afterCnt = getTreeAfterPhotoCount(tree);
    const jam = formatTreeTimeOnly(tree.waktu);
    const tanggalTag = selectedDate === 'ALL' ? `${formatDateKeyShort(extractTreeDateKey(tree))} · ` : '';
    const gmaps = `https://maps.google.com/?q=${Number(tree.lat).toFixed(6)},${Number(tree.lng).toFixed(6)}`;
    return (
      `${index + 1}. ${statusIcon} *${tree.pohon}* (${tree.keteranganEksekusi})\n` +
      `   • Penyulang: ${tree.penyulang}\n` +
      `   • Section: ${tree.section}\n` +
      `   • Tim: ${tree.eksekutor} (${tree.inspektor}) · ${tanggalTag}${jam}\n` +
      `   • Eviden: Sebelum ${beforeCnt} foto | Sesudah ${afterCnt} foto\n` +
      (tree.catatan ? `   • Catatan: ${tree.catatan}\n` : '') +
      `   • Lokasi: ${gmaps}`
    );
  });

  const remainingCount = recap.items.length - MAX_ITEMS_IN_WA;

  return (
    `🌳 *REKAPAN PELAKSANAAN PEKERJAAN HARIAN INSPEKSI ROW* 🌳\n` +
    `*PT PLN (PERSERO)*\n` +
    `📅 *Tanggal Pelaksanaan:* ${dateLabel}\n` +
    `🕒 *Waktu Rekap:* ${timeNow} WIT\n` +
    (filterLines.length > 0 ? `${filterLines.join('\n')}\n` : '') +
    `────────────────────────\n` +
    `📊 *RINGKASAN CAPAIAN HARIAN ROW:*\n` +
    `• Total Pekerjaan Terdata: *${recap.total} Titik Pohon*\n` +
    `• Sudah Eksekusi (Selesai): *${recap.sudahCount} Titik (${recap.completionRate}%)* ✅\n` +
    `• Belum Eksekusi: *${recap.belumCount} Titik* ⏳\n` +
    `• Eviden Terdokumentasi: *${recap.totalBeforePhotos} Sebelum | ${recap.totalAfterPhotos} Sesudah*\n` +
    `────────────────────────\n` +
    `👷 *CAPAIAN PER REGU EKSEKUTOR:*\n` +
    `${executorBlock || '• -'}\n` +
    `────────────────────────\n` +
    `⚡ *SEBARAN PENYULANG:*\n` +
    `${feederBlock || '• -'}\n` +
    `────────────────────────\n` +
    `📋 *RINCIAN PELAKSANAAN PEKERJAAN:*\n` +
    `${detailLines.join('\n\n')}` +
    (remainingCount > 0 ? `\n\n_...dan ${remainingCount} titik pekerjaan lainnya terdata di sistem GROW._` : '') +
    (customNote.trim() ? `\n────────────────────────\n💬 *CATATAN PETUGAS:*\n"${customNote.trim()}"` : '') +
    `\n────────────────────────\n` +
    `_Dilaporkan melalui Sistem GIS GROW - Inspeksi ROW PT PLN (Persero)_`
  );
}
