import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import PptxGenJS from 'pptxgenjs';
import PDFDocument from 'pdfkit';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const PLN_LOGO_PATH = path.join(ROOT_DIR, 'src/assets/images/PLN_Emblem.png');
const GROW_EMBLEM_PATH = path.join(ROOT_DIR, 'src/assets/images/GROW_Emblem_Pure_Transparent.png');

const OUT_PPTX_PATH = path.join(ROOT_DIR, 'public/GROW_Konsep_Inovasi_IG_2027.pptx');
const OUT_PDF_PATH = path.join(ROOT_DIR, 'public/GROW_Konsep_Inovasi_IG_2027.pdf');

// =============================================================================
// SHARED STRUCTURED CONTENT (6 SLIDES MAX - STRICT IG 2027 INCREMENTAL TEMPLATE)
// =============================================================================
const DECK = {
  meta: {
    event: 'INNOVATION GATEWAY 2027',
    category: 'Kategori: INCREMENTAL  |  Konsep Inovasi',
    titleMain: 'GROW (Great Right of Way)',
    titleSub: 'Platform WebGIS Real-Time, Inspeksi Peta Pohon, dan AI Predictive Maintenance Jaringan Distribusi 20 kV',
    shortDesc:
      'Digitalisasi pemetaan aset jaringan dan pengendalian gangguan vegetasi (ROW) secara real-time berbasis WebGIS, kalkulasi ENS berbasis AI, dan penerbitan SPK otomatis untuk menekan gangguan penyulang dan menjaga keandalan pasokan listrik.',
    bidang: 'Distribusi / Keandalan & Pemeliharaan Jaringan (Teknik)',
    submissionType: 'New Submission',
    date: '30 November 2026',
    unit: 'PT PLN (Persero) UID Maluku dan Maluku Utara — UP3 Ambon / ULP Baguala',
  },

  slide2: {
    heading: '1. Problem/Opportunity Statement',
    flowSteps: [
      {
        badge: '1. KONDISI EXISTING (BASELINE)',
        color: '#0F4C81',
        bg: '#EEF6FB',
        border: '#B9D7EC',
        items: [
          'Pengelolaan 2.980 titik tiang dan 2.851 segmen bentangan kabel di 13 penyulang 20 kV ULP Baguala sebelumnya bertumpu pada file statis KML/KMZ (Google Earth Pro offline).',
          'Inspeksi jarak bebas vegetasi (ROW < 3,0 m sesuai Permen ESDM No. 13/2021) dilakukan manual berbasis chat/kertas tanpa geotagging pohon dan riwayat eviden terpusat.',
          'Belum tersedia pemeringkatan prioritas pemeliharaan berbasis estimasi Energy Not Served (ENS) per penyulang.',
        ],
      },
      {
        badge: '2. DATA MASALAH & DAMPAK KUANTITATIF',
        color: '#B45309',
        bg: '#FFFBEB',
        border: '#FCD34D',
        items: [
          'Lead Time Panjang: Inventarisasi temuan ROW hingga terbit Surat Perintah Kerja (SPK) memakan waktu 3–5 hari kerja, sedangkan target SLA penanganan kritis adalah < 24 jam.',
          'Potensi ENS Tinggi: 1 kali gangguan vegetasi pada penyulang 20 kV (beban 95–130 A, rata-rata padam 2 jam) berisiko menimbulkan ENS ±6.478 kWh/kejadian (≈ Rp 9,36 juta pada TTL Rp 1.444,70/kWh).',
          'Blind-Spot Eksekusi: Dokumentasi foto sebelum-sesudah tersebar sehingga rawan pengulangan titik gangguan (repeat outage) dan menggerus kinerja SAIDI/SAIFI.',
        ],
      },
      {
        badge: '3. RISIKO & URGENSI PERBAIKAN SEKARANG',
        color: '#BE123C',
        bg: '#FFF1F2',
        border: '#FECDD3',
        items: [
          'Karakteristik wilayah Baguala–Passo–Lateri–Hutumuri–Allang bervegetasi tropis cepat tumbuh (kelapa, pala, bambu, mahoni) sehingga keterlambatan rabas berisiko memicu forced outage meluas.',
          'Risiko K3L akibat dahan menyentuh konduktor 20 kV di area permukiman serta hilangnya potensi penjualan kWh menuntut sistem kendali ROW yang proaktif dan terintegrasi.',
        ],
      },
    ],
    footerCallout:
      'Masalah/Peluang → Data KML offline & inspeksi manual lambat (3–5 hari) → Dampak: Potensi ENS ±6.478 kWh/gangguan & repeat outage → Risiko: Kenaikan SAIDI/SAIFI, lost sales revenue, dan potensi bahaya K3L.',
  },

  slide3: {
    heading: '2. Proposed Solution',
    mechanismCards: [
      {
        num: '01',
        title: 'Peta GIS Real-Time & Sync KMZ',
        desc: 'Visualisasi interaktif 2.980 tiang & 2.851 segmen kabel (13 feeder), filter per penyulang, impor/ekspor KML/KMZ, serta mode inspeksi lapangan GPS.',
        accent: '#0284C7',
      },
      {
        num: '02',
        title: 'Form Peta Pohon (5+5 Eviden)',
        desc: 'Pencatatan koordinat pohon & section, status eksekusi, serta kompresi otomatis hingga 5 foto Sebelum dan 5 foto Sesudah per titik pekerjaan.',
        accent: '#0D9488',
      },
      {
        num: '03',
        title: 'AI Predictive & Kalkulator ENS',
        desc: 'Skoring kesehatan grid otomatis dan perhitungan potensi ENS mengacu SPLN No. 68-1B : 1986 & Kepdir No. 0687.K/DIR/2019 untuk menentukan prioritas.',
        accent: '#7C3AED',
      },
      {
        num: '04',
        title: 'SPK A4 Otomatis & Dispatch WA',
        desc: 'Penerbitan SPK resmi siap cetak dalam < 5 menit dari temuan AI/GIS, integrasi dispatch WhatsApp regu Yantek, dan sinkronisasi Cloud Firestore.',
        accent: '#D97706',
      },
    ],
    compareRows: [
      {
        aspek: 'Pemetaan Aset & Jarak ROW',
        sebelum: 'File KML offline statis di PC kantor; jarak aman ROW dicek manual per kunjungan.',
        sesudah: 'WebGIS & PWA lintas perangkat (Desktop/HP) dengan kode warna status kondisi & jarak aman (<3m JTM / <1m JTR).',
      },
      {
        aspek: 'Inspeksi Pohon & Eviden',
        sebelum: 'Laporan foto acak via grup chat tanpa koordinat pasti dan sulit diaudit per section.',
        sesudah: 'Form Peta Pohon tergeotag lengkap dengan 5 foto Sebelum & 5 foto Sesudah yang tampil langsung di popup peta.',
      },
      {
        aspek: 'Penentuan Prioritas & SPK',
        sebelum: 'Penjadwalan berbasis rutinitas/keluhan tanpa kalkulasi dampak kWh padam (3–5 hari).',
        sesudah: 'Prioritas berbasis risiko ENS per penyulang + auto-generate SPK standar A4 & kirim ke regu via WhatsApp.',
      },
    ],
    ecosystemFlow: [
      '1. Data Aset KMZ/GIS\n(2.980 Tiang / 13 Feeder)',
      '2. Inspeksi Peta Pohon\n(GPS + 5+5 Foto Eviden)',
      '3. Engine AI & ENS\n(SPLN 68-1B + Skor Risiko)',
      '4. SPK A4 & Dispatch WA\n(Cloud Sync Real-Time)',
    ],
  },

  slide4: {
    heading: '3. Potensi Dampak',
    subtitle: 'Business & Operational Value — Proyeksi Perbandingan Sebelum vs Sesudah Implementasi GROW (ULP Baguala)',
    tableHeaders: ['Indikator Kinerja', 'Baseline (Sebelum)', 'Target (Sesudah GROW)', 'Estimasi Dampak Terukur'],
    tableRows: [
      [
        'Waktu Deteksi Temuan ke Terbit SPK',
        '3 – 5 hari kerja (rekap manual KML & chat lapangan)',
        '< 15 menit (auto-generate SPK dari peta GIS / AI)',
        'Percepatan proses administrasi ±95%; respons penanganan ROW kritis < 24 jam',
      ],
      [
        'Gangguan Penyulang Akibat Vegetasi (ROW)',
        'Baseline gangguan pohon pada 13 penyulang 20 kV',
        'Penurunan gangguan akibat pohon 30% – 40% / tahun',
        'Penyelamatan ENS ±150.000 – 200.000 kWh/tahun (asumsi 25–30 kejadian terhindarkan)',
      ],
      [
        'Dampak Finansial (Penyelamatan Revenue)',
        'Potensi lost sales ±Rp 9,36 Juta / kejadian padam (2 jam)',
        'Zero blind-spot segmen ROW kritis (< 3,0 m)',
        'Potensi pengamanan pendapatan ±Rp 216 – Rp 289 Juta/tahun per ULP (biaya dev internal Rp 0)',
      ],
      [
        'Validitas Audit Eviden & Data Aset',
        'Foto terpisah tanpa koordinat, rawan titik terlewat',
        '100% titik pohon tergeotag + maks. 5 foto sebelum & 5 sesudah',
        'Audit trail pemeliharaan real-time & verifikasi tuntas kualitas pekerjaan regu',
      ],
      [
        'K3L & Keandalan ke Pelanggan',
        'Pemadaman reaktif setelah terjadi sentuhan pohon',
        'Rabas preventif terjadwal berbasis risiko beban',
        'Menekan risiko busur listrik/bahaya K3L publik serta menjaga kinerja SAIDI & SAIFI',
      ],
    ],
    assumptions:
      'Asumsi Transparan (Mengacu SPLN 68-1B : 1986 & Permen ESDM No. 18/2019): Tegangan JTM 20 kV, cos φ = 0,85, arus beban rata-rata penyulang 110 A (P = 1,732 × 20 × 110 × 0,85 ≈ 3.239 kW), durasi padam rata-rata 2 jam (ENS ≈ 6.478 kWh/kejadian), dan TTL Rp 1.444,70/kWh.',
  },

  slide5: {
    heading: '4. Potensi Replikasi dan/atau Komersialisasi',
    replikasiTitle: 'POTENSI REPLIKASI (WAJIB)',
    replikasiPoints: [
      {
        label: 'Dapat Diterapkan di Unit Lain',
        text: 'Arsitektur WebGIS & PWA GROW bersifat unit-agnostic (tidak terikat kondisi lokal tertentu), sehingga siap langsung dipakai di seluruh ULP & UP3 Distribusi PT PLN (Persero).',
      },
      {
        label: 'Syarat Penerapan Ringan',
        text: 'Cukup mengunggah data ekspor koordinat aset jaringan (.kmz/.kml) unit setempat melalui fitur Import KMZ, mengatur akun regu, dan membuka aplikasi via browser atau smartphone.',
      },
      {
        label: 'Tanpa Modifikasi Besar & Investasi Rendah',
        text: 'Tidak membutuhkan pengadaan perangkat keras khusus atau lisensi GIS berbayar per-user; berbasis cloud multi-user dengan autentikasi peran (Administrator, TL Teknik, Petugas ROW).',
      },
      {
        label: 'Estimasi Dampak Replikasi Nasional',
        text: 'Jika direplikasi pada 30 ULP/UP3 dengan karakteristik vegetasi serupa (Maluku–Papua, Sulawesi, Kalimantan, Sumatera), potensi penyelamatan ENS nasional ±4,5 – 6,0 GWh/tahun atau pengamanan pendapatan ±Rp 6,5 – Rp 8,6 Miliar/tahun.',
      },
    ],
    komersialTitle: 'POTENSI KOMERSIALISASI (JIKA RELEVAN)',
    komersialPoints: [
      {
        label: 'Pengembangan Produk / Layanan',
        text: 'Dapat dikemas menjadi modul GROW SaaS (Vegetation & Pole Asset Management) melalui sinergi subholding/anak perusahaan PLN (seperti PLN Icon Plus atau PLN Nusa Daya).',
      },
      {
        label: 'Target Pasar Internal & Eksternal',
        text: 'Operator jaringan distribusi tenaga listrik, pengelola kawasan industri/IPP, maupun perusahaan utilitas kabel tiang tumpu (telekomunikasi/FO) yang memerlukan pemantauan koridor jaringan.',
      },
      {
        label: 'Skema Implementasi Sederhana',
        text: 'Model lisensi SaaS berbasis unit/wilayah kerja atau paket bundling jasa inspeksi jaringan & pemangkasan ROW berbasis kinerja (performance-based maintenance).',
      },
    ],
  },

  slide6: {
    heading: '5. Tim Inovasi',
    subtitle: 'Struktur Tim Pengembang & Implementator Konsep Inovasi GROW — PT PLN (Persero) ULP Baguala',
    headers: ['Nama / Identitas', 'Jabatan', 'Peran dalam Inovasi', 'Kompetensi Relevan'],
    rows: [
      [
        'Fiki Ilham\n(ID: 9925045ZY)',
        'Administrator Sistem &\nInovator ULP Baguala',
        'Ketua Tim & Lead Technical Architect (Desain WebGIS, Engine AI/ENS & Integrasi Cloud)',
        'Pengembangan aplikasi WebGIS/PWA, manajemen basis data spasial KMZ/KML & Cloud Firestore, proses bisnis pemeliharaan distribusi.',
      ],
      [
        'M. Ridwan Pelupessy',
        'Manager PLN\nULP Baguala',
        'Sponsor & Pengarah Kebijakan Operasional (Validasi SOP SPK & Target Keandalan Unit)',
        'Manajemen operasi & pemeliharaan jaringan distribusi 20 kV, pengendalian SAIDI/SAIFI, serta tata kelola kinerja unit layanan.',
      ],
      [
        'Ir. Ahmad Zulkarnaen\n(ID: 8816024BT)',
        'Team Leader Teknik\nPLN ULP Baguala',
        'Co-Lead Teknis & Verifikator Engineering (Standar ROW Permen ESDM & Formula ENS)',
        'Teknik konstruksi & pemeliharaan JTM/JTR 20 kV, inspeksi proteksi, analisis beban penyulang, serta supervisi regu Yantek/Harkat.',
      ],
      [
        'Tim Petugas ROW &\nRegu Yantek Baguala',
        'Inspektor ROW &\nEksekutor Lapangan',
        'Uji Coba Operasional, Geotagging Peta Pohon & Verifikasi Eviden Multi-Foto (5+5)',
        'Patroli jaringan 13 penyulang 20 kV, eksekusi rabas pohon sesuai standar K3L, dan validasi alur kerja aplikasi mobile PWA.',
      ],
    ],
    note: 'Catatan: Tim memiliki perwakilan penguasaan teknis implementasi aplikasi secara end-to-end (Ketua Tim/Developer) sekaligus validasi operasional lapangan (TL Teknik & Petugas ROW). Detail NIP/personel dapat diperbarui langsung pada file PPTX ini.',
  },
};

// =============================================================================
// 1. GENERATE EDITABLE POWERPOINT (.PPTX) USING PPTXGENJS
// =============================================================================
async function buildPptx() {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
  pptx.author = 'Tim Inovasi GROW - PT PLN (Persero) ULP Baguala';
  pptx.company = 'PT PLN (Persero) UID Maluku dan Maluku Utara';
  pptx.subject = 'Innovation Gateway 2027 - Kategori Incremental';
  pptx.title = 'GROW (Great Right of Way) - Konsep Inovasi IG 2027';

  const W = 13.333;
  const H = 7.5;

  // Helper: Top Brand Headers & Bottom Footer for Content Slides (Slides 2-6)
  function applyContentChrome(slide, headingText, slideNum) {
    // Soft light-cyan to white background
    slide.background = { color: 'ECF8FB' };
    slide.addShape(pptx.ShapeType.rect, {
      x: 5.5,
      y: 0,
      w: 7.833,
      h: H,
      fill: { color: 'FFFFFF', transparency: 35 },
      line: { type: 'none' },
    });

    // Left teal chevron ribbon accent
    slide.addShape(pptx.ShapeType.homePlate, {
      x: -0.1,
      y: 0.28,
      w: 0.72,
      h: 1.05,
      fill: { color: '14A3BE' },
      line: { type: 'none' },
    });

    // Top-left Danantara Indonesia mark
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.45,
      y: 0.2,
      w: 0.28,
      h: 0.28,
      rectRadius: 0.08,
      fill: { color: '1E293B' },
      line: { type: 'none' },
    });
    slide.addShape(pptx.ShapeType.triangle, {
      x: 0.51,
      y: 0.25,
      w: 0.16,
      h: 0.16,
      fill: { color: 'DC2626' },
      line: { type: 'none' },
    });
    slide.addText('Danantara\nIndonesia', {
      x: 0.78,
      y: 0.16,
      w: 1.6,
      h: 0.38,
      fontFace: 'Calibri',
      fontSize: 10.5,
      bold: true,
      color: '0F172A',
      margin: 0,
      valign: 'middle',
    });

    // Top-right Official PLN Emblem + Wordmark
    slide.addImage({
      path: PLN_LOGO_PATH,
      x: 11.42,
      y: 0.2,
      w: 0.4,
      h: 0.4,
    });
    slide.addText('P L N', {
      x: 11.88,
      y: 0.2,
      w: 1.05,
      h: 0.4,
      fontFace: 'Calibri',
      fontSize: 16,
      bold: true,
      color: '0284C7',
      margin: 0,
      valign: 'middle',
    });

    // Slide Heading
    slide.addText(headingText, {
      x: 0.72,
      y: 0.65,
      w: 10.6,
      h: 0.48,
      fontFace: 'Calibri',
      fontSize: 23,
      bold: true,
      color: '0F172A',
      margin: 0,
    });

    // Horizontal teal line
    slide.addShape(pptx.ShapeType.rect, {
      x: 0.52,
      y: 1.16,
      w: 12.28,
      h: 0.045,
      fill: { color: '18A4BC' },
      line: { type: 'none' },
    });

    // Bottom-left PLN Mobile badge + footer caption
    slide.addShape(pptx.ShapeType.roundRect, {
      x: 0.3,
      y: 6.95,
      w: 0.46,
      h: 0.4,
      rectRadius: 0.14,
      fill: { color: '0D7490' },
      line: { color: '22D3EE', width: 1 },
    });
    slide.addText('PLN\nmobile', {
      x: 0.3,
      y: 6.95,
      w: 0.46,
      h: 0.4,
      fontFace: 'Calibri',
      fontSize: 7.5,
      bold: true,
      color: 'FFFFFF',
      align: 'center',
      valign: 'middle',
      margin: 0,
    });

    slide.addText(`INNOVATION GATEWAY 2027  •  GROW (Great Right of Way) — PT PLN (Persero) ULP Baguala`, {
      x: 0.9,
      y: 7.03,
      w: 9.5,
      h: 0.26,
      fontFace: 'Calibri',
      fontSize: 9,
      color: '64748B',
      margin: 0,
    });

    // Bottom-right chevron accent & slide counter
    slide.addShape(pptx.ShapeType.chevron, {
      x: 12.25,
      y: 6.62,
      w: 0.55,
      h: 0.62,
      fill: { color: 'BAE6FD', transparency: 35 },
      line: { color: '38BDF8', width: 1 },
    });
    slide.addText(`${slideNum} / 6`, {
      x: 11.4,
      y: 7.03,
      w: 0.8,
      h: 0.26,
      fontFace: 'Calibri',
      fontSize: 9,
      bold: true,
      color: '0E7490',
      align: 'right',
      margin: 0,
    });
  }

  // ---------------------------------------------------------------------------
  // SLIDE 1: COVER
  // ---------------------------------------------------------------------------
  const s1 = pptx.addSlide();
  s1.background = { color: '053B56' };

  // Right geometric ocean-teal panel
  s1.addShape(pptx.ShapeType.rect, {
    x: 7.6,
    y: 0,
    w: 5.733,
    h: H,
    fill: { color: '0A5D74', transparency: 20 },
    line: { type: 'none' },
  });
  // Large translucent geometric chevrons (template motif)
  s1.addShape(pptx.ShapeType.chevron, {
    x: 8.6,
    y: 1.45,
    w: 1.6,
    h: 2.0,
    fill: { color: '22D3EE', transparency: 82 },
    line: { color: '38BDF8', width: 1.2, transparency: 55 },
  });
  s1.addShape(pptx.ShapeType.chevron, {
    x: 1.1,
    y: 5.1,
    w: 1.7,
    h: 2.1,
    fill: { color: '22D3EE', transparency: 86 },
    line: { type: 'none' },
  });

  // Top-left Danantara Indonesia mark (white)
  s1.addShape(pptx.ShapeType.roundRect, {
    x: 0.55,
    y: 0.35,
    w: 0.36,
    h: 0.36,
    rectRadius: 0.1,
    fill: { color: '0F172A' },
    line: { color: '94A3B8', width: 0.6 },
  });
  s1.addShape(pptx.ShapeType.triangle, {
    x: 0.63,
    y: 0.42,
    w: 0.2,
    h: 0.2,
    fill: { color: 'EF4444' },
    line: { type: 'none' },
  });
  s1.addText('Danantara\nIndonesia', {
    x: 0.98,
    y: 0.3,
    w: 1.9,
    h: 0.45,
    fontFace: 'Calibri',
    fontSize: 12,
    bold: true,
    color: 'FFFFFF',
    margin: 0,
    valign: 'middle',
  });

  // Top-right Official PLN Emblem
  s1.addImage({
    path: PLN_LOGO_PATH,
    x: 11.38,
    y: 0.34,
    w: 0.46,
    h: 0.46,
  });
  s1.addText('P L N', {
    x: 11.9,
    y: 0.35,
    w: 1.05,
    h: 0.45,
    fontFace: 'Calibri',
    fontSize: 18,
    bold: true,
    color: 'FFFFFF',
    margin: 0,
    valign: 'middle',
  });

  // Right-side GROW Visual Card (showcasing app identity cleanly)
  s1.addShape(pptx.ShapeType.roundRect, {
    x: 8.65,
    y: 1.75,
    w: 4.05,
    h: 4.35,
    rectRadius: 0.2,
    fill: { color: '032538', transparency: 15 },
    line: { color: '2DD4BF', width: 1.2 },
  });
  s1.addImage({
    path: GROW_EMBLEM_PATH,
    x: 10.12,
    y: 2.02,
    w: 1.1,
    h: 1.05,
  });
  s1.addText('DASHBOARD APLIKASI GROW', {
    x: 8.85,
    y: 3.18,
    w: 3.65,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 11,
    bold: true,
    color: '5EEAD4',
    align: 'center',
  });
  const coverMetrics = [
    ['2.980', 'Titik Tiang GIS Terpetakan'],
    ['2.851', 'Segmen Bentangan Kabel 20 kV'],
    ['13', 'Penyulang (Feeder) ULP Baguala'],
    ['5+5', 'Eviden Foto Peta Pohon + SPK A4'],
  ];
  coverMetrics.forEach((m, idx) => {
    const rowY = 3.58 + idx * 0.57;
    s1.addShape(pptx.ShapeType.roundRect, {
      x: 8.92,
      y: rowY,
      w: 3.52,
      h: 0.47,
      rectRadius: 0.1,
      fill: { color: '0F4C68', transparency: 20 },
      line: { color: '14B8A6', width: 0.5, transparency: 50 },
    });
    s1.addText(m[0], {
      x: 9.05,
      y: rowY + 0.04,
      w: 0.9,
      h: 0.39,
      fontFace: 'Calibri',
      fontSize: 13.5,
      bold: true,
      color: 'FACC15',
      margin: 0,
      valign: 'middle',
    });
    s1.addText(m[1], {
      x: 9.95,
      y: rowY + 0.04,
      w: 2.4,
      h: 0.39,
      fontFace: 'Calibri',
      fontSize: 10,
      color: 'E2E8F0',
      margin: 0,
      valign: 'middle',
    });
  });

  // Main Cover Typography (Left Column)
  s1.addText(DECK.meta.event, {
    x: 0.65,
    y: 1.25,
    w: 7.5,
    h: 0.45,
    fontFace: 'Calibri',
    fontSize: 25,
    bold: true,
    color: 'FFFFFF',
    margin: 0,
  });
  s1.addText(DECK.meta.category, {
    x: 0.65,
    y: 1.72,
    w: 7.5,
    h: 0.34,
    fontFace: 'Calibri',
    fontSize: 15,
    bold: true,
    color: 'BAE6FD',
    margin: 0,
  });

  s1.addText(DECK.meta.titleMain, {
    x: 0.65,
    y: 2.35,
    w: 7.6,
    h: 0.55,
    fontFace: 'Calibri',
    fontSize: 31,
    bold: true,
    color: 'FACC15',
    margin: 0,
  });
  s1.addText(DECK.meta.titleSub, {
    x: 0.65,
    y: 2.9,
    w: 7.55,
    h: 0.72,
    fontFace: 'Calibri',
    fontSize: 16.5,
    bold: true,
    color: 'FFFFFF',
    margin: 0,
  });

  s1.addText(DECK.meta.shortDesc, {
    x: 0.65,
    y: 3.72,
    w: 7.55,
    h: 0.9,
    fontFace: 'Calibri',
    fontSize: 12,
    italic: true,
    color: 'E0F2FE',
    margin: 0,
  });

  s1.addText(`Bidang:  ${DECK.meta.bidang}`, {
    x: 0.65,
    y: 4.72,
    w: 7.5,
    h: 0.34,
    fontFace: 'Calibri',
    fontSize: 13.5,
    bold: true,
    color: 'FACC15',
    margin: 0,
  });

  // Checkboxes: New Submission (Checked) vs Revisi (Unchecked)
  s1.addShape(pptx.ShapeType.roundRect, {
    x: 0.65,
    y: 5.2,
    w: 0.24,
    h: 0.24,
    rectRadius: 0.04,
    fill: { color: '14B8A6' },
    line: { color: 'FFFFFF', width: 1 },
  });
  s1.addText('✓', {
    x: 0.65,
    y: 5.18,
    w: 0.24,
    h: 0.26,
    fontFace: 'Calibri',
    fontSize: 11,
    bold: true,
    color: 'FFFFFF',
    align: 'center',
    valign: 'middle',
    margin: 0,
  });
  s1.addText('New Submission', {
    x: 0.98,
    y: 5.17,
    w: 2.1,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 13,
    bold: true,
    color: 'FFFFFF',
    margin: 0,
  });

  s1.addShape(pptx.ShapeType.roundRect, {
    x: 3.2,
    y: 5.2,
    w: 0.24,
    h: 0.24,
    rectRadius: 0.04,
    fill: { color: '053B56' },
    line: { color: '94A3B8', width: 1 },
  });
  s1.addText('Revisi', {
    x: 3.53,
    y: 5.17,
    w: 1.5,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 13,
    color: 'CBD5E1',
    margin: 0,
  });

  s1.addText(DECK.meta.date, {
    x: 0.65,
    y: 5.75,
    w: 7.4,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 12.5,
    italic: true,
    color: 'E2E8F0',
    margin: 0,
  });
  s1.addText(DECK.meta.unit, {
    x: 0.65,
    y: 6.08,
    w: 7.8,
    h: 0.36,
    fontFace: 'Calibri',
    fontSize: 13.5,
    bold: true,
    color: 'FFFFFF',
    margin: 0,
  });

  // Bottom-left PLN Mobile badge
  s1.addShape(pptx.ShapeType.roundRect, {
    x: 0.32,
    y: 6.82,
    w: 0.54,
    h: 0.46,
    rectRadius: 0.14,
    fill: { color: '0D7490' },
    line: { color: '22D3EE', width: 1 },
  });
  s1.addText('PLN\nmobile', {
    x: 0.32,
    y: 6.82,
    w: 0.54,
    h: 0.46,
    fontFace: 'Calibri',
    fontSize: 8.5,
    bold: true,
    color: 'FFFFFF',
    align: 'center',
    valign: 'middle',
    margin: 0,
  });
  s1.addText('www.pln.co.id', {
    x: 11.4,
    y: 7.05,
    w: 1.55,
    h: 0.25,
    fontFace: 'Calibri',
    fontSize: 10,
    color: 'CBD5E1',
    align: 'right',
  });

  // ---------------------------------------------------------------------------
  // SLIDE 2: 1. PROBLEM / OPPORTUNITY STATEMENT
  // ---------------------------------------------------------------------------
  const s2 = pptx.addSlide();
  applyContentChrome(s2, DECK.slide2.heading, 2);

  const colW2 = 3.92;
  const gap2 = 0.25;
  DECK.slide2.flowSteps.forEach((step, idx) => {
    const cx = 0.52 + idx * (colW2 + gap2);
    const cy = 1.42;
    const ch = 4.65;

    s2.addShape(pptx.ShapeType.roundRect, {
      x: cx,
      y: cy,
      w: colW2,
      h: ch,
      rectRadius: 0.14,
      fill: { color: step.bg.replace('#', '') },
      line: { color: step.border.replace('#', ''), width: 1.2 },
    });

    // Header Pill
    s2.addShape(pptx.ShapeType.roundRect, {
      x: cx + 0.18,
      y: cy + 0.18,
      w: colW2 - 0.36,
      h: 0.42,
      rectRadius: 0.08,
      fill: { color: step.color.replace('#', '') },
      line: { type: 'none' },
    });
    s2.addText(step.badge, {
      x: cx + 0.22,
      y: cy + 0.18,
      w: colW2 - 0.44,
      h: 0.42,
      fontFace: 'Calibri',
      fontSize: 10.5,
      bold: true,
      color: 'FFFFFF',
      align: 'center',
      valign: 'middle',
      margin: 0,
    });

    const bullets = step.items.map((txt) => ({
      text: txt,
      options: { bullet: { indent: 12 }, spaceAfter: 8, breakLine: true },
    }));
    s2.addText(bullets, {
      x: cx + 0.2,
      y: cy + 0.72,
      w: colW2 - 0.4,
      h: ch - 0.88,
      fontFace: 'Calibri',
      fontSize: 11,
      color: '1E293B',
      valign: 'top',
      margin: 0,
    });
  });

  // Bottom logic strip: Masalah -> Dampak -> Risiko
  s2.addShape(pptx.ShapeType.roundRect, {
    x: 0.52,
    y: 6.2,
    w: 12.26,
    h: 0.6,
    rectRadius: 0.1,
    fill: { color: '0F4C81' },
    line: { type: 'none' },
  });
  s2.addText(DECK.slide2.footerCallout, {
    x: 0.72,
    y: 6.24,
    w: 11.86,
    h: 0.52,
    fontFace: 'Calibri',
    fontSize: 10.5,
    bold: true,
    color: 'FFFFFF',
    valign: 'middle',
    margin: 0,
  });

  // ---------------------------------------------------------------------------
  // SLIDE 3: 2. PROPOSED SOLUTION
  // ---------------------------------------------------------------------------
  const s3 = pptx.addSlide();
  applyContentChrome(s3, DECK.slide3.heading, 3);

  // Top 4 mechanism cards
  const cardW3 = 2.9;
  const gap3 = 0.22;
  DECK.slide3.mechanismCards.forEach((c, idx) => {
    const cx = 0.52 + idx * (cardW3 + gap3);
    const cy = 1.35;
    const ch = 1.88;

    s3.addShape(pptx.ShapeType.roundRect, {
      x: cx,
      y: cy,
      w: cardW3,
      h: ch,
      rectRadius: 0.12,
      fill: { color: 'FFFFFF' },
      line: { color: 'CBD5E1', width: 1 },
    });
    s3.addShape(pptx.ShapeType.rect, {
      x: cx,
      y: cy,
      w: cardW3,
      h: 0.08,
      fill: { color: c.accent.replace('#', '') },
      line: { type: 'none' },
    });
    s3.addText(`${c.num}  ${c.title}`, {
      x: cx + 0.14,
      y: cy + 0.16,
      w: cardW3 - 0.28,
      h: 0.36,
      fontFace: 'Calibri',
      fontSize: 11.5,
      bold: true,
      color: c.accent.replace('#', ''),
      margin: 0,
    });
    s3.addText(c.desc, {
      x: cx + 0.14,
      y: cy + 0.54,
      w: cardW3 - 0.28,
      h: ch - 0.64,
      fontFace: 'Calibri',
      fontSize: 10,
      color: '334155',
      valign: 'top',
      margin: 0,
    });
  });

  // Middle comparison table: Sebelum vs Sesudah
  const s3TableRows = [
    [
      { text: 'Aspek Proses', options: { bold: true, color: 'FFFFFF', fill: { color: '0E7490' } } },
      { text: 'Sebelum (Existing Manual)', options: { bold: true, color: 'FFFFFF', fill: { color: '64748B' } } },
      { text: 'Sesudah (Dengan Aplikasi GROW)', options: { bold: true, color: 'FFFFFF', fill: { color: '0D9488' } } },
    ],
    ...DECK.slide3.compareRows.map((r, i) => [
      { text: r.aspek, options: { bold: true, color: '0F172A', fill: { color: i % 2 === 0 ? 'F8FAFC' : 'FFFFFF' } } },
      { text: r.sebelum, options: { color: '475569', fill: { color: i % 2 === 0 ? 'F8FAFC' : 'FFFFFF' } } },
      { text: r.sesudah, options: { bold: true, color: '065F46', fill: { color: i % 2 === 0 ? 'ECFDF5' : 'F0FDFA' } } },
    ]),
  ];
  s3.addTable(s3TableRows, {
    x: 0.52,
    y: 3.38,
    w: 12.26,
    colW: [2.46, 4.7, 5.1],
    fontFace: 'Calibri',
    fontSize: 10,
    border: { pt: 0.75, color: 'CBD5E1' },
    valign: 'middle',
    margin: [5, 8, 5, 8],
  });

  // Bottom Ecosystem Diagram
  s3.addText('Diagram Ekosistem Solusi End-to-End GROW:', {
    x: 0.52,
    y: 5.56,
    w: 6,
    h: 0.26,
    fontFace: 'Calibri',
    fontSize: 10.5,
    bold: true,
    color: '0F4C81',
    margin: 0,
  });

  DECK.slide3.ecosystemFlow.forEach((stepTxt, idx) => {
    const bx = 0.52 + idx * 3.16;
    const by = 5.88;
    const bw = 2.78;
    const bh = 0.85;
    s3.addShape(pptx.ShapeType.roundRect, {
      x: bx,
      y: by,
      w: bw,
      h: bh,
      rectRadius: 0.1,
      fill: { color: idx === 3 ? '0D9488' : '0F4C81' },
      line: { type: 'none' },
    });
    s3.addText(stepTxt, {
      x: bx + 0.1,
      y: by + 0.08,
      w: bw - 0.2,
      h: bh - 0.16,
      fontFace: 'Calibri',
      fontSize: 10.5,
      bold: true,
      color: 'FFFFFF',
      align: 'center',
      valign: 'middle',
      margin: 0,
    });
    if (idx < 3) {
      s3.addShape(pptx.ShapeType.rightArrow, {
        x: bx + bw + 0.06,
        y: by + 0.26,
        w: 0.26,
        h: 0.32,
        fill: { color: '18A4BC' },
        line: { type: 'none' },
      });
    }
  });

  // ---------------------------------------------------------------------------
  // SLIDE 4: 3. POTENSI DAMPAK
  // ---------------------------------------------------------------------------
  const s4 = pptx.addSlide();
  applyContentChrome(s4, DECK.slide4.heading, 4);

  s4.addText(DECK.slide4.subtitle, {
    x: 0.52,
    y: 1.28,
    w: 12.26,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 11.5,
    bold: true,
    color: '0E7490',
    margin: 0,
  });

  const s4Rows = [
    DECK.slide4.tableHeaders.map((h, i) => ({
      text: h,
      options: {
        bold: true,
        color: 'FFFFFF',
        fill: { color: i === 2 ? '0D9488' : i === 3 ? '0F4C81' : '0E7490' },
        align: 'left',
      },
    })),
    ...DECK.slide4.tableRows.map((row, rIdx) =>
      row.map((cell, cIdx) => ({
        text: cell,
        options: {
          bold: cIdx === 0 || cIdx === 3,
          color: cIdx === 3 ? '065F46' : '1E293B',
          fill: { color: cIdx === 3 ? 'ECFDF5' : rIdx % 2 === 0 ? 'FFFFFF' : 'F8FAFC' },
        },
      }))
    ),
  ];

  s4.addTable(s4Rows, {
    x: 0.52,
    y: 1.66,
    w: 12.26,
    colW: [2.5, 3.0, 3.2, 3.56],
    fontFace: 'Calibri',
    fontSize: 10,
    border: { pt: 0.75, color: 'CBD5E1' },
    valign: 'middle',
    margin: [6, 8, 6, 8],
  });

  // Assumption transparency box
  s4.addShape(pptx.ShapeType.roundRect, {
    x: 0.52,
    y: 5.95,
    w: 12.26,
    h: 0.8,
    rectRadius: 0.1,
    fill: { color: 'FFFBEB' },
    line: { color: 'F59E0B', width: 1 },
  });
  s4.addText(DECK.slide4.assumptions, {
    x: 0.68,
    y: 6.02,
    w: 11.94,
    h: 0.66,
    fontFace: 'Calibri',
    fontSize: 10,
    color: '78350F',
    valign: 'middle',
    margin: 0,
  });

  // ---------------------------------------------------------------------------
  // SLIDE 5: 4. POTENSI REPLIKASI DAN/ATAU KOMERSIALISASI
  // ---------------------------------------------------------------------------
  const s5 = pptx.addSlide();
  applyContentChrome(s5, DECK.slide5.heading, 5);

  // Dashed divider line matching template slide 5
  s5.addShape(pptx.ShapeType.line, {
    x: 6.66,
    y: 1.38,
    w: 0,
    h: 5.38,
    line: { color: '94A3B8', width: 1.2, dashType: 'dash' },
  });

  // Left Column: POTENSI REPLIKASI (WAJIB)
  s5.addShape(pptx.ShapeType.roundRect, {
    x: 0.52,
    y: 1.38,
    w: 5.88,
    h: 0.44,
    rectRadius: 0.08,
    fill: { color: '0F4C81' },
    line: { type: 'none' },
  });
  s5.addText(DECK.slide5.replikasiTitle, {
    x: 0.68,
    y: 1.38,
    w: 5.56,
    h: 0.44,
    fontFace: 'Calibri',
    fontSize: 13,
    bold: true,
    color: 'FFFFFF',
    valign: 'middle',
    margin: 0,
  });

  DECK.slide5.replikasiPoints.forEach((pt, idx) => {
    const py = 1.96 + idx * 1.18;
    const isHighlight = idx === 3;
    s5.addShape(pptx.ShapeType.roundRect, {
      x: 0.52,
      y: py,
      w: 5.88,
      h: 1.06,
      rectRadius: 0.1,
      fill: { color: isHighlight ? 'ECFDF5' : 'FFFFFF' },
      line: { color: isHighlight ? '10B981' : 'CBD5E1', width: isHighlight ? 1.2 : 0.9 },
    });
    s5.addText(pt.label, {
      x: 0.68,
      y: py + 0.08,
      w: 5.56,
      h: 0.24,
      fontFace: 'Calibri',
      fontSize: 10.5,
      bold: true,
      color: isHighlight ? '065F46' : '0F4C81',
      margin: 0,
    });
    s5.addText(pt.text, {
      x: 0.68,
      y: py + 0.34,
      w: 5.56,
      h: 0.66,
      fontFace: 'Calibri',
      fontSize: 9.8,
      color: '1E293B',
      valign: 'top',
      margin: 0,
    });
  });

  // Right Column: POTENSI KOMERSIALISASI (JIKA RELEVAN)
  s5.addShape(pptx.ShapeType.roundRect, {
    x: 6.92,
    y: 1.38,
    w: 5.88,
    h: 0.44,
    rectRadius: 0.08,
    fill: { color: '0D9488' },
    line: { type: 'none' },
  });
  s5.addText(DECK.slide5.komersialTitle, {
    x: 7.08,
    y: 1.38,
    w: 5.56,
    h: 0.44,
    fontFace: 'Calibri',
    fontSize: 13,
    bold: true,
    color: 'FFFFFF',
    valign: 'middle',
    margin: 0,
  });

  DECK.slide5.komersialPoints.forEach((pt, idx) => {
    const py = 1.96 + idx * 1.48;
    s5.addShape(pptx.ShapeType.roundRect, {
      x: 6.92,
      y: py,
      w: 5.88,
      h: 1.32,
      rectRadius: 0.1,
      fill: { color: 'FFFFFF' },
      line: { color: 'CBD5E1', width: 0.9 },
    });
    s5.addText(pt.label, {
      x: 7.08,
      y: py + 0.1,
      w: 5.56,
      h: 0.26,
      fontFace: 'Calibri',
      fontSize: 11,
      bold: true,
      color: '0D9488',
      margin: 0,
    });
    s5.addText(pt.text, {
      x: 7.08,
      y: py + 0.38,
      w: 5.56,
      h: 0.84,
      fontFace: 'Calibri',
      fontSize: 10.2,
      color: '1E293B',
      valign: 'top',
      margin: 0,
    });
  });

  // ---------------------------------------------------------------------------
  // SLIDE 6: 5. TIM INOVASI
  // ---------------------------------------------------------------------------
  const s6 = pptx.addSlide();
  applyContentChrome(s6, DECK.slide6.heading, 6);

  s6.addText(DECK.slide6.subtitle, {
    x: 0.52,
    y: 1.28,
    w: 12.26,
    h: 0.3,
    fontFace: 'Calibri',
    fontSize: 11.5,
    bold: true,
    color: '0E7490',
    margin: 0,
  });

  const s6Rows = [
    DECK.slide6.headers.map((h) => ({
      text: h,
      options: { bold: true, color: 'FFFFFF', fill: { color: '0F4C81' } },
    })),
    ...DECK.slide6.rows.map((row, rIdx) =>
      row.map((cell, cIdx) => ({
        text: cell,
        options: {
          bold: cIdx === 0,
          color: cIdx === 0 ? '0F4C81' : '1E293B',
          fill: { color: rIdx % 2 === 0 ? 'FFFFFF' : 'F8FAFC' },
        },
      }))
    ),
  ];

  s6.addTable(s6Rows, {
    x: 0.52,
    y: 1.68,
    w: 12.26,
    colW: [2.4, 2.3, 3.3, 4.26],
    fontFace: 'Calibri',
    fontSize: 10.5,
    border: { pt: 0.75, color: 'CBD5E1' },
    valign: 'middle',
    margin: [8, 10, 8, 10],
  });

  s6.addShape(pptx.ShapeType.roundRect, {
    x: 0.52,
    y: 6.02,
    w: 12.26,
    h: 0.68,
    rectRadius: 0.1,
    fill: { color: 'F0FDFA' },
    line: { color: '14B8A6', width: 1 },
  });
  s6.addText(DECK.slide6.note, {
    x: 0.68,
    y: 6.08,
    w: 11.94,
    h: 0.56,
    fontFace: 'Calibri',
    fontSize: 10,
    color: '115E59',
    valign: 'middle',
    margin: 0,
  });

  await pptx.writeFile({ fileName: OUT_PPTX_PATH });
  console.log(`✅ PPTX generated: ${OUT_PPTX_PATH}`);
}

// =============================================================================
// 2. GENERATE HIGH-FIDELITY PDF (.PDF) USING PDFKIT (960 x 540 PT = 16:9)
// =============================================================================
function buildPdf() {
  return new Promise((resolve, reject) => {
    const W = 960; // 13.333 in * 72
    const H = 540; // 7.5 in * 72

    const doc = new PDFDocument({
      size: [W, H],
      margin: 0,
      info: {
        Title: 'GROW (Great Right of Way) - Innovation Gateway 2027',
        Author: 'Tim Inovasi GROW - PT PLN (Persero) ULP Baguala',
        Subject: 'Konsep Inovasi Kategori Incremental - IG 2027',
      },
    });

    const stream = fs.createWriteStream(OUT_PDF_PATH);
    doc.pipe(stream);

    const pdfSafe = (str) =>
      String(str || '')
        .replace(/→/g, '->')
        .replace(/≈/g, '~')
        .replace(/φ/g, 'phi')
        .replace(/√/g, 'akar ');

    function drawDanantaraMark(x, y, darkText = true) {
      doc.save();
      doc.roundedRect(x, y, 22, 22, 5).fill('#0F172A');
      doc.moveTo(x + 6, y + 17).lineTo(x + 11, y + 5).lineTo(x + 16, y + 17).closePath().fill('#DC2626');
      doc.fillColor(darkText ? '#0F172A' : '#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('Danantara\nIndonesia', x + 27, y + 1, { lineGap: 1 });
      doc.restore();
    }

    function drawPlnHeaderLogo(x, y, wordColor = '#0284C7') {
      doc.save();
      doc.image(PLN_LOGO_PATH, x, y + 4, { width: 28, height: 28 });
      doc.fillColor(wordColor).font('Helvetica-Bold').fontSize(14).text('P L N', x + 34, y + 11);
      doc.restore();
    }

    function drawPlnMobileBadge(x, y) {
      doc.save();
      doc.roundedRect(x, y, 36, 30, 8).fillAndStroke('#0D7490', '#22D3EE');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7).text('PLN\nmobile', x, y + 6, {
        width: 36,
        align: 'center',
        lineGap: 0.5,
      });
      doc.restore();
    }

    function drawContentChrome(headingText, slideNum) {
      // Soft gradient backdrop
      const grad = doc.linearGradient(0, 0, W, 0);
      grad.stop(0, '#DFF2F7').stop(0.45, '#F2FAFC').stop(1, '#FFFFFF');
      doc.rect(0, 0, W, H).fill(grad);

      // Left teal chevron ribbon
      doc.save();
      doc.moveTo(0, 20).lineTo(32, 20).lineTo(48, 56).lineTo(32, 92).lineTo(0, 92).closePath().fill('#14A3BE');
      doc.restore();

      drawDanantaraMark(36, 14, true);
      drawPlnHeaderLogo(832, 11, '#0284C7');

      // Title & underline
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(20).text(headingText, 54, 48);
      doc.rect(38, 82, 884, 3).fill('#18A4BC');

      // Bottom bar
      drawPlnMobileBadge(22, 500);
      doc.fillColor('#64748B')
        .font('Helvetica')
        .fontSize(8.5)
        .text('INNOVATION GATEWAY 2027  •  GROW (Great Right of Way) — PT PLN (Persero) ULP Baguala', 66, 511);
      doc.fillColor('#0E7490')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(`${slideNum} / 6`, 830, 511, { width: 52, align: 'right' });

      // Bottom-right chevron accent
      doc.save();
      doc.opacity(0.35);
      doc.moveTo(890, 480).lineTo(912, 480).lineTo(926, 502).lineTo(912, 524).lineTo(890, 524).lineTo(904, 502).closePath().fill('#38BDF8');
      doc.restore();
    }

    // -------------------------------------------------------------------------
    // PDF PAGE 1: COVER
    // -------------------------------------------------------------------------
    const coverGrad = doc.linearGradient(0, 0, W, H);
    coverGrad.stop(0, '#032336').stop(0.55, '#064E6B').stop(1, '#0B6E7D');
    doc.rect(0, 0, W, H).fill(coverGrad);

    // Subtle diagonal motif lines on left
    doc.save();
    doc.opacity(0.08);
    doc.strokeColor('#FFFFFF').lineWidth(1);
    for (let i = -200; i < 650; i += 24) {
      doc.moveTo(i, 0).lineTo(i + 260, H).stroke();
    }
    doc.restore();

    // Decorative chevrons
    doc.save();
    doc.opacity(0.14);
    doc.moveTo(640, 105).lineTo(685, 105).lineTo(725, 175).lineTo(685, 245).lineTo(640, 245).lineTo(680, 175).closePath().fill('#22D3EE');
    doc.moveTo(80, 380).lineTo(135, 380).lineTo(175, 450).lineTo(135, 520).lineTo(80, 520).lineTo(120, 450).closePath().fill('#22D3EE');
    doc.restore();

    drawDanantaraMark(40, 22, false);
    drawPlnHeaderLogo(824, 18, '#FFFFFF');

    // Right metric panel
    doc.save();
    doc.roundedRect(622, 126, 294, 315, 14).fillOpacity(0.85).fillAndStroke('#032538', '#2DD4BF');
    doc.restore();
    doc.image(GROW_EMBLEM_PATH, 730, 145, { width: 78, height: 74 });
    doc.fillColor('#5EEAD4').font('Helvetica-Bold').fontSize(9.5).text('DASHBOARD APLIKASI GROW', 636, 228, {
      width: 266,
      align: 'center',
    });
    const pdfCoverStats = [
      ['2.980', 'Titik Tiang GIS Terpetakan'],
      ['2.851', 'Segmen Bentangan Kabel 20 kV'],
      ['13', 'Penyulang (Feeder) ULP Baguala'],
      ['5+5', 'Eviden Foto Peta Pohon + SPK A4'],
    ];
    pdfCoverStats.forEach((st, idx) => {
      const sy = 254 + idx * 42;
      doc.roundedRect(642, sy, 254, 34, 7).fillAndStroke('#0A465F', '#14B8A6');
      doc.fillColor('#FACC15').font('Helvetica-Bold').fontSize(12).text(st[0], 654, sy + 10, { width: 62 });
      doc.fillColor('#E2E8F0').font('Helvetica').fontSize(9).text(st[1], 714, sy + 11.5, { width: 172 });
    });

    // Left text block
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(22).text(DECK.meta.event, 46, 90);
    doc.fillColor('#BAE6FD').font('Helvetica-Bold').fontSize(13.5).text(DECK.meta.category, 46, 122);

    doc.fillColor('#FACC15').font('Helvetica-Bold').fontSize(27).text(DECK.meta.titleMain, 46, 168);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14.5).text(DECK.meta.titleSub, 46, 206, {
      width: 545,
      lineGap: 3,
    });
    doc.fillColor('#E0F2FE').font('Helvetica-Oblique').fontSize(10.8).text(DECK.meta.shortDesc, 46, 266, {
      width: 545,
      lineGap: 3,
    });

    doc.fillColor('#FACC15').font('Helvetica-Bold').fontSize(12).text(`Bidang:  ${DECK.meta.bidang}`, 46, 336);

    // Checkboxes with vector checkmark
    doc.roundedRect(46, 372, 16, 16, 3).fillAndStroke('#14B8A6', '#FFFFFF');
    doc.save();
    doc.strokeColor('#FFFFFF').lineWidth(2).lineCap('round').lineJoin('round')
      .moveTo(49.5, 380).lineTo(53, 383.5).lineTo(58.5, 376.5).stroke();
    doc.restore();
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(11.5).text('New Submission', 70, 374);

    doc.roundedRect(225, 372, 16, 16, 3).strokeColor('#94A3B8').lineWidth(1).stroke();
    doc.fillColor('#CBD5E1').font('Helvetica').fontSize(11.5).text('Revisi', 249, 374);

    doc.fillColor('#E2E8F0').font('Helvetica-Oblique').fontSize(11).text(DECK.meta.date, 46, 412);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(12).text(DECK.meta.unit, 46, 434, { width: 560 });

    drawPlnMobileBadge(24, 492);
    doc.fillColor('#CBD5E1').font('Helvetica').fontSize(9).text('www.pln.co.id', 820, 508, { width: 100, align: 'right' });

    // -------------------------------------------------------------------------
    // PDF PAGE 2: 1. PROBLEM / OPPORTUNITY STATEMENT
    // -------------------------------------------------------------------------
    doc.addPage();
    drawContentChrome(DECK.slide2.heading, 2);

    const cardW2 = 282;
    const gap2 = 19;
    DECK.slide2.flowSteps.forEach((step, idx) => {
      const cx = 38 + idx * (cardW2 + gap2);
      const cy = 102;
      const ch = 334;
      doc.roundedRect(cx, cy, cardW2, ch, 10).fillAndStroke(step.bg, step.border);
      doc.roundedRect(cx + 12, cy + 12, cardW2 - 24, 28, 6).fill(step.color);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.2).text(step.badge, cx + 14, cy + 21, {
        width: cardW2 - 28,
        align: 'center',
      });

      let ty = cy + 52;
      step.items.forEach((item) => {
        doc.fillColor(step.color).font('Helvetica-Bold').fontSize(10).text('•', cx + 14, ty);
        doc.fillColor('#1E293B').font('Helvetica').fontSize(9.5).text(pdfSafe(item), cx + 26, ty, {
          width: cardW2 - 40,
          lineGap: 2,
        });
        ty = doc.y + 8;
      });
    });

    doc.roundedRect(38, 448, 884, 42, 7).fill('#0F4C81');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.3).text(pdfSafe(DECK.slide2.footerCallout), 50, 459, {
      width: 858,
      lineGap: 2,
    });

    // -------------------------------------------------------------------------
    // PDF PAGE 3: 2. PROPOSED SOLUTION
    // -------------------------------------------------------------------------
    doc.addPage();
    drawContentChrome(DECK.slide3.heading, 3);

    const cardW3 = 208;
    const gap3 = 17;
    DECK.slide3.mechanismCards.forEach((c, idx) => {
      const cx = 38 + idx * (cardW3 + gap3);
      const cy = 96;
      const ch = 132;
      doc.roundedRect(cx, cy, cardW3, ch, 8).fillAndStroke('#FFFFFF', '#CBD5E1');
      doc.rect(cx, cy, cardW3, 5).fill(c.accent);
      doc.fillColor(c.accent).font('Helvetica-Bold').fontSize(10).text(`${c.num}  ${c.title}`, cx + 10, cy + 12, {
        width: cardW3 - 20,
      });
      doc.fillColor('#334155').font('Helvetica').fontSize(8.7).text(pdfSafe(c.desc), cx + 10, cy + 40, {
        width: cardW3 - 20,
        lineGap: 2,
      });
    });

    // Comparison Table
    const t3X = 38;
    const t3Y = 240;
    const t3Cols = [176, 338, 370];
    const t3RowH = [24, 38, 38, 38];
    const t3Headers = ['Aspek Proses', 'Sebelum (Existing Manual)', 'Sesudah (Dengan Aplikasi GROW)'];
    const t3HeaderFills = ['#0E7490', '#64748B', '#0D9488'];

    let curX = t3X;
    t3Headers.forEach((h, i) => {
      doc.rect(curX, t3Y, t3Cols[i], t3RowH[0]).fillAndStroke(t3HeaderFills[i], '#CBD5E1');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5).text(h, curX + 8, t3Y + 7, { width: t3Cols[i] - 16 });
      curX += t3Cols[i];
    });

    let curY = t3Y + t3RowH[0];
    DECK.slide3.compareRows.forEach((row, rIdx) => {
      const rh = t3RowH[rIdx + 1];
      const vals = [row.aspek, row.sebelum, row.sesudah];
      let rx = t3X;
      vals.forEach((val, cIdx) => {
        const bg = cIdx === 2 ? (rIdx % 2 === 0 ? '#ECFDF5' : '#F0FDFA') : rIdx % 2 === 0 ? '#F8FAFC' : '#FFFFFF';
        doc.rect(rx, curY, t3Cols[cIdx], rh).fillAndStroke(bg, '#CBD5E1');
        doc.fillColor(cIdx === 2 ? '#065F46' : cIdx === 0 ? '#0F172A' : '#475569')
          .font(cIdx === 0 || cIdx === 2 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(8.6)
          .text(pdfSafe(val), rx + 8, curY + 7, { width: t3Cols[cIdx] - 16, lineGap: 1.5 });
        rx += t3Cols[cIdx];
      });
      curY += rh;
    });

    // Ecosystem diagram with crisp vector arrows
    doc.fillColor('#0F4C81').font('Helvetica-Bold').fontSize(9.5).text('Diagram Ekosistem Solusi End-to-End GROW:', 38, 396);
    DECK.slide3.ecosystemFlow.forEach((stepTxt, idx) => {
      const bx = 38 + idx * 228;
      const by = 414;
      const bw = 200;
      const bh = 62;
      doc.roundedRect(bx, by, bw, bh, 8).fill(idx === 3 ? '#0D9488' : '#0F4C81');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.3).text(stepTxt, bx + 8, by + 17, {
        width: bw - 16,
        align: 'center',
        lineGap: 2,
      });
      if (idx < 3) {
        const ax = bx + bw + 5;
        const ay = by + bh / 2;
        doc.save();
        doc.moveTo(ax, ay - 3)
          .lineTo(ax + 10, ay - 3)
          .lineTo(ax + 10, ay - 7)
          .lineTo(ax + 18, ay)
          .lineTo(ax + 10, ay + 7)
          .lineTo(ax + 10, ay + 3)
          .lineTo(ax, ay + 3)
          .closePath()
          .fill('#18A4BC');
        doc.restore();
      }
    });

    // -------------------------------------------------------------------------
    // PDF PAGE 4: 3. POTENSI DAMPAK
    // -------------------------------------------------------------------------
    doc.addPage();
    drawContentChrome(DECK.slide4.heading, 4);

    doc.fillColor('#0E7490').font('Helvetica-Bold').fontSize(10.5).text(DECK.slide4.subtitle, 38, 92);

    const t4X = 38;
    const t4Y = 114;
    const t4Cols = [180, 214, 230, 260];
    const t4HeaderH = 28;
    const t4RowH = 52;

    let x4 = t4X;
    DECK.slide4.tableHeaders.forEach((h, i) => {
      const fill = i === 2 ? '#0D9488' : i === 3 ? '#0F4C81' : '#0E7490';
      doc.rect(x4, t4Y, t4Cols[i], t4HeaderH).fillAndStroke(fill, '#CBD5E1');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5).text(h, x4 + 8, t4Y + 8, { width: t4Cols[i] - 16 });
      x4 += t4Cols[i];
    });

    let y4 = t4Y + t4HeaderH;
    DECK.slide4.tableRows.forEach((row, rIdx) => {
      let rx = t4X;
      row.forEach((cell, cIdx) => {
        const bg = cIdx === 3 ? '#ECFDF5' : rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
        doc.rect(rx, y4, t4Cols[cIdx], t4RowH).fillAndStroke(bg, '#CBD5E1');
        doc.fillColor(cIdx === 3 ? '#065F46' : '#1E293B')
          .font(cIdx === 0 || cIdx === 3 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(8.7)
          .text(pdfSafe(cell), rx + 8, y4 + 8, { width: t4Cols[cIdx] - 16, lineGap: 2 });
        rx += t4Cols[cIdx];
      });
      y4 += t4RowH;
    });

    doc.roundedRect(38, 418, 884, 58, 7).fillAndStroke('#FFFBEB', '#F59E0B');
    doc.fillColor('#78350F').font('Helvetica-Bold').fontSize(8.7).text(pdfSafe(DECK.slide4.assumptions), 50, 430, {
      width: 856,
      lineGap: 2.5,
    });

    // -------------------------------------------------------------------------
    // PDF PAGE 5: 4. POTENSI REPLIKASI DAN/ATAU KOMERSIALISASI
    // -------------------------------------------------------------------------
    doc.addPage();
    drawContentChrome(DECK.slide5.heading, 5);

    // Center vertical dashed divider
    doc.save();
    doc.dash(4, { space: 4 }).moveTo(480, 98).lineTo(480, 486).stroke('#94A3B8');
    doc.restore();

    // Left column
    doc.roundedRect(38, 98, 422, 30, 6).fill('#0F4C81');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(11).text(DECK.slide5.replikasiTitle, 50, 107);

    DECK.slide5.replikasiPoints.forEach((pt, idx) => {
      const py = 138 + idx * 86;
      const isHighlight = idx === 3;
      doc.roundedRect(38, py, 422, 76, 7).fillAndStroke(isHighlight ? '#ECFDF5' : '#FFFFFF', isHighlight ? '#10B981' : '#CBD5E1');
      doc.fillColor(isHighlight ? '#065F46' : '#0F4C81').font('Helvetica-Bold').fontSize(9.5).text(pt.label, 50, py + 8);
      doc.fillColor('#1E293B').font('Helvetica').fontSize(8.7).text(pt.text, 50, py + 23, { width: 398, lineGap: 1.8 });
    });

    // Right column
    doc.roundedRect(500, 98, 422, 30, 6).fill('#0D9488');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(11).text(DECK.slide5.komersialTitle, 512, 107);

    DECK.slide5.komersialPoints.forEach((pt, idx) => {
      const py = 138 + idx * 108;
      doc.roundedRect(500, py, 422, 96, 7).fillAndStroke('#FFFFFF', '#CBD5E1');
      doc.fillColor('#0D9488').font('Helvetica-Bold').fontSize(10).text(pt.label, 512, py + 10);
      doc.fillColor('#1E293B').font('Helvetica').fontSize(9).text(pt.text, 512, py + 28, { width: 398, lineGap: 2 });
    });

    // -------------------------------------------------------------------------
    // PDF PAGE 6: 5. TIM INOVASI
    // -------------------------------------------------------------------------
    doc.addPage();
    drawContentChrome(DECK.slide6.heading, 6);

    doc.fillColor('#0E7490').font('Helvetica-Bold').fontSize(10.5).text(DECK.slide6.subtitle, 38, 92);

    const t6X = 38;
    const t6Y = 116;
    const t6Cols = [165, 160, 245, 314];
    const t6HeaderH = 28;
    const t6RowH = 68;

    let x6 = t6X;
    DECK.slide6.headers.forEach((h, i) => {
      doc.rect(x6, t6Y, t6Cols[i], t6HeaderH).fillAndStroke('#0F4C81', '#CBD5E1');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.8).text(h, x6 + 8, t6Y + 8, { width: t6Cols[i] - 16 });
      x6 += t6Cols[i];
    });

    let y6 = t6Y + t6HeaderH;
    DECK.slide6.rows.forEach((row, rIdx) => {
      let rx = t6X;
      row.forEach((cell, cIdx) => {
        const bg = rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
        doc.rect(rx, y6, t6Cols[cIdx], t6RowH).fillAndStroke(bg, '#CBD5E1');
        doc.fillColor(cIdx === 0 ? '#0F4C81' : '#1E293B')
          .font(cIdx === 0 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(9)
          .text(cell, rx + 8, y6 + 10, { width: t6Cols[cIdx] - 16, lineGap: 2 });
        rx += t6Cols[cIdx];
      });
      y6 += t6RowH;
    });

    doc.roundedRect(38, 432, 884, 48, 7).fillAndStroke('#F0FDFA', '#14B8A6');
    doc.fillColor('#115E59').font('Helvetica-Bold').fontSize(9).text(DECK.slide6.note, 50, 443, {
      width: 860,
      lineGap: 2,
    });

    doc.end();
    stream.on('finish', () => {
      console.log(`✅ PDF generated: ${OUT_PDF_PATH}`);
      resolve();
    });
    stream.on('error', reject);
  });
}

await buildPptx();
await buildPdf();
