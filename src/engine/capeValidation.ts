import { inspectImageBytes } from './SkinImporter';
import type { CustomCapeAsset } from './capeCatalog';

export const CAPE_STANDARD_WIDTH = 64;
export const CAPE_STANDARD_HEIGHT = 32;
export const CAPE_MAX_WIDTH = 1024;

export class CapeImportError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'CapeImportError';
    this.code = code;
  }
}

export interface ValidatedCapeDimensions {
  width: number;
  height: number;
  isHd: boolean;
  scale: number;
}

/**
 * Validates raw PNG bytes and checks Minecraft cape dimensions:
 * - Standard 64x32 (scale 1)
 * - Crisp 2:1 HD cape textures (e.g. 128x64, 256x128, 512x256 up to 1024x512 where width is a multiple of 64)
 * Rejects player skin textures (64x64), non-PNG files, and corrupted headers with descriptive messages.
 */
export function validateCapePngBytes(bytes: Uint8Array): ValidatedCapeDimensions {
  const detected = inspectImageBytes(bytes);
  switch (detected.kind) {
    case 'png': {
      const { width, height } = detected;
      if (width === 64 && height === 64) {
        throw new CapeImportError(
          'SKIN_DIMENSIONS',
          'This PNG is 64×64 (player skin format). Minecraft cape textures must be 64×32 or a 2:1 HD cape ratio (e.g. 128×64).',
        );
      }
      const validStandard = width === CAPE_STANDARD_WIDTH && height === CAPE_STANDARD_HEIGHT;
      const validHd =
        width > CAPE_STANDARD_WIDTH &&
        width <= CAPE_MAX_WIDTH &&
        width % CAPE_STANDARD_WIDTH === 0 &&
        height === width / 2;

      if (!validStandard && !validHd) {
        throw new CapeImportError(
          'INVALID_CAPE_DIMENSIONS',
          `Unsupported cape dimensions (${width}×${height}). Expected 64×32 pixels (or a 2:1 HD multiple such as 128×64).`,
        );
      }
      return {
        width,
        height,
        isHd: !validStandard,
        scale: width / CAPE_STANDARD_WIDTH,
      };
    }
    case 'corrupted_png':
      throw new CapeImportError('CORRUPTED_PNG', `Corrupted PNG image: ${detected.reason}`);
    case 'html':
    case 'json':
    case 'jpeg':
    case 'gif':
    case 'webp':
    case 'bmp':
    case 'svg':
      throw new CapeImportError(
        'UNSUPPORTED_FORMAT',
        `Unsupported format (${detected.kind.toUpperCase()}). Custom capes must be valid 64×32 (or 2:1 HD) PNG files.`,
      );
    default:
      throw new CapeImportError(
        'UNSUPPORTED_FORMAT',
        'The selected file is not a valid PNG cape texture.',
      );
  }
}

/**
 * Extracts the outer cape front artwork rectangle `(1, 1, 10, 16)` (proportionally scaled
 * for HD 2:1 cape textures) into an RGBA buffer for crisp thumbnail previews.
 */
export function extractCapeFrontFacePixels(
  pixels: Uint8ClampedArray,
  texWidth: number,
  texHeight: number,
): { width: number; height: number; pixels: Uint8ClampedArray } {
  const scaleX = Math.max(1, Math.floor(texWidth / CAPE_STANDARD_WIDTH));
  const scaleY = Math.max(1, Math.floor(texHeight / CAPE_STANDARD_HEIGHT));
  const srcX = 1 * scaleX;
  const srcY = 1 * scaleY;
  const faceW = 10 * scaleX;
  const faceH = 16 * scaleY;
  const out = new Uint8ClampedArray(faceW * faceH * 4);

  for (let y = 0; y < faceH; y++) {
    const sy = Math.min(texHeight - 1, srcY + y);
    for (let x = 0; x < faceW; x++) {
      const sx = Math.min(texWidth - 1, srcX + x);
      const sIdx = (sy * texWidth + sx) * 4;
      const dIdx = (y * faceW + x) * 4;
      out[dIdx] = pixels[sIdx];
      out[dIdx + 1] = pixels[sIdx + 1];
      out[dIdx + 2] = pixels[sIdx + 2];
      out[dIdx + 3] = pixels[sIdx + 3];
    }
  }
  return { width: faceW, height: faceH, pixels: out };
}

/**
 * Renders an RGBA buffer cleanly onto an offscreen canvas with zero smoothing and returns a PNG Data URL.
 */
export function rgbaPixelsToDataUrl(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = false;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Decodes and validates a browser Blob/File as a custom Minecraft cape PNG,
 * preserving full alpha transparency and generating front/sheet thumbnails.
 */
export async function decodeCustomCapeFromFile(file: File): Promise<CustomCapeAsset> {
  if (
    file.type &&
    !file.type.includes('png') &&
    !file.name.toLowerCase().endsWith('.png')
  ) {
    throw new CapeImportError(
      'UNSUPPORTED_FORMAT',
      `Unsupported file type (${file.type}). Please select a PNG cape texture.`,
    );
  }
  const cleanName = file.name.replace(/\.png$/i, '').trim() || 'Custom Cape';
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const dims = validateCapePngBytes(bytes);

  const canvas = document.createElement('canvas');
  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file, {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        });
      } catch {
        bitmap = null;
      }
    }

    let imgW = dims.width;
    let imgH = dims.height;
    let drawSource: CanvasImageSource;

    if (bitmap) {
      if (bitmap.width !== dims.width || bitmap.height !== dims.height) {
        throw new CapeImportError(
          'CORRUPTED_PNG',
          'Decoded PNG dimensions do not match PNG header.',
        );
      }
      drawSource = bitmap;
    } else {
      objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () =>
          reject(
            new CapeImportError('CORRUPTED_PNG', 'Unable to decode PNG cape image.'),
          );
        el.src = objectUrl!;
      });
      imgW = img.width;
      imgH = img.height;
      drawSource = img;
    }

    canvas.width = imgW;
    canvas.height = imgH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new CapeImportError('CANVAS_UNAVAILABLE', 'Canvas 2D context is unavailable.');
    }
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, imgW, imgH);
    ctx.drawImage(drawSource, 0, 0);
    const pixels = new Uint8ClampedArray(ctx.getImageData(0, 0, imgW, imgH).data);

    // Ensure the cape isn't 100% empty transparent pixels
    let hasVisiblePixel = false;
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] > 0) {
        hasVisiblePixel = true;
        break;
      }
    }
    if (!hasVisiblePixel) {
      throw new CapeImportError(
        'EMPTY_TEXTURE',
        'This PNG is completely transparent. Please choose a cape texture with visible artwork.',
      );
    }

    const frontFace = extractCapeFrontFacePixels(pixels, imgW, imgH);
    return {
      id: 'custom',
      name: cleanName,
      width: imgW,
      height: imgH,
      pixels,
      frontThumbnailUrl: rgbaPixelsToDataUrl(frontFace.pixels, frontFace.width, frontFace.height),
      sheetThumbnailUrl: rgbaPixelsToDataUrl(pixels, imgW, imgH),
      isHd: dims.isHd,
      fileSizeBytes: file.size,
    };
  } finally {
    if (bitmap) bitmap.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
