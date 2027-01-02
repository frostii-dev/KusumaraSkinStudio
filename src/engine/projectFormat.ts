import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type {
  AdjustmentType,
  CharacterPose,
  CurvesParams,
  CurvesPoint,
  HsvParams,
  ToneParams,
  LayerBlendMode,
  LayerId,
  LightingPreset,
  RecolorParams,
  BodyPartId,
  BodyPartLayerVisibility,
  SkinFormat,
  SkinLayer,
  SkinModelType,
} from '../types/skin';
import { ALL_PART_IDS, createDefaultPartLayerVisibility } from './partVisibility';
import { SKIN_WIDTH, createEmptyLayerBuffer, getSkinHeight } from './SkinTexture';
import { VALID_BLEND_MODES, compositeLayerStack } from './layerCompositor';
import { findBaseLayer, normalizeSingleBaseLayer } from './baseLayer';
import { decodePngToRgba, encodeRgbaToPng } from './pngCodec';
import { clampToneParams } from './toneAdjust';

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
const SAFE_MASK_FILE_RE = /^masks\/[a-zA-Z0-9._-]+\.png$/;
const SAFE_PREVIEW_FILE_RE = /^previews\/[a-zA-Z0-9._-]+\.png$/;
const VALID_ADJUSTMENT_TYPES = new Set<AdjustmentType>([
  'recolor',
  'curves',
  'hsv',
  'tone',
  'alpha',
]);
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
  /** Per-part inner/outer visibility for the 3D preview. Absent in older projects. */
  partLayerVisibility?: BodyPartLayerVisibility;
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
  file?: string;
  maskFile?: string;
  type?: 'paint' | 'adjustment';
  adjustmentType?: AdjustmentType;
  recolor?: RecolorParams;
  curves?: CurvesParams;
  hsv?: HsvParams;
  tone?: ToneParams;
  maskEnabled?: boolean;
  maskVisible?: boolean;
  maskInverted?: boolean;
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
  activeMaskLayerId?: string | null;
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
  activeMaskLayerId?: string | null;
  activeUvRegion: LayerId;
  layers: SkinLayer[];
  buffers: Map<string, Uint8ClampedArray>;
  masks?: Map<string, Uint8ClampedArray>;
  editorSettings?: ProjectEditorSettings;
  /** True when opened from a legacy `.kusumara` JSON project and migrated in memory. */
  migratedFromLegacy: boolean;
}

export interface SerializeProjectInput {
  skinName: string;
  model: SkinModelType;
  skinFormat: SkinFormat;
  selectedLayerId: string;
  activeMaskLayerId?: string | null;
  activeUvRegion: LayerId;
  layers: SkinLayer[];
  buffers: Map<string, Uint8ClampedArray>;
  masks?: Map<string, Uint8ClampedArray>;
  editorSettings?: ProjectEditorSettings;
}

/**
 * Validates that an archive entry path is strictly relative, contains no traversal
 * or backslash segments, and stays inside the allowed directory pattern.
 */
export function isSafeArchivePath(
  path: string,
  kind: 'layer' | 'mask' | 'preview',
): boolean {
  if (!path || path.includes('\0') || path.includes('\\') || path.includes('..')) {
    return false;
  }
  if (path.startsWith('/')) return false;
  if (kind === 'layer') return SAFE_LAYER_FILE_RE.test(path);
  if (kind === 'mask') return SAFE_MASK_FILE_RE.test(path);
  return SAFE_PREVIEW_FILE_RE.test(path);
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

function sanitizePartLayerVisibility(raw: unknown): BodyPartLayerVisibility | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const out = createDefaultPartLayerVisibility();
  for (const kind of ['inner', 'outer'] as const) {
    const layer = o[kind];
    if (!layer || typeof layer !== 'object') continue;
    const parts = layer as Record<string, unknown>;
    for (const part of ALL_PART_IDS) {
      const v = parts[part as BodyPartId];
      if (typeof v === 'boolean') out[kind][part] = v;
    }
  }
  return out;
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
  const parts = sanitizePartLayerVisibility(o.partLayerVisibility);
  if (parts) out.partLayerVisibility = parts;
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
    const paddedIndex = String(i + 1).padStart(3, '0');

    if (layer.type === 'adjustment' && layer.adjustmentType) {
      const maskBuf = input.masks?.get(layer.id);
      let maskFile: string | undefined;
      if (maskBuf && maskBuf.length === expectedByteLen) {
        maskFile = `masks/mask_${paddedIndex}.png`;
        archiveFiles[maskFile] = encodeRgbaToPng(maskBuf, SKIN_WIDTH, height);
      }

      manifestLayers.push({
        id: layer.id,
        name: layer.name,
        visible: Boolean(layer.visible),
        opacity: Math.max(0, Math.min(1, layer.opacity)),
        blendMode: layer.blendMode,
        locked: Boolean(layer.locked),
        type: 'adjustment',
        adjustmentType: layer.adjustmentType,
        ...(layer.recolor ? { recolor: { ...layer.recolor } } : {}),
        ...(layer.curves
          ? {
              curves: {
                channel: layer.curves.channel,
                pointsRgb: layer.curves.pointsRgb.map((p) => ({ ...p })),
                pointsR: layer.curves.pointsR.map((p) => ({ ...p })),
                pointsG: layer.curves.pointsG.map((p) => ({ ...p })),
                pointsB: layer.curves.pointsB.map((p) => ({ ...p })),
              },
            }
          : {}),
        ...(layer.hsv ? { hsv: { ...layer.hsv } } : {}),
        ...(layer.tone ? { tone: { ...layer.tone } } : {}),
        ...(layer.maskEnabled !== undefined ? { maskEnabled: Boolean(layer.maskEnabled) } : {}),
        ...(layer.maskVisible !== undefined ? { maskVisible: Boolean(layer.maskVisible) } : {}),
        ...(layer.maskInverted !== undefined ? { maskInverted: Boolean(layer.maskInverted) } : {}),
        ...(maskFile ? { maskFile } : {}),
      });
      continue;
    }

    const raw = input.buffers.get(layer.id);
    if (!raw || raw.length !== expectedByteLen) {
      throw new Error(`Layer "${layer.name}" has invalid pixel buffer length.`);
    }

    const filePath = `layers/layer_${paddedIndex}.png`;
    archiveFiles[filePath] = encodeRgbaToPng(raw, SKIN_WIDTH, height);

    const pixelMaskBuf = input.masks?.get(layer.id);
    let pixelMaskFile: string | undefined;
    if (pixelMaskBuf && pixelMaskBuf.length === expectedByteLen) {
      pixelMaskFile = `masks/mask_${paddedIndex}.png`;
      archiveFiles[pixelMaskFile] = encodeRgbaToPng(pixelMaskBuf, SKIN_WIDTH, height);
    }

    manifestLayers.push({
      id: layer.id,
      name: layer.name,
      visible: Boolean(layer.visible),
      opacity: Math.max(0, Math.min(1, layer.opacity)),
      blendMode: layer.blendMode,
      locked: Boolean(layer.locked),
      ...(layer.isBase ? { isBase: true } : {}),
      ...(layer.isModified ? { isModified: true } : {}),
      ...(pixelMaskFile
        ? {
            maskFile: pixelMaskFile,
            ...(layer.maskEnabled !== undefined ? { maskEnabled: Boolean(layer.maskEnabled) } : {}),
            ...(layer.maskVisible !== undefined ? { maskVisible: Boolean(layer.maskVisible) } : {}),
            ...(layer.maskInverted !== undefined ? { maskInverted: Boolean(layer.maskInverted) } : {}),
          }
        : {}),
      file: filePath,
    });
  }

  // Generate flattened composite thumbnail preview (respecting visibility, opacity, blend modes, adjustments & masks)
  const composite = compositeLayerStack(
    normalizedLayers,
    input.buffers,
    input.masks ?? new Map(),
    input.skinFormat,
    null,
  );
  const previewPath = 'previews/thumbnail.png';
  archiveFiles[previewPath] = encodeRgbaToPng(composite, SKIN_WIDTH, height);

  const validSelectedId = normalizedLayers.some((l) => l.id === input.selectedLayerId)
    ? input.selectedLayerId
    : normalizedLayers[normalizedLayers.length - 1].id;
  const validActiveMaskId =
    input.activeMaskLayerId &&
    normalizedLayers.some((l) => l.id === input.activeMaskLayerId) &&
    input.masks?.has(input.activeMaskLayerId)
      ? input.activeMaskLayerId
      : null;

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
    ...(validActiveMaskId ? { activeMaskLayerId: validActiveMaskId } : {}),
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
  const masks = new Map<string, Uint8ClampedArray>();

  const sanitizeCurvesPoints = (raw: unknown): CurvesPoint[] => {
    if (!Array.isArray(raw)) {
      return [
        { x: 0, y: 0 },
        { x: 255, y: 255 },
      ];
    }
    const pts = raw
      .filter(
        (p): p is { x: number; y: number } =>
          Boolean(p) &&
          typeof p === 'object' &&
          typeof (p as Record<string, unknown>).x === 'number' &&
          typeof (p as Record<string, unknown>).y === 'number' &&
          Number.isFinite((p as Record<string, unknown>).x) &&
          Number.isFinite((p as Record<string, unknown>).y),
      )
      .map((p) => ({
        x: Math.max(0, Math.min(255, p.x)),
        y: Math.max(0, Math.min(255, p.y)),
      }));
    return pts.length >= 2
      ? pts
      : [
          { x: 0, y: 0 },
          { x: 255, y: 255 },
        ];
  };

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

    if (
      l.type === 'adjustment' &&
      typeof l.adjustmentType === 'string' &&
      VALID_ADJUSTMENT_TYPES.has(l.adjustmentType as AdjustmentType)
    ) {
      const adjustmentType = l.adjustmentType as AdjustmentType;
      let maskPixels: Uint8ClampedArray | undefined;
      if (typeof l.maskFile === 'string') {
        if (!isSafeArchivePath(l.maskFile, 'mask')) {
          throw new Error(`Layer "${name}" references an invalid or unsafe mask path.`);
        }
        const maskPng = files[l.maskFile];
        if (!maskPng) {
          throw new Error(`Missing mask image data "${l.maskFile}" for layer "${name}".`);
        }
        const decodedMask = decodePngToRgba(maskPng);
        if (decodedMask.width !== SKIN_WIDTH || decodedMask.height !== expectedHeight) {
          throw new Error(
            `Mask for "${name}" dimensions (${decodedMask.width}×${decodedMask.height}) do not match ${skinFormat}.`,
          );
        }
        maskPixels = decodedMask.pixels;
      }

      const rawRecolor = l.recolor as Record<string, unknown> | undefined;
      const rawCurves = l.curves as Record<string, unknown> | undefined;
      const rawHsv = l.hsv as Record<string, unknown> | undefined;
      const rawTone = l.tone as Record<string, unknown> | undefined;

      const layerMeta: SkinLayer = {
        id: l.id,
        name,
        visible,
        opacity,
        blendMode,
        locked,
        type: 'adjustment',
        adjustmentType,
        ...(rawRecolor
          ? {
              recolor: {
                sourceColor:
                  typeof rawRecolor.sourceColor === 'string' ? rawRecolor.sourceColor : '#3b82f6',
                targetColor:
                  typeof rawRecolor.targetColor === 'string' ? rawRecolor.targetColor : '#84cc16',
                hueShift: typeof rawRecolor.hueShift === 'number' ? rawRecolor.hueShift : 0,
                saturation: typeof rawRecolor.saturation === 'number' ? rawRecolor.saturation : 0,
                lightness: typeof rawRecolor.lightness === 'number' ? rawRecolor.lightness : 0,
                tolerance: typeof rawRecolor.tolerance === 'number' ? rawRecolor.tolerance : 35,
                preserveLuminance: rawRecolor.preserveLuminance !== false,
                strength: typeof rawRecolor.strength === 'number' ? rawRecolor.strength : 1,
                ...(typeof rawRecolor.selective === 'boolean'
                  ? { selective: rawRecolor.selective }
                  : {}),
              },
            }
          : {}),
        ...(rawCurves
          ? {
              curves: {
                channel:
                  rawCurves.channel === 'r' ||
                  rawCurves.channel === 'g' ||
                  rawCurves.channel === 'b'
                    ? rawCurves.channel
                    : 'rgb',
                pointsRgb: sanitizeCurvesPoints(rawCurves.pointsRgb),
                pointsR: sanitizeCurvesPoints(rawCurves.pointsR),
                pointsG: sanitizeCurvesPoints(rawCurves.pointsG),
                pointsB: sanitizeCurvesPoints(rawCurves.pointsB),
              },
            }
          : {}),
        ...(rawHsv
          ? {
              hsv: {
                hue: typeof rawHsv.hue === 'number' ? rawHsv.hue : 0,
                saturation: typeof rawHsv.saturation === 'number' ? rawHsv.saturation : 0,
                vibrance: typeof rawHsv.vibrance === 'number' ? rawHsv.vibrance : 0,
                lightness: typeof rawHsv.lightness === 'number' ? rawHsv.lightness : 0,
                colorize: rawHsv.colorize === true,
                colorizeColor:
                  typeof rawHsv.colorizeColor === 'string' ? rawHsv.colorizeColor : '#84cc16',
                strength: typeof rawHsv.strength === 'number' ? rawHsv.strength : 1,
              },
            }
          : {}),
        ...(rawTone
          ? {
              tone: clampToneParams({
                exposure: typeof rawTone.exposure === 'number' ? rawTone.exposure : 0,
                brightness: typeof rawTone.brightness === 'number' ? rawTone.brightness : 0,
                contrast: typeof rawTone.contrast === 'number' ? rawTone.contrast : 0,
                gamma: typeof rawTone.gamma === 'number' ? rawTone.gamma : 1,
                temperature: typeof rawTone.temperature === 'number' ? rawTone.temperature : 0,
                tint: typeof rawTone.tint === 'number' ? rawTone.tint : 0,
                grayscale: rawTone.grayscale === true,
                posterize: typeof rawTone.posterize === 'number' ? rawTone.posterize : 0,
                invert: rawTone.invert === true,
              }),
            }
          : {}),
        ...(typeof l.maskEnabled === 'boolean' ? { maskEnabled: l.maskEnabled } : {}),
        ...(typeof l.maskVisible === 'boolean' ? { maskVisible: l.maskVisible } : {}),
        ...(typeof l.maskInverted === 'boolean' ? { maskInverted: l.maskInverted } : {}),
      };

      layers.push(layerMeta);
      buffers.set(l.id, createEmptyLayerBuffer(skinFormat));
      if (maskPixels) {
        masks.set(l.id, maskPixels);
      }
      continue;
    }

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

    const isBase = l.isBase === true;
    const isModified = l.isModified === true;

    let pixelMaskPixels: Uint8ClampedArray | undefined;
    if (typeof l.maskFile === 'string') {
      if (!isSafeArchivePath(l.maskFile, 'mask')) {
        throw new Error(`Layer "${name}" references an invalid or unsafe mask path.`);
      }
      const maskPng = files[l.maskFile];
      if (!maskPng) {
        throw new Error(`Missing mask image data "${l.maskFile}" for layer "${name}".`);
      }
      const decodedMask = decodePngToRgba(maskPng);
      if (decodedMask.width !== SKIN_WIDTH || decodedMask.height !== expectedHeight) {
        throw new Error(
          `Mask for "${name}" dimensions (${decodedMask.width}×${decodedMask.height}) do not match ${skinFormat}.`,
        );
      }
      pixelMaskPixels = decodedMask.pixels;
    }

    layers.push({
      id: l.id,
      name,
      visible,
      opacity,
      blendMode,
      locked,
      ...(isBase ? { isBase: true } : {}),
      ...(isModified ? { isModified: true } : {}),
      ...(pixelMaskPixels
        ? {
            ...(typeof l.maskEnabled === 'boolean' ? { maskEnabled: l.maskEnabled } : {}),
            ...(typeof l.maskVisible === 'boolean' ? { maskVisible: l.maskVisible } : {}),
            ...(typeof l.maskInverted === 'boolean' ? { maskInverted: l.maskInverted } : {}),
          }
        : {}),
    });
    buffers.set(l.id, decoded.pixels);
    if (pixelMaskPixels) {
      masks.set(l.id, pixelMaskPixels);
    }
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

  const rawActiveMaskId =
    typeof obj.activeMaskLayerId === 'string' && masks.has(obj.activeMaskLayerId)
      ? obj.activeMaskLayerId
      : null;

  return {
    skinName,
    model,
    skinFormat,
    baseLayerId: resolvedBase ? resolvedBase.id : null,
    selectedLayerId,
    activeMaskLayerId: rawActiveMaskId,
    activeUvRegion,
    layers: normalizedLayers,
    buffers,
    masks,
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
