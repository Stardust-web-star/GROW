import { PoleData, CableSpan, RowTreeInspection } from '../types';
import { calculateHaversineDistanceMeters } from './kmzParser';

/**
 * Radius kedekatan maksimum (meter) antara titik pohon yang belum dieksekusi
 * dengan titik tiang atau bentangan kabel. Hanya 1 tiang paling dekat dan
 * 1 segmen kabel paling dekat per titik pohon yang berubah otomatis menjadi Kritis.
 */
export const TREE_POLE_PROXIMITY_METERS = 12;
export const TREE_CABLE_PROXIMITY_METERS = 12;

// Grid bucket size ~0.0005 derajat (~55m di Ambon) untuk spatial lookup cepat O(1)
const GRID_CELL_DEG = 0.0005;
const METERS_PER_DEG_LAT = 111320;

interface SpanCandidate {
  span: CableSpan;
  fromPole: PoleData;
  toPole: PoleData;
}

interface TreeCriticalMatch {
  tree: RowTreeInspection;
  distanceMeters: number;
  midDist?: number;
  isInteriorProjection?: boolean;
}

function getCellCoords(lat: number, lng: number): [number, number] {
  return [Math.floor(lat / GRID_CELL_DEG), Math.floor(lng / GRID_CELL_DEG)];
}

function getCellKey(cx: number, cy: number): string {
  return `${cx}_${cy}`;
}

/**
 * Menghitung jarak terpendek (meter) dari titik P (pohon) ke segmen garis A-B (kabel antar tiang),
 * jarak ke titik tengah segmen, dan parameter proyeksi t (0..1).
 */
export function pointToSegmentMetricsMeters(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): { segDist: number; midDist: number; t: number } {
  const refLatRad = ((aLat + bLat) * 0.5 * Math.PI) / 180;
  const metersPerDegLng = METERS_PER_DEG_LAT * Math.cos(refLatRad);

  const bx = (bLng - aLng) * metersPerDegLng;
  const by = (bLat - aLat) * METERS_PER_DEG_LAT;
  const px = (pLng - aLng) * metersPerDegLng;
  const py = (pLat - aLat) * METERS_PER_DEG_LAT;

  const lenSq = bx * bx + by * by;
  const midDist = Math.hypot(px - 0.5 * bx, py - 0.5 * by);

  if (lenSq <= 1e-9) {
    return {
      segDist: Math.hypot(px, py),
      midDist,
      t: 0
    };
  }

  let t = (px * bx + py * by) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;

  const projX = t * bx;
  const projY = t * by;
  return {
    segDist: Math.hypot(px - projX, py - projY),
    midDist,
    t
  };
}

export function pointToSegmentDistanceMeters(
  pLat: number,
  pLng: number,
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  return pointToSegmentMetricsMeters(pLat, pLng, aLat, aLng, bLat, bLng).segDist;
}

function isBetterSpanCandidate(
  candDist: number,
  candMidDist: number,
  candInterior: boolean,
  bestDist: number,
  bestMidDist: number,
  bestInterior: boolean
): boolean {
  const diff = candDist - bestDist;
  if (diff < -0.8) return true;
  if (diff > 0.8) return false;
  if (candInterior !== bestInterior) return candInterior;
  if (Math.abs(diff) > 0.05) return candDist < bestDist;
  return candMidDist < bestMidDist;
}

/**
 * Menerapkan status Kondisi Kritis secara otomatis HANYA pada 1 titik tiang paling dekat
 * dan 1 bentangan kabel paling dekat (dalam radius kedekatan ketat) untuk setiap
 * titik pohon ROW berstatus 'Belum Eksekusi'.
 * Saat pohon sudah ditandai 'Sudah Eksekusi' atau dihapus, status otomatis kembali normal.
 */
export function applyPendingTreeCriticality(
  poles: PoleData[],
  spans: CableSpan[],
  rowTrees: RowTreeInspection[],
  poleProximityMeters: number = TREE_POLE_PROXIMITY_METERS,
  cableProximityMeters: number = TREE_CABLE_PROXIMITY_METERS
): {
  effectivePoles: PoleData[];
  effectiveSpans: CableSpan[];
  affectedPoleCount: number;
  affectedSpanCount: number;
} {
  const pendingTrees = rowTrees.filter((t) => {
    if (t.keteranganEksekusi === 'Sudah Eksekusi') return false;
    const lat = Number(t.lat);
    const lng = Number(t.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  });

  if (pendingTrees.length === 0) {
    return {
      effectivePoles: poles,
      effectiveSpans: spans,
      affectedPoleCount: 0,
      affectedSpanCount: 0
    };
  }

  // 1. Index tiang ke dalam spatial grid dan lookup map
  const poleLookup = new Map<string, PoleData>();
  const poleGrid = new Map<string, PoleData[]>();

  for (const p of poles) {
    if (p.id) {
      poleLookup.set(p.id, p);
      poleLookup.set(p.id.trim().toLowerCase(), p);
    }
    if (p.code) {
      poleLookup.set(p.code, p);
      poleLookup.set(p.code.trim().toLowerCase(), p);
    }

    const pLat = Number(p.lat);
    const pLng = Number(p.lng);
    if (Number.isFinite(pLat) && Number.isFinite(pLng)) {
      const [cx, cy] = getCellCoords(pLat, pLng);
      const key = getCellKey(cx, cy);
      const bucket = poleGrid.get(key);
      if (bucket) bucket.push(p);
      else poleGrid.set(key, [p]);
    }
  }

  const findPole = (idOrCode?: string): PoleData | undefined => {
    if (!idOrCode) return undefined;
    const trimmed = String(idOrCode).trim();
    return poleLookup.get(trimmed) || poleLookup.get(trimmed.toLowerCase());
  };

  // 2. Index bentangan kabel ke dalam spatial grid berdasarkan bounding box segmen
  const spanGrid = new Map<string, SpanCandidate[]>();
  const longSpans: SpanCandidate[] = [];
  const spanPadDeg = (cableProximityMeters + 5) / METERS_PER_DEG_LAT;

  for (const span of spans) {
    const fromPole = findPole(span.fromPoleId);
    const toPole = findPole(span.toPoleId);
    if (!fromPole || !toPole) continue;

    const candidate: SpanCandidate = { span, fromPole, toPole };
    const minLat = Math.min(fromPole.lat, toPole.lat) - spanPadDeg;
    const maxLat = Math.max(fromPole.lat, toPole.lat) + spanPadDeg;
    const minLng = Math.min(fromPole.lng, toPole.lng) - spanPadDeg;
    const maxLng = Math.max(fromPole.lng, toPole.lng) + spanPadDeg;

    const [minCx, minCy] = getCellCoords(minLat, minLng);
    const [maxCx, maxCy] = getCellCoords(maxLat, maxLng);
    const cellCount = (maxCx - minCx + 1) * (maxCy - minCy + 1);

    if (cellCount <= 120) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        for (let cy = minCy; cy <= maxCy; cy++) {
          const key = getCellKey(cx, cy);
          const bucket = spanGrid.get(key);
          if (bucket) bucket.push(candidate);
          else spanGrid.set(key, [candidate]);
        }
      }
    } else {
      longSpans.push(candidate);
    }
  }

  // 3. Untuk SETIAP pohon yang belum dieksekusi, pilih HANYA 1 tiang terdekat & 1 kabel terdekat
  const criticalPoleMatches = new Map<string, TreeCriticalMatch>();
  const criticalSpanMatches = new Map<string, TreeCriticalMatch>();

  for (const tree of pendingTrees) {
    const tLat = Number(tree.lat);
    const tLng = Number(tree.lng);
    const [tcx, tcy] = getCellCoords(tLat, tLng);

    // 3a. Cari 1 tiang paling dekat dalam radius poleProximityMeters
    let bestPole: PoleData | null = null;
    let bestPoleDist = Infinity;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = poleGrid.get(getCellKey(tcx + dx, tcy + dy));
        if (!bucket) continue;
        for (const p of bucket) {
          const dist = calculateHaversineDistanceMeters(tLat, tLng, p.lat, p.lng);
          if (dist <= poleProximityMeters && dist < bestPoleDist) {
            bestPoleDist = dist;
            bestPole = p;
          }
        }
      }
    }

    if (bestPole) {
      const existing = criticalPoleMatches.get(bestPole.id);
      if (!existing || bestPoleDist < existing.distanceMeters) {
        criticalPoleMatches.set(bestPole.id, {
          tree,
          distanceMeters: bestPoleDist
        });
      }
    }

    // 3b. Cari 1 segmen kabel paling dekat dalam radius cableProximityMeters
    let bestSpan: CableSpan | null = null;
    let bestSpanDist = Infinity;
    let bestSpanMidDist = Infinity;
    let bestSpanInterior = false;
    const visitedSpanIds = new Set<string>();

    const checkSpanCandidate = (cand: SpanCandidate) => {
      if (visitedSpanIds.has(cand.span.id)) return;
      visitedSpanIds.add(cand.span.id);

      const { segDist, midDist, t } = pointToSegmentMetricsMeters(
        tLat,
        tLng,
        cand.fromPole.lat,
        cand.fromPole.lng,
        cand.toPole.lat,
        cand.toPole.lng
      );

      if (segDist > cableProximityMeters) return;

      const isInterior = t > 0.02 && t < 0.98;
      if (
        !bestSpan ||
        isBetterSpanCandidate(
          segDist,
          midDist,
          isInterior,
          bestSpanDist,
          bestSpanMidDist,
          bestSpanInterior
        )
      ) {
        bestSpan = cand.span;
        bestSpanDist = segDist;
        bestSpanMidDist = midDist;
        bestSpanInterior = isInterior;
      }
    };

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = spanGrid.get(getCellKey(tcx + dx, tcy + dy));
        if (!bucket) continue;
        for (const cand of bucket) {
          checkSpanCandidate(cand);
        }
      }
    }
    for (const cand of longSpans) {
      checkSpanCandidate(cand);
    }

    if (bestSpan) {
      const matchedSpan = bestSpan as CableSpan;
      const existing = criticalSpanMatches.get(matchedSpan.id);
      if (!existing || bestSpanDist < existing.distanceMeters) {
        criticalSpanMatches.set(matchedSpan.id, {
          tree,
          distanceMeters: bestSpanDist
        });
      }
    }
  }

  // 4. Terapkan status Kritis ke tiang & kabel terpilih
  let affectedPoleCount = 0;
  const effectivePoles: PoleData[] = poles.map((pole) => {
    const match = criticalPoleMatches.get(pole.id);
    if (!match) return pole;

    affectedPoleCount++;
    const roundedDist = Number(match.distanceMeters.toFixed(1));
    const isConstruction = match.tree.itemCategory === 'konstruksi';
    const itemCategory: 'pohon' | 'konstruksi' = isConstruction ? 'konstruksi' : 'pohon';
    const itemLabel = match.tree.pohon || (isConstruction ? 'Temuan Konstruksi' : 'Pohon ROW');
    const nextDistance = Math.min(
      Number.isFinite(pole.clearanceDistanceMeters) ? pole.clearanceDistanceMeters : 99,
      0.4
    );

    return {
      ...pole,
      clearanceDistanceMeters: nextDistance,
      clearanceStatus: isConstruction
        ? 'Bahaya Kritis (Dekat Konstruksi Belum Eksekusi)'
        : 'Bahaya Kritis (Dekat Pohon Belum Eksekusi)',
      clearanceObject: isConstruction
        ? `Konstruksi Belum Eksekusi: ${itemLabel} (±${roundedDist}m)`
        : `Pohon Belum Eksekusi: ${itemLabel} (±${roundedDist}m)`,
      autoCriticalByTree: {
        treeId: match.tree.id,
        treeName: itemLabel,
        itemCategory,
        distanceMeters: roundedDist,
        eksekutor: match.tree.eksekutor,
        originalClearanceDistanceMeters: pole.clearanceDistanceMeters,
        originalClearanceStatus: pole.clearanceStatus,
        originalClearanceObject: pole.clearanceObject
      }
    };
  });

  let affectedSpanCount = 0;
  const effectiveSpans: CableSpan[] = spans.map((span) => {
    const match = criticalSpanMatches.get(span.id);
    if (!match) return span;

    affectedSpanCount++;
    const roundedDist = Number(match.distanceMeters.toFixed(1));
    const isConstruction = match.tree.itemCategory === 'konstruksi';
    const itemCategory: 'pohon' | 'konstruksi' = isConstruction ? 'konstruksi' : 'pohon';
    const itemLabel = match.tree.pohon || (isConstruction ? 'Temuan Konstruksi' : 'Pohon ROW');
    const nextTreeDist = Math.min(span.treeDistanceMeters ?? 99, 0.4);
    const nextClearance = Math.min(span.clearanceMeters ?? 99, 0.4);
    const hasCustomDamagedCond =
      Boolean(span.cableCondition) &&
      span.cableCondition !== 'Baik';

    return {
      ...span,
      treeDistanceMeters: nextTreeDist,
      clearanceMeters: nextClearance,
      hasViolation: true,
      violationType: isConstruction
        ? `Bahaya Kritis (Dekat Konstruksi ${itemLabel} ±${roundedDist}m)`
        : `Bahaya Kritis (Dekat Pohon ${itemLabel} ±${roundedDist}m)`,
      cableCondition: hasCustomDamagedCond
        ? span.cableCondition
        : isConstruction
          ? 'Kritis (Dekat Konstruksi Belum Eksekusi)'
          : 'Kritis (Dekat Pohon Belum Eksekusi)',
      autoCriticalByTree: {
        treeId: match.tree.id,
        treeName: itemLabel,
        itemCategory,
        distanceMeters: roundedDist,
        eksekutor: match.tree.eksekutor,
        originalTreeDistanceMeters: span.treeDistanceMeters,
        originalClearanceMeters: span.clearanceMeters,
        originalHasViolation: span.hasViolation,
        originalViolationType: span.violationType,
        originalCableCondition: span.cableCondition
      }
    };
  });

  return {
    effectivePoles,
    effectiveSpans,
    affectedPoleCount,
    affectedSpanCount
  };
}
