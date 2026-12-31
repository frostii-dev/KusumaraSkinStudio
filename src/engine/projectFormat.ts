import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type {
  CharacterPose,
  LayerBlendMode,
  LayerId,
  LightingPreset,
  SkinFormat,
  SkinLayer,
  SkinModelType,
} from '../types/skin';
import { SKIN_WIDTH, getSkinHeight } from './SkinTexture';
import { VALID_BLEND_MODES, compositeLayerStack } from './layerCompositor';
import { findBaseLayer, normalizeSingleBaseLayer } from './baseLayer';
import { decodePngToRgba, encodeRgbaToPng } from './pngCodec';

// Official native .kssp ZIP archive format
export const PROJECT_FORMAT_MAGIC = 'kusumara-skin-studio-project';
export const PROJECT_SCHEMA_VERSION = 2;
export const PROJECT_FILE_EXTENSION = '.kssp';
export const PROJECT_MIME_TYPE = 'application/zip';

// Legacy .kusumara JSON format retained strictly for migration/import compatibility
export const LEGACY_PROJECT_FORMAT_MAGIC = 'kusumara-skin-project';
export const LEGACY_PROJECT_SCHEMA_VERSION = 1;
export const LEGACY_PROJECT_FILE_EXTENSION = '.kusumara';

const MAX_ARCHIVE_ENTRIES = 256;
const MAX_ENTRY_BYTES = 16 * 1024 * 1024; // 16 MB per entry
const MAX_TOTAL_BYTES = 64 * 1024 * 1024; // 64 MB uncompressed total
const SAFE_LAYER_FILE_RE = /^layers\/[a-zA-Z0-9._-]+\.png$/;
const SAFE_PREVIEW_FILE_RE = /^previews\/[a-zA-Z0-9._-]+\.png$/;
const VALID_LIGHTING_PRESETS = new Set<LightingPreset>(['flat', 'soft', 'directional']);
const VALID_POSES = new Set<CharacterPose>([
  'hero',
  'confident_m',
  'strong',
  'casual',
  'action',
  'elegant',
  'cute',
  'playful',
  'confident_f',
  'dynamic',
  'default',
  'relaxed',
  'tpose',
  'apose',
]);

export interface ProjectEditorSettings {
  showPixelGrid2d?: boolean;
  showRegionOutlines2d?: boolean;
  showRegionLabels2d?: boolean;
  showPixelGrid3d?: boolean;
  showGrid3d?: boolean;
  lightingPreset?: LightingPreset;
  pose?: CharacterPose;
}

export interface KsspManifestLayer {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: LayerBlendMode;
  locked: boolean;
  isBase?: boolean;
  isModified?: boolean;
  file: string;
}

export interface KsspManifest {
  format: typeof PROJECT_FORMAT_MAGIC;
  schemaVersion: number;
  app: 'Kusumara Skin Studio';
  savedAt: string;
  skinName: string;
  model: SkinModelType;
  skinFormat: SkinFormat;
  baseLayerId: string | null;
  selectedLayerId: string;
  activeUvRegion: LayerId;
  preview?: string;
  editorSettings?: ProjectEditorSettings;
  layers: KsspManifestLayer[];
}

export interface SerializedLegacyLayer {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blendMode: LayerBlendMode;
  locked: boolean;
  isBase?: boolean;
  pixelsBase64: string;
}

export interface SerializedLegacyKusumaraProject {
  format: typeof LEGACY_PROJECT_FORMAT_MAGIC;
  schemaVersion: number;
  app: 'Kusumara Skin Studio';
  savedAt: string;
  skinName: string;
  model: SkinModelType;
  skinFormat: SkinFormat;
  selectedLayerId: string;
  activeUvRegion: LayerId;
  layers: SerializedLegacyLayer[];
}

export interface LoadedKsspProject {
  skinName: string;
  model: SkinModelType;
  skinFormat: SkinFormat;
  baseLayerId: string | null;
  selectedLayerId: string;
  activeUvRegion: LayerId;
  layers: SkinLayer[];
  buffers: Map<string, Uint8ClampedArray>;
  editorSettings?: ProjectEditorSettings;
  /** True when opened from a legacy `.kusumara` JSON project and migrated in memory. */
  migratedFromLegacy: boolean;
}

export interface SerializeProjectInput {
  skinName: string;
  model: SkinModelType;
  skinFormat: SkinFormat;
  selectedLayerId: string;
  activeUvRegion: LayerId;
  layers: SkinLayer[];
  buffers: Map<string, Uint8ClampedArray>;
  editorSettings?: ProjectEditorSettings;
}

/**
 * Validates that an archive entry path is strictly relative, contains no traversal
 * or backslash segments, and stays inside the allowed directory pattern.
 */
export function isSafeArchivePath(path: string, kind: 'layer' | 'preview'): boolean {
  if (!path || path.includes('\0') || path.includes('\\') || path.includes('..')) {
    return false;
  }
  if (path.startsWith('/')) return false;
  return kind === 'layer' ? SAFE_LAYER_FILE_RE.test(path) : SAFE_PREVIEW_FILE_RE.test(path);
}

/**
 * Losslessly encodes raw RGBA bytes into Base64 in both browser and Node environments.
 */
export function encodeBytesToBase64(bytes: Uint8ClampedArray): string {
  if (typeof btoa === 'function') {
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const sub = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...sub);
    }
    return btoa(binary);
  }
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

/**
 * Losslessly decodes Base64 string back into a Uint8ClampedArray in both browser and Node.
 */
export function decodeBase64ToBytes(base64: string): Uint8ClampedArray {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const out = new Uint8ClampedArray(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  }
  const buf = Buffer.from(base64, 'base64');
  return new Uint8ClampedArray(buf.buffer, buf.byteOffset, buf.byteLength).slice();
}

function sanitizeEditorSettings(raw: unknown): ProjectEditorSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const out: ProjectEditorSettings = {};
  if (typeof o.showPixelGrid2d === 'boolean') out.showPixelGrid2d = o.showPixelGrid2d;
  if (typeof o.showRegionOutlines2d === 'boolean') out.showRegionOutlines2d = o.showRegionOutlines2d;
  if (typeof o.showRegionLabels2d === 'boolean') out.showRegionLabels2d = o.showRegionLabels2d;
  if (typeof o.showPixelGrid3d === 'boolean') out.showPixelGrid3d = o.showPixelGrid3d;
  if (typeof o.showGrid3d === 'boolean') out.showGrid3d = o.showGrid3d;
  if (
    typeof o.lightingPreset === 'string' &&
    VALID_LIGHTING_PRESETS.has(o.lightingPreset as LightingPreset)
  ) {
    out.lightingPreset = o.lightingPreset as LightingPreset;
  }
  if (typeof o.pose === 'string' && VALID_POSES.has(o.pose as CharacterPose)) {
    out.pose = o.pose as CharacterPose;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Serializes a complete Kusumara project into a lossless `.kssp` ZIP archive:
 * - `manifest.json`: project metadata, editor settings, baseLayerId, layer stack
 * - `layers/layer_001.png ...`: exact straight-RGBA PNG per layer
 * - `previews/thumbnail.png`: flattened composite preview PNG
 */
export function serializeKsspProject(input: SerializeProjectInput): Uint8Array {
  if (!input.layers.length) {
    throw new Error('Cannot save a project with no layers.');
  }

  const normalizedLayers = normalizeSingleBaseLayer(input.layers);
  const baseLayer = findBaseLayer(normalizedLayers);
  const height = getSkinHeight(input.skinFormat);
  const expectedByteLen = SKIN_WIDTH * height * 4;

  const archiveFiles: Record<string, Uint8Array> = {};
  const manifestLayers: KsspManifestLayer[] = [];

  for (let i = 0; i < normalizedLayers.length; i++) {
    const layer = normalizedLayers[i];
    const raw = input.buffers.get(layer.id);
    if (!raw || raw.length !== expectedByteLen) {
      throw new Error(`Layer "${layer.name}" has invalid pixel buffer length.`);
    }

    const paddedIndex = String(i + 1).padStart(3, '0');
    const filePath = `layers/layer_${paddedIndex}.png`;
    archiveFiles[filePath] = encodeRgbaToPng(raw, SKIN_WIDTH, height);

    manifestLayers.push({
      id: layer.id,
      name: layer.name,
      visible: Boolean(layer.visible),
      opacity: Math.max(0, Math.min(1, layer.opacity)),
      blendMode: layer.blendMode,
      locked: Boolean(layer.locked),
      ...(layer.isBase ? { isBase: true } : {}),
      ...(layer.isModified ? { isModified: true } : {}),
      file: filePath,
    });
  }

  // Generate flattened composite thumbnail preview (respecting visibility, opacity, blend modes)
  const composite = compositeLayerStack(
    normalizedLayers,
    input.buffers,
    input.skinFormat,
    null,
  );
  const previewPath = 'previews/thumbnail.png';
  archiveFiles[previewPath] = encodeRgbaToPng(composite, SKIN_WIDTH, height);

  const validSelectedId = normalizedLayers.some((l) => l.id === input.selectedLayerId)
    ? input.selectedLayerId
    : normalizedLayers[normalizedLayers.length - 1].id;

  const manifest: KsspManifest = {
    format: PROJECT_FORMAT_MAGIC,
    schemaVersion: PROJECT_SCHEMA_VERSION,
    app: 'Kusumara Skin Studio',
    savedAt: new Date().toISOString(),
    skinName: input.skinName.trim() || 'Untitled Skin',
    model: input.model,
    skinFormat: input.skinFormat,
    baseLayerId: baseLayer ? baseLayer.id : null,
    selectedLayerId: validSelectedId,
    activeUvRegion: input.activeUvRegion === 'outer' ? 'outer' : 'base',
    preview: previewPath,
    ...(input.editorSettings ? { editorSettings: input.editorSettings } : {}),
    layers: manifestLayers,
  };

  archiveFiles['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  return zipSync(archiveFiles, { level: 6 });
}

/**
 * Parses and strictly validates a `.kssp` ZIP archive into editable layer state.
 * Rejects path traversal entries, corrupted PNGs, bad dimensions, and invalid manifests.
 */
export function parseKsspProject(bytes: Uint8Array): LoadedKsspProject {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) {
    throw new Error('Invalid .kssp file: archive is empty or truncated.');
  }

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (entry) => {
        if (entry.size > MAX_ENTRY_BYTES) {
          throw new Error(`Archive entry "${entry.name}" exceeds maximum allowed size.`);
        }
        return true;
      },
    });
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('maximum allowed size')
        ? err.message
        : 'Corrupted .kssp project file: unable to read ZIP archive.',
    );
  }

  const entryNames = Object.keys(files);
  if (entryNames.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error('Invalid .kssp project file: too many archive entries.');
  }

  let totalBytes = 0;
  for (const name of entryNames) {
    if (name.includes('..') || name.startsWith('/') || name.includes('\\') || name.includes('\0')) {
      throw new Error(`Unsafe path "${name}" rejected in .kssp archive.`);
    }
    totalBytes += files[name].byteLength;
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error('Invalid .kssp project file: archive exceeds size limit.');
    }
  }

  const manifestBytes = files['manifest.json'];
  if (!manifestBytes) {
    throw new Error('Invalid .kssp project file: missing manifest.json.');
  }

  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(strFromU8(manifestBytes));
  } catch {
    throw new Error('Invalid .kssp project file: manifest.json is not valid JSON.');
  }

  if (!rawManifest || typeof rawManifest !== 'object') {
    throw new Error('Invalid .kssp project file: malformed manifest structure.');
  }

  const obj = rawManifest as Record<string, unknown>;
  if (obj.format !== PROJECT_FORMAT_MAGIC) {
    throw new Error('Unrecognized project format. Expected a Kusumara (.kssp) project file.');
  }
  if (obj.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported .kssp schema version (${String(obj.schemaVersion)}).`,
    );
  }

  const model = obj.model;
  if (model !== 'classic' && model !== 'slim') {
    throw new Error('Invalid .kssp manifest: skin model must be "classic" or "slim".');
  }

  const skinFormat = obj.skinFormat;
  if (skinFormat !== '64x64' && skinFormat !== '64x32') {
    throw new Error('Invalid .kssp manifest: skin format must be "64x64" or "64x32".');
  }

  const expectedHeight = getSkinHeight(skinFormat);
  const expectedByteLen = SKIN_WIDTH * expectedHeight * 4;
  const activeUvRegion: LayerId = obj.activeUvRegion === 'outer' ? 'outer' : 'base';

  if (typeof obj.preview === 'string' && !isSafeArchivePath(obj.preview, 'preview')) {
    throw new Error(`Invalid preview path "${obj.preview}" in .kssp manifest.`);
  }

  if (!Array.isArray(obj.layers) || obj.layers.length === 0) {
    throw new Error('Invalid .kssp project file: contains no layers.');
  }

  const seenIds = new Set<string>();
  const layers: SkinLayer[] = [];
  const buffers = new Map<string, Uint8ClampedArray>();

  for (let i = 0; i < obj.layers.length; i++) {
    const entry = obj.layers[i];
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Invalid .kssp manifest: layer entry #${i + 1} is malformed.`);
    }
    const l = entry as Record<string, unknown>;
    if (typeof l.id !== 'string' || !l.id.trim()) {
      throw new Error(`Invalid .kssp manifest: layer entry #${i + 1} is missing an ID.`);
    }
    if (seenIds.has(l.id)) {
      throw new Error(`Invalid .kssp manifest: duplicate layer ID "${l.id}".`);
    }
    seenIds.add(l.id);

    const name = typeof l.name === 'string' && l.name.trim() ? l.name.trim() : `Layer ${i + 1}`;
    const fileRef = l.file;
    if (typeof fileRef !== 'string' || !isSafeArchivePath(fileRef, 'layer')) {
      throw new Error(`Layer "${name}" references an invalid or unsafe archive path.`);
    }

    const pngBytes = files[fileRef];
    if (!pngBytes) {
      throw new Error(`Missing image data "${fileRef}" for layer "${name}".`);
    }

    let decoded;
    try {
      decoded = decodePngToRgba(pngBytes);
    } catch (err) {
      throw new Error(
        `Layer "${name}" has invalid PNG data (${err instanceof Error ? err.message : 'corrupted'}).`,
      );
    }

    if (decoded.width !== SKIN_WIDTH || decoded.height !== expectedHeight) {
      throw new Error(
        `Layer "${name}" dimensions (${decoded.width}×${decoded.height}) do not match ${skinFormat}.`,
      );
    }
    if (decoded.pixels.length !== expectedByteLen) {
      throw new Error(`Layer "${name}" decoded pixel length is invalid.`);
    }

    const visible = typeof l.visible === 'boolean' ? l.visible : true;
    const opacity =
      typeof l.opacity === 'number' && Number.isFinite(l.opacity)
        ? Math.max(0, Math.min(1, l.opacity))
        : 1;
    const blendMode: LayerBlendMode =
      typeof l.blendMode === 'string' && VALID_BLEND_MODES.has(l.blendMode as LayerBlendMode)
        ? (l.blendMode as LayerBlendMode)
        : 'normal';
    const locked = typeof l.locked === 'boolean' ? l.locked : false;
    const isBase = l.isBase === true;
    const isModified = l.isModified === true;

    layers.push({
      id: l.id,
      name,
      visible,
      opacity,
      blendMode,
      locked,
      ...(isBase ? { isBase: true } : {}),
      ...(isModified ? { isModified: true } : {}),
    });
    buffers.set(l.id, decoded.pixels);
  }

  const rawBaseId =
    obj.baseLayerId === null
      ? null
      : typeof obj.baseLayerId === 'string' && seenIds.has(obj.baseLayerId)
        ? obj.baseLayerId
        : undefined;
  const normalizedLayers =
    rawBaseId === null
      ? layers.map((layer) => {
          if (!layer.isBase) return layer;
          const copy = { ...layer };
          delete copy.isBase;
          return copy;
        })
      : normalizeSingleBaseLayer(layers, rawBaseId);

  const resolvedBase = findBaseLayer(normalizedLayers);
  const rawSelected = typeof obj.selectedLayerId === 'string' ? obj.selectedLayerId : '';
  const selectedLayerId = seenIds.has(rawSelected)
    ? rawSelected
    : normalizedLayers[normalizedLayers.length - 1].id;

  const skinName =
    typeof obj.skinName === 'string' && obj.skinName.trim()
      ? obj.skinName.trim()
      : 'Untitled Skin';

  return {
    skinName,
    model,
    skinFormat,
    baseLayerId: resolvedBase ? resolvedBase.id : null,
    selectedLayerId,
    activeUvRegion,
    layers: normalizedLayers,
    buffers,
    editorSettings: sanitizeEditorSettings(obj.editorSettings),
    migratedFromLegacy: false,
  };
}

/**
 * Legacy `.kusumara` v1 JSON parser kept for smooth migration to `.kssp`.
 */
export function parseLegacyKusumaraProject(jsonText: string): LoadedKsspProject {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('Legacy project file is not valid JSON.');
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid project file structure.');
  }

  const obj = raw as Record<string, unknown>;
  if (obj.format !== LEGACY_PROJECT_FORMAT_MAGIC) {
    throw new Error(
      'Unrecognized file format. Expected a Kusumara (.kssp or legacy .kusumara) project file.',
    );
  }
  if (obj.schemaVersion !== LEGACY_PROJECT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported legacy project schema version (${String(obj.schemaVersion)}).`,
    );
  }

  const model = obj.model;
  if (model !== 'classic' && model !== 'slim') {
    throw new Error('Project file specifies an invalid skin model.');
  }

  const skinFormat = obj.skinFormat;
  if (skinFormat !== '64x64' && skinFormat !== '64x32') {
    throw new Error('Project file specifies an invalid skin texture format.');
  }

  const activeUvRegion: LayerId = obj.activeUvRegion === 'outer' ? 'outer' : 'base';

  if (!Array.isArray(obj.layers) || obj.layers.length === 0) {
    throw new Error('Project file contains no layers.');
  }

  const expectedByteLen = SKIN_WIDTH * getSkinHeight(skinFormat) * 4;
  const seenIds = new Set<string>();
  const layers: SkinLayer[] = [];
  const buffers = new Map<string, Uint8ClampedArray>();

  for (let i = 0; i < obj.layers.length; i++) {
    const entry = obj.layers[i];
    if (!entry || typeof entry !== 'object') {
      throw new Error(`Layer entry #${i + 1} is invalid.`);
    }
    const l = entry as Record<string, unknown>;
    if (typeof l.id !== 'string' || !l.id.trim()) {
      throw new Error(`Layer entry #${i + 1} is missing an ID.`);
    }
    if (seenIds.has(l.id)) {
      throw new Error(`Duplicate layer ID "${l.id}" in project file.`);
    }
    seenIds.add(l.id);

    const name = typeof l.name === 'string' && l.name.trim() ? l.name.trim() : `Layer ${i + 1}`;
    const visible = typeof l.visible === 'boolean' ? l.visible : true;
    const opacity =
      typeof l.opacity === 'number' && Number.isFinite(l.opacity)
        ? Math.max(0, Math.min(1, l.opacity))
        : 1;
    const blendMode: LayerBlendMode =
      typeof l.blendMode === 'string' && VALID_BLEND_MODES.has(l.blendMode as LayerBlendMode)
        ? (l.blendMode as LayerBlendMode)
        : 'normal';
    const locked = typeof l.locked === 'boolean' ? l.locked : false;
    const isBase = l.isBase === true;

    if (typeof l.pixelsBase64 !== 'string') {
      throw new Error(`Layer "${name}" is missing pixel data.`);
    }

    let pixels: Uint8ClampedArray;
    try {
      pixels = decodeBase64ToBytes(l.pixelsBase64);
    } catch {
      throw new Error(`Layer "${name}" contains corrupted pixel data.`);
    }

    if (pixels.length !== expectedByteLen) {
      throw new Error(
        `Layer "${name}" pixel data size (${pixels.length} bytes) does not match ${skinFormat} (${expectedByteLen} bytes).`,
      );
    }

    layers.push({
      id: l.id,
      name,
      visible,
      opacity,
      blendMode,
      locked,
      ...(isBase ? { isBase: true, isModified: true } : {}),
    });
    buffers.set(l.id, pixels);
  }

  const normalizedLayers = normalizeSingleBaseLayer(layers);
  const resolvedBase = findBaseLayer(normalizedLayers);
  const rawSelected = typeof obj.selectedLayerId === 'string' ? obj.selectedLayerId : '';
  const selectedLayerId = seenIds.has(rawSelected)
    ? rawSelected
    : normalizedLayers[normalizedLayers.length - 1].id;

  const skinName =
    typeof obj.skinName === 'string' && obj.skinName.trim()
      ? obj.skinName.trim()
      : 'Untitled Skin';

  return {
    skinName,
    model,
    skinFormat,
    baseLayerId: resolvedBase ? resolvedBase.id : null,
    selectedLayerId,
    activeUvRegion,
    layers: normalizedLayers,
    buffers,
    migratedFromLegacy: true,
  };
}

function isZipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Loads either a native `.kssp` ZIP archive or a legacy `.kusumara` JSON project file.
 */
export function loadProjectFromBytes(bytes: Uint8Array): LoadedKsspProject {
  if (bytes.length === 0) {
    throw new Error('Selected project file is empty.');
  }
  if (isZipMagic(bytes)) {
    return parseKsspProject(bytes);
  }
  // Check if file looks like UTF-8 JSON for legacy .kusumara migration
  const text = strFromU8(bytes).trimStart();
  if (text.startsWith('{')) {
    return parseLegacyKusumaraProject(text);
  }
  throw new Error('Unrecognized file format. Expected a Kusumara (.kssp) project file.');
}

/**
 * Serializes a filename cleanly with the `.kssp` extension.
 */
export function formatKsspFileName(fileName: string): string {
  const safeName = (fileName.trim() || 'kusumara-skin')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.(kssp|kusumara)$/i, '');
  return `${safeName || 'kusumara-skin'}${PROJECT_FILE_EXTENSION}`;
}

export function triggerKsspDownload(archiveBytes: Uint8Array, fileName: string): string {
  const finalName = formatKsspFileName(fileName);
  const copy = new Uint8Array(archiveBytes.byteLength);
  copy.set(archiveBytes);
  const blob = new Blob([copy], { type: PROJECT_MIME_TYPE });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = finalName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return finalName;
}
