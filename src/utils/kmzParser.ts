import JSZip from 'jszip';
import {
  PoleData,
  CableSpan,
  KmzParseResult,
  KmzCableRoute,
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

  const docNameEl = xmlDoc.querySelector('Document > name');
  const docName = docNameEl?.textContent?.trim() || '';

  let poleCounter = 1;
  let routeCounter = 1;

  pointContainers.forEach((pm) => {
    const nameEl = pm.querySelector('name');
    const pointEl = pm.querySelector('Point coordinates');
    const lineCoordEls = Array.from(pm.querySelectorAll('LineString coordinates'));

    // Collect full parent <Folder> hierarchy (innermost to outermost) for accurate feeder/section detection
    const folderNames: string[] = [];
    let parentEl = pm.parentElement;
    while (parentEl) {
      if (parentEl.tagName.toLowerCase() === 'folder') {
        const directName = Array.from(parentEl.children).find((c) => c.tagName.toLowerCase() === 'name');
        if (directName?.textContent?.trim()) {
          folderNames.push(directName.textContent.trim());
        }
      }
      parentEl = parentEl.parentElement;
    }
    const folderName = folderNames[0] || '';
    const folderChain = [...folderNames].reverse().join(' / ');

    const rawName = nameEl?.textContent?.trim() || (lineCoordEls.length > 0 && !pointEl ? `Jalur Kabel ${routeCounter}` : `Tiang KMZ ${poleCounter}`);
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

    // Handle LineString / MultiGeometry LineStrings (Cable Route Paths)
    if (lineCoordEls.length > 0) {
      const detectedRouteFeeder =
        detectFeederStrict(`${rawName} ${folderChain}`, plainDesc) ||
        detectFeederStrict(`${docName} ${fileName}`) ||
        undefined;
      const combinedRouteText = `${rawName} ${folderChain} ${plainDesc}`.toLowerCase();
      let detectedConductor: string | undefined;
      if (combinedRouteText.includes('mvtic')) {
        detectedConductor = 'MVTIC 3x150 mm²';
      } else if (combinedRouteText.includes('tic') || combinedRouteText.includes('jtr') || combinedRouteText.includes('tegangan rendah')) {
        detectedConductor = 'TIC 3x70+1x50';
      } else if (combinedRouteText.includes('aacs') || combinedRouteText.includes('aaac') || combinedRouteText.includes('jtm')) {
        detectedConductor = 'AACS 150 mm²';
      }

      lineCoordEls.forEach((lineEl, partIdx) => {
        const rawText = lineEl.textContent?.trim();
        if (!rawText) return;
        const coordTokens = rawText.split(/\s+/);
        const coordinates: Array<{ lat: number; lng: number }> = [];
        for (const token of coordTokens) {
          const parts = token.split(',');
          if (parts.length < 2) continue;
          const lng = parseFloat(parts[0]);
          const lat = parseFloat(parts[1]);
          if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
            const prev = coordinates[coordinates.length - 1];
            if (!prev || Math.abs(prev.lat - lat) > 1e-7 || Math.abs(prev.lng - lng) > 1e-7) {
              coordinates.push({ lat, lng });
            }
          }
        }
        if (coordinates.length >= 2) {
          const partSuffix = lineCoordEls.length > 1 ? ` (Segmen ${partIdx + 1})` : '';
          cableRoutes.push({
            id: `ROUTE-KMZ-${batchTimestamp}-${String(routeCounter++).padStart(3, '0')}`,
            name: `${rawName}${partSuffix}`,
            feeder: detectedRouteFeeder,
            folderName: folderChain || folderName || undefined,
            conductorType: detectedConductor,
            coordinates,
            description: plainDesc ? plainDesc.slice(0, 300) : undefined
          });
        }
      });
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

export function normalizeFeederKey(feeder?: string): string {
  return (feeder || '')
    .toUpperCase()
    .replace(/\b(FEEDER|PENYULANG|JALUR)\b/g, ' ')
    .replace(/^P\.\s*/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

export function detectFeederStrict(name: string, desc: string = ''): string | null {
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

  return null;
}

export function detectFeederFromText(name: string, desc: string): string {
  return detectFeederStrict(name, desc) || 'FEEDER PASSO';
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

/**
 * Generates cable spans strictly between adjacent/nearest poles of the SAME feeder line.
 * Guarantees linear overhead power line topology (Degree <= 2 per pole, Max distance ~120m).
 * Prevents "spiderweb" or "star network" connections where one pole connects to all poles.
 */
export function generateNearestNeighborCableSpans(poles: PoleData[]): CableSpan[] {
  const spans: CableSpan[] = [];
  let spanIdCounter = 1;

  // Group poles strictly by feeder
  const polesByFeeder = new Map<string, PoleData[]>();
  poles.forEach((p) => {
    const list = polesByFeeder.get(p.feeder) || [];
    list.push(p);
    polesByFeeder.set(p.feeder, list);
  });

  polesByFeeder.forEach((feederPoles) => {
    if (feederPoles.length < 2) return;

    const MAX_SPAN_DISTANCE_METERS = 130; // Maximum distance between consecutive poles
    const MAX_DEGREE = 2; // Linear overhead topology

    const degrees = new Map<string, number>();
    feederPoles.forEach((p) => degrees.set(p.id, 0));

    const existingConnections = new Set<string>();
    const getConnectionKey = (id1: string, id2: string) =>
      id1 < id2 ? `${id1}_${id2}` : `${id2}_${id1}`;

    interface CandidatePair {
      p1: PoleData;
      p2: PoleData;
      dist: number;
    }
    const pairs: CandidatePair[] = [];

    // Collect candidate adjacent pairs within distance threshold
    for (let i = 0; i < feederPoles.length; i++) {
      for (let j = i + 1; j < feederPoles.length; j++) {
        const dist = calculateHaversineDistanceMeters(
          feederPoles[i].lat,
          feederPoles[i].lng,
          feederPoles[j].lat,
          feederPoles[j].lng
        );
        if (dist <= MAX_SPAN_DISTANCE_METERS && dist > 1) {
          pairs.push({ p1: feederPoles[i], p2: feederPoles[j], dist });
        }
      }
    }

    // Sort candidate pairs by distance ascending (closest poles connect first)
    pairs.sort((a, b) => a.dist - b.dist);

    pairs.forEach(({ p1, p2, dist }) => {
      const key = getConnectionKey(p1.id, p2.id);
      const d1 = degrees.get(p1.id) || 0;
      const d2 = degrees.get(p2.id) || 0;

      if (!existingConnections.has(key) && d1 < MAX_DEGREE && d2 < MAX_DEGREE) {
        existingConnections.add(key);
        degrees.set(p1.id, d1 + 1);
        degrees.set(p2.id, d2 + 1);

        const minClearance = Math.min(p1.clearanceDistanceMeters, p2.clearanceDistanceMeters);
        spans.push({
          id: `SPAN-AUTO-${spanIdCounter++}`,
          fromPoleId: p1.id,
          toPoleId: p2.id,
          conductorType: p1.type === 'TM' ? 'AACS 150 mm²' : 'TIC 3x70+1x50',
          lengthMeters: Math.round(dist),
          clearanceMeters: minClearance,
          treeDistanceMeters: minClearance,
          buildingDistanceMeters: 5.0,
          cableCondition: 'Baik',
          hasViolation: minClearance < 3.0,
          violationType: minClearance < 3.0 ? 'Pohon (<3m)' : undefined
        });
      }
    });
  });

  return spans;
}

export interface KmzCableRouteSnapSummary {
  routeId: string;
  routeName: string;
  feeder: string;
  matchedPolesCount: number;
  generatedSpansCount: number;
  totalRouteMeters: number;
}

export interface KmzCableSnapResult {
  spans: CableSpan[];
  connectedPoleIds: string[];
  affectedFeeders: string[];
  routeSummaries: KmzCableRouteSnapSummary[];
  unmatchedRoutesCount: number;
}

/**
 * Matches parsed KMZ/KML LineString cable paths against existing dashboard poles
 * grouped/filtered by feeder, snapping consecutive poles along each path order
 * so cable connections accurately follow the drawn route between connected poles.
 */
export function snapCableRoutesToPoles(
  routes: KmzCableRoute[],
  existingPoles: PoleData[],
  options?: {
    feederOverride?: string;
    conductorOverride?: string;
    snapToleranceMeters?: number;
    maxSpanMeters?: number;
    existingSpans?: CableSpan[];
    timestamp?: number;
  }
): KmzCableSnapResult {
  const snapToleranceMeters = options?.snapToleranceMeters ?? 55;
  const maxSpanMeters = options?.maxSpanMeters ?? 350;
  const feederOverride = options?.feederOverride && options.feederOverride !== 'AUTO'
    ? options.feederOverride
    : undefined;
  const conductorOverride = options?.conductorOverride && options.conductorOverride !== 'AUTO'
    ? options.conductorOverride
    : undefined;
  const batchTs = options?.timestamp ?? Date.now();
  const nowIso = new Date(batchTs).toISOString();

  if (!routes || routes.length === 0 || !existingPoles || existingPoles.length === 0) {
    return {
      spans: [],
      connectedPoleIds: [],
      affectedFeeders: [],
      routeSummaries: [],
      unmatchedRoutesCount: routes?.length || 0
    };
  }

  // Anchor flat-Earth local projection at centroid of existing poles / routes
  const refPoint = routes[0]?.coordinates[0] || existingPoles[0];
  const refLat = refPoint.lat;
  const refLng = refPoint.lng;
  const cosLat = Math.cos((refLat * Math.PI) / 180);
  const toXY = (lat: number, lng: number) => ({
    x: (lng - refLng) * 111320 * cosLat,
    y: (lat - refLat) * 110540
  });

  // Pre-project existing poles and build alias -> pole & existing span pair maps
  const poleEntryList = existingPoles
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .map((pole) => ({
      pole,
      feederKey: normalizeFeederKey(pole.feeder),
      xy: toXY(pole.lat, pole.lng)
    }));

  const poleCanonicalByAlias = new Map<string, string>();
  poleEntryList.forEach(({ pole }) => {
    if (pole.id) poleCanonicalByAlias.set(pole.id.trim().toLowerCase(), pole.id);
    if (pole.code) poleCanonicalByAlias.set(pole.code.trim().toLowerCase(), pole.id);
  });

  const makePairKey = (id1: string, id2: string) => {
    const a = (poleCanonicalByAlias.get(id1.trim().toLowerCase()) || id1.trim()).toLowerCase();
    const b = (poleCanonicalByAlias.get(id2.trim().toLowerCase()) || id2.trim()).toLowerCase();
    return a < b ? `${a}<->${b}` : `${b}<->${a}`;
  };

  const existingSpanByPair = new Map<string, CableSpan>();
  if (Array.isArray(options?.existingSpans)) {
    for (const s of options.existingSpans) {
      if (!s.fromPoleId || !s.toPoleId) continue;
      existingSpanByPair.set(makePairKey(s.fromPoleId, s.toPoleId), s);
    }
  }

  const generatedSpans: CableSpan[] = [];
  const usedPairs = new Set<string>();
  const connectedPoleSet = new Set<string>();
  const affectedFeedersSet = new Set<string>();
  const routeSummaries: KmzCableRouteSnapSummary[] = [];
  let unmatchedRoutesCount = 0;
  let spanCounter = 1;

  for (const route of routes) {
    if (!route.coordinates || route.coordinates.length < 2) {
      unmatchedRoutesCount++;
      continue;
    }

    const projectedVerts = route.coordinates.map((c) => toXY(c.lat, c.lng));
    const cumChainage: number[] = [0];
    let totalRouteMeters = 0;
    for (let i = 0; i < projectedVerts.length - 1; i++) {
      const dx = projectedVerts[i + 1].x - projectedVerts[i].x;
      const dy = projectedVerts[i + 1].y - projectedVerts[i].y;
      const segLen = Math.hypot(dx, dy);
      totalRouteMeters += segLen;
      cumChainage.push(totalRouteMeters);
    }

    // Bounding box prefilter in local meters for speed across 2,980+ poles
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const v of projectedVerts) {
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    }
    minX -= snapToleranceMeters;
    maxX += snapToleranceMeters;
    minY -= snapToleranceMeters;
    maxY += snapToleranceMeters;

    const targetFeederName = feederOverride || route.feeder;
    const targetFeederKey = targetFeederName ? normalizeFeederKey(targetFeederName) : '';

    const candidateEntries = poleEntryList.filter((entry) => {
      if (entry.xy.x < minX || entry.xy.x > maxX || entry.xy.y < minY || entry.xy.y > maxY) {
        return false;
      }
      if (targetFeederKey) {
        return entry.feederKey === targetFeederKey;
      }
      return true;
    });

    const projectPoleOntoRoute = (px: number, py: number) => {
      let bestDist = Infinity;
      let bestChainage = 0;
      for (let i = 0; i < projectedVerts.length - 1; i++) {
        const ax = projectedVerts[i].x;
        const ay = projectedVerts[i].y;
        const bx = projectedVerts[i + 1].x;
        const by = projectedVerts[i + 1].y;
        const abx = bx - ax;
        const aby = by - ay;
        const abLenSq = abx * abx + aby * aby;
        let t = 0;
        if (abLenSq > 1e-6) {
          t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq));
        }
        const projX = ax + t * abx;
        const projY = ay + t * aby;
        const dist = Math.hypot(px - projX, py - projY);
        if (dist < bestDist) {
          bestDist = dist;
          bestChainage = cumChainage[i] + t * Math.sqrt(abLenSq);
        }
      }
      return { dist: bestDist, chainage: bestChainage };
    };

    interface SnappedPole {
      pole: PoleData;
      feederKey: string;
      dist: number;
      chainage: number;
    }

    let snapped: SnappedPole[] = [];
    for (const entry of candidateEntries) {
      const { dist, chainage } = projectPoleOntoRoute(entry.xy.x, entry.xy.y);
      if (dist <= snapToleranceMeters) {
        snapped.push({
          pole: entry.pole,
          feederKey: entry.feederKey,
          dist,
          chainage
        });
      }
    }

    // If feeder wasn't explicit in KMZ and snapped poles span multiple feeders, keep the dominant feeder along the route
    let resolvedFeeder = targetFeederName;
    if (!targetFeederKey && snapped.length > 0) {
      const counts = new Map<string, { count: number; label: string }>();
      for (const s of snapped) {
        const cur = counts.get(s.feederKey) || { count: 0, label: s.pole.feeder };
        cur.count++;
        counts.set(s.feederKey, cur);
      }
      let dominantKey = snapped[0].feederKey;
      let dominantLabel = snapped[0].pole.feeder;
      let bestCount = -1;
      counts.forEach((v, k) => {
        if (v.count > bestCount) {
          bestCount = v.count;
          dominantKey = k;
          dominantLabel = v.label;
        }
      });
      resolvedFeeder = dominantLabel;
      snapped = snapped.filter((s) => s.feederKey === dominantKey);
    }

    snapped.sort((a, b) => a.chainage - b.chainage || a.dist - b.dist);

    // Deduplicate consecutive identical poles along the ordered path
    const orderedPoles: PoleData[] = [];
    for (const item of snapped) {
      const last = orderedPoles[orderedPoles.length - 1];
      if (!last || last.id !== item.pole.id) {
        orderedPoles.push(item.pole);
      }
    }

    let routeSpansCount = 0;
    const effectiveFeeder = resolvedFeeder || orderedPoles[0]?.feeder || 'FEEDER PASSO';

    for (let i = 0; i < orderedPoles.length - 1; i++) {
      const p1 = orderedPoles[i];
      const p2 = orderedPoles[i + 1];
      if (p1.id === p2.id) continue;

      const dist = calculateHaversineDistanceMeters(p1.lat, p1.lng, p2.lat, p2.lng);
      if (!Number.isFinite(dist) || dist < 1 || dist > maxSpanMeters) continue;

      const pairKey = makePairKey(p1.id, p2.id);
      if (usedPairs.has(pairKey)) continue;
      usedPairs.add(pairKey);

      const prevSpan = existingSpanByPair.get(pairKey);
      const fallbackClearance = Math.min(
        Number.isFinite(p1.clearanceDistanceMeters) ? p1.clearanceDistanceMeters : 5.0,
        Number.isFinite(p2.clearanceDistanceMeters) ? p2.clearanceDistanceMeters : 5.0
      );

      const defaultConductor =
        p1.type === 'TM' || p2.type === 'TM' ? 'AACS 150 mm²' : 'TIC 3x70+1x50';
      const resolvedConductor =
        conductorOverride || route.conductorType || prevSpan?.conductorType || defaultConductor;

      const clearanceMeters = prevSpan?.clearanceMeters ?? fallbackClearance;
      const treeDist = prevSpan?.treeDistanceMeters ?? fallbackClearance;
      const buildingDist = prevSpan?.buildingDistanceMeters ?? 5.0;
      const hasViolation = prevSpan ? Boolean(prevSpan.hasViolation) : clearanceMeters < 3.0;

      generatedSpans.push({
        id: `SPAN-KBL-${batchTs}-${String(spanCounter++).padStart(4, '0')}`,
        fromPoleId: p1.id,
        toPoleId: p2.id,
        feeder: effectiveFeeder,
        conductorType: resolvedConductor,
        lengthMeters: Math.round(dist),
        clearanceMeters,
        treeDistanceMeters: treeDist,
        buildingDistanceMeters: buildingDist,
        cableCondition: prevSpan?.cableCondition || 'Baik',
        hasViolation,
        violationType: prevSpan?.violationType ?? (hasViolation ? 'Pohon (<3m)' : undefined),
        notes: `Tarikan kabel KMZ (${route.name})`,
        updatedAt: nowIso
      });

      connectedPoleSet.add(p1.id);
      connectedPoleSet.add(p2.id);
      affectedFeedersSet.add(effectiveFeeder);
      routeSpansCount++;
    }

    if (routeSpansCount === 0) {
      unmatchedRoutesCount++;
    }

    routeSummaries.push({
      routeId: route.id,
      routeName: route.name,
      feeder: effectiveFeeder,
      matchedPolesCount: orderedPoles.length,
      generatedSpansCount: routeSpansCount,
      totalRouteMeters: Math.round(totalRouteMeters)
    });
  }

  return {
    spans: generatedSpans,
    connectedPoleIds: Array.from(connectedPoleSet),
    affectedFeeders: Array.from(affectedFeedersSet),
    routeSummaries,
    unmatchedRoutesCount
  };
}
