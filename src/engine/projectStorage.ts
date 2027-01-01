import type { SkinFormat, SkinModelType } from '../types/skin';

export const PROJECT_DB_NAME = 'kusumara-skin-studio-db';
export const PROJECT_DB_VERSION = 1;
export const PROJECTS_STORE = 'projects';
export const SESSION_STORE = 'session';
export const AUTOSAVE_KEY = 'autosave-v1';
export const MAX_RECENT_PROJECTS = 12;

export interface StoredProjectSummary {
  id: string;
  name: string;
  model: SkinModelType;
  skinFormat: SkinFormat;
  layerCount: number;
  updatedAt: number;
  hasUnsavedChanges: boolean;
  thumbnailDataUrl: string | null;
  byteSize: number;
}

export interface StoredProjectRecord extends StoredProjectSummary {
  ksspBytes: Uint8Array;
}

export interface SaveProjectInput {
  id: string;
  name: string;
  model: SkinModelType;
  skinFormat: SkinFormat;
  layerCount: number;
  updatedAt?: number;
  hasUnsavedChanges: boolean;
  thumbnailDataUrl: string | null;
  ksspBytes: Uint8Array;
}

export interface StorageResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

// Graceful in-memory fallback when IndexedDB is unavailable (e.g., Node tests or strict private browsing).
const memoryProjects = new Map<string, StoredProjectRecord>();
let memoryAutosave: StoredProjectRecord | null = null;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function toSummary(record: StoredProjectRecord): StoredProjectSummary {
  return {
    id: record.id,
    name: record.name,
    model: record.model,
    skinFormat: record.skinFormat,
    layerCount: record.layerCount,
    updatedAt: record.updatedAt,
    hasUnsavedChanges: record.hasUnsavedChanges,
    thumbnailDataUrl: record.thumbnailDataUrl,
    byteSize: record.byteSize,
  };
}

/**
 * Sorts projects newest-first and returns the IDs to prune beyond `maxCount`.
 */
export function selectProjectsToPrune(
  records: ReadonlyArray<{ id: string; updatedAt: number }>,
  maxCount: number = MAX_RECENT_PROJECTS,
): string[] {
  const limit = Math.max(0, maxCount);
  const sorted = [...records].sort((a, b) => b.updatedAt - a.updatedAt);
  return sorted.slice(limit).map((r) => r.id);
}

/**
 * Formats an epoch timestamp into a concise, human-readable relative label.
 */
export function formatRelativeTime(timestampMs: number, nowMs: number = Date.now()): string {
  if (!Number.isFinite(timestampMs)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  try {
    return new Date(timestampMs).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return 'Earlier';
  }
}

/**
 * Formats byte size into a compact human-readable label.
 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 10 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

let openDbPromise: Promise<IDBDatabase> | null = null;

function openProjectDb(): Promise<IDBDatabase> {
  if (openDbPromise) return openDbPromise;

  openDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const request = indexedDB.open(PROJECT_DB_NAME, PROJECT_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
          const store = db.createObjectStore(PROJECTS_STORE, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(SESSION_STORE)) {
          db.createObjectStore(SESSION_STORE, { keyPath: 'key' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          openDbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        openDbPromise = null;
        reject(request.error ?? new Error('Unable to open browser project storage.'));
      };

      request.onblocked = () => {
        openDbPromise = null;
        reject(new Error('Browser project storage is blocked by another tab.'));
      };
    } catch (err) {
      openDbPromise = null;
      reject(err instanceof Error ? err : new Error('IndexedDB open failed.'));
    }
  });

  return openDbPromise;
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'name' in err && err.name === 'QuotaExceededError') {
    return 'Browser storage is full. Delete old recent projects to free space.';
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

function buildRecord(input: SaveProjectInput): StoredProjectRecord {
  const bytesCopy = new Uint8Array(input.ksspBytes.byteLength);
  bytesCopy.set(input.ksspBytes);
  return {
    id: input.id,
    name: input.name,
    model: input.model,
    skinFormat: input.skinFormat,
    layerCount: input.layerCount,
    updatedAt: input.updatedAt ?? Date.now(),
    hasUnsavedChanges: input.hasUnsavedChanges,
    thumbnailDataUrl: input.thumbnailDataUrl,
    byteSize: bytesCopy.byteLength,
    ksspBytes: bytesCopy,
  };
}

export async function saveAutosaveSession(
  input: SaveProjectInput,
): Promise<StorageResult<StoredProjectSummary>> {
  const record = buildRecord(input);

  if (!isIndexedDbAvailable()) {
    memoryAutosave = record;
    return { ok: true, data: toSummary(record) };
  }

  try {
    const db = await openProjectDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SESSION_STORE, 'readwrite');
      const store = tx.objectStore(SESSION_STORE);
      store.put({ key: AUTOSAVE_KEY, ...record });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Autosave transaction failed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Autosave transaction aborted.'));
    });
    return { ok: true, data: toSummary(record) };
  } catch (err) {
    memoryAutosave = record;
    return { ok: false, error: getErrorMessage(err, 'Failed to save browser recovery snapshot.') };
  }
}

export async function loadAutosaveSession(): Promise<StorageResult<StoredProjectRecord | null>> {
  if (!isIndexedDbAvailable()) {
    return { ok: true, data: memoryAutosave };
  }

  try {
    const db = await openProjectDb();
    const record = await new Promise<StoredProjectRecord | null>((resolve, reject) => {
      const tx = db.transaction(SESSION_STORE, 'readonly');
      const store = tx.objectStore(SESSION_STORE);
      const req = store.get(AUTOSAVE_KEY);
      req.onsuccess = () => {
        const val = req.result as (StoredProjectRecord & { key?: string }) | undefined;
        if (!val || !(val.ksspBytes instanceof Uint8Array)) {
          resolve(null);
          return;
        }
        resolve({
          id: val.id,
          name: val.name,
          model: val.model,
          skinFormat: val.skinFormat,
          layerCount: val.layerCount,
          updatedAt: val.updatedAt,
          hasUnsavedChanges: Boolean(val.hasUnsavedChanges),
          thumbnailDataUrl: val.thumbnailDataUrl ?? null,
          byteSize: val.byteSize ?? val.ksspBytes.byteLength,
          ksspBytes: val.ksspBytes,
        });
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to load autosave session.'));
    });
    return { ok: true, data: record };
  } catch (err) {
    return {
      ok: false,
      data: memoryAutosave,
      error: getErrorMessage(err, 'Failed to read browser recovery snapshot.'),
    };
  }
}

export async function clearAutosaveSession(): Promise<StorageResult<void>> {
  memoryAutosave = null;

  if (!isIndexedDbAvailable()) {
    return { ok: true };
  }

  try {
    const db = await openProjectDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SESSION_STORE, 'readwrite');
      tx.objectStore(SESSION_STORE).delete(AUTOSAVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear autosave session.'));
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, 'Failed to clear browser recovery snapshot.') };
  }
}

export async function upsertRecentProject(
  input: SaveProjectInput,
  maxCount: number = MAX_RECENT_PROJECTS,
): Promise<StorageResult<StoredProjectSummary>> {
  const record = buildRecord(input);

  if (!isIndexedDbAvailable()) {
    memoryProjects.set(record.id, record);
    const pruneIds = selectProjectsToPrune(Array.from(memoryProjects.values()), maxCount);
    for (const id of pruneIds) {
      memoryProjects.delete(id);
    }
    return { ok: true, data: toSummary(record) };
  }

  try {
    const db = await openProjectDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readwrite');
      const store = tx.objectStore(PROJECTS_STORE);
      store.put(record);

      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as StoredProjectRecord[]) ?? [];
        const pruneIds = selectProjectsToPrune(all, maxCount);
        for (const id of pruneIds) {
          store.delete(id);
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save recent project.'));
      tx.onabort = () => reject(tx.error ?? new Error('Saving recent project was aborted.'));
    });
    return { ok: true, data: toSummary(record) };
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, 'Failed to save recent project.') };
  }
}

export async function listRecentProjects(): Promise<StorageResult<StoredProjectSummary[]>> {
  if (!isIndexedDbAvailable()) {
    const sorted = Array.from(memoryProjects.values())
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(toSummary);
    return { ok: true, data: sorted };
  }

  try {
    const db = await openProjectDb();
    const list = await new Promise<StoredProjectSummary[]>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readonly');
      const req = tx.objectStore(PROJECTS_STORE).getAll();
      req.onsuccess = () => {
        const all = (req.result as StoredProjectRecord[]) ?? [];
        all.sort((a, b) => b.updatedAt - a.updatedAt);
        resolve(all.map(toSummary));
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to list recent projects.'));
    });
    return { ok: true, data: list };
  } catch (err) {
    return {
      ok: false,
      data: [],
      error: getErrorMessage(err, 'Failed to read recent projects.'),
    };
  }
}

export async function getRecentProject(
  id: string,
): Promise<StorageResult<StoredProjectRecord | null>> {
  if (!isIndexedDbAvailable()) {
    return { ok: true, data: memoryProjects.get(id) ?? null };
  }

  try {
    const db = await openProjectDb();
    const record = await new Promise<StoredProjectRecord | null>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readonly');
      const req = tx.objectStore(PROJECTS_STORE).get(id);
      req.onsuccess = () => {
        const val = req.result as StoredProjectRecord | undefined;
        resolve(val && val.ksspBytes instanceof Uint8Array ? val : null);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to load recent project.'));
    });
    return { ok: true, data: record };
  } catch (err) {
    return { ok: false, data: null, error: getErrorMessage(err, 'Failed to open recent project.') };
  }
}

export async function deleteRecentProject(id: string): Promise<StorageResult<void>> {
  memoryProjects.delete(id);

  if (!isIndexedDbAvailable()) {
    return { ok: true };
  }

  try {
    const db = await openProjectDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PROJECTS_STORE, 'readwrite');
      tx.objectStore(PROJECTS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete recent project.'));
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: getErrorMessage(err, 'Failed to delete recent project.') };
  }
}

/**
 * Generates a small crisp pixel-art thumbnail data URL from a composited RGBA buffer.
 */
export function renderBufferThumbnailDataUrl(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = width;
    srcCanvas.height = height;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) return null;
    const imageData = srcCtx.createImageData(width, height);
    imageData.data.set(rgba);
    srcCtx.putImageData(imageData, 0, 0);

    // Draw the crisp 8x8 front face (head + hat overlay) zoomed to 64x64 for an instant recognizable preview
    const thumb = document.createElement('canvas');
    thumb.width = 64;
    thumb.height = 64;
    const ctx = thumb.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 64, 64);

    // Check if the skin is 64x64 or 64x32; both have head front at (8,8,8,8) and hat front at (40,8,8,8)
    ctx.drawImage(srcCanvas, 8, 8, 8, 8, 4, 4, 56, 56);
    ctx.drawImage(srcCanvas, 40, 8, 8, 8, 4, 4, 56, 56);

    // If head front is completely transparent (e.g., overlay-only project), fall back to full flat UV preview
    const headCheck = srcCtx.getImageData(8, 8, 8, 8).data;
    let hasFacePixels = false;
    for (let i = 3; i < headCheck.length; i += 4) {
      if (headCheck[i] > 0) {
        hasFacePixels = true;
        break;
      }
    }
    if (!hasFacePixels) {
      ctx.clearRect(0, 0, 64, 64);
      ctx.drawImage(srcCanvas, 0, 0, width, height, 0, 0, 64, 64);
    }

    return thumb.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Resets the in-memory fallback (used by unit tests).
 */
export function _resetMemoryProjectStorageForTests(): void {
  memoryProjects.clear();
  memoryAutosave = null;
}
