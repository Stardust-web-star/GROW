import JSZip from 'jszip';
import { RowTreeInspection } from '../types';
import {
  buildRowDailyRecapSummary,
  extractTreeDateKey,
  formatDateKeyIndonesian,
  formatDateKeyShort,
  formatTreeTimeOnly
} from './rowRecapUtils';

const MAX_EVIDENCE_PHOTOS = 5;

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeFileSlug(input: string): string {
  return (input || 'all')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'all';
}

function getTreeBeforePhotos(tree: RowTreeInspection): string[] {
  if (Array.isArray(tree.evidenSebelumList) && tree.evidenSebelumList.length > 0) {
    return tree.evidenSebelumList.filter(Boolean).slice(0, MAX_EVIDENCE_PHOTOS);
  }
  return tree.evidenSebelum ? [tree.evidenSebelum] : [];
}

function getTreeAfterPhotos(tree: RowTreeInspection): string[] {
  if (Array.isArray(tree.evidenSesudahList) && tree.evidenSesudahList.length > 0) {
    return tree.evidenSesudahList.filter(Boolean).slice(0, MAX_EVIDENCE_PHOTOS);
  }
  return tree.evidenSesudah ? [tree.evidenSesudah] : [];
}

function decodeDataUrlToBytes(dataUrl: string): { ext: string; bytes: Uint8Array } | null {
  const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const rawMimeSubtype = match[1].toLowerCase();
  let ext = 'jpg';
  if (rawMimeSubtype.includes('png')) ext = 'png';
  else if (rawMimeSubtype.includes('webp')) ext = 'webp';
  else if (rawMimeSubtype.includes('gif')) ext = 'gif';

  try {
    const cleanBase64 = match[2].replace(/\s+/g, '');
    const binary = atob(cleanBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { ext, bytes };
  } catch {
    return null;
  }
}

function formatTimeDisplay(waktu?: string): string {
  if (!waktu) return '-';
  const dateKey = waktu.includes('T') || /^\d{4}-\d{2}-\d{2}/.test(waktu)
    ? waktu.slice(0, 10)
    : '';
  const timeOnly = formatTreeTimeOnly(waktu);
  if (dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return `${formatDateKeyShort(dateKey)} · ${timeOnly}`;
  }
  return timeOnly;
}

export interface RowKmzExportOptions {
  rowTrees: RowTreeInspection[];
  selectedDate: string;
  eksekutorFilter?: string;
  feederFilter?: string;
  format: 'kmz' | 'kml';
}

export interface RowKmzExportResult {
  fileName: string;
  pointsCount: number;
  photosCount: number;
}

export async function exportRowRecapToKmzOrKml(
  options: RowKmzExportOptions
): Promise<RowKmzExportResult> {
  const {
    rowTrees,
    selectedDate,
    eksekutorFilter = 'ALL',
    feederFilter = 'ALL',
    format
  } = options;

  const recap = buildRowDailyRecapSummary(rowTrees, selectedDate, eksekutorFilter, feederFilter);
  if (recap.items.length === 0) {
    throw new Error('Tidak ada titik pohon pada periode dan filter yang dipilih.');
  }

  const zip = format === 'kmz' ? new JSZip() : null;
  let totalEmbeddedPhotos = 0;

  const dateLabel = formatDateKeyIndonesian(selectedDate, true);
  const docTitleParts = [`Rekap Pekerjaan Harian ROW - ${dateLabel}`];
  if (eksekutorFilter !== 'ALL') docTitleParts.push(eksekutorFilter);
  if (feederFilter !== 'ALL') docTitleParts.push(feederFilter);
  const docTitle = docTitleParts.join(' | ');

  // Group items by Penyulang so Google Earth shows neat Feeder folders
  const folderMap = new Map<string, RowTreeInspection[]>();
  recap.items.forEach((tree) => {
    const feederKey = (tree.penyulang || 'Penyulang Lainnya').trim();
    const list = folderMap.get(feederKey) || [];
    list.push(tree);
    folderMap.set(feederKey, list);
  });

  const sortedFeeders = Array.from(folderMap.keys()).sort((a, b) => a.localeCompare(b));
  let globalIndex = 0;

  const buildPhotoGalleryHtml = (
    title: string,
    accentColor: string,
    photoSrcs: string[]
  ): string => {
    if (photoSrcs.length === 0) {
      return `<div style="margin-top:8px;padding:6px 10px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;color:#64748b;font-size:11px;"><b>${escapeHtml(title)}:</b> Belum ada foto eviden</div>`;
    }
    const imgs = photoSrcs
      .map(
        (src, i) => `
        <div style="margin-top:6px;">
          <div style="font-size:11px;font-weight:bold;color:${accentColor};margin-bottom:3px;">${escapeHtml(title)} #${i + 1}</div>
          <img src="${escapeHtml(src)}" alt="${escapeHtml(title)} #${i + 1}" style="max-width:380px;width:100%;height:auto;border-radius:8px;border:1px solid #cbd5e1;display:block;" />
        </div>`
      )
      .join('');
    return `<div style="margin-top:10px;padding:8px 10px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;">${imgs}</div>`;
  };

  const folderXmlBlocks = sortedFeeders.map((feederName) => {
    const feederItems = folderMap.get(feederName) || [];
    const placemarksXml = feederItems.map((tree) => {
      globalIndex += 1;
      const lat = Number(tree.lat);
      const lng = Number(tree.lng);
      const isDone = tree.keteranganEksekusi === 'Sudah Eksekusi';
      const styleId = isDone ? '#tree-sudah-style' : '#tree-belum-style';
      const statusBadgeColor = isDone ? '#059669' : '#d97706';
      const statusBgColor = isDone ? '#ecfdf5' : '#fffbeb';

      const beforePhotos = getTreeBeforePhotos(tree);
      const afterPhotos = getTreeAfterPhotos(tree);

      const resolveForOutput = (
        photos: string[],
        category: 'sebelum' | 'sesudah'
      ): string[] => {
        const resolved: string[] = [];
        photos.forEach((rawPhoto, photoIdx) => {
          if (!rawPhoto) return;
          if (zip) {
            const decoded = decodeDataUrlToBytes(rawPhoto);
            if (decoded) {
              const zipRelPath = `files/pohon_${String(globalIndex).padStart(3, '0')}_${category}_${photoIdx + 1}.${decoded.ext}`;
              zip.file(zipRelPath, decoded.bytes);
              resolved.push(zipRelPath);
              totalEmbeddedPhotos += 1;
              return;
            }
          }
          // For KML mode or external HTTP(S) URLs, keep original URI/data-URL
          resolved.push(rawPhoto);
          totalEmbeddedPhotos += 1;
        });
        return resolved;
      };

      const beforeRefs = resolveForOutput(beforePhotos, 'sebelum');
      const afterRefs = resolveForOutput(afterPhotos, 'sesudah');
      const allMediaRefs = [...beforeRefs, ...afterRefs];

      const isConstruction = tree.itemCategory === 'konstruksi';
      const treeDateShort = formatDateKeyShort(extractTreeDateKey(tree));
      const waktuDisplay = formatTimeDisplay(tree.waktu);
      const placemarkName = `${globalIndex}. ${tree.pohon} (${isDone ? 'Sudah Eksekusi' : 'Belum Eksekusi'})`;

      const descriptionHtml = `
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#0f172a;max-width:420px;line-height:1.45;">
          <div style="padding:10px 12px;background:#0f172a;color:#ffffff;border-radius:8px 8px 0 0;">
            <div style="font-size:14px;font-weight:bold;">${isConstruction ? '🏗️' : '🌳'} ${escapeHtml(tree.pohon)}</div>
            <div style="font-size:11px;color:#94a3b8;margin-top:2px;">${escapeHtml(tree.penyulang)} · ${escapeHtml(tree.section)}</div>
          </div>
          <div style="padding:10px 12px;border:1px solid #cbd5e1;border-top:none;border-radius:0 0 8px 8px;background:#ffffff;">
            <div style="margin-bottom:8px;">
              <span style="display:inline-block;padding:3px 8px;border-radius:999px;font-size:11px;font-weight:bold;color:${statusBadgeColor};background:${statusBgColor};border:1px solid ${statusBadgeColor};">
                ${escapeHtml(tree.keteranganEksekusi)}
              </span>
            </div>
            <table style="width:100%;border-collapse:collapse;font-size:11.5px;">
              <tr><td style="padding:3px 6px 3px 0;color:#475569;font-weight:bold;width:110px;">Kategori</td><td style="padding:3px 0;">${isConstruction ? 'Konstruksi Tiang &amp; Jaringan' : 'Pohon ROW'}</td></tr>
              <tr><td style="padding:3px 6px 3px 0;color:#475569;font-weight:bold;">Tanggal &amp; Jam</td><td style="padding:3px 0;">${escapeHtml(waktuDisplay)} (${escapeHtml(treeDateShort)})</td></tr>
              <tr><td style="padding:3px 6px 3px 0;color:#475569;font-weight:bold;">Penyulang</td><td style="padding:3px 0;">${escapeHtml(tree.penyulang)}</td></tr>
              <tr><td style="padding:3px 6px 3px 0;color:#475569;font-weight:bold;">Section</td><td style="padding:3px 0;">${escapeHtml(tree.section)}</td></tr>
              <tr><td style="padding:3px 6px 3px 0;color:#475569;font-weight:bold;">Inspektor</td><td style="padding:3px 0;">${escapeHtml(tree.inspektor)}</td></tr>
              <tr><td style="padding:3px 6px 3px 0;color:#475569;font-weight:bold;">Eksekutor</td><td style="padding:3px 0;">${escapeHtml(tree.eksekutor)}</td></tr>
              <tr><td style="padding:3px 6px 3px 0;color:#475569;font-weight:bold;">Koordinat</td><td style="padding:3px 0;font-family:monospace;">${lat.toFixed(6)}, ${lng.toFixed(6)}</td></tr>
              ${tree.catatan ? `<tr><td style="padding:3px 6px 3px 0;color:#475569;font-weight:bold;vertical-align:top;">Catatan</td><td style="padding:3px 0;">${escapeHtml(tree.catatan)}</td></tr>` : ''}
            </table>
            ${buildPhotoGalleryHtml(isConstruction ? 'Eviden Sebelum Pekerjaan' : 'Eviden Sebelum Rabas', '#b45309', beforeRefs)}
            ${buildPhotoGalleryHtml(isConstruction ? 'Eviden Sesudah Pekerjaan' : 'Eviden Sesudah Rabas', '#047857', afterRefs)}
          </div>
        </div>
      `.trim();

      const extendedFields: Array<[string, string]> = [
        ['id', tree.id],
        ['itemCategory', isConstruction ? 'konstruksi' : 'pohon'],
        ['waktu', tree.waktu || ''],
        ['penyulang', tree.penyulang || ''],
        ['section', tree.section || ''],
        ['pohon', tree.pohon || ''],
        ['inspektor', tree.inspektor || ''],
        ['eksekutor', tree.eksekutor || ''],
        ['keteranganEksekusi', tree.keteranganEksekusi || ''],
        ['catatan', tree.catatan || ''],
        ['latitude', lat.toFixed(6)],
        ['longitude', lng.toFixed(6)],
        ['jumlahFotoSebelum', String(beforeRefs.length)],
        ['jumlahFotoSesudah', String(afterRefs.length)]
      ];

      if (allMediaRefs.length > 0 && zip) {
        extendedFields.push(['gx_media_links', allMediaRefs.join(' ')]);
      }

      const extendedDataXml = extendedFields
        .map(
          ([key, val]) =>
            `        <Data name="${escapeXml(key)}"><value>${escapeXml(val)}</value></Data>`
        )
        .join('\n');

      return `      <Placemark>
        <name>${escapeXml(placemarkName)}</name>
        <styleUrl>${styleId}</styleUrl>
        <description><![CDATA[${descriptionHtml}]]></description>
        <ExtendedData>
${extendedDataXml}
        </ExtendedData>
        <Point>
          <coordinates>${lng.toFixed(6)},${lat.toFixed(6)},0</coordinates>
        </Point>
      </Placemark>`;
    }).join('\n');

    return `    <Folder>
      <name>${escapeXml(feederName)} (${feederItems.length} titik)</name>
${placemarksXml}
    </Folder>`;
  }).join('\n');

  const docDescription =
    `Rekap Pekerjaan Harian Inspeksi ROW - PT PLN (Persero) ULP Baguala\n` +
    `Periode: ${dateLabel}\n` +
    `Total Titik Pohon: ${recap.total} (Sudah Eksekusi: ${recap.sudahCount}, Belum Eksekusi: ${recap.belumCount})\n` +
    `Total Foto Eviden: ${totalEmbeddedPhotos}`;

  const kmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Document>
    <name>${escapeXml(docTitle)}</name>
    <description>${escapeXml(docDescription)}</description>
    <Style id="tree-sudah-style">
      <IconStyle>
        <color>ff4ade80</color>
        <scale>1.1</scale>
        <Icon>
          <href>http://maps.google.com/mapfiles/kml/paddle/grn-circle.png</href>
        </Icon>
        <hotSpot x="0.5" y="0" xunits="fraction" yunits="fraction"/>
      </IconStyle>
      <LabelStyle>
        <color>ff80de4a</color>
        <scale>0.85</scale>
      </LabelStyle>
    </Style>
    <Style id="tree-belum-style">
      <IconStyle>
        <color>ff1e9eff</color>
        <scale>1.1</scale>
        <Icon>
          <href>http://maps.google.com/mapfiles/kml/paddle/orange-circle.png</href>
        </Icon>
        <hotSpot x="0.5" y="0" xunits="fraction" yunits="fraction"/>
      </IconStyle>
      <LabelStyle>
        <color>ff249eff</color>
        <scale>0.85</scale>
      </LabelStyle>
    </Style>
${folderXmlBlocks}
  </Document>
</kml>`;

  const datePart = selectedDate === 'ALL' ? 'Semua_Tanggal' : selectedDate;
  const filterParts: string[] = [];
  if (eksekutorFilter !== 'ALL') filterParts.push(sanitizeFileSlug(eksekutorFilter));
  if (feederFilter !== 'ALL') filterParts.push(sanitizeFileSlug(feederFilter));
  const suffix = filterParts.length > 0 ? `_${filterParts.join('_')}` : '';
  const fileName = `Rekap_Pohon_ROW_${datePart}${suffix}.${format}`;

  let blob: Blob;
  if (zip) {
    zip.file('doc.kml', kmlContent);
    blob = await zip.generateAsync({
      type: 'blob',
      mimeType: 'application/vnd.google-earth.kmz',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 }
    });
  } else {
    blob = new Blob([kmlContent], {
      type: 'application/vnd.google-earth.kml+xml;charset=utf-8'
    });
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);

  return {
    fileName,
    pointsCount: recap.items.length,
    photosCount: totalEmbeddedPhotos
  };
}
