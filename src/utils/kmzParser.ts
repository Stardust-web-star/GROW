import JSZip from 'jszip';
import {
  PoleData,
  CableSpan,
  KmzCableRoute,
  KmzParseResult,
  ClearanceStatus,
  PhysicalCondition,
  PoleType,
  RowTreeInspection
} from '../types';

const MAX_EVIDENCE_PHOTOS_PER_POINT = 5;
const MAX_COMPRESSED_PHOTO_CHARS = 110000;

const ICON_URL_EXCLUSIONS = [
  'maps.google.com/mapfiles',
  'maps.gstatic.com/mapfiles',
  'earth.google.com/images',
  'www.gstatic.com/mapspro',
  '/mapfiles/kml/',
  'pushpin',
  'paddle',
  'kml-icons',
  'placemark_circle',
  'shaded_dot'
];

function isIgnoredPinIconUrl(ref: string): boolean {
  const lower = ref.toLowerCase();
  return ICON_URL_EXCLUSIONS.some((pattern) => lower.includes(pattern));
}

function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function getDescriptionHtml(pm: Element): string {
  const descEl = pm.querySelector('description');
  if (!descEl) return '';
  const textContent = descEl.textContent?.trim() || '';
  if (textContent && (textContent.includes('<') || textContent.includes('&lt;'))) {
    return decodeHtmlEntities(textContent);
  }
  try {
    const serialized = Array.from(descEl.childNodes)
      .map((node) => new XMLSerializer().serializeToString(node))
      .join('')
      .trim();
    const candidate = serialized || textContent;
    return decodeHtmlEntities(candidate);
  } catch {
    return decodeHtmlEntities(textContent);
  }
}

function extractImageRefsFromElement(pm: Element, descHtml: string): string[] {
  const refs: string[] = [];
  const seen = new Set<string>();

  const pushRef = (raw?: string | null) => {
    if (!raw) return;
    const trimmed = raw.trim().replace(/^['"]|['"]$/g, '');
    if (!trimmed) return;
    if (trimmed.startsWith('#') || trimmed.startsWith('javascript:')) return;
    if (isIgnoredPinIconUrl(trimmed)) return;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      refs.push(trimmed);
    }
  };

  // 1. Parse <img src="..."> in description HTML (CDATA or raw HTML)
  if (descHtml) {
    const imgDoubleQuoteRegex = /<img\b[^>]*?\bsrc\s*=\s*"([^"]+)"/gi;
    const imgSingleQuoteRegex = /<img\b[^>]*?\bsrc\s*=\s*'([^']+)'/gi;
    const imgUnquotedRegex = /<img\b[^>]*?\bsrc\s*=\s*([^\s"'<>]+)/gi;

    let match: RegExpExecArray | null;
    while ((match = imgDoubleQuoteRegex.exec(descHtml)) !== null) pushRef(match[1]);
    while ((match = imgSingleQuoteRegex.exec(descHtml)) !== null) pushRef(match[1]);
    while ((match = imgUnquotedRegex.exec(descHtml)) !== null) pushRef(match[1]);

    // Also <a href="...jpg|png|webp|..."> inside description
    const linkRegex = /<a\b[^>]*?\bhref\s*=\s*["']([^"']+\.(?:jpe?g|png|webp|gif|bmp)(?:\?[^"']*)?)["']/gi;
    while ((match = linkRegex.exec(descHtml)) !== null) pushRef(match[1]);

    // Also inline data:image base64 strings anywhere in description
    const dataUriRegex = /data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/gi;
    while ((match = dataUriRegex.exec(descHtml)) !== null) pushRef(match[0]);
  }

  // 2. Parse <ExtendedData> (<Data name="..."> and <SimpleData name="...">)
  const dataNodes = Array.from(pm.querySelectorAll('ExtendedData Data, ExtendedData SimpleData'));
  for (const node of dataNodes) {
    const attrName = (node.getAttribute('name') || '').trim().toLowerCase();
    const valueEl = node.tagName.toLowerCase() === 'data' ? node.querySelector('value') : node;
    const rawVal = valueEl?.textContent?.trim() || '';
    if (!rawVal) continue;

    if (attrName === 'gx_media_links' || attrName.includes('media_link')) {
      rawVal.split(/\s+/).forEach((part) => pushRef(part));
      continue;
    }

    const isPhotoFieldName = /(photo|foto|image|img|eviden|picture|pic|lampiran|media|attachment|gambar)/i.test(attrName);
    const looksLikeImageValue =
      rawVal.startsWith('data:image/') ||
      /\.(jpe?g|png|webp|gif|bmp)(\?.*)?$/i.test(rawVal);

    if (isPhotoFieldName || looksLikeImageValue) {
      if (rawVal.startsWith('data:image/')) {
        pushRef(rawVal);
      } else {
        rawVal
          .split(/[\r\n,;]+|\s+(?=https?:\/\/|files\/|images\/)/i)
          .forEach((part) => pushRef(part));
      }
    }
  }

  // 3. Parse <gx:Carousel> / <PhotoOverlay> / local <Icon><href> attached directly on Placemark
  const iconHrefs = Array.from(pm.querySelectorAll('Icon > href, gx\\:Image > gx\\:href, PhotoOverlay Icon > href'));
  for (const hrefEl of iconHrefs) {
    const href = hrefEl.textContent?.trim();
    if (!href) continue;
    const isLocalImg = !/^https?:\/\//i.test(href) && /\.(jpe?g|png|webp|gif|bmp)$/i.test(href);
    const isOverlayImg = pm.tagName.toLowerCase() === 'photooverlay' || !!hrefEl.closest('PhotoOverlay');
    if (isLocalImg || isOverlayImg) {
      pushRef(href);
    }
  }

  return refs;
}

function normalizeZipPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

function buildZipImageIndex(zip: JSZip): {
  exactMap: Map<string, JSZip.JSZipObject>;
  lowerMap: Map<string, JSZip.JSZipObject>;
  basenameMap: Map<string, JSZip.JSZipObject>;
  allImages: Array<{ path: string; basenameStem: string; entry: JSZip.JSZipObject }>;
} {
  const exactMap = new Map<string, JSZip.JSZipObject>();
  const lowerMap = new Map<string, JSZip.JSZipObject>();
  const basenameMap = new Map<string, JSZip.JSZipObject>();
  const allImages: Array<{ path: string; basenameStem: string; entry: JSZip.JSZipObject }> = [];

  zip.forEach((relativePath, entry) => {
    if (entry.dir) return;
    if (!/\.(jpe?g|png|webp|gif|bmp)$/i.test(relativePath)) return;

    const norm = normalizeZipPath(relativePath);
    const lower = norm.toLowerCase();
    exactMap.set(norm, entry);
    lowerMap.set(lower, entry);

    try {
      const decoded = normalizeZipPath(decodeURIComponent(norm));
      exactMap.set(decoded, entry);
      lowerMap.set(decoded.toLowerCase(), entry);
    } catch {
      // ignore invalid URI encoding
    }

    const base = lower.split('/').pop() || lower;
    if (!basenameMap.has(base)) {
      basenameMap.set(base, entry);
    }

    const stem = base.replace(/\.[^.]+$/, '');
    if (!isIgnoredPinIconUrl(lower) && !lower.startsWith('icons/')) {
      allImages.push({ path: lower, basenameStem: stem, entry });
    }
  });

  return { exactMap, lowerMap, basenameMap, allImages };
}

function lookupZipEntry(
  ref: string,
  kmlDirPrefix: string,
  index: ReturnType<typeof buildZipImageIndex>
): JSZip.JSZipObject | undefined {
  const cleaned = normalizeZipPath(ref.split('?')[0].split('#')[0]);
  const candidates = [cleaned, kmlDirPrefix ? `${kmlDirPrefix}${cleaned}` : cleaned];
  try {
    const decoded = normalizeZipPath(decodeURIComponent(cleaned));
    candidates.push(decoded);
    if (kmlDirPrefix) candidates.push(`${kmlDirPrefix}${decoded}`);
  } catch {
    // ignore
  }

  for (const c of candidates) {
    const exact = index.exactMap.get(c);
    if (exact) return exact;
    const lower = index.lowerMap.get(c.toLowerCase());
    if (lower) return lower;
  }

  const base = cleaned.toLowerCase().split('/').pop() || '';
  if (base) {
    return index.basenameMap.get(base);
  }
  return undefined;
}

async function compressImageSourceToDataUrl(
  source: Blob | string,
  maxChars: number = MAX_COMPRESSED_PHOTO_CHARS
): Promise<string | null> {
  if (typeof source === 'string' && source.startsWith('data:image/') && source.length <= maxChars) {
    return source;
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    if (typeof source === 'string') return source;
    return null;
  }

  const objectUrl = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode error'));
      el.src = objectUrl;
    });

    const render = (maxDim: number, quality: number): string => {
      let width = img.naturalWidth || img.width || 800;
      let height = img.naturalHeight || img.height || 600;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.max(1, Math.round((height * maxDim) / width));
          width = maxDim;
        } else {
          width = Math.max(1, Math.round((width * maxDim) / height));
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';
      ctx.drawImage(img, 0, 0, width, height);
      return canvas.toDataURL('image/jpeg', quality);
    };

    const attempts: Array<[number, number]> = [
      [880, 0.72],
      [760, 0.62],
      [640, 0.52],
      [520, 0.42],
      [440, 0.36],
      [360, 0.32]
    ];

    let output = '';
    for (const [dim, q] of attempts) {
      output = render(dim, q);
      if (output && output.length <= maxChars) {
        return output;
      }
    }
    return output && output.length <= 155000 ? output : null;
  } catch {
    return null;
  } finally {
    if (typeof source !== 'string') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function parseKmzOrKmlFile(file: File): Promise<KmzParseResult> {
  const fileName = file.name;
  let kmlText = '';
  let zip: JSZip | null = null;
  let kmlDirPrefix = '';

  if (fileName.toLowerCase().endsWith('.kmz')) {
    zip = await JSZip.loadAsync(file);
    let kmlFile = zip.file('doc.kml');

    if (!kmlFile) {
      const kmlFiles = zip.file(/\.kml$/i);
      if (kmlFiles.length > 0) {
        kmlFile = kmlFiles[0];
      }
    }

    if (!kmlFile) {
      throw new Error('Tidak ditemukan file doc.kml di dalam arsip KMZ ini.');
    }

    const lastSlash = kmlFile.name.lastIndexOf('/');
    kmlDirPrefix = lastSlash >= 0 ? kmlFile.name.slice(0, lastSlash + 1) : '';
    kmlText = await kmlFile.async('string');
  } else if (fileName.toLowerCase().endsWith('.kml')) {
    kmlText = await file.text();
  } else {
    throw new Error('Format file tidak didukung. Harap unggah file .kmz atau .kml dari Google Earth.');
  }

  return parseKmlContentWithAssets(kmlText, fileName, zip, kmlDirPrefix);
}

interface ParsedInternalResult {
  result: KmzParseResult;
  pointImageRefs: string[][];
}

function buildParsedObjectsFromKml(kmlText: string, fileName: string): ParsedInternalResult {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(kmlText, 'text/xml');

  const parseError = xmlDoc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Gagal membaca struktur XML KML. Pastikan file Google Earth valid.');
  }

  // Include both <Placemark> and <PhotoOverlay> elements that have coordinates
  const pointContainers = Array.from(xmlDoc.querySelectorAll('Placemark, PhotoOverlay'));
  const poles: PoleData[] = [];
  const spans: CableSpan[] = [];
  const trees: RowTreeInspection[] = [];
  const cableRoutes: KmzCableRoute[] = [];
  const pointImageRefs: string[][] = [];
  const batchTimestamp = Date.now();
  const nowIso = new Date(batchTimestamp).toISOString();
  let routeCounter = 1;

  let poleCounter = 1;

  pointContainers.forEach((pm) => {
    const nameEl = pm.querySelector('name');
    const pointEl = pm.querySelector('Point coordinates');
    const lineStringEl = pm.querySelector('LineString coordinates');

    // Collect parent <Folder> name for richer feeder/section detection
    let folderName = '';
    let parentEl = pm.parentElement;
    while (parentEl) {
      if (parentEl.tagName.toLowerCase() === 'folder') {
        const directName = Array.from(parentEl.children).find((c) => c.tagName.toLowerCase() === 'name');
        if (directName?.textContent?.trim()) {
          folderName = directName.textContent.trim();
          break;
        }
      }
      parentEl = parentEl.parentElement;
    }

    const rawName = nameEl?.textContent?.trim() || `Tiang KMZ ${poleCounter}`;
    const descHtml = getDescriptionHtml(pm);
    const plainDesc = descHtml
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const imageRefs = extractImageRefsFromElement(pm, descHtml);

    // Handle Point (Pole or Tree candidate)
    if (pointEl && pointEl.textContent) {
      const coordsText = pointEl.textContent.trim();
      const parts = coordsText.split(',');
      if (parts.length >= 2) {
        const lng = parseFloat(parts[0]);
        const lat = parseFloat(parts[1]);

        if (!isNaN(lat) && !isNaN(lng)) {
          const clearance = extractClearanceFromDesc(plainDesc || descHtml);
          const condition = extractConditionFromDesc(plainDesc || descHtml);
          const poleType = extractTypeFromName(rawName);
          const detectedFeeder = detectFeederFromText(`${rawName} ${folderName}`, plainDesc);

          const poleId = generatePoleId(rawName, poleCounter);
          const clearanceStatus = getClearanceStatus(clearance, poleType);
          const isViolation = checkIsRowViolation(clearance, poleType);

          const cleanLocation =
            extractLocationFromDesc(descHtml) ||
            folderName ||
            `Area ${detectedFeeder} (${lat.toFixed(4)}, ${lng.toFixed(4)})`;

          const conciseNote = plainDesc ? ` · ${plainDesc.slice(0, 140)}` : '';

          poles.push({
            id: poleId,
            code: rawName.toUpperCase().replace(/\s+/g, '-'),
            feeder: detectedFeeder,
            type: poleType,
            lat,
            lng,
            locationName: cleanLocation,
            material: 'Beton',
            heightMeters: 12,
            physicalCondition: condition,
            installationYear: 2020,
            lastInspectionDate: new Date().toISOString().split('T')[0],
            clearanceDistanceMeters: clearance,
            clearanceStatus: clearanceStatus,
            clearanceObject: isViolation ? 'Pohon Kelapa/Pala / Bangunan' : 'Bebas',
            spkStatus: isViolation || condition !== 'Baik' ? 'SPK Diterbitkan' : 'Belum SPK',
            notes: `Tiang ${poleType} (${rawName}) - Jalur ${detectedFeeder}${conciseNote}`,
            inspectionHistory: [
              {
                id: `INS-KMZ-${poleCounter}`,
                poleId: poleId,
                date: new Date().toISOString().split('T')[0],
                inspector: 'Sistem Ekstraksi KMZ Auto',
                condition: condition,
                cableClearanceMeters: clearance,
                clearanceObject: isViolation ? 'Pohon / Bangunan Terdeteksi' : 'Bebas',
                actionTaken: 'Import File KMZ Google Earth',
                notes: `Berhasil diproses dari file ${fileName}${conciseNote}`
              }
            ],
            kmlSource: fileName
          });

          const lowerCombined = `${rawName} ${plainDesc}`.toLowerCase();
          const isAlreadyExecuted =
            lowerCombined.includes('sudah eksekusi') ||
            lowerCombined.includes('sudah rabas') ||
            lowerCombined.includes('selesai');

          // Build clear tree label (combine short code/number with description like "19 — P.kelapa")
          const cleanName = nameEl?.textContent?.trim() || `Pohon ROW ${poleCounter}`;
          const isShortLabel = cleanName.length <= 16;
          const hasUsefulShortDesc =
            plainDesc.length > 0 &&
            plainDesc.length <= 64 &&
            !plainDesc.toLowerCase().startsWith('http') &&
            plainDesc.toLowerCase() !== cleanName.toLowerCase();
          const treeTitle = (isShortLabel && hasUsefulShortDesc ? `${cleanName} — ${plainDesc}` : cleanName).slice(0, 128);

          trees.push({
            id: `TREE-KMZ-${batchTimestamp}-${String(poleCounter).padStart(3, '0')}`,
            waktu: nowIso,
            penyulang: detectedFeeder,
            section: cleanLocation.slice(0, 256),
            pohon: treeTitle,
            lat,
            lng,
            evidenSebelumList: [],
            evidenSesudahList: [],
            inspektor: 'Inspektor 1',
            eksekutor: 'Tim Putih',
            keteranganEksekusi: isAlreadyExecuted ? 'Sudah Eksekusi' : 'Belum Eksekusi',
            catatan: (plainDesc ? `${plainDesc} · File: ${fileName}` : `Diimpor dari ${fileName}`).slice(0, 950),
            createdAt: nowIso,
            updatedAt: nowIso
          });

          pointImageRefs.push(imageRefs);
          poleCounter++;
        }
      }
    }

    // Handle LineString / MultiGeometry LineString (Cable Routes)
    const lineStringEls = Array.from(pm.querySelectorAll('LineString coordinates'));
    for (const lsEl of lineStringEls) {
      if (!lsEl.textContent) continue;
      const lineCoords = lsEl.textContent
        .trim()
        .split(/\s+/)
        .map((token) => {
          const parts = token.split(',');
          if (parts.length < 2) return null;
          const lng = parseFloat(parts[0]);
          const lat = parseFloat(parts[1]);
          if (isNaN(lat) || isNaN(lng)) return null;
          return { lat, lng };
        })
        .filter((pt): pt is { lat: number; lng: number } => pt !== null);

      if (lineCoords.length >= 2) {
        const detectedRouteFeeder = detectFeederFromText(`${rawName} ${folderName}`, plainDesc);
        const upperRouteMeta = `${rawName} ${folderName} ${plainDesc}`.toUpperCase();
        const detectedConductor = upperRouteMeta.includes('MVTIC')
          ? 'MVTIC 3x150 mm²'
          : upperRouteMeta.includes('XLPE')
            ? 'Kabel XLPE 3x150 mm²'
            : upperRouteMeta.includes('AAAC')
              ? 'Kabel AAAC 150 mm²'
              : upperRouteMeta.includes('TIC') || upperRouteMeta.includes('TR')
                ? 'TIC 3x70+1x50'
                : 'AACS 150 mm²';

        cableRoutes.push({
          id: `ROUTE-KMZ-${batchTimestamp}-${String(routeCounter++).padStart(3, '0')}`,
          name: nameEl?.textContent?.trim() || folderName || `Jalur Kabel ${routeCounter - 1}`,
          feeder: detectedRouteFeeder,
          folderName: folderName || undefined,
          conductorType: detectedConductor,
          coordinates: lineCoords,
          description: plainDesc || undefined
        });
      }
    }
  });

  // Automatically construct cable spans connecting adjacent KMZ poles using Nearest-Neighbor topology
  const autoSpans = generateNearestNeighborCableSpans(poles);
  spans.push(...autoSpans);

  return {
    result: {
      fileName,
      poles,
      spans,
      trees,
      cableRoutes,
      photosCount: 0,
      rawKmlText: kmlText
    },
    pointImageRefs
  };
}

async function parseKmlContentWithAssets(
  kmlText: string,
  fileName: string,
  zip: JSZip | null,
  kmlDirPrefix: string
): Promise<KmzParseResult> {
  const { result, pointImageRefs } = buildParsedObjectsFromKml(kmlText, fileName);
  const zipIndex = zip ? buildZipImageIndex(zip) : null;
  const resolvedCache = new Map<string, Promise<string | null>>();

  const resolveSingleRef = (ref: string): Promise<string | null> => {
    const cacheKey = ref.trim();
    const existing = resolvedCache.get(cacheKey);
    if (existing) return existing;

    const promise = (async () => {
      if (cacheKey.startsWith('data:image/')) {
        return await compressImageSourceToDataUrl(cacheKey);
      }
      if (/^https?:\/\//i.test(cacheKey)) {
        return cacheKey.length <= 2048 ? cacheKey : null;
      }
      if (zipIndex) {
        const entry = lookupZipEntry(cacheKey, kmlDirPrefix, zipIndex);
        if (entry) {
          const blob = await entry.async('blob');
          const compressed = await compressImageSourceToDataUrl(blob);
          return compressed;
        }
      }
      return null;
    })();

    resolvedCache.set(cacheKey, promise);
    return promise;
  };

  let totalPhotos = 0;

  // Process points with bounded concurrency (4 at a time)
  const totalPoints = result.poles.length;
  const CONCURRENCY = 4;

  const processIndex = async (idx: number) => {
    const pole = result.poles[idx];
    const tree = result.trees?.[idx];
    let refs = [...(pointImageRefs[idx] || [])];

    // Fallback: if placemark had no explicit image tag, check zip entries matching exact name stem
    if (refs.length === 0 && zipIndex && zipIndex.allImages.length > 0) {
      const cleanNameStem = (pole.code || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const rawNameStem = (tree?.pohon.split('—')[0] || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      const matchEntries = zipIndex.allImages.filter((img) => {
        const stem = img.basenameStem.toLowerCase();
        if (rawNameStem && (stem === rawNameStem || stem.startsWith(`${rawNameStem}_`) || stem.startsWith(`${rawNameStem}-`))) {
          return true;
        }
        if (cleanNameStem && cleanNameStem.length >= 2 && (stem === cleanNameStem || stem.startsWith(`${cleanNameStem}_`))) {
          return true;
        }
        return false;
      });
      refs = matchEntries.slice(0, MAX_EVIDENCE_PHOTOS_PER_POINT).map((m) => m.path);
    }

    if (refs.length === 0) return;

    const resolvedPhotos: string[] = [];
    for (const ref of refs) {
      if (resolvedPhotos.length >= MAX_EVIDENCE_PHOTOS_PER_POINT) break;
      const dataUrlOrUrl = await resolveSingleRef(ref);
      if (dataUrlOrUrl && !resolvedPhotos.includes(dataUrlOrUrl)) {
        resolvedPhotos.push(dataUrlOrUrl);
      }
    }

    if (resolvedPhotos.length > 0) {
      totalPhotos += resolvedPhotos.length;

      pole.photoUrl = resolvedPhotos[0];
      pole.photos = resolvedPhotos;
      if (pole.inspectionHistory && pole.inspectionHistory.length > 0) {
        pole.inspectionHistory[0].photoUrl = resolvedPhotos[0];
      }

      if (tree) {
        tree.evidenSebelumList = resolvedPhotos;
        tree.evidenSebelum = resolvedPhotos[0];
      }
    }
  };

  for (let start = 0; start < totalPoints; start += CONCURRENCY) {
    const batch: Promise<void>[] = [];
    for (let j = start; j < Math.min(start + CONCURRENCY, totalPoints); j++) {
      batch.push(processIndex(j));
    }
    await Promise.all(batch);
  }

  result.photosCount = totalPhotos;
  return result;
}

export function parseKmlContent(kmlText: string, fileName: string = 'Uploaded.kmz'): KmzParseResult {
  return buildParsedObjectsFromKml(kmlText, fileName).result;
}

function generatePoleId(name: string, index: number): string {
  const clean = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length >= 3) {
    return `BGL-KMZ-${clean.substring(0, 5)}-${String(index).padStart(3, '0')}`;
  }
  return `BGL-KMZ-${String(index).padStart(3, '0')}`;
}

function extractTypeFromName(name: string): 'TM' | 'TR' | 'Gardu Trafo' {
  const lower = name.toLowerCase();
  if (lower.includes('gardu') || lower.includes('trafo') || lower.includes('gtt')) return 'Gardu Trafo';
  if (lower.includes('tr') || lower.includes('rendah') || lower.includes('tic')) return 'TR';
  return 'TM'; // Default Tegangan Menengah
}

function extractConditionFromDesc(desc: string): PhysicalCondition {
  const lower = desc.toLowerCase();
  if (lower.includes('kritis') || lower.includes('karat') || lower.includes('patah')) return 'Korosi Kritis';
  if (lower.includes('miring') || lower.includes('retak')) return 'Miring / Retak';
  if (lower.includes('rusak') || lower.includes('perbaikan') || lower.includes('dekat')) return 'Perlu Perbaikan';
  return 'Baik';
}

function extractClearanceFromDesc(desc: string): number {
  const match = desc.match(/(\d+(\.\d+)?)\s*(m|meter)/i);
  if (match) {
    const val = parseFloat(match[1]);
    if (!isNaN(val)) return val;
  }
  // Default safe/good baseline (5.0m - Hijau) until updated by field officer
  return 5.0;
}

export function getMinRowRequirement(type: PoleType): number {
  if (type === 'TR') return 1.0;
  if (type === 'TM' || type === 'Gardu Trafo') return 3.0;
  if (type === 'TT') return 5.0;
  return 3.0;
}

export function checkIsRowViolation(clearance: number, type: PoleType): boolean {
  return clearance < getMinRowRequirement(type);
}

export function getClearanceStatus(clearance: number, type: PoleType = 'TM'): ClearanceStatus {
  if (type === 'TR') {
    if (clearance < 0.5) return 'Bahaya Kritis JTR (<0.5m)';
    if (clearance < 1.0) return 'Pelanggaran ROW JTR (<1.0m)';
    return 'Aman JTR (≥1.0m)';
  } else if (type === 'TT') {
    if (clearance < 3.0) return 'Bahaya Kritis SUTT (<3.0m)';
    if (clearance < 5.0) return 'Pelanggaran ROW SUTT (<5.0m)';
    return 'Aman SUTT (≥5.0m)';
  } else {
    // TM or Gardu Trafo (20kV)
    if (clearance < 1.5) return 'Bahaya Kritis JTM (<1.5m)';
    if (clearance < 3.0) return 'Pelanggaran ROW JTM (<3.0m)';
    return 'Aman JTM (≥3.0m)';
  }
}

export function detectFeederFromText(name: string, desc: string): string {
  const combined = (name + ' ' + desc).toUpperCase();

  if (combined.includes('LATERI 3')) return 'FEEDER LATERI 3';
  if (combined.includes('LATERI 2')) return 'FEEDER LATERI 2';
  if (combined.includes('LATERI 1')) return 'FEEDER LATERI 1';
  if (combined.includes('LATERI 4')) return 'FEEDER LATERI 2';
  if (combined.includes('LATERI') || combined.includes('BGLLTR')) return 'FEEDER LATERI 1';

  if (combined.includes('WAYAME 2')) return 'FEEDER WAYAME 2';
  if (combined.includes('WAYAME 1') || combined.includes('WAYAMME 1')) return 'FEEDER WAYAME 1';
  if (combined.includes('WAYAME') || combined.includes('BGLWYM') || combined.includes('POKA') || combined.includes('WAILELA')) return 'FEEDER WAYAME 1';

  if (combined.includes('WAIHERU 3') || combined.includes('WAIHERU3')) return 'FEEDER WAIHERU 3';
  if (combined.includes('WAIHERU 2')) return 'FEEDER WAIHERU 2';
  if (combined.includes('WAIHERU 1')) return 'FEEDER WAIHERU 1';
  if (combined.includes('WAIHERU') || combined.includes('BGLWHR') || combined.includes('NANIA')) return 'FEEDER WAIHERU 1';

  if (combined.includes('BANDARA 2')) return 'FEEDER BANDARA 2';
  if (combined.includes('BANDARA 1')) return 'FEEDER BANDARA 1';
  if (combined.includes('BANDARA') || combined.includes('LAHA') || combined.includes('BGLBND')) return 'FEEDER BANDARA 1';

  if (combined.includes('HUTUMURI') || combined.includes('RUTONG') || combined.includes('WAILIHA') || combined.includes('BGLHTM')) return 'FEEDER HUTUMURI';
  if (combined.includes('ALLANG') || combined.includes('BGLALG')) return 'FEEDER ALLANG';

  if (combined.includes('GALALA 2')) return 'FEEDER GALALA 2';
  if (combined.includes('GALALA 1')) return 'FEEDER GALALA 1';
  if (combined.includes('GALALA') || combined.includes('BGLGLL')) return 'FEEDER GALALA 1';

  if (combined.includes('KARPAN') || combined.includes('BGLKRP')) return 'FEEDER KARPAN 1';
  if (combined.includes('MVTIC 2')) return 'FEEDER MVTIC 2';
  if (combined.includes('MVTIC 1') || combined.includes('MVTIC')) return 'FEEDER MVTIC 1';
  if (combined.includes('RIJALI') || combined.includes('BGLRJL')) return 'FEEDER RIJALI';
  if (combined.includes('PASSO') || combined.includes('BGLPSS') || combined.includes('TRANSIT')) return 'FEEDER PASSO';

  return 'FEEDER PASSO';
}

function extractLocationFromDesc(desc: string): string | null {
  // Check for HTML table tags like <td>streetaddr</td><td>...</td>
  const streetMatch = desc.match(/<td>(streetaddr|formatteda|sa|city)<\/td>\s*<td>([^<]+)<\/td>/i);
  if (streetMatch && streetMatch[2]) {
    const val = streetMatch[2].trim();
    if (val && !val.includes('<Null>')) {
      return `Jl. ${val}`;
    }
  }

  const lines = desc.split('\n');
  for (const line of lines) {
    const clean = line.replace(/<[^>]*>/g, '').trim();
    if (
      clean.toLowerCase().includes('jl') ||
      clean.toLowerCase().includes('jalan') ||
      clean.toLowerCase().includes('desa') ||
      clean.toLowerCase().includes('passo') ||
      clean.toLowerCase().includes('baguala')
    ) {
      return clean;
    }
  }
  return null;
}

export function calculateHaversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000; // Earth radius in meters
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function normalizeFeederKey(feeder?: string): string {
  return (feeder || 'FEEDER PASSO').trim().replace(/\s+/g, ' ').toUpperCase();
}

function getPolePairCanonicalKey(idA: string, idB: string): string {
  const a = (idA || '').trim().toLowerCase();
  const b = (idB || '').trim().toLowerCase();
  return a < b ? `${a}<->${b}` : `${b}<->${a}`;
}

export interface RealignCableOptions {
  /** Maximum distance (m) for primary urban/branch MST pass (default 250m) */
  primaryMaxDistanceMeters?: number;
  /** Maximum distance (m) for secondary highway/riser gap bridging pass between endpoints (default 480m) */
  bridgeMaxDistanceMeters?: number;
  /** Prefix for newly created span IDs when no existing span matches the pole pair */
  idPrefix?: string;
}

/**
 * Generates or realigns cable spans strictly between poles of the SAME feeder using a
 * Two-Stage Planar Kruskal Minimum Spanning Tree (MST):
 *  - Stage 1 (<= 250m): Connects all pole chains & clean T-junctions (degree <= 4) with ZERO cycles/triangles.
 *  - Stage 2 (250m..480m): Bridges disconnected highway/riser segments only between endpoints (deg <= 1),
 *    then rescues any still-stranded deg-0 poles within 480m without creating cross-bay jumps.
 * Preserves existing span IDs, inspection conditions, ROW clearances, and evidence photos for matched pole pairs.
 */
export function realignCableSpansByFeeder(
  poles: PoleData[],
  existingSpans: CableSpan[] = [],
  options: RealignCableOptions = {}
): CableSpan[] {
  const PRIMARY_MAX_M = options.primaryMaxDistanceMeters ?? 250;
  const BRIDGE_MAX_M = options.bridgeMaxDistanceMeters ?? 480;
  const MAX_DEGREE = 4; // Allows clean T-junctions (deg 3) and rare 4-way intersections without triangles
  const idPrefix = options.idPrefix || 'SPAN-AUTO';

  if (!poles || poles.length < 2) return [];

  // Map both pole.id and pole.code -> canonical pole.id for matching existing spans
  const aliasToPoleId = new Map<string, string>();
  poles.forEach((p) => {
    if (p.id) aliasToPoleId.set(p.id.trim().toLowerCase(), p.id);
    if (p.code) aliasToPoleId.set(p.code.trim().toLowerCase(), p.id);
  });

  // Index existing spans by canonical pole-pair key (prefer spans with photos/notes/inspections)
  const existingSpanByPair = new Map<string, CableSpan>();
  const usedIds = new Set<string>();
  const scoreSpanRichness = (s: CableSpan): number => {
    let score = 0;
    if (s.photoUrl || (Array.isArray(s.photos) && s.photos.length > 0)) score += 100;
    if (s.autoCriticalByTree) score += 50;
    if (s.hasViolation) score += 20;
    if (s.cableCondition && s.cableCondition !== 'Baik') score += 15;
    if (s.notes) score += 10;
    if (s.id && !s.id.startsWith('SPAN-AUTO')) score += 5;
    return score;
  };

  for (const s of existingSpans) {
    if (s.id) usedIds.add(s.id);
    const resolvedFrom = aliasToPoleId.get((s.fromPoleId || '').trim().toLowerCase());
    const resolvedTo = aliasToPoleId.get((s.toPoleId || '').trim().toLowerCase());
    if (!resolvedFrom || !resolvedTo || resolvedFrom === resolvedTo) continue;
    const pairKey = getPolePairCanonicalKey(resolvedFrom, resolvedTo);
    const prev = existingSpanByPair.get(pairKey);
    if (!prev || scoreSpanRichness(s) > scoreSpanRichness(prev)) {
      existingSpanByPair.set(pairKey, s);
    }
  }

  // Group poles strictly by normalized feeder name
  const polesByFeeder = new Map<string, { displayName: string; list: PoleData[] }>();
  for (const p of poles) {
    const key = normalizeFeederKey(p.feeder);
    const existing = polesByFeeder.get(key);
    if (existing) {
      existing.list.push(p);
    } else {
      polesByFeeder.set(key, {
        displayName: (p.feeder || 'FEEDER PASSO').trim() || 'FEEDER PASSO',
        list: [p]
      });
    }
  }

  const spans: CableSpan[] = [];
  let spanIdCounter = 1;
  const nextAutoId = (): string => {
    let candidate = `${idPrefix}-${spanIdCounter++}`;
    while (usedIds.has(candidate)) {
      candidate = `${idPrefix}-${spanIdCounter++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  polesByFeeder.forEach(({ displayName, list: feederPoles }) => {
    const n = feederPoles.length;
    if (n < 2) return;

    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (x: number): number => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };

    const degrees = new Array<number>(n).fill(0);
    const emittedPairs = new Set<string>();

    interface CandidateEdge {
      i: number;
      j: number;
      dist: number;
    }
    const candidateEdges: CandidateEdge[] = [];

    for (let i = 0; i < n; i++) {
      const pi = feederPoles[i];
      for (let j = i + 1; j < n; j++) {
        const pj = feederPoles[j];
        const dist = calculateHaversineDistanceMeters(pi.lat, pi.lng, pj.lat, pj.lng);
        if (dist <= BRIDGE_MAX_M) {
          candidateEdges.push({ i, j, dist });
        }
      }
    }

    // Sort shortest edges first for planar Kruskal MST
    candidateEdges.sort((a, b) => a.dist - b.dist);

    const addSpanEdge = (i: number, j: number, dist: number) => {
      const p1 = feederPoles[i];
      const p2 = feederPoles[j];
      const ri = find(i);
      const rj = find(j);
      parent[ri] = rj;
      degrees[i]++;
      degrees[j]++;

      const pairKey = getPolePairCanonicalKey(p1.id, p2.id);
      if (emittedPairs.has(pairKey)) return;
      emittedPairs.add(pairKey);

      const lengthMeters = Math.max(1, Math.round(dist));
      const matchedExisting = existingSpanByPair.get(pairKey);

      if (matchedExisting) {
        spans.push({
          ...matchedExisting,
          fromPoleId: p1.id,
          toPoleId: p2.id,
          feeder: p1.feeder || displayName,
          lengthMeters
        });
        return;
      }

      const minClearance = Math.min(
        p1.clearanceDistanceMeters ?? 5.0,
        p2.clearanceDistanceMeters ?? 5.0
      );
      const defaultConductor =
        p1.type === 'TR' && p2.type === 'TR' ? 'TIC 3x70+1x50' : 'AACS 150 mm²';

      spans.push({
        id: nextAutoId(),
        fromPoleId: p1.id,
        toPoleId: p2.id,
        feeder: p1.feeder || displayName,
        conductorType: defaultConductor,
        lengthMeters,
        clearanceMeters: minClearance,
        treeDistanceMeters: minClearance,
        buildingDistanceMeters: 5.0,
        cableCondition: 'Baik',
        hasViolation: minClearance < 3.0,
        violationType: minClearance < 3.0 ? 'Pohon (<3m)' : undefined
      });
    };

    // Stage 1: Primary pole-to-pole & T-junction MST within PRIMARY_MAX_M (<= 250m)
    for (const { i, j, dist } of candidateEdges) {
      if (dist > PRIMARY_MAX_M) break;
      if (find(i) !== find(j) && degrees[i] < MAX_DEGREE && degrees[j] < MAX_DEGREE) {
        addSpanEdge(i, j, dist);
      }
    }

    // Stage 2A: Bridge remaining disconnected highway/riser gaps (250m..480m) strictly endpoint-to-endpoint (deg <= 1)
    for (const { i, j, dist } of candidateEdges) {
      if (dist <= PRIMARY_MAX_M) continue;
      if (find(i) !== find(j) && degrees[i] <= 1 && degrees[j] <= 1) {
        addSpanEdge(i, j, dist);
      }
    }

    // Stage 2B: Rescue any still-stranded deg-0 poles within BRIDGE_MAX_M by connecting to closest same-feeder component
    for (const { i, j, dist } of candidateEdges) {
      if (dist <= PRIMARY_MAX_M) continue;
      if (find(i) !== find(j) && (degrees[i] === 0 || degrees[j] === 0) && degrees[i] < MAX_DEGREE && degrees[j] < MAX_DEGREE) {
        addSpanEdge(i, j, dist);
      }
    }
  });

  return spans;
}

/**
 * Generates cable spans strictly between adjacent poles of the SAME feeder line.
 * Uses Two-Stage Planar Kruskal MST so cables follow road paths cleanly without triangles or stranded poles.
 */
export function generateNearestNeighborCableSpans(
  poles: PoleData[],
  existingSpans: CableSpan[] = []
): CableSpan[] {
  return realignCableSpansByFeeder(poles, existingSpans, { idPrefix: 'SPAN-AUTO' });
}

export interface RouteSnapSummary {
  routeId: string;
  routeName: string;
  feeder: string;
  totalRouteMeters: number;
  matchedPolesCount: number;
  generatedSpansCount: number;
}

export interface SnapCableRoutesOptions {
  feederOverride?: string;
  conductorOverride?: string;
  snapToleranceMeters?: number;
  existingSpans?: CableSpan[];
}

export interface SnapCableRoutesResult {
  spans: CableSpan[];
  connectedPoleIds: string[];
  affectedFeeders: string[];
  routeSummaries: RouteSnapSummary[];
  unmatchedRoutesCount: number;
}

function projectPointOntoPolyline(
  lat: number,
  lng: number,
  coords: Array<{ lat: number; lng: number }>,
  cumDist: number[]
): { distMeters: number; progressMeters: number } {
  const mPerDegLat = 111320;
  const cosLat = Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  const mPerDegLng = 111320 * cosLat;

  let bestDistMeters = Infinity;
  let bestProgressMeters = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const ax = 0;
    const ay = 0;
    const bx = (b.lng - a.lng) * mPerDegLng;
    const by = (b.lat - a.lat) * mPerDegLat;
    const px = (lng - a.lng) * mPerDegLng;
    const py = (lat - a.lat) * mPerDegLat;

    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    const t = abLenSq > 0 ? Math.max(0, Math.min(1, (px * abx + py * aby) / abLenSq)) : 0;

    const projX = ax + t * abx;
    const projY = ay + t * aby;
    const dx = px - projX;
    const dy = py - projY;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist < bestDistMeters) {
      bestDistMeters = dist;
      const segLen = (cumDist[i + 1] ?? cumDist[i]) - cumDist[i];
      bestProgressMeters = cumDist[i] + t * segLen;
    }
  }

  return { distMeters: bestDistMeters, progressMeters: bestProgressMeters };
}

/**
 * Matches KML/KMZ LineString cable routes onto existing poles by proximity and route order,
 * preserving existing span inspection metadata and enforcing clean feeder alignment.
 */
export function snapCableRoutesToPoles(
  routes: KmzCableRoute[],
  poles: PoleData[],
  options: SnapCableRoutesOptions = {}
): SnapCableRoutesResult {
  const toleranceMeters = Math.max(5, options.snapToleranceMeters ?? 55);
  const feederOverride = options.feederOverride && options.feederOverride !== 'AUTO' ? options.feederOverride : undefined;
  const conductorOverride =
    options.conductorOverride && options.conductorOverride !== 'AUTO' ? options.conductorOverride : undefined;
  const existingSpans = options.existingSpans || [];

  if (!routes.length || poles.length < 2) {
    return {
      spans: [],
      connectedPoleIds: [],
      affectedFeeders: [],
      routeSummaries: routes.map((r) => ({
        routeId: r.id,
        routeName: r.name,
        feeder: feederOverride || r.feeder || 'FEEDER PASSO',
        totalRouteMeters: 0,
        matchedPolesCount: 0,
        generatedSpansCount: 0
      })),
      unmatchedRoutesCount: routes.length
    };
  }

  const aliasToPoleId = new Map<string, string>();
  poles.forEach((p) => {
    if (p.id) aliasToPoleId.set(p.id.trim().toLowerCase(), p.id);
    if (p.code) aliasToPoleId.set(p.code.trim().toLowerCase(), p.id);
  });

  const existingSpanByPair = new Map<string, CableSpan>();
  const usedIds = new Set<string>();
  for (const s of existingSpans) {
    if (s.id) usedIds.add(s.id);
    const fromId = aliasToPoleId.get((s.fromPoleId || '').trim().toLowerCase());
    const toId = aliasToPoleId.get((s.toPoleId || '').trim().toLowerCase());
    if (!fromId || !toId || fromId === toId) continue;
    const key = getPolePairCanonicalKey(fromId, toId);
    if (!existingSpanByPair.has(key)) {
      existingSpanByPair.set(key, s);
    }
  }

  let autoCounter = 1;
  const nextSpanId = (): string => {
    let candidate = `SPAN-KMZ-${Date.now().toString(36).toUpperCase()}-${autoCounter++}`;
    while (usedIds.has(candidate)) {
      candidate = `SPAN-KMZ-${Date.now().toString(36).toUpperCase()}-${autoCounter++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  const emittedPairs = new Set<string>();
  const spans: CableSpan[] = [];
  const connectedPoleSet = new Set<string>();
  const affectedFeederSet = new Set<string>();
  const routeSummaries: RouteSnapSummary[] = [];
  let unmatchedRoutesCount = 0;

  for (const route of routes) {
    const coords = route.coordinates || [];
    if (coords.length < 2) {
      unmatchedRoutesCount++;
      routeSummaries.push({
        routeId: route.id,
        routeName: route.name,
        feeder: feederOverride || route.feeder || 'FEEDER PASSO',
        totalRouteMeters: 0,
        matchedPolesCount: 0,
        generatedSpansCount: 0
      });
      continue;
    }

    const cumDist: number[] = [0];
    for (let i = 0; i < coords.length - 1; i++) {
      const seg = calculateHaversineDistanceMeters(
        coords[i].lat,
        coords[i].lng,
        coords[i + 1].lat,
        coords[i + 1].lng
      );
      cumDist.push(cumDist[i] + seg);
    }
    const totalRouteMeters = cumDist[cumDist.length - 1] || 0;

    const targetFeeder =
      feederOverride ||
      route.feeder ||
      detectFeederFromText(`${route.name} ${route.folderName || ''}`, route.description || '');
    const targetFeederKey = normalizeFeederKey(targetFeeder);

    const sameFeederPoles = poles.filter((p) => normalizeFeederKey(p.feeder) === targetFeederKey);
    const candidatePool = feederOverride
      ? sameFeederPoles
      : sameFeederPoles.length >= 2
        ? sameFeederPoles
        : poles;

    const matched: Array<{ pole: PoleData; distMeters: number; progressMeters: number }> = [];
    for (const pole of candidatePool) {
      const proj = projectPointOntoPolyline(pole.lat, pole.lng, coords, cumDist);
      if (proj.distMeters <= toleranceMeters) {
        matched.push({ pole, distMeters: proj.distMeters, progressMeters: proj.progressMeters });
      }
    }

    matched.sort((a, b) => a.progressMeters - b.progressMeters || a.distMeters - b.distMeters);

    const orderedPoles: PoleData[] = [];
    for (const item of matched) {
      if (orderedPoles.length === 0 || orderedPoles[orderedPoles.length - 1].id !== item.pole.id) {
        orderedPoles.push(item.pole);
      }
    }

    let generatedSpansCount = 0;
    const effectiveFeeder =
      feederOverride ||
      orderedPoles[0]?.feeder ||
      targetFeeder;

    for (let i = 0; i < orderedPoles.length - 1; i++) {
      const p1 = orderedPoles[i];
      const p2 = orderedPoles[i + 1];
      if (!p1 || !p2 || p1.id === p2.id) continue;

      const distMeters = calculateHaversineDistanceMeters(p1.lat, p1.lng, p2.lat, p2.lng);
      if (distMeters > Math.max(480, toleranceMeters * 8)) continue;

      const pairKey = getPolePairCanonicalKey(p1.id, p2.id);
      if (emittedPairs.has(pairKey)) continue;
      emittedPairs.add(pairKey);

      const lengthMeters = Math.max(1, Math.round(distMeters));
      const existing = existingSpanByPair.get(pairKey);
      const spanFeeder = feederOverride || p1.feeder || effectiveFeeder;

      if (existing) {
        spans.push({
          ...existing,
          fromPoleId: p1.id,
          toPoleId: p2.id,
          feeder: spanFeeder,
          conductorType: conductorOverride || existing.conductorType,
          lengthMeters
        });
      } else {
        const minClearance = Math.min(
          p1.clearanceDistanceMeters ?? 5.0,
          p2.clearanceDistanceMeters ?? 5.0
        );
        const defaultConductor =
          conductorOverride ||
          route.conductorType ||
          (p1.type === 'TR' && p2.type === 'TR' ? 'TIC 3x70+1x50' : 'AACS 150 mm²');

        spans.push({
          id: nextSpanId(),
          fromPoleId: p1.id,
          toPoleId: p2.id,
          feeder: spanFeeder,
          conductorType: defaultConductor,
          lengthMeters,
          clearanceMeters: minClearance,
          treeDistanceMeters: minClearance,
          buildingDistanceMeters: 5.0,
          cableCondition: 'Baik',
          hasViolation: minClearance < 3.0,
          violationType: minClearance < 3.0 ? 'Pohon (<3m)' : undefined,
          notes: `Disinkronkan dari jalur KMZ: ${route.name}`
        });
      }

      connectedPoleSet.add(p1.id);
      connectedPoleSet.add(p2.id);
      affectedFeederSet.add(spanFeeder);
      generatedSpansCount++;
    }

    if (generatedSpansCount === 0) {
      unmatchedRoutesCount++;
    }

    routeSummaries.push({
      routeId: route.id,
      routeName: route.name,
      feeder: effectiveFeeder,
      totalRouteMeters: Math.round(totalRouteMeters),
      matchedPolesCount: orderedPoles.length,
      generatedSpansCount
    });
  }

  return {
    spans,
    connectedPoleIds: Array.from(connectedPoleSet),
    affectedFeeders: Array.from(affectedFeederSet),
    routeSummaries,
    unmatchedRoutesCount
  };
}


