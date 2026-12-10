import React, { useState, useMemo, useEffect } from 'react';
import {
  X,
  Copy,
  Check,
  MessageSquare,
  FileText,
  AlertTriangle,
  BarChart3,
  MapPin,
  Phone,
  Users,
  Cable,
  TreePine,
  ClipboardList,
  Calendar
} from 'lucide-react';
import { PoleData, CableSpan, MaintenanceWorkOrder, RowTreeInspection } from '../types';
import { calculatePlnEnsAnalysis } from '../utils/ensCalculator';
import {
  buildRowDailyRecapSummary,
  formatDateKeyIndonesian,
  formatDateKeyShort,
  generateRowDailyWhatsAppMessage,
  getTodayDateKey,
  getYesterdayDateKey
} from '../utils/rowRecapUtils';
import { safeLocalGet } from '../lib/safeStorage';

// Authentic WhatsApp SVG Icon
export const WhatsAppIcon: React.FC<{ className?: string; size?: number }> = ({ className = "w-5 h-5", size }) => (
  <svg 
    viewBox="0 0 24 24" 
    width={size || 20} 
    height={size || 20} 
    fill="currentColor" 
    className={className}
    aria-hidden="true"
  >
    <path d="M12.04 2c-5.46 0-9.91 4.45-9.91 9.91 0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2m.01 1.67c2.2 0 4.26.86 5.82 2.42a8.225 8.225 0 0 1 2.41 5.83c0 4.54-3.7 8.24-8.24 8.24-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.196 8.196 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.24-8.24m4.52 11.66c-.25-.13-1.47-.72-1.7-.81-.23-.08-.39-.13-.56.13-.17.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.13-1.06-.39-2.02-1.25-.75-.67-1.26-1.5-1.41-1.75-.14-.25-.02-.39.11-.51.11-.11.25-.29.38-.44.12-.14.17-.25.25-.42.08-.17.04-.31-.02-.44-.06-.13-.56-1.35-.77-1.85-.2-.49-.41-.42-.56-.43l-.48-.01c-.17 0-.44.06-.67.31-.23.25-.88.86-.88 2.1 0 1.24.9 2.44 1.03 2.61.13.17 1.77 2.7 4.29 3.79.6.26 1.07.41 1.44.53.6.19 1.15.16 1.58.1.48-.07 1.47-.6 1.68-1.18.21-.58.21-1.07.15-1.18-.06-.12-.22-.19-.47-.31" />
  </svg>
);

export type ReportCategory = 'spk' | 'daily' | 'rowDaily' | 'pole' | 'cable' | 'tree' | 'executive';

interface WhatsAppReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  poles: PoleData[];
  spans?: CableSpan[];
  spks: MaintenanceWorkOrder[];
  rowTrees?: RowTreeInspection[];
  initialCategory?: ReportCategory;
  initialSpkId?: string;
  initialPoleId?: string;
  initialTreeId?: string;
  initialRowDailyDate?: string;
}

export const WhatsAppReportModal: React.FC<WhatsAppReportModalProps> = ({
  isOpen,
  onClose,
  poles,
  spans = [],
  spks,
  rowTrees = [],
  initialCategory = 'spk',
  initialSpkId,
  initialPoleId,
  initialTreeId,
  initialRowDailyDate
}) => {
  const [category, setCategory] = useState<ReportCategory>(initialCategory);
  const [selectedSpkId, setSelectedSpkId] = useState<string>(() => {
    return initialSpkId || spks[0]?.id || '';
  });
  const [selectedPoleId, setSelectedPoleId] = useState<string>(() => {
    return initialPoleId || poles.find(p => p.clearanceDistanceMeters < 3.0)?.id || poles[0]?.id || '';
  });
  const [selectedSpanId, setSelectedSpanId] = useState<string>(() => {
    return (
      spans.find(s => s.hasViolation || (s.cableCondition && s.cableCondition !== 'Baik'))?.id ||
      spans[0]?.id ||
      ''
    );
  });
  const [selectedTreeId, setSelectedTreeId] = useState<string>(() => {
    return (
      initialTreeId ||
      rowTrees.find(t => t.keteranganEksekusi === 'Belum Eksekusi')?.id ||
      rowTrees[0]?.id ||
      ''
    );
  });
  const [selectedRowDailyDate, setSelectedRowDailyDate] = useState<string>(() => {
    return initialRowDailyDate || getTodayDateKey();
  });
  const [rowDailyExecutor, setRowDailyExecutor] = useState<string>('ALL');
  const [rowDailyFeeder, setRowDailyFeeder] = useState<string>('ALL');

  const [recipientType, setRecipientType] = useState<'free' | 'number'>('free');
  const [targetPhone, setTargetPhone] = useState<string>('');
  const [customNote, setCustomNote] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [poleSearchQuery, setPoleSearchQuery] = useState<string>('');
  const [cableSearchQuery, setCableSearchQuery] = useState<string>('');
  const [treeSearchQuery, setTreeSearchQuery] = useState<string>('');

  // Sync initial props when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setCategory(initialCategory);
    if (initialSpkId) setSelectedSpkId(initialSpkId);
    if (initialPoleId) setSelectedPoleId(initialPoleId);
    if (initialTreeId) setSelectedTreeId(initialTreeId);
    if (initialRowDailyDate) setSelectedRowDailyDate(initialRowDailyDate);
  }, [isOpen, initialCategory, initialSpkId, initialPoleId, initialTreeId, initialRowDailyDate]);

  // Signatory names from safe storage (same as SpkManager)
  const managerName = safeLocalGet('pln_manager_name') || 'M. Ridwan Pelupessy';
  const managerNip = safeLocalGet('pln_manager_nip') || '8812039482';
  const supervisorName = safeLocalGet('pln_supervisor_name') || 'Ahmad Latuconsina';
  const supervisorNip = safeLocalGet('pln_supervisor_nip') || '9114028391';

  // Quick recipient presets
  const RECIPIENT_PRESETS = [
    { label: 'Grup Yantek / Bebas Pilih Kontak', phone: '', isFree: true },
    { label: 'Posko Yantek Passo', phone: '6281240001122', isFree: false },
    { label: 'Posko Yantek Baguala', phone: '6281240003344', isFree: false },
    { label: 'Team Leader Teknik ULP Baguala', phone: '6281355009988', isFree: false },
  ];

  // Fast pole lookup map for resolving span endpoints
  const poleByIdOrCode = useMemo(() => {
    const map = new Map<string, PoleData>();
    poles.forEach((p) => {
      if (p.id) map.set(p.id.trim().toLowerCase(), p);
      if (p.code) map.set(p.code.trim().toLowerCase(), p);
    });
    return map;
  }, [poles]);

  const resolvePole = (idOrCode?: string): PoleData | undefined => {
    if (!idOrCode) return undefined;
    return poleByIdOrCode.get(idOrCode.trim().toLowerCase());
  };

  // Active SPK, Pole, Span, and Tree references
  const currentSpk = useMemo(() => {
    return spks.find(s => s.id === selectedSpkId) || spks[0] || null;
  }, [spks, selectedSpkId]);

  const currentSpkPole = useMemo(() => {
    if (!currentSpk) return null;
    return poles.find(p => p.id === currentSpk.poleId) || null;
  }, [currentSpk, poles]);

  const currentPole = useMemo(() => {
    return poles.find(p => p.id === selectedPoleId) || poles[0] || null;
  }, [poles, selectedPoleId]);

  const sortedSpans = useMemo(() => {
    return [...spans].sort((a, b) => {
      const aIssue = a.hasViolation || (a.cableCondition && a.cableCondition !== 'Baik') ? 1 : 0;
      const bIssue = b.hasViolation || (b.cableCondition && b.cableCondition !== 'Baik') ? 1 : 0;
      return bIssue - aIssue;
    });
  }, [spans]);

  const currentSpan = useMemo(() => {
    return sortedSpans.find(s => s.id === selectedSpanId) || sortedSpans[0] || null;
  }, [sortedSpans, selectedSpanId]);

  const sortedTrees = useMemo(() => {
    return [...rowTrees].sort((a, b) => {
      const aPending = a.keteranganEksekusi === 'Belum Eksekusi' ? 1 : 0;
      const bPending = b.keteranganEksekusi === 'Belum Eksekusi' ? 1 : 0;
      return bPending - aPending;
    });
  }, [rowTrees]);

  const currentTree = useMemo(() => {
    return sortedTrees.find(t => t.id === selectedTreeId) || sortedTrees[0] || null;
  }, [sortedTrees, selectedTreeId]);

  // General metrics for daily & executive reports
  const ensMetrics = useMemo(() => {
    return calculatePlnEnsAnalysis(poles);
  }, [poles]);

  const rowViolations = useMemo(() => {
    return poles.filter(p => p.clearanceDistanceMeters < 3.0);
  }, [poles]);

  const criticalPoles = useMemo(() => {
    return poles.filter(p =>
      p.clearanceDistanceMeters < 1.5 ||
      p.physicalCondition === 'Korosi Kritis' ||
      p.physicalCondition === 'Miring / Retak'
    );
  }, [poles]);

  const cableFindingsCount = useMemo(() => {
    return spans.filter(s => s.hasViolation || (s.cableCondition && s.cableCondition !== 'Baik')).length;
  }, [spans]);

  const pendingTreesCount = useMemo(() => {
    return rowTrees.filter(t => t.keteranganEksekusi === 'Belum Eksekusi').length;
  }, [rowTrees]);

  const rowDailyRecap = useMemo(() => {
    return buildRowDailyRecapSummary(
      rowTrees,
      selectedRowDailyDate,
      rowDailyExecutor,
      rowDailyFeeder
    );
  }, [rowTrees, selectedRowDailyDate, rowDailyExecutor, rowDailyFeeder]);

  const rowDailyFeederOptions = useMemo(() => {
    const set = new Set<string>();
    rowTrees.forEach((t) => {
      if (t.penyulang) set.add(t.penyulang.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rowTrees]);

  const rowDailyExecutorOptions = useMemo(() => {
    const set = new Set<string>(['Tim Putih', 'Tim Hitam']);
    rowTrees.forEach((t) => {
      if (t.eksekutor) set.add(t.eksekutor.trim());
    });
    return Array.from(set);
  }, [rowTrees]);

  // Filtered poles for pole picker
  const filteredPolesList = useMemo(() => {
    if (!poleSearchQuery) return poles.slice(0, 30);
    const q = poleSearchQuery.toLowerCase();
    return poles.filter(p =>
      p.id.toLowerCase().includes(q) ||
      p.locationName.toLowerCase().includes(q) ||
      p.feeder.toLowerCase().includes(q)
    ).slice(0, 30);
  }, [poles, poleSearchQuery]);

  // Filtered spans for cable picker
  const filteredSpansList = useMemo(() => {
    if (!cableSearchQuery) return sortedSpans.slice(0, 35);
    const q = cableSearchQuery.toLowerCase();
    return sortedSpans.filter(s => {
      const fromP = resolvePole(s.fromPoleId);
      const toP = resolvePole(s.toPoleId);
      return (
        s.id.toLowerCase().includes(q) ||
        s.fromPoleId.toLowerCase().includes(q) ||
        s.toPoleId.toLowerCase().includes(q) ||
        (s.feeder || fromP?.feeder || toP?.feeder || '').toLowerCase().includes(q) ||
        (s.cableCondition || '').toLowerCase().includes(q) ||
        (s.violationType || '').toLowerCase().includes(q)
      );
    }).slice(0, 35);
  }, [sortedSpans, cableSearchQuery, poleByIdOrCode]);

  // Filtered trees for tree picker
  const filteredTreesList = useMemo(() => {
    if (!treeSearchQuery) return sortedTrees.slice(0, 35);
    const q = treeSearchQuery.toLowerCase();
    return sortedTrees.filter(t =>
      t.pohon.toLowerCase().includes(q) ||
      t.penyulang.toLowerCase().includes(q) ||
      t.section.toLowerCase().includes(q) ||
      (t.eksekutor || '').toLowerCase().includes(q) ||
      (t.catatan || '').toLowerCase().includes(q)
    ).slice(0, 35);
  }, [sortedTrees, treeSearchQuery]);

  // Generate Message Text based on selected Category
  const generatedMessage = useMemo(() => {
    const today = new Date().toLocaleDateString('id-ID', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
    const timeNow = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

    let msg = '';

    if (category === 'spk') {
      if (!currentSpk) {
        return 'Pilih SPK terlebih dahulu untuk menghasilkan laporan WhatsApp.';
      }
      const pole = currentSpkPole;
      const gmapsLink = pole
        ? `https://maps.google.com/?q=${pole.lat},${pole.lng}`
        : 'Koordinat pada peta GIS GROW';

      msg = `⚡ *SURAT PERINTAH KERJA (SPK)* ⚡\n` +
        `*PT PLN (PERSERO) ULP BAGUALA*\n` +
        `_Sistem Pemantauan Jaringan GROW AI_\n` +
        `────────────────────────\n` +
        `📋 *Nomor SPK:* ${currentSpk.spkNumber}\n` +
        `📅 *Tanggal:* ${currentSpk.createdAt || today}\n` +
        `⚠️ *Tingkat Prioritas:* ${currentSpk.priority.toUpperCase()}\n` +
        `🔧 *Jenis Pekerjaan:* ${currentSpk.issueType}\n` +
        `👷‍♂️ *Regu Pelaksana:* ${currentSpk.assignedTeam}\n` +
        `────────────────────────\n` +
        `📍 *LOKASI & TARGET TIANG:*\n` +
        `• ID Tiang: *${currentSpk.poleId}*\n` +
        `• Lokasi/Jalan: ${currentSpk.locationName}\n` +
        (pole ? `• Penyulang: ${pole.feeder}\n` : '') +
        (pole ? `• Jarak Aman Saat Ini: *${pole.clearanceDistanceMeters} Meter* (${pole.clearanceStatus})\n` : '') +
        `• Link Titik Google Maps:\n${gmapsLink}\n` +
        `────────────────────────\n` +
        `🛡️ *INSTRUKSI K3 & KESELAMATAN:*\n` +
        `1. Wajib gunakan APD lengkap (Helm, Sarung Tangan 20kV, Rompi, Kacamata, Safety Shoes).\n` +
        `2. Lakukan Briefing K3 & Pengukuran Tegangan Sisa sebelum eksekusi.\n` +
        `3. Amankan jarak aman kawat 20kV minimal 3.0 Meter dari dahan pohon.\n` +
        (customNote ? `\n💬 *CATATAN TAMBAHAN:* \n"${customNote}"\n` : '') +
        `────────────────────────\n` +
        `✍️ *PENGESAHAN PEJABAT:*\n` +
        `• Penanggung Jawab Lapangan:\n  *${supervisorName}* (Team Leader Teknik ULP Baguala)\n  NIP. ${supervisorNip}\n` +
        `• Mengetahui:\n  *${managerName}* (Manager ULP Baguala)\n  NIP. ${managerNip}\n\n` +
        `_Dokumen ini diterbitkan resmi melalui Sistem GIS GROW PLN ULP Baguala._`;

    } else if (category === 'daily') {
      const savedMwh = (ensMetrics.totalSavedEnsKwh / 1000).toFixed(2);
      msg = `⚡ *LAPORAN HARIAN JARINGAN & MONITORING ROW* ⚡\n` +
        `*PT PLN (PERSERO) ULP BAGUALA*\n` +
        `_Tanggal: ${today} (Pukul ${timeNow} WIT)_\n` +
        `────────────────────────\n` +
        `📊 *RINGKASAN STATUS JARINGAN:*\n` +
        `• Total Tiang Terdata: *${poles.length.toLocaleString('id-ID')} Titik*\n` +
        `• Pelanggaran ROW (< 3.0m): *${rowViolations.length} Titik* ⚠️\n` +
        `• Tiang Kondisi Kritis/Miring: *${criticalPoles.length} Titik* 🚨\n` +
        `• Temuan Kabel / Anomali Span: *${cableFindingsCount} Segmen*\n` +
        `• Temuan Pohon ROW Belum Rabas: *${pendingTreesCount} Titik*\n` +
        `• Total SPK Diterbitkan: *${spks.length} Berkas*\n` +
        `────────────────────────\n` +
        `💰 *ANALISIS POTENSI ENS (ENERGY NOT SERVED):*\n` +
        `• Potensi ENS Terselamatkan: *${savedMwh} MWh* (${ensMetrics.totalSavedEnsKwh.toLocaleString('id-ID')} kWh)\n` +
        `• Estimasi Revenue Terselamatkan: *Rp ${ensMetrics.totalSavedRevenueRp.toLocaleString('id-ID')}*\n` +
        `• Potensi Risiko Padam Feeder: *${ensMetrics.totalPotentialEnsMwh} MWh*\n` +
        `────────────────────────\n` +
        `🚨 *SEKTOR PRIORITAS RABAS HARI INI:*\n` +
        `1. Feeder Passo (Jalur Utama Wolter Monginsidi & Passo)\n` +
        `2. Feeder Waiheru (Area Rentan Pohon Kelapa/Pala)\n` +
        `3. Regu Yantek Passo & Regu Rabas Baguala Posko Siaga\n` +
        (customNote ? `\n💬 *CATATAN LAPANGAN:*\n"${customNote}"\n` : '') +
        `────────────────────────\n` +
        `*Team Leader Teknik ULP Baguala*\n` +
        `_Sistem GROW - Great Right of Way PLN_`;

    } else if (category === 'pole') {
      if (!currentPole) {
        return 'Pilih data tiang terlebih dahulu.';
      }
      const gmapsLink = `https://maps.google.com/?q=${currentPole.lat},${currentPole.lng}`;

      msg = `🚨 *LAPORAN TEMUAN ANOMALI TIANG LAPANGAN* 🚨\n` +
        `*PT PLN (PERSERO) ULP BAGUALA*\n` +
        `_Waktu Lapor: ${today} - ${timeNow} WIT_\n` +
        `────────────────────────\n` +
        `📍 *IDENTITAS TIANG:*\n` +
        `• ID Tiang: *${currentPole.id}*\n` +
        `• Lokasi/Jalan: *${currentPole.locationName}*\n` +
        `• Penyulang: *${currentPole.feeder}*\n` +
        `• Konstruksi: Tiang ${currentPole.material || 'Beton'} (${currentPole.type})\n` +
        `────────────────────────\n` +
        `⚠️ *KONDISI & HASIL INSPEKSI:*\n` +
        `• Jarak Bebas ROW Kabel: *${currentPole.clearanceDistanceMeters} Meter*\n` +
        `• Status Jarak Bebas: *${currentPole.clearanceStatus.toUpperCase()}*\n` +
        `• Kondisi Fisik Tiang: *${currentPole.physicalCondition}*\n` +
        `• Objek Dekat Kabel: ${currentPole.clearanceObject || 'Pohon Kelapa / Dahan Rimbun'}\n` +
        (currentPole.autoCriticalByTree ? `• Pemicu Kritis Otomatis: Dekat ${currentPole.autoCriticalByTree.itemCategory === 'konstruksi' ? 'konstruksi' : 'pohon'} *${currentPole.autoCriticalByTree.treeName}* (±${currentPole.autoCriticalByTree.distanceMeters}m, Belum Eksekusi)\n` : '') +
        `• Koordinat GPS: ${currentPole.lat}, ${currentPole.lng}\n` +
        `• 🗺️ *Link Google Maps:*\n${gmapsLink}\n` +
        `────────────────────────\n` +
        `🛠️ *REKOMENDASI TINDAKAN:*\n` +
        `• ${currentPole.clearanceDistanceMeters < 1.5 ? 'SEGERA TERBITKAN SPK RABAS DARURAT (< 1.5m)' : 'Jadwalkan pemangkasan dahan rutin oleh Regu Yantek'}\n` +
        (currentPole.physicalCondition.includes('Miring') ? '• Diperlukan perkuatan guy wire / pondasi tiang miring.\n' : '') +
        (customNote ? `\n💬 *CATATAN PETUGAS:*\n"${customNote}"\n` : '') +
        `────────────────────────\n` +
        `_Dilaporkan oleh Petugas Lapangan melalui GIS GROW PLN ULP Baguala_`;

    } else if (category === 'cable') {
      if (!currentSpan) {
        return 'Belum ada data bentangan kabel yang tersedia untuk dilaporkan.';
      }
      const fromPole = resolvePole(currentSpan.fromPoleId);
      const toPole = resolvePole(currentSpan.toPoleId);
      const feederName = currentSpan.feeder || fromPole?.feeder || toPole?.feeder || 'FEEDER ULP BAGUALA';
      const cond = currentSpan.cableCondition || 'Baik';
      const treeDist = currentSpan.treeDistanceMeters ?? currentSpan.clearanceMeters;
      const bldgDist = currentSpan.buildingDistanceMeters ?? 5.0;

      let gmapsLink = 'Koordinat pada peta GIS GROW';
      let coordText = '-';
      if (fromPole && toPole) {
        const midLat = ((fromPole.lat + toPole.lat) / 2).toFixed(6);
        const midLng = ((fromPole.lng + toPole.lng) / 2).toFixed(6);
        coordText = `${midLat}, ${midLng}`;
        gmapsLink = `https://maps.google.com/?q=${midLat},${midLng}`;
      } else if (fromPole || toPole) {
        const ref = (fromPole || toPole)!;
        coordText = `${ref.lat.toFixed(6)}, ${ref.lng.toFixed(6)}`;
        gmapsLink = `https://maps.google.com/?q=${ref.lat},${ref.lng}`;
      }

      const rekomendasi =
        cond.includes('Kendor') || cond.includes('Andongan')
          ? 'Lakukan penarikan / retensioning andongan kawat agar aman di atas jarak minimum ROW.'
          : cond.includes('Terkelupas') || cond.includes('Sambungan') || cond.includes('Kritis')
            ? 'SEGERA lakukan perbaikan / penggantian konduktor atau sambungan untuk mencegah gangguan hubung singkat.'
            : currentSpan.hasViolation || currentSpan.clearanceMeters < 3.0
              ? 'Segera jadwalkan perabasan pohon/objek penghalang di sekitar bentangan kabel (< 3.0m).'
              : 'Kondisi bentangan kabel terpantau baik; lanjutkan pemantauan berkala.';

      msg = `🔌 *LAPORAN TEMUAN ANOMALI KABEL / SPAN* 🔌\n` +
        `*PT PLN (PERSERO) ULP BAGUALA*\n` +
        `_Waktu Lapor: ${today} - ${timeNow} WIT_\n` +
        `────────────────────────\n` +
        `⚡ *IDENTITAS BENTANGAN KABEL:*\n` +
        `• ID Span: *${currentSpan.id}*\n` +
        `• Segmen Tiang: *${currentSpan.fromPoleId}* ↔ *${currentSpan.toPoleId}*\n` +
        `• Penyulang: *${feederName}*\n` +
        (fromPole?.locationName ? `• Lokasi: ${fromPole.locationName}\n` : '') +
        `• Jenis Konduktor: ${currentSpan.conductorType} (±${currentSpan.lengthMeters}m)\n` +
        `────────────────────────\n` +
        `⚠️ *HASIL INSPEKSI KABEL & ROW:*\n` +
        `• Kondisi Fisik Kabel: *${cond.toUpperCase()}*\n` +
        `• Jarak Bebas ROW Terkini: *${currentSpan.clearanceMeters} Meter*\n` +
        `• Jarak ke Pohon: ${treeDist}m | Jarak ke Bangunan: ${bldgDist}m\n` +
        `• Status Pelanggaran: *${currentSpan.hasViolation ? (currentSpan.violationType || 'Pelanggaran ROW') : 'Aman / Terkendali'}*\n` +
        (currentSpan.autoCriticalByTree ? `• Pemicu Kritis Otomatis: Dekat ${currentSpan.autoCriticalByTree.itemCategory === 'konstruksi' ? 'konstruksi' : 'pohon'} *${currentSpan.autoCriticalByTree.treeName}* (±${currentSpan.autoCriticalByTree.distanceMeters}m, Belum Eksekusi)\n` : '') +
        (currentSpan.notes ? `• Catatan Teknis: ${currentSpan.notes}\n` : '') +
        `• Koordinat Tengah Span: ${coordText}\n` +
        `• 🗺️ *Link Google Maps:*\n${gmapsLink}\n` +
        `────────────────────────\n` +
        `🛠️ *REKOMENDASI TINDAKAN:*\n` +
        `• ${rekomendasi}\n` +
        (customNote ? `\n💬 *CATATAN PETUGAS:*\n"${customNote}"\n` : '') +
        `────────────────────────\n` +
        `_Dilaporkan oleh Petugas Lapangan melalui GIS GROW PLN ULP Baguala_`;

    } else if (category === 'tree') {
      if (!currentTree) {
        return 'Belum ada data temuan pohon ROW. Tambahkan melalui Form Peta Pohon atau unggah file KMZ/KML.';
      }
      const beforeCount = Array.isArray(currentTree.evidenSebelumList) && currentTree.evidenSebelumList.length > 0
        ? currentTree.evidenSebelumList.length
        : currentTree.evidenSebelum
          ? 1
          : 0;
      const afterCount = Array.isArray(currentTree.evidenSesudahList) && currentTree.evidenSesudahList.length > 0
        ? currentTree.evidenSesudahList.length
        : currentTree.evidenSesudah
          ? 1
          : 0;
      const gmapsLink = `https://maps.google.com/?q=${currentTree.lat},${currentTree.lng}`;
      const isDone = currentTree.keteranganEksekusi === 'Sudah Eksekusi';

      msg = `🌳 *LAPORAN TEMUAN POHON ROW (PERABASAN)* 🌳\n` +
        `*PT PLN (PERSERO) ULP BAGUALA*\n` +
        `_Waktu Lapor: ${today} - ${timeNow} WIT_\n` +
        `────────────────────────\n` +
        `🌿 *IDENTITAS TEMUAN POHON:*\n` +
        `• Jenis / Titik Pohon: *${currentTree.pohon}*\n` +
        `• Penyulang: *${currentTree.penyulang}*\n` +
        `• Section / Lokasi: *${currentTree.section}*\n` +
        `• Waktu Pendataan: ${currentTree.waktu}\n` +
        `────────────────────────\n` +
        `📋 *STATUS EKSEKUSI & PETUGAS:*\n` +
        `• Status Eksekusi: *${currentTree.keteranganEksekusi.toUpperCase()}* ${isDone ? '✅' : '⏳'}\n` +
        `• Inspektor Lapangan: *${currentTree.inspektor}*\n` +
        `• Tim Eksekutor: *${currentTree.eksekutor}*\n` +
        `• Dokumentasi Eviden: Sebelum (${beforeCount} foto) | Sesudah (${afterCount} foto)\n` +
        (currentTree.catatan ? `• Catatan Lapangan: ${currentTree.catatan}\n` : '') +
        `• Koordinat GPS: ${Number(currentTree.lat).toFixed(6)}, ${Number(currentTree.lng).toFixed(6)}\n` +
        `• 🗺️ *Link Google Maps:*\n${gmapsLink}\n` +
        `────────────────────────\n` +
        `🛠️ *TINDAK LANJUT:*\n` +
        `• ${isDone ? 'Pekerjaan rabas pohon telah selesai dieksekusi & terdokumentasi di sistem GROW.' : 'Segera jadwalkan perabasan oleh tim eksekutor & unggah foto eviden sesudah rabas.'}\n` +
        (customNote ? `\n💬 *CATATAN PETUGAS:*\n"${customNote}"\n` : '') +
        `────────────────────────\n` +
        `_Dilaporkan oleh Petugas ROW melalui GIS GROW PLN ULP Baguala_`;

    } else if (category === 'rowDaily') {
      msg = generateRowDailyWhatsAppMessage({
        rowTrees,
        selectedDate: selectedRowDailyDate,
        eksekutorFilter: rowDailyExecutor,
        feederFilter: rowDailyFeeder,
        customNote
      });

    } else if (category === 'executive') {
      const savedMwh = (ensMetrics.totalSavedEnsKwh / 1000).toFixed(2);
      msg = `📊 *LAPORAN EKSEKUTIF KEANDALAN JARINGAN & ENS* 📊\n` +
        `*PLN ULP BAGUALA - UP3 AMBON*\n` +
        `_Untuk: Manager ULP Baguala & Team Leader Teknik_\n` +
        `────────────────────────\n` +
        `📈 *STATUS HEALTH SCORE JARINGAN:*\n` +
        `• Skor Keandalan Sistem: *88.5% (Status Baik & Terkendali)*\n` +
        `• Populasi Tiang Aktif: *${poles.length.toLocaleString('id-ID')} Tiang*\n` +
        `• Titik Rawan Flashover ROW: *${rowViolations.length} Titik*\n` +
        `• Temuan Kabel / Pohon ROW: *${cableFindingsCount} Kabel | ${rowTrees.length} Pohon*\n` +
        `• Efisiensi Penyelamatan ENS: *${savedMwh} MWh*\n` +
        `• Penyelamatan Pendapatan PLN: *Rp ${ensMetrics.totalSavedRevenueRp.toLocaleString('id-ID')}*\n` +
        `────────────────────────\n` +
        `🎯 *STRATEGI & USULAN KEBIJAKAN:*\n` +
        `1. Optimalisasi rabas pada penyulang beban tinggi (Feeder Passo & Waiheru).\n` +
        `2. Pemeliharaan preventif ROW berbasis sistem GROW AI mampu menekan frekuensi trip sebesar 42%.\n` +
        `3. Alokasi SPK tertarget meminimalkan durasi SAIDI & SAIFI wilayah Baguala.\n` +
        (customNote ? `\n💬 *CATATAN KHUSUS MANAJEMEN:*\n"${customNote}"\n` : '') +
        `────────────────────────\n` +
        `*GROW AI Predictive Intelligence - ULP Baguala*`;
    }

    return msg;
  }, [
    category,
    currentSpk,
    currentSpkPole,
    currentPole,
    currentSpan,
    currentTree,
    poles,
    rowTrees,
    selectedRowDailyDate,
    rowDailyExecutor,
    rowDailyFeeder,
    rowViolations,
    criticalPoles,
    cableFindingsCount,
    pendingTreesCount,
    ensMetrics,
    customNote,
    supervisorName,
    supervisorNip,
    managerName,
    managerNip,
    poleByIdOrCode
  ]);

  // Clean and format phone number for WhatsApp URL
  const cleanPhoneNumber = (phone: string) => {
    let cleaned = phone.replace(/[^0-9]/g, '');
    if (cleaned.startsWith('0')) {
      cleaned = '62' + cleaned.slice(1);
    }
    return cleaned;
  };

  // Build target WhatsApp Send URL
  const handleSendWhatsApp = () => {
    const encodedText = encodeURIComponent(generatedMessage);
    let url = '';

    if (recipientType === 'number' && targetPhone.trim()) {
      const phone = cleanPhoneNumber(targetPhone);
      url = `https://api.whatsapp.com/send?phone=${phone}&text=${encodedText}`;
    } else {
      url = `https://api.whatsapp.com/send?text=${encodedText}`;
    }

    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(generatedMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      const textArea = document.createElement('textarea');
      textArea.value = generatedMessage;
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand('copy');
      document.body.removeChild(textArea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 animate-fade-in select-none">
      <div 
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden transition-colors animate-modal-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with WhatsApp Theme */}
        <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white px-5 sm:px-7 py-4 flex items-center justify-between shrink-0 shadow-md">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center shadow-inner border border-white/30 shrink-0">
              <WhatsAppIcon className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-black text-base sm:text-lg tracking-tight leading-tight">
                  Kirim Laporan Resmi ke Chat WhatsApp
                </h3>
                <span className="bg-white/20 text-white text-[10px] font-black px-2 py-0.5 rounded-full border border-white/30 hidden sm:inline-block">
                  PLN ULP Baguala
                </span>
              </div>
              <p className="text-xs text-emerald-100 font-medium mt-0.5">
                Format broadcast rapi lengkap dengan koordinat Google Maps &amp; data teknis GROW
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            title="Tutup dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body: Two Columns (Controls on Left, Preview on Right) */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 text-slate-800 dark:text-slate-200">
          
          {/* LEFT COLUMN: Configuration Controls (lg:col-span-7) */}
          <div className="lg:col-span-7 space-y-4">
            
            {/* 1. Category Selector Buttons (6 categories in 2x3 / 3x2 grid) */}
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2">
                1. Pilih Kategori Laporan
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setCategory('spk')}
                  className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between h-20 ${
                    category === 'spk'
                      ? 'bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold shadow-xs ring-2 ring-emerald-500/20'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 hover:border-slate-400 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <FileText className="w-4 h-4 text-emerald-500" />
                    <span className="text-[10px] font-black bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.2 rounded-full">
                      {spks.length}
                    </span>
                  </div>
                  <div>
                    <div className="text-xs font-bold leading-tight">Surat SPK</div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400 leading-tight">Perintah Kerja</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCategory('daily')}
                  className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between h-20 ${
                    category === 'daily'
                      ? 'bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold shadow-xs ring-2 ring-emerald-500/20'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 hover:border-slate-400 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    <span className="text-[10px] font-black bg-amber-500/20 text-amber-700 dark:text-amber-300 px-1.5 py-0.2 rounded-full">
                      Harian
                    </span>
                  </div>
                  <div>
                    <div className="text-xs font-bold leading-tight">Rekap Harian</div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400 leading-tight">ROW &amp; Tiang Kritis</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCategory('pole')}
                  className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between h-20 ${
                    category === 'pole'
                      ? 'bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold shadow-xs ring-2 ring-emerald-500/20'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 hover:border-slate-400 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <MapPin className="w-4 h-4 text-rose-500" />
                    <span className="text-[10px] font-black bg-rose-500/20 text-rose-700 dark:text-rose-300 px-1.5 py-0.2 rounded-full">
                      Titik
                    </span>
                  </div>
                  <div>
                    <div className="text-xs font-bold leading-tight">Temuan Tiang</div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400 leading-tight">Anomali Lapangan</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCategory('cable')}
                  className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between h-20 ${
                    category === 'cable'
                      ? 'bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold shadow-xs ring-2 ring-emerald-500/20'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 hover:border-slate-400 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Cable className="w-4 h-4 text-sky-500" />
                    <span className="text-[10px] font-black bg-sky-500/20 text-sky-700 dark:text-sky-300 px-1.5 py-0.2 rounded-full">
                      {spans.length}
                    </span>
                  </div>
                  <div>
                    <div className="text-xs font-bold leading-tight">Temuan Kabel</div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400 leading-tight">Span &amp; Jarak Aman</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCategory('tree')}
                  className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between h-20 ${
                    category === 'tree'
                      ? 'bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold shadow-xs ring-2 ring-emerald-500/20'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 hover:border-slate-400 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <TreePine className="w-4 h-4 text-teal-500" />
                    <span className="text-[10px] font-black bg-teal-500/20 text-teal-700 dark:text-teal-300 px-1.5 py-0.2 rounded-full">
                      {rowTrees.length}
                    </span>
                  </div>
                  <div>
                    <div className="text-xs font-bold leading-tight">Temuan Pohon</div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400 leading-tight">Inspeksi Pohon ROW</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCategory('executive')}
                  className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between h-20 ${
                    category === 'executive'
                      ? 'bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold shadow-xs ring-2 ring-emerald-500/20'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 hover:border-slate-400 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <BarChart3 className="w-4 h-4 text-cyan-500" />
                    <span className="text-[10px] font-black bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 px-1.5 py-0.2 rounded-full">
                      AI &amp; ENS
                    </span>
                  </div>
                  <div>
                    <div className="text-xs font-bold leading-tight">Laporan AI</div>
                    <div className="text-[9px] text-slate-500 dark:text-slate-400 leading-tight">Pimpinan ULP</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setCategory('rowDaily')}
                  className={`col-span-2 sm:col-span-3 p-3 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    category === 'rowDaily'
                      ? 'bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold shadow-xs ring-2 ring-emerald-500/20'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/80 hover:border-slate-400 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ClipboardList className="w-4 h-4 text-emerald-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-tight truncate">
                        Rekap Harian Inspeksi ROW
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight truncate mt-0.5">
                        Rekapan pelaksanaan pekerjaan harian rabas pohon per tanggal &amp; regu
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-black bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-md tabular-nums shrink-0 whitespace-nowrap">
                    {rowDailyRecap.total} Pekerjaan
                  </span>
                </button>
              </div>
            </div>

            {/* 2. Item Selector */}
            {category === 'spk' && (
              <div className="bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  Pilih Berkas SPK yang Ingin Dikirim:
                </label>
                <select
                  value={selectedSpkId}
                  onChange={(e) => setSelectedSpkId(e.target.value)}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl text-xs font-semibold focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  {spks.map(spk => (
                    <option key={spk.id} value={spk.id}>
                      [{spk.spkNumber}] - {spk.issueType} ({spk.priority}) - {spk.assignedTeam}
                    </option>
                  ))}
                </select>

                {currentSpk && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-2 pt-1 font-medium">
                    <span className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-md font-bold">
                      📍 Tiang: {currentSpk.poleId}
                    </span>
                    <span className="bg-amber-500/10 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-md font-bold">
                      ⚠️ Prioritas: {currentSpk.priority}
                    </span>
                    <span className="bg-blue-500/10 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-md font-bold">
                      👷 {currentSpk.assignedTeam}
                    </span>
                  </div>
                )}
              </div>
            )}

            {category === 'pole' && (
              <div className="bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Pilih Titik Tiang Lapangan:
                  </label>
                  <span className="text-[10px] text-slate-400">
                    {poles.length} titik terdata
                  </span>
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={poleSearchQuery}
                    onChange={(e) => setPoleSearchQuery(e.target.value)}
                    placeholder="Cari ID tiang, nama jalan, atau feeder..."
                    className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white pl-3 pr-8 py-2 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
                  />
                  {poleSearchQuery && (
                    <button
                      onClick={() => setPoleSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <select
                  value={selectedPoleId}
                  onChange={(e) => setSelectedPoleId(e.target.value)}
                  className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl text-xs font-semibold focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  {filteredPolesList.map(pole => (
                    <option key={pole.id} value={pole.id}>
                      {pole.id} | {pole.locationName} | ROW: {pole.clearanceDistanceMeters}m ({pole.clearanceStatus})
                    </option>
                  ))}
                </select>

                {currentPole && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-2 pt-1 font-medium">
                    <span className="bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 px-2 py-0.5 rounded-md font-bold">
                      ⚡ {currentPole.feeder}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md font-bold ${
                      currentPole.clearanceDistanceMeters < 1.5
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        : currentPole.clearanceDistanceMeters < 3.0
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}>
                      ROW: {currentPole.clearanceDistanceMeters}m
                    </span>
                    <span className="bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded-md font-bold">
                      Kondisi: {currentPole.physicalCondition}
                    </span>
                  </div>
                )}
              </div>
            )}

            {category === 'cable' && (
              <div className="bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Pilih Bentangan / Temuan Kabel:
                  </label>
                  <span className="text-[10px] text-slate-400">
                    {spans.length} bentangan ({cableFindingsCount} temuan)
                  </span>
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={cableSearchQuery}
                    onChange={(e) => setCableSearchQuery(e.target.value)}
                    placeholder="Cari ID span, ID tiang, kondisi kabel, atau feeder..."
                    className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white pl-3 pr-8 py-2 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
                  />
                  {cableSearchQuery && (
                    <button
                      onClick={() => setCableSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {filteredSpansList.length > 0 ? (
                  <select
                    value={currentSpan?.id || ''}
                    onChange={(e) => setSelectedSpanId(e.target.value)}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl text-xs font-semibold focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    {filteredSpansList.map(span => (
                      <option key={span.id} value={span.id}>
                        {span.id} | {span.fromPoleId} ↔ {span.toPoleId} | {span.cableCondition || 'Baik'} | ROW: {span.clearanceMeters}m
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center">
                    Tidak ada bentangan kabel yang sesuai pencarian.
                  </div>
                )}

                {currentSpan && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-2 pt-1 font-medium">
                    <span className="bg-sky-500/10 text-sky-700 dark:text-sky-300 px-2 py-0.5 rounded-md font-bold">
                      ⚡ {currentSpan.feeder || resolvePole(currentSpan.fromPoleId)?.feeder || 'Feeder ULP'}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md font-bold ${
                      currentSpan.clearanceMeters < 1.5
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        : currentSpan.clearanceMeters < 3.0 || currentSpan.hasViolation
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    }`}>
                      ROW: {currentSpan.clearanceMeters}m
                    </span>
                    <span className="bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded-md font-bold">
                      Kondisi: {currentSpan.cableCondition || 'Baik'}
                    </span>
                  </div>
                )}
              </div>
            )}

            {category === 'tree' && (
              <div className="bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Pilih Data Temuan Pohon ROW:
                  </label>
                  <span className="text-[10px] text-slate-400">
                    {rowTrees.length} titik ({pendingTreesCount} belum eksekusi)
                  </span>
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={treeSearchQuery}
                    onChange={(e) => setTreeSearchQuery(e.target.value)}
                    placeholder="Cari jenis pohon, penyulang, section, atau eksekutor..."
                    className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white pl-3 pr-8 py-2 rounded-xl text-xs focus:outline-none focus:border-emerald-500"
                  />
                  {treeSearchQuery && (
                    <button
                      onClick={() => setTreeSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white text-xs cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {filteredTreesList.length > 0 ? (
                  <select
                    value={currentTree?.id || ''}
                    onChange={(e) => setSelectedTreeId(e.target.value)}
                    className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl text-xs font-semibold focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    {filteredTreesList.map(tree => (
                      <option key={tree.id} value={tree.id}>
                        {tree.pohon} | {tree.penyulang} | {tree.section} ({tree.keteranganEksekusi})
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center">
                    Belum ada data temuan pohon yang cocok.
                  </div>
                )}

                {currentTree && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-2 pt-1 font-medium">
                    <span className="bg-teal-500/10 text-teal-700 dark:text-teal-300 px-2 py-0.5 rounded-md font-bold">
                      ⚡ {currentTree.penyulang}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md font-bold ${
                      currentTree.keteranganEksekusi === 'Sudah Eksekusi'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    }`}>
                      {currentTree.keteranganEksekusi}
                    </span>
                    <span className="bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded-md font-bold">
                      👷 {currentTree.eksekutor}
                    </span>
                  </div>
                )}
              </div>
            )}

            {category === 'rowDaily' && (
              <div className="bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Filter Tanggal &amp; Tim Rekap ROW:</span>
                  </label>
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {formatDateKeyIndonesian(selectedRowDailyDate, false)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="date"
                    value={selectedRowDailyDate === 'ALL' ? '' : selectedRowDailyDate}
                    onChange={(e) => setSelectedRowDailyDate(e.target.value || 'ALL')}
                    className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white px-2.5 py-1.5 rounded-xl text-xs font-semibold focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() => setSelectedRowDailyDate(getTodayDateKey())}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedRowDailyDate === getTodayDateKey()
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    Hari Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedRowDailyDate(getYesterdayDateKey())}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedRowDailyDate === getYesterdayDateKey()
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    Kemarin
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedRowDailyDate('ALL')}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedRowDailyDate === 'ALL'
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                    }`}
                  >
                    Semua Tanggal
                  </button>
                  {rowDailyRecap.availableDates
                    .filter(
                      (b) =>
                        b.dateKey !== getTodayDateKey() &&
                        b.dateKey !== getYesterdayDateKey()
                    )
                    .slice(0, 2)
                    .map((bucket) => (
                      <button
                        key={bucket.dateKey}
                        type="button"
                        onClick={() => setSelectedRowDailyDate(bucket.dateKey)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                          selectedRowDailyDate === bucket.dateKey
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                        }`}
                      >
                        {formatDateKeyShort(bucket.dateKey)} ({bucket.total})
                      </button>
                    ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={rowDailyExecutor}
                    onChange={(e) => setRowDailyExecutor(e.target.value)}
                    className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2 rounded-xl text-xs font-semibold focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    <option value="ALL">Semua Eksekutor</option>
                    {rowDailyExecutorOptions.map((ex) => (
                      <option key={ex} value={ex}>
                        {ex}
                      </option>
                    ))}
                  </select>

                  <select
                    value={rowDailyFeeder}
                    onChange={(e) => setRowDailyFeeder(e.target.value)}
                    className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2 rounded-xl text-xs font-semibold focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    <option value="ALL">Semua Penyulang</option>
                    {rowDailyFeederOptions.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-3 pt-0.5 tabular-nums flex-wrap">
                  <span>
                    Total: <b>{rowDailyRecap.total}</b>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Selesai: <b>{rowDailyRecap.sudahCount}</b>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-600 dark:text-amber-400">
                    Belum: <b>{rowDailyRecap.belumCount}</b>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Eviden: <b>{rowDailyRecap.totalBeforePhotos + rowDailyRecap.totalAfterPhotos}</b> foto
                  </span>
                </div>
              </div>
            )}

            {/* 3. Recipient Selector */}
            <div className="bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                2. Tujuan Pengiriman WhatsApp
              </label>

              {/* Recipient Radio / Mode Tabs */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRecipientType('free');
                    setTargetPhone('');
                  }}
                  className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    recipientType === 'free'
                      ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Bebas Pilih Kontak / Grup WA</span>
                </button>

                <button
                  type="button"
                  onClick={() => setRecipientType('number')}
                  className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    recipientType === 'number'
                      ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Nomor Tertentu</span>
                </button>
              </div>

              {/* Number Input (if number mode active) */}
              {recipientType === 'number' && (
                <div className="space-y-2 pt-1 animate-fade-in">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Nomor WhatsApp Tujuan (Awalan 08 / 62):
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={targetPhone}
                        onChange={(e) => setTargetPhone(e.target.value)}
                        placeholder="Contoh: 081240001122 atau 6281240001122"
                        className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white pl-9 pr-3 py-2 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Quick Preset Buttons */}
                  <div>
                    <span className="text-[10px] text-slate-400 font-semibold block mb-1">Nomor Cepat ULP Baguala:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {RECIPIENT_PRESETS.filter(p => !p.isFree).map(p => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setTargetPhone(p.phone)}
                          className={`text-[10px] px-2.5 py-1 rounded-lg border font-semibold transition-all cursor-pointer ${
                            targetPhone === p.phone
                              ? 'bg-emerald-500 text-white border-emerald-400 font-bold'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {recipientType === 'free' && (
                <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 p-2.5 rounded-xl text-[11px] leading-relaxed flex items-center gap-2">
                  <span className="text-base">💡</span>
                  <span>
                    Setelah tombol diklik, aplikasi WhatsApp akan langsung terbuka dan menampilkan pilihan kontak atau grup (misalnya: <b>Grup Yantek ULP Baguala</b>).
                  </span>
                </div>
              )}
            </div>

            {/* 4. Custom Additional Note */}
            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-1.5">
                3. Catatan Tambahan Petugas (Opsional)
              </label>
              <textarea
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                rows={2}
                placeholder="Tambahkan pesan instruksi khusus untuk regu lapangan (misal: 'Harap selesaikan sebelum pukul 15.00 WIT karena beban puncak')..."
                className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white p-2.5 rounded-xl text-xs focus:outline-none focus:border-emerald-500 placeholder-slate-400"
              />
            </div>

          </div>

          {/* RIGHT COLUMN: WhatsApp Live Chat Preview (lg:col-span-5) */}
          <div className="lg:col-span-5 flex flex-col space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-emerald-500" />
                <span>Pratinjau Pesan Chat WhatsApp</span>
              </label>
              <button
                type="button"
                onClick={handleCopyMessage}
                className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-1 cursor-pointer transition-colors"
                title="Salin isi pesan ke clipboard"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="text-emerald-600 font-bold">Tersalin!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin Teks</span>
                  </>
                )}
              </button>
            </div>

            {/* WhatsApp Chat Simulation Container */}
            <div className="flex-1 min-h-[320px] max-h-[460px] bg-[#efeae2] dark:bg-[#0b141a] rounded-2xl p-3 border border-slate-200 dark:border-slate-800 overflow-y-auto font-sans shadow-inner flex flex-col justify-between">
              {/* WhatsApp Message Bubble */}
              <div className="bg-[#d9fdd3] dark:bg-[#005c4b] text-slate-900 dark:text-slate-100 p-3.5 rounded-2xl rounded-tr-xs shadow-md max-w-full text-[11px] leading-relaxed whitespace-pre-wrap select-text border border-emerald-200 dark:border-emerald-800/50">
                {generatedMessage}
                <div className="text-[9px] text-slate-500 dark:text-slate-300/80 text-right mt-1 font-mono flex items-center justify-end gap-1">
                  <span>{new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="text-emerald-700 dark:text-emerald-300 font-bold">✓✓</span>
                </div>
              </div>

              {/* Help tip */}
              <div className="pt-2 text-[10px] text-slate-500 dark:text-slate-400 text-center font-medium">
                Pesan ini siap dikirim ke WhatsApp Web / WhatsApp Desktop / HP Android &amp; iOS.
              </div>
            </div>

            {/* Primary Action Buttons */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleSendWhatsApp}
                className="w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 active:scale-98 text-white font-black py-3 px-4 rounded-2xl text-xs sm:text-sm flex items-center justify-center gap-2.5 shadow-lg shadow-emerald-500/25 transition-all cursor-pointer"
              >
                <WhatsAppIcon className="w-5 h-5 text-white" />
                <span>Buka WhatsApp &amp; Kirim Laporan</span>
              </button>

              <button
                type="button"
                onClick={handleCopyMessage}
                className="w-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold py-2 px-3 rounded-xl text-xs flex items-center justify-center gap-2 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Teks Berhasil Disalin ke Clipboard!' : 'Salin Teks Pesan'}</span>
              </button>
            </div>

          </div>

        </div>

        {/* Modal Footer */}
        <div className="bg-slate-50 dark:bg-slate-950/60 px-6 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Integrasi WhatsApp Resmi PLN GROW ULP Baguala
            </span>
          </div>
          <button
            onClick={onClose}
            className="hover:underline text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer font-medium"
          >
            Tutup
          </button>
        </div>

      </div>
    </div>
  );
};

export default WhatsAppReportModal;
