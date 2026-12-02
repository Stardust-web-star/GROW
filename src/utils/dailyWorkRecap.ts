import { CableSpan, MaintenanceWorkOrder, PoleData, RowTreeInspection } from '../types';

export interface ExecutedWorkItem {
  id: string;
  source: 'pohon' | 'spk' | 'tiang';
  dateKey: string; // YYYY-MM-DD (local date)
  timeLabel: string; // HH:mm or '-'
  sortTimestamp: number;
  title: string;
  penyulang: string;
  lokasi: string;
  eksekutor: string;
  inspektor: string;
  catatan?: string;
  lat?: number;
  lng?: number;
  beforePhotos: string[];
  afterPhotos: string[];
  rawTree?: RowTreeInspection;
}

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractLocalDateKey(val?: string): string {
  if (!val) return getTodayDateKey();
  const trimmed = val.trim();
  const directMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (directMatch) {
    // If full ISO with Z / timezone offset, convert to local calendar date
    if (trimmed.includes('Z') || /[+-]\d{2}:\d{2}$/.test(trimmed)) {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
    }
    return directMatch[1];
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return getTodayDateKey();
}

export function extractTimeLabel(val?: string): string {
  if (!val) return '-';
  const timeMatch = val.match(/[T\s](\d{2}:\d{2})/);
  if (timeMatch && !val.endsWith('Z')) {
    return `${timeMatch[1]} WIT`;
  }
  const parsed = new Date(val);
  if (!Number.isNaN(parsed.getTime()) && val.includes(':')) {
    return `${parsed.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIT`;
  }
  return '-';
}

export function formatDateHeadingId(dateKey: string): string {
  if (!dateKey || dateKey === 'ALL') return 'Semua Tanggal Pelaksanaan';
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric'
  });
}

export function formatShortDateId(dateKey: string): string {
  if (!dateKey || dateKey === 'ALL') return 'Semua';
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateKey;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function getTreeBeforePhotos(tree: RowTreeInspection): string[] {
  if (Array.isArray(tree.evidenSebelumList) && tree.evidenSebelumList.length > 0) {
    return tree.evidenSebelumList.filter(Boolean);
  }
  return tree.evidenSebelum ? [tree.evidenSebelum] : [];
}

function getTreeAfterPhotos(tree: RowTreeInspection): string[] {
  if (Array.isArray(tree.evidenSesudahList) && tree.evidenSesudahList.length > 0) {
    return tree.evidenSesudahList.filter(Boolean);
  }
  return tree.evidenSesudah ? [tree.evidenSesudah] : [];
}

export function collectExecutedWorkItems(
  rowTrees: RowTreeInspection[] = [],
  spks: MaintenanceWorkOrder[] = [],
  poles: PoleData[] = []
): ExecutedWorkItem[] {
  const items: ExecutedWorkItem[] = [];

  const poleMap = new Map<string, PoleData>();
  poles.forEach((p) => {
    if (p.id) poleMap.set(p.id.trim().toLowerCase(), p);
    if (p.code) poleMap.set(p.code.trim().toLowerCase(), p);
  });

  // 1. Executed ROW tree trimming jobs (Sudah Eksekusi)
  rowTrees.forEach((tree) => {
    if (tree.keteranganEksekusi !== 'Sudah Eksekusi') return;
    const rawTime = tree.waktu || tree.updatedAt || tree.createdAt;
    const dateKey = extractLocalDateKey(rawTime);
    const parsedTime = rawTime ? new Date(rawTime).getTime() : 0;
    items.push({
      id: `tree-${tree.id}`,
      source: 'pohon',
      dateKey,
      timeLabel: extractTimeLabel(rawTime),
      sortTimestamp: Number.isNaN(parsedTime) ? 0 : parsedTime,
      title: tree.pohon || 'Rabas Pohon ROW',
      penyulang: tree.penyulang || 'Penyulang ULP Baguala',
      lokasi: tree.section || '-',
      eksekutor: tree.eksekutor || 'Tim Lapangan',
      inspektor: tree.inspektor || '-',
      catatan: tree.catatan,
      lat: Number.isFinite(tree.lat) ? tree.lat : undefined,
      lng: Number.isFinite(tree.lng) ? tree.lng : undefined,
      beforePhotos: getTreeBeforePhotos(tree),
      afterPhotos: getTreeAfterPhotos(tree),
      rawTree: tree
    });
  });

  // 2. Completed SPKs (status === 'Selesai')
  spks.forEach((spk) => {
    if (spk.status !== 'Selesai') return;
    const rawTime = spk.scheduledDate || spk.createdAt;
    const dateKey = extractLocalDateKey(rawTime);
    const pole = poleMap.get((spk.poleId || '').trim().toLowerCase());
    const parsedTime = rawTime ? new Date(rawTime).getTime() : 0;
    items.push({
      id: `spk-${spk.id}`,
      source: 'spk',
      dateKey,
      timeLabel: extractTimeLabel(rawTime),
      sortTimestamp: Number.isNaN(parsedTime) ? 0 : parsedTime,
      title: `${spk.issueType} (${spk.spkNumber})`,
      penyulang: pole?.feeder || 'ULP Baguala',
      lokasi: `${spk.poleId} — ${spk.locationName}`,
      eksekutor: spk.assignedTeam || 'Tim Yantek',
      inspektor: 'Supervisor Teknik',
      catatan: spk.aiRecommendation,
      lat: pole?.lat,
      lng: pole?.lng,
      beforePhotos: [],
      afterPhotos: pole?.photoUrl ? [pole.photoUrl] : []
    });
  });

  // 3. Completed Field Pole Inspection Records with concrete actions
  poles.forEach((pole) => {
    if (!Array.isArray(pole.inspectionHistory) || pole.inspectionHistory.length === 0) return;
    pole.inspectionHistory.forEach((rec) => {
      if (!rec.actionTaken || !rec.actionTaken.trim()) return;
      const dateKey = extractLocalDateKey(rec.date);
      const parsedTime = rec.date ? new Date(rec.date).getTime() : 0;
      items.push({
        id: `insp-${pole.id}-${rec.id}`,
        source: 'tiang',
        dateKey,
        timeLabel: extractTimeLabel(rec.date),
        sortTimestamp: Number.isNaN(parsedTime) ? 0 : parsedTime,
        title: `${rec.actionTaken} (${pole.id})`,
        penyulang: pole.feeder || 'ULP Baguala',
        lokasi: pole.locationName || pole.code || pole.id,
        eksekutor: rec.inspector || 'Petugas Lapangan',
        inspektor: rec.inspector || 'Petugas Lapangan',
        catatan: rec.notes || `Jarak ROW pasca tindakan: ${rec.cableClearanceMeters}m`,
        lat: pole.lat,
        lng: pole.lng,
        beforePhotos: [],
        afterPhotos: rec.photoUrl ? [rec.photoUrl] : []
      });
    });
  });

  items.sort((a, b) => {
    if (b.dateKey !== a.dateKey) return b.dateKey.localeCompare(a.dateKey);
    return b.sortTimestamp - a.sortTimestamp;
  });

  return items;
}

export interface BuildDailyWorkRecapWaParams {
  items: ExecutedWorkItem[];
  dateMode: 'date' | 'all';
  selectedDate: string;
  feederFilter?: string;
  eksekutorFilter?: string;
  customNote?: string;
  spans?: CableSpan[];
}

export function buildDailyWorkRecapWhatsAppMessage({
  items,
  dateMode,
  selectedDate,
  feederFilter = 'ALL',
  eksekutorFilter = 'ALL',
  customNote = ''
}: BuildDailyWorkRecapWaParams): string {
  const dateLabel =
    dateMode === 'all' ? 'Seluruh Tanggal Terdata' : formatDateHeadingId(selectedDate);
  const timeNow = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  const treeJobs = items.filter((i) => i.source === 'pohon').length;
  const spkJobs = items.filter((i) => i.source === 'spk').length;
  const poleJobs = items.filter((i) => i.source === 'tiang').length;

  const uniqueFeeders = Array.from(new Set(items.map((i) => i.penyulang).filter(Boolean)));
  const teamCounts = new Map<string, number>();
  items.forEach((i) => {
    const team = i.eksekutor || 'Tim Lapangan';
    teamCounts.set(team, (teamCounts.get(team) || 0) + 1);
  });

  const withEvidenceCount = items.filter(
    (i) => i.beforePhotos.length > 0 || i.afterPhotos.length > 0
  ).length;

  let msg =
    `✅ *REKAPAN PEKERJAAN HARIAN (TELAH DILAKSANAKAN)* ✅\n` +
    `*PT PLN (PERSERO) ULP BAGUALA*\n` +
    `_Periode: ${dateLabel} (Update ${timeNow} WIT)_\n` +
    `────────────────────────\n`;

  if (feederFilter !== 'ALL' || eksekutorFilter !== 'ALL') {
    const activeFilters: string[] = [];
    if (feederFilter !== 'ALL') activeFilters.push(`Penyulang: ${feederFilter}`);
    if (eksekutorFilter !== 'ALL') activeFilters.push(`Eksekutor: ${eksekutorFilter}`);
    msg += `🔎 *Filter Aktif:* ${activeFilters.join(' | ')}\n`;
  }

  if (items.length === 0) {
    msg +=
      `📊 *RINGKASAN REALISASI:*\n` +
      `• Total Pekerjaan Dilaksanakan: *0 Pekerjaan*\n` +
      `_Belum ada pekerjaan berstatus Sudah Eksekusi / Selesai pada periode ini._\n` +
      (customNote ? `\n💬 *CATATAN PETUGAS:*\n"${customNote}"\n` : '') +
      `────────────────────────\n` +
      `_Dilaporkan melalui Sistem GIS GROW PT PLN (Persero) ULP Baguala._`;
    return msg;
  }

  msg +=
    `📊 *RINGKASAN REALISASI PEKERJAAN:*\n` +
    `• Total Pekerjaan Selesai: *${items.length} Pekerjaan*\n` +
    (treeJobs > 0 ? `• Rabas Pohon ROW Selesai: *${treeJobs} Titik*\n` : '') +
    (spkJobs > 0 ? `• SPK Pemeliharaan Selesai: *${spkJobs} Berkas*\n` : '') +
    (poleJobs > 0 ? `• Inspeksi / Tindakan Tiang: *${poleJobs} Titik*\n` : '') +
    `• Pekerjaan Ber-Eviden Foto: *${withEvidenceCount}/${items.length} Pekerjaan*\n` +
    `• Penyulang Ditangani (${uniqueFeeders.length}): ${uniqueFeeders.slice(0, 6).join(', ')}${uniqueFeeders.length > 6 ? `, +${uniqueFeeders.length - 6} lainnya` : ''}\n`;

  if (teamCounts.size > 0) {
    msg += `👷 *REALISASI PER TIM EKSEKUTOR:*\n`;
    Array.from(teamCounts.entries()).forEach(([team, count]) => {
      msg += `  - ${team}: *${count} pekerjaan*\n`;
    });
  }

  msg += `────────────────────────\n`;
  msg += `📋 *RINCIAN PEKERJAAN YANG TELAH DILAKSANAKAN:*\n`;

  const maxDetailItems = 25;
  const displayItems = items.slice(0, maxDetailItems);
  displayItems.forEach((item, idx) => {
    const sourceTag =
      item.source === 'pohon'
        ? '🌳 Rabas Pohon'
        : item.source === 'spk'
          ? '📋 SPK Selesai'
          : '🔌 Inspeksi Tiang';
    const dateTimeStr =
      dateMode === 'all'
        ? `${formatShortDateId(item.dateKey)}${item.timeLabel !== '-' ? ` (${item.timeLabel})` : ''}`
        : item.timeLabel !== '-'
          ? item.timeLabel
          : formatShortDateId(item.dateKey);

    msg += `\n${idx + 1}. *${item.title}* [${sourceTag}]\n`;
    msg += `   • Penyulang: *${item.penyulang}*\n`;
    msg += `   • Section/Lokasi: ${item.lokasi}\n`;
    msg += `   • Waktu: ${dateTimeStr}\n`;
    msg += `   • Eksekutor: ${item.eksekutor} | Inspektor: ${item.inspektor}\n`;
    if (item.source === 'pohon' || item.beforePhotos.length > 0 || item.afterPhotos.length > 0) {
      msg += `   • Eviden: Sebelum (${item.beforePhotos.length} foto) | Sesudah (${item.afterPhotos.length} foto)\n`;
    }
    if (item.catatan) {
      msg += `   • Catatan: ${item.catatan}\n`;
    }
    if (item.lat !== undefined && item.lng !== undefined) {
      msg += `   • Maps: https://maps.google.com/?q=${Number(item.lat).toFixed(6)},${Number(item.lng).toFixed(6)}\n`;
    }
  });

  if (items.length > maxDetailItems) {
    msg += `\n_...dan ${items.length - maxDetailItems} pekerjaan lainnya tercatat lengkap di Dashboard GROW._\n`;
  }

  if (customNote) {
    msg += `\n💬 *CATATAN TAMBAHAN PETUGAS:*\n"${customNote}"\n`;
  }

  msg +=
    `────────────────────────\n` +
    `*PT PLN (Persero) ULP Baguala*\n` +
    `_Laporan resmi dari Sistem GIS GROW (Great Right of Way)_`;

  return msg;
}
