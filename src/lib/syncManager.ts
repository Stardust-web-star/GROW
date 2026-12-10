import { PoleData, CableSpan } from '../types';
import {
  savePoleToCloud,
  savePolesBatchToCloud,
  deletePoleFromCloud,
  deletePolesBatchFromCloud,
  saveSpanToCloud,
  saveSpansBatchToCloud,
  deleteSpanFromCloud,
  deleteSpansBatchFromCloud,
  saveSpkToCloud,
  deleteSpkFromCloud,
  saveUserToCloud,
  deleteUserFromCloud,
  saveRowTreeToCloud,
  saveRowTreesBatchToCloud,
  deleteRowTreeFromCloud,
  deleteRowTreesBatchFromCloud,
  saveKmzUploadHistoryToCloud,
  deleteKmzUploadHistoryFromCloud,
  saveAppStateToCloud,
  saveMasterSnapshotChunksToCloud,
  publishMasterSnapshotToCloud,
  loadMasterSnapshotChunksFromCloud,
  clearAllCollectionDocsFromCloud,
  countCollectionInCloud,
  fetchAllRowTreesFromCloud,
  testConnection,
  subscribeToPoles,
  subscribeToSpans,
  subscribeToSpks,
  subscribeToUsers,
  subscribeToRowTrees,
  subscribeToKmzUploadHistory,
  subscribeToAppState,
  subscribeToSyncDiagnostics,
  getSyncDiagnostics,
  ensureAllGreenBaselineInCloud,
  AppSyncState
} from './firebase';
import { safeParseTimestampMs } from './safeStorage';
import {
  executeWithOutbox,
  flushCloudOutbox,
  subscribeToOutboxStatus,
  getOutboxStatus,
  getPendingOutboxIds,
  OutboxStatus
} from './cloudOutbox';

export type { AppSyncState, OutboxStatus };

export {
  savePoleToCloud,
  savePolesBatchToCloud,
  deletePoleFromCloud,
  deletePolesBatchFromCloud,
  saveSpanToCloud,
  saveSpansBatchToCloud,
  deleteSpanFromCloud,
  deleteSpansBatchFromCloud,
  saveSpkToCloud,
  deleteSpkFromCloud,
  saveUserToCloud,
  deleteUserFromCloud,
  saveRowTreeToCloud,
  saveRowTreesBatchToCloud,
  deleteRowTreeFromCloud,
  deleteRowTreesBatchFromCloud,
  saveKmzUploadHistoryToCloud,
  deleteKmzUploadHistoryFromCloud,
  saveAppStateToCloud,
  saveMasterSnapshotChunksToCloud,
  publishMasterSnapshotToCloud,
  loadMasterSnapshotChunksFromCloud,
  clearAllCollectionDocsFromCloud,
  countCollectionInCloud,
  fetchAllRowTreesFromCloud,
  testConnection,
  subscribeToPoles,
  subscribeToSpans,
  subscribeToSpks,
  subscribeToUsers,
  subscribeToRowTrees,
  subscribeToKmzUploadHistory,
  subscribeToAppState,
  subscribeToSyncDiagnostics,
  getSyncDiagnostics,
  ensureAllGreenBaselineInCloud,
  executeWithOutbox,
  flushCloudOutbox,
  subscribeToOutboxStatus,
  getOutboxStatus,
  getPendingOutboxIds
};

function mergeSinglePoleRecord(existing: PoleData | undefined, incoming: PoleData): PoleData {
  if (!existing) return incoming;
  const existingMs = safeParseTimestampMs(existing.updatedAt);
  const incomingMs = safeParseTimestampMs(incoming.updatedAt);
  const winner = incomingMs >= existingMs ? incoming : existing;
  const loser = incomingMs >= existingMs ? existing : incoming;

  const winnerPhotos =
    Array.isArray(winner.photos) && winner.photos.length > 0
      ? winner.photos
      : winner.photoUrl
        ? [winner.photoUrl]
        : [];
  const loserPhotos =
    Array.isArray(loser.photos) && loser.photos.length > 0
      ? loser.photos
      : loser.photoUrl
        ? [loser.photoUrl]
        : [];
  const mergedPhotos = winnerPhotos.length > 0 ? winnerPhotos : loserPhotos;

  return {
    ...loser,
    ...winner,
    photos: mergedPhotos.length > 0 ? mergedPhotos : undefined,
    photoUrl: winner.photoUrl || loser.photoUrl || mergedPhotos[0]
  };
}

/**
 * Merge base poles with live cloud/local updates and deletions using timestamp comparison
 * so older cached records never overwrite newer updates from another device.
 */
export function mergePolesWithCloud(
  basePoles: PoleData[],
  cloudPoles: PoleData[],
  deletedPoleIds: Set<string>
): PoleData[] {
  const poleMap = new Map<string, PoleData>();

  for (const pole of basePoles) {
    if (!pole?.id) continue;
    const idKey = pole.id.toLowerCase();
    if (!deletedPoleIds.has(idKey) && !deletedPoleIds.has(pole.id)) {
      poleMap.set(idKey, mergeSinglePoleRecord(poleMap.get(idKey), pole));
    }
  }

  for (const pole of cloudPoles) {
    if (!pole?.id) continue;
    const idKey = pole.id.toLowerCase();
    if (!deletedPoleIds.has(idKey) && !deletedPoleIds.has(pole.id)) {
      poleMap.set(idKey, mergeSinglePoleRecord(poleMap.get(idKey), pole));
    }
  }

  return Array.from(poleMap.values());
}

export function getSpanPairKey(fromId: string, toId: string): string {
  const from = (fromId || '').trim().toLowerCase();
  const to = (toId || '').trim().toLowerCase();
  if (from < to) return `${from}<->${to}`;
  return `${to}<->${from}`;
}

function mergeSingleSpanRecord(existing: CableSpan | undefined, incoming: CableSpan): CableSpan {
  if (!existing) return incoming;
  const existingMs = safeParseTimestampMs(existing.updatedAt);
  const incomingMs = safeParseTimestampMs(incoming.updatedAt);
  const winner = incomingMs >= existingMs ? incoming : existing;
  const loser = incomingMs >= existingMs ? existing : incoming;
  return {
    ...loser,
    ...winner,
    photoUrl: winner.photoUrl || loser.photoUrl
  };
}

/**
 * Merge base spans with live cloud/local updates and deletions using timestamp comparison.
 */
export function mergeSpansWithCloud(
  baseSpans: CableSpan[],
  cloudSpans: CableSpan[],
  deletedSpanIds: Set<string>
): CableSpan[] {
  const spanMap = new Map<string, CableSpan>();

  const isSpanDeleted = (span: CableSpan): boolean => {
    const sId = (span.id || '').trim().toLowerCase();
    if (deletedSpanIds.has(sId) || (span.id && deletedSpanIds.has(span.id))) {
      return true;
    }
    const from = (span.fromPoleId || '').trim().toLowerCase();
    const to = (span.toPoleId || '').trim().toLowerCase();
    if (from && to) {
      const pairKey = from < to ? `${from}<->${to}` : `${to}<->${from}`;
      if (deletedSpanIds.has(pairKey)) {
        return true;
      }
    }
    return false;
  };

  const getSpanKey = (s: CableSpan) => getSpanPairKey(s.fromPoleId || '', s.toPoleId || '');

  for (const span of baseSpans) {
    if (!isSpanDeleted(span)) {
      const pairKey = getSpanKey(span);
      spanMap.set(pairKey, mergeSingleSpanRecord(spanMap.get(pairKey), span));
    }
  }

  for (const span of cloudSpans) {
    if (!isSpanDeleted(span)) {
      const pairKey = getSpanKey(span);
      spanMap.set(pairKey, mergeSingleSpanRecord(spanMap.get(pairKey), span));
    }
  }

  return Array.from(spanMap.values());
}
