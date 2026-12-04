import { PoleData, CableSpan, NetworkHealthMetrics } from '../types/index.js';

export function getMinRowClearanceMeters(poleType?: PoleData['type']): number {
  if (poleType === 'TR') return 1.0;
  if (poleType === 'TT') return 5.0;
  return 3.0;
}

export function isPoleCritical(pole: PoleData): boolean {
  const minReq = getMinRowClearanceMeters(pole.type);
  const clearance =
    typeof pole.clearanceDistanceMeters === 'number' && Number.isFinite(pole.clearanceDistanceMeters)
      ? pole.clearanceDistanceMeters
      : 5.0;
  return (
    clearance < minReq / 2 ||
    pole.physicalCondition === 'Korosi Kritis' ||
    pole.physicalCondition === 'Miring / Retak' ||
    Boolean(pole.autoCriticalByTree)
  );
}

export function isPoleRowViolation(pole: PoleData): boolean {
  const minReq = getMinRowClearanceMeters(pole.type);
  const clearance =
    typeof pole.clearanceDistanceMeters === 'number' && Number.isFinite(pole.clearanceDistanceMeters)
      ? pole.clearanceDistanceMeters
      : 5.0;
  return clearance < minReq || isPoleCritical(pole) || pole.physicalCondition === 'Perlu Perbaikan';
}

export function getSpanMinClearanceMeters(span: CableSpan): number {
  if (span.treeDistanceMeters !== undefined) {
    return Math.min(
      span.treeDistanceMeters,
      span.buildingDistanceMeters ?? 99,
      span.clearanceMeters ?? 99
    );
  }
  return span.clearanceMeters ?? 3.5;
}

export function isSpanCritical(span: CableSpan): boolean {
  const minClear = getSpanMinClearanceMeters(span);
  const condLower = (span.cableCondition || '').toLowerCase();
  return (
    minClear < 1.5 ||
    condLower.includes('kritis') ||
    condLower.includes('korosi') ||
    condLower.includes('rusak') ||
    condLower.includes('putus') ||
    Boolean(span.autoCriticalByTree)
  );
}

export function isSpanRowViolation(span: CableSpan): boolean {
  const minClear = getSpanMinClearanceMeters(span);
  const condLower = (span.cableCondition || '').toLowerCase();
  return (
    isSpanCritical(span) ||
    Boolean(span.hasViolation) ||
    minClear < 3.0 ||
    condLower.includes('kendor') ||
    condLower.includes('perbaikan')
  );
}

export function calculateNetworkHealthMetrics(
  poles: PoleData[],
  spans: CableSpan[] = []
): NetworkHealthMetrics {
  const safePolesList = Array.isArray(poles) ? poles : [];
  const safeSpansList = Array.isArray(spans) ? spans : [];

  let criticalPolesCount = 0;
  let warningPolesCount = 0;
  let rowViolationsPolesCount = 0;
  let safePolesCount = 0;

  for (const pole of safePolesList) {
    const crit = isPoleCritical(pole);
    const viol = isPoleRowViolation(pole);
    if (crit) {
      criticalPolesCount++;
      rowViolationsPolesCount++;
    } else if (viol) {
      warningPolesCount++;
      rowViolationsPolesCount++;
    } else {
      safePolesCount++;
    }
  }

  let criticalSpansCount = 0;
  let warningSpansCount = 0;
  let rowViolationsSpansCount = 0;
  let safeSpansCount = 0;

  for (const span of safeSpansList) {
    const crit = isSpanCritical(span);
    const viol = isSpanRowViolation(span);
    if (crit) {
      criticalSpansCount++;
      rowViolationsSpansCount++;
    } else if (viol) {
      warningSpansCount++;
      rowViolationsSpansCount++;
    } else {
      safeSpansCount++;
    }
  }

  const totalPolesCount = safePolesList.length;
  const totalSpansCount = safeSpansList.length;
  const totalAssetsCount = totalPolesCount + totalSpansCount;

  const poleHealthScore =
    totalPolesCount === 0
      ? 100
      : (() => {
          const penalty = ((criticalPolesCount * 1.5 + warningPolesCount * 0.75) / totalPolesCount) * 100;
          const rounded = Math.max(0, Math.min(100, Math.round(100 - penalty)));
          return criticalPolesCount + warningPolesCount > 0 ? Math.min(99, rounded) : rounded;
        })();

  const spanHealthScore =
    totalSpansCount === 0
      ? 100
      : (() => {
          const penalty = ((criticalSpansCount * 1.5 + warningSpansCount * 0.75) / totalSpansCount) * 100;
          const rounded = Math.max(0, Math.min(100, Math.round(100 - penalty)));
          return criticalSpansCount + warningSpansCount > 0 ? Math.min(99, rounded) : rounded;
        })();

  const totalCritical = criticalPolesCount + criticalSpansCount;
  const totalWarning = warningPolesCount + warningSpansCount;

  const gridHealthScore =
    totalAssetsCount === 0
      ? 0
      : (() => {
          const combinedPenalty = ((totalCritical * 1.5 + totalWarning * 0.75) / totalAssetsCount) * 100;
          const rounded = Math.max(0, Math.min(100, Math.round(100 - combinedPenalty)));
          return totalCritical + totalWarning > 0 ? Math.min(99, rounded) : rounded;
        })();

  return {
    gridHealthScore,
    poleHealthScore,
    spanHealthScore,
    totalPolesCount,
    safePolesCount,
    warningPolesCount,
    criticalPolesCount,
    rowViolationsPolesCount,
    totalSpansCount,
    safeSpansCount,
    warningSpansCount,
    criticalSpansCount,
    rowViolationsSpansCount
  };
}
