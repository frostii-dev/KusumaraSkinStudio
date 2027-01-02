/**
 * Browser preference storage for viewport appearance. Preferences live in localStorage only;
 * they are never written into project files or exported skins. Every access is guarded so the
 * code also runs where localStorage does not exist (Node tests, private modes).
 */

export const VIEWPORT_APPEARANCE_KEY = 'kusumara.viewportAppearance.v1';
export const VIEWPORT_PREFS_KEY = 'kusumara.viewportPrefs.v1';

function storage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

export function readPreference(key: string): unknown {
  const s = storage();
  if (!s) return undefined;
  try {
    const raw = s.getItem(key);
    return raw === null ? undefined : JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function writePreference(key: string, value: unknown): void {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or privacy errors: preferences simply do not persist.
  }
}
