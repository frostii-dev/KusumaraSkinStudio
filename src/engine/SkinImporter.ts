import type { SkinFormat, SkinModelType } from '../types/skin';
import {
  SKIN_WIDTH,
  getPixel,
  getSkinHeight,
  splitImportedSkinPixels,
  upgradeLegacyToModern,
} from './SkinTexture';
import { getPartFaceRect, getSkinUVRects } from './SkinUV';
import { blendSourceOver } from './colorUtils';

export type ImportSourceKind = 'upload' | 'username' | 'url';

export type ModelDetectionConfidence = 'metadata' | 'heuristic' | 'ambiguous';

export interface ImportedSkinPreview {
  name: string;
  format: SkinFormat;
  width: number;
  height: number;
  rawPixels: Uint8ClampedArray;
  detectedModel: SkinModelType;
  modelConfidence: ModelDetectionConfidence;
  metadataModel: SkinModelType | null;
  sourceKind: ImportSourceKind;
  sourceLabel: string;
  sourceDetail?: string;
}

export interface ImportedSkinResult {
  name: string;
  format: SkinFormat;
  detectedModel: SkinModelType;
  base: Uint8ClampedArray;
  outer: Uint8ClampedArray;
}

export class SkinImportError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SkinImportError';
    this.code = code;
  }
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type DetectedByteFormat =
  | { kind: 'png'; width: number; height: number }
  | { kind: 'corrupted_png'; reason: string }
  | { kind: 'html' }
  | { kind: 'json' }
  | { kind: 'svg' }
  | { kind: 'jpeg' }
  | { kind: 'gif' }
  | { kind: 'webp' }
  | { kind: 'bmp' }
  | { kind: 'unknown' };

/**
 * Inspects leading magic bytes and PNG IHDR header without allocating full image buffers.
 */
export function inspectImageBytes(bytes: Uint8Array): DetectedByteFormat {
  if (bytes.length === 0) {
    return { kind: 'unknown' };
  }

  // Check PNG magic header first
  const looksLikePngStart =
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;

  if (bytes.length >= 8 && PNG_SIGNATURE.every((b, idx) => bytes[idx] === b)) {
    // Valid PNG requires an IHDR chunk immediately after the 8-byte signature:
    // bytes[8..11] = chunk length (13), bytes[12..15] = 'IHDR', bytes[16..23] = width, height (uint32 BE)
    if (bytes.length < 24) {
      return { kind: 'corrupted_png', reason: 'PNG file header is truncated.' };
    }
    const isIhdr =
      bytes[12] === 0x49 &&
      bytes[13] === 0x48 &&
      bytes[14] === 0x44 &&
      bytes[15] === 0x52;
    if (!isIhdr) {
      return { kind: 'corrupted_png', reason: 'PNG file is missing a valid IHDR chunk.' };
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width === 0 || height === 0) {
      return { kind: 'corrupted_png', reason: 'PNG reports invalid zero dimensions.' };
    }
    return { kind: 'png', width, height };
  }

  if (looksLikePngStart) {
    return { kind: 'corrupted_png', reason: 'PNG signature is corrupted or truncated.' };
  }

  // Common raster formats
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: 'jpeg' };
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return { kind: 'gif' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { kind: 'webp' };
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { kind: 'bmp' };
  }

  // Sniff leading ASCII/UTF-8 text (skip UTF-8 BOM + whitespace)
  let offset = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    offset = 3;
  }
  const sampleLen = Math.min(bytes.length, offset + 128);
  let textSample = '';
  for (let i = offset; i < sampleLen; i++) {
    textSample += String.fromCharCode(bytes[i]);
  }
  const trimmed = textSample.trimStart().toLowerCase();
  if (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    trimmed.startsWith('<script')
  ) {
    return { kind: 'html' };
  }
  if (trimmed.startsWith('<svg') || (trimmed.startsWith('<?xml') && trimmed.includes('<svg'))) {
    return { kind: 'svg' };
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return { kind: 'json' };
  }

  return { kind: 'unknown' };
}

/**
 * Validates raw PNG bytes and checks dimensions (strictly 64x64 or 64x32).
 */
export function validatePngSkinBytes(bytes: Uint8Array): SkinFormat {
  const detected = inspectImageBytes(bytes);
  switch (detected.kind) {
    case 'png': {
      if (detected.width === 64 && detected.height === 64) return '64x64';
      if (detected.width === 64 && detected.height === 32) return '64x32';
      throw new SkinImportError(
        'INVALID_DIMENSIONS',
        `Unsupported dimensions (${detected.width}×${detected.height}). Minecraft skins must be 64×64 or 64×32 pixels.`,
      );
    }
    case 'corrupted_png':
      throw new SkinImportError(
        'CORRUPTED_PNG',
        `Corrupted PNG image: ${detected.reason}`,
      );
    case 'html':
      throw new SkinImportError(
        'UNSUPPORTED_FORMAT',
        'The source returned an HTML webpage instead of a PNG skin file.',
      );
    case 'json':
      throw new SkinImportError(
        'UNSUPPORTED_FORMAT',
        'The source returned JSON data instead of a PNG skin file.',
      );
    case 'jpeg':
    case 'gif':
    case 'webp':
    case 'bmp':
    case 'svg':
      throw new SkinImportError(
        'UNSUPPORTED_FORMAT',
        `Unsupported image format (${detected.kind.toUpperCase()}). Minecraft skins must be PNG files.`,
      );
    default:
      throw new SkinImportError(
        'UNSUPPORTED_FORMAT',
        'The selected resource is not a valid PNG image.',
      );
  }
}

/**
 * Heuristic matching standard Minecraft skin launchers:
 * inspects arm pixel columns to distinguish Classic (4px) vs Slim (3px),
 * plus detects ambiguous cases (such as an empty/blank right arm).
 */
export function detectSkinModelWithConfidence(
  pixels: Uint8ClampedArray,
  format: SkinFormat,
  metadataModel: SkinModelType | null = null,
): { model: SkinModelType; confidence: ModelDetectionConfidence } {
  if (metadataModel) {
    return { model: metadataModel, confidence: 'metadata' };
  }

  // Legacy 64x32 skins are always Classic in Minecraft.
  if (format === '64x32') {
    return { model: 'classic', confidence: 'heuristic' };
  }

  // Check if the 4th column of the right arm front/back region (x=54..55, y=20..31) is empty
  let col4Transparent = true;
  for (let y = 20; y <= 31; y++) {
    for (let x = 54; x <= 55; x++) {
      const alpha = pixels[(y * SKIN_WIDTH + x) * 4 + 3];
      if (alpha > 10) {
        col4Transparent = false;
        break;
      }
    }
    if (!col4Transparent) break;
  }

  if (!col4Transparent) {
    return { model: 'classic', confidence: 'heuristic' };
  }

  // Verify the inner 3 columns of the right arm (x=44..53, y=20..31) actually have pixels;
  // otherwise a blank skin cannot reliably distinguish Classic vs Slim.
  let rightArmHasPixels = false;
  for (let y = 20; y <= 31 && !rightArmHasPixels; y++) {
    for (let x = 44; x <= 53; x++) {
      if (pixels[(y * SKIN_WIDTH + x) * 4 + 3] > 10) {
        rightArmHasPixels = true;
        break;
      }
    }
  }

  if (!rightArmHasPixels) {
    return { model: 'classic', confidence: 'ambiguous' };
  }

  return { model: 'slim', confidence: 'heuristic' };
}

/**
 * Simple model detection helper preserved for existing callers.
 */
export function detectSkinModel(
  pixels: Uint8ClampedArray,
  format: SkinFormat,
): SkinModelType {
  return detectSkinModelWithConfidence(pixels, format, null).model;
}

/**
 * Decodes a validated PNG Blob into exact 1:1 RGBA pixels without smoothing or resizing.
 */
export async function decodePngBlobToRawPixels(
  blob: Blob,
): Promise<{ width: number; height: number; format: SkinFormat; pixels: Uint8ClampedArray }> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const format = validatePngSkinBytes(bytes);

  const canvas = document.createElement('canvas');
  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(blob, {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        });
      } catch {
        bitmap = null;
      }
    }

    if (bitmap) {
      if (
        bitmap.width !== 64 ||
        (bitmap.height !== 64 && bitmap.height !== 32)
      ) {
        throw new SkinImportError(
          'INVALID_DIMENSIONS',
          `Unsupported dimensions (${bitmap.width}×${bitmap.height}). Minecraft skins must be 64×64 or 64×32 pixels.`,
        );
      }
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        throw new SkinImportError('CANVAS_UNAVAILABLE', 'Canvas 2D context is unavailable.');
      }
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      return {
        width: bitmap.width,
        height: bitmap.height,
        format,
        pixels: new Uint8ClampedArray(imageData.data),
      };
    }

    // Fallback: ObjectURL + HTMLImageElement (always revoked in finally)
    objectUrl = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new SkinImportError(
            'CORRUPTED_PNG',
            'The PNG image could not be decoded cleanly.',
          ),
        );
      el.src = objectUrl!;
    });

    if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) {
      throw new SkinImportError(
        'INVALID_DIMENSIONS',
        `Unsupported dimensions (${img.width}×${img.height}). Minecraft skins must be 64×64 or 64×32 pixels.`,
      );
    }

    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new SkinImportError('CANVAS_UNAVAILABLE', 'Canvas 2D context is unavailable.');
    }
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, img.width, img.height);
    return {
      width: img.width,
      height: img.height,
      format,
      pixels: new Uint8ClampedArray(imageData.data),
    };
  } finally {
    if (bitmap) {
      bitmap.close();
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Splits raw skin pixels into Inner (`base`) and Outer (`outer`) layer buffers using the chosen model.
 */
export function buildImportedSkinBuffers(
  rawPixels: Uint8ClampedArray,
  format: SkinFormat,
  model: SkinModelType,
): { base: Uint8ClampedArray; outer: Uint8ClampedArray } {
  const uvRects = getSkinUVRects(model, format);
  return splitImportedSkinPixels(rawPixels, format, model, uvRects);
}

/**
 * Prepares a preview payload from a PNG Blob before committing to the editor store.
 */
export async function prepareSkinPreviewFromBlob(
  blob: Blob,
  options: {
    name: string;
    sourceKind: ImportSourceKind;
    sourceLabel: string;
    sourceDetail?: string;
    metadataModel?: SkinModelType | null;
  },
): Promise<ImportedSkinPreview> {
  const { width, height, format, pixels } = await decodePngBlobToRawPixels(blob);
  const metaModel = options.metadataModel ?? null;
  const detection = detectSkinModelWithConfidence(pixels, format, metaModel);

  return {
    name: options.name.trim() || 'Imported Skin',
    format,
    width,
    height,
    rawPixels: pixels,
    detectedModel: detection.model,
    modelConfidence: detection.confidence,
    metadataModel: metaModel,
    sourceKind: options.sourceKind,
    sourceLabel: options.sourceLabel,
    sourceDetail: options.sourceDetail,
  };
}

/**
 * Prepares a preview payload from a local File object.
 */
export async function prepareSkinPreviewFromFile(file: File): Promise<ImportedSkinPreview> {
  if (
    file.type &&
    !file.type.includes('png') &&
    !file.name.toLowerCase().endsWith('.png')
  ) {
    throw new SkinImportError(
      'UNSUPPORTED_FORMAT',
      `Unsupported file type (${file.type}). Please select a Minecraft skin PNG file.`,
    );
  }
  const cleanName = file.name.replace(/\.png$/i, '').trim() || 'Imported Skin';
  return prepareSkinPreviewFromBlob(file, {
    name: cleanName,
    sourceKind: 'upload',
    sourceLabel: `Local File: ${file.name}`,
    sourceDetail: `${(file.size / 1024).toFixed(1)} KB PNG`,
  });
}

/**
 * Finalizes an ImportedSkinPreview (with optional user model override) into store buffers.
 */
export function finalizeImportedSkin(
  preview: ImportedSkinPreview,
  chosenModel: SkinModelType,
  chosenName?: string,
): ImportedSkinResult {
  const { base, outer } = buildImportedSkinBuffers(
    preview.rawPixels,
    preview.format,
    chosenModel,
  );
  return {
    name: (chosenName ?? preview.name).trim() || 'Imported Skin',
    format: preview.format,
    detectedModel: chosenModel,
    base,
    outer,
  };
}

/**
 * Renders a front-facing 16x32 Minecraft character silhouette onto a small canvas
 * from raw skin pixels, respecting Classic (4px arm) vs Slim (3px arm), 64x32 legacy mirroring,
 * and Outer overlay transparency.
 */
export function drawSkinFrontPreview(
  canvas: HTMLCanvasElement,
  rawPixels: Uint8ClampedArray,
  format: SkinFormat,
  model: SkinModelType,
): void {
  const { base: splitBase, outer: splitOuter } = buildImportedSkinBuffers(
    rawPixels,
    format,
    model,
  );
  const { base, outer } =
    format === '64x32'
      ? upgradeLegacyToModern(splitBase, splitOuter, model)
      : { base: splitBase, outer: splitOuter };

  const sceneW = 16;
  const sceneH = 32;
  const off = document.createElement('canvas');
  off.width = sceneW;
  off.height = sceneH;
  const offCtx = off.getContext('2d');
  if (!offCtx) return;

  const outImg = offCtx.createImageData(sceneW, sceneH);
  const armW = model === 'slim' ? 3 : 4;
  const rArmX = model === 'slim' ? 1 : 0;
  const lArmX = 12;

  const blitFace = (
    part: 'head' | 'body' | 'rightArm' | 'leftArm' | 'rightLeg' | 'leftLeg',
    dstX: number,
    dstY: number,
  ) => {
    const baseRect = getPartFaceRect(part, 'base', 'front', model, '64x64');
    const outerRect = getPartFaceRect(part, 'outer', 'front', model, '64x64');
    if (!baseRect) return;

    for (let ly = 0; ly < baseRect.h; ly++) {
      for (let lx = 0; lx < baseRect.w; lx++) {
        const px = getPixel(base, '64x64', baseRect.x + lx, baseRect.y + ly);
        let composited = px;
        if (outerRect) {
          const ov = getPixel(outer, '64x64', outerRect.x + lx, outerRect.y + ly);
          if (ov.a > 0) {
            composited = blendSourceOver(composited, ov, 1);
          }
        }
        const dx = dstX + lx;
        const dy = dstY + ly;
        if (dx < 0 || dy < 0 || dx >= sceneW || dy >= sceneH) continue;
        const idx = (dy * sceneW + dx) * 4;
        outImg.data[idx] = composited.r;
        outImg.data[idx + 1] = composited.g;
        outImg.data[idx + 2] = composited.b;
        outImg.data[idx + 3] = composited.a;
      }
    }
  };

  blitFace('head', 4, 0);
  blitFace('body', 4, 8);
  blitFace('rightArm', rArmX, 8);
  blitFace('leftArm', lArmX, 8);
  blitFace('rightLeg', 4, 20);
  blitFace('leftLeg', 8, 20);
  void armW;

  offCtx.putImageData(outImg, 0, 0);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, sceneW, sceneH, 0, 0, canvas.width, canvas.height);
}

/**
 * Draws the raw 64x64 or 64x32 texture buffer crisp-scaled onto a preview canvas.
 */
export function drawRawTexturePreview(
  canvas: HTMLCanvasElement,
  rawPixels: Uint8ClampedArray,
  format: SkinFormat,
): void {
  const h = getSkinHeight(format);
  const off = document.createElement('canvas');
  off.width = SKIN_WIDTH;
  off.height = h;
  const offCtx = off.getContext('2d');
  if (!offCtx) return;

  offCtx.putImageData(new ImageData(new Uint8ClampedArray(rawPixels), SKIN_WIDTH, h), 0, 0);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(off, 0, 0, SKIN_WIDTH, h, 0, 0, canvas.width, canvas.height);
}

/**
 * Convenience wrapper matching the original file import signature.
 */
export async function importSkinFromFile(file: File): Promise<ImportedSkinResult> {
  const preview = await prepareSkinPreviewFromFile(file);
  return finalizeImportedSkin(preview, preview.detectedModel);
}
