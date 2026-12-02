import { RowTreeInspection } from '../types';

export const MAX_ROW_TREE_EVIDENCE_PHOTOS = 5;

export function getTodayLocalDateKey(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function getYesterdayLocalDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function extractLocalDateKey(value?: string): string {
  if (!value) return '';
  const trimmed = value.trim();
  // Match YYYY-MM-DD directly when stored from datetime-local or ISO date prefix without timezone shift
  const localPrefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2})?)?$/);
  if (localPrefix) {
    return localPrefix[1];
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    const fallbackMatch = trimmed.match(/(\d{4}-\d{2}-\d{2})/);
    return fallbackMatch ? fallbackMatch[1] : '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
}

export function getRowTreeDateKey(tree: RowTreeInspection): string {
  return (
    extractLocalDateKey(tree.waktu) ||
    extractLocalDateKey(tree.updatedAt) ||
    extractLocalDateKey(tree.createdAt)
  );
}

export function formatReadableDateId(dateKey: string): string {
  if (!dateKey || dateKey === 'ALL') return 'Semua Tanggal';
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateKey;
  const localDate = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(localDate.getTime())) return dateKey;
  return localDate.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

export function formatRowTreeTimeLabel(tree: RowTreeInspection): string {
  const raw = tree.waktu || tree.updatedAt || tree.createdAt;
  if (!raw) return '-';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function formatRowTreeDateTimeLabel(tree: RowTreeInspection): string {
  const raw = tree.waktu || tree.updatedAt || tree.createdAt;
  if (!raw) return '-';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function getTreeBeforePhotos(tree: RowTreeInspection): string[] {
  if (Array.isArray(tree.evidenSebelumList) && tree.evidenSebelumList.length > 0) {
    return tree.evidenSebelumList.filter(Boolean).slice(0, MAX_ROW_TREE_EVIDENCE_PHOTOS);
  }
  return tree.evidenSebelum ? [tree.evidenSebelum] : [];
}

export function getTreeAfterPhotos(tree: RowTreeInspection): string[] {
  if (Array.isArray(tree.evidenSesudahList) && tree.evidenSesudahList.length > 0) {
    return tree.evidenSesudahList.filter(Boolean).slice(0, MAX_ROW_TREE_EVIDENCE_PHOTOS);
  }
  return tree.evidenSesudah ? [tree.evidenSesudah] : [];
}
