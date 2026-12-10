// Cross-browser safe storage, timestamp, and clipboard helpers
// Handles Safari Private Browsing, older Android/iOS WebViews, locked iframe storage, and HTTP copy fallback.

const memoryLocal = new Map<string, string>();
const memorySession = new Map<string, string>();

export function safeLocalGet(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(key);
      if (val !== null) return val;
    }
  } catch {
    // Fallback below
  }
  return memoryLocal.has(key) ? memoryLocal.get(key)! : null;
}

export function safeLocalSet(key: string, value: string): boolean {
  memoryLocal.set(key, value);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
      return true;
    }
  } catch {
    // Fallback stored in memoryLocal
  }
  return false;
}

export function safeLocalRemove(key: string): void {
  memoryLocal.delete(key);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }
}

export function safeSessionGet(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const val = window.sessionStorage.getItem(key);
      if (val !== null) return val;
    }
  } catch {
    // Fallback below
  }
  return memorySession.has(key) ? memorySession.get(key)! : null;
}

export function safeSessionSet(key: string, value: string): boolean {
  memorySession.set(key, value);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(key, value);
      return true;
    }
  } catch {
    // Fallback stored in memorySession
  }
  return false;
}

export function safeSessionRemove(key: string): void {
  memorySession.delete(key);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }
}

/**
 * Older Safari (< 16) and WebViews return NaN for "YYYY-MM-DD HH:mm" without "T".
 * Normalizes space-separated timestamps cleanly before Date.parse.
 */
export function safeParseTimestampMs(raw?: string | null): number {
  if (!raw || typeof raw !== 'string') return 0;
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const direct = Date.parse(trimmed);
  if (!Number.isNaN(direct)) return direct;
  const normalized = trimmed.replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/, '$1T$2');
  const retry = Date.parse(normalized);
  return Number.isNaN(retry) ? 0 : retry;
}

/**
 * Clipboard copy compatible with both modern HTTPS browsers and older Android/iOS WebViews.
 */
export async function safeCopyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export type SettledResult<T> =
  | { status: 'fulfilled'; value: T }
  | { status: 'rejected'; reason: unknown };

/**
 * Legacy-compatible Promise.allSettled alternative (safe on Safari < 13 & older Android WebViews).
 */
export function settleAll<T extends readonly unknown[] | []>(
  promises: T
): Promise<{ -readonly [P in keyof T]: SettledResult<Awaited<T[P]>> }>;
export function settleAll<T>(
  promises: Iterable<T | PromiseLike<T>>
): Promise<Array<SettledResult<Awaited<T>>>>;
export function settleAll(
  promises: Iterable<unknown>
): Promise<Array<SettledResult<unknown>>> {
  return Promise.all(
    Array.from(promises).map((p) =>
      Promise.resolve(p).then(
        (value): SettledResult<unknown> => ({ status: 'fulfilled', value }),
        (reason): SettledResult<unknown> => ({ status: 'rejected', reason })
      )
    )
  );
}

