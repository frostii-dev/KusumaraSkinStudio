import type { BodyPartId, FaceId, LayerId, RGBA, SkinFormat, SkinModelType } from '../types/skin';
import { blendSourceOver } from './colorUtils';
import { getPartFaceRect } from './SkinUV';

export const SKIN_WIDTH = 64;

export function getSkinHeight(format: SkinFormat): number {
  return format === '64x32' ? 32 : 64;
}

export function createEmptyLayerBuffer(format: SkinFormat): Uint8ClampedArray {
  return new Uint8ClampedArray(SKIN_WIDTH * getSkinHeight(format) * 4);
}

export function cloneBuffer(src: Uint8ClampedArray): Uint8ClampedArray {
  return new Uint8ClampedArray(src);
}

export function getPixel(
  buffer: Uint8ClampedArray,
  format: SkinFormat,
  x: number,
  y: number,
): RGBA {
  const h = getSkinHeight(format);
  if (x < 0 || y < 0 || x >= SKIN_WIDTH || y >= h) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  const i = (y * SKIN_WIDTH + x) * 4;
  return {
    r: buffer[i],
    g: buffer[i + 1],
    b: buffer[i + 2],
    a: buffer[i + 3],
  };
}

export function setPixel(
  buffer: Uint8ClampedArray,
  format: SkinFormat,
  x: number,
  y: number,
  color: RGBA,
): void {
  const h = getSkinHeight(format);
  if (x < 0 || y < 0 || x >= SKIN_WIDTH || y >= h) return;
  const i = (y * SKIN_WIDTH + x) * 4;
  buffer[i] = color.r;
  buffer[i + 1] = color.g;
  buffer[i + 2] = color.b;
  buffer[i + 3] = color.a;
}

export function clearBuffer(buffer: Uint8ClampedArray): void {
  buffer.fill(0);
}

/**
 * Composites base and outer layer buffers into a single RGBA buffer for 3D rendering or PNG export.
 */
export function compositeLayers(
  base: Uint8ClampedArray,
  outer: Uint8ClampedArray,
  format: SkinFormat,
  options: {
    baseVisible: boolean;
    baseOpacity: number;
    outerVisible: boolean;
    outerOpacity: number;
  },
): Uint8ClampedArray {
  const out = createEmptyLayerBuffer(format);
  const pixelCount = SKIN_WIDTH * getSkinHeight(format);

  for (let p = 0; p < pixelCount; p++) {
    const i = p * 4;
    let res: RGBA = { r: 0, g: 0, b: 0, a: 0 };
    if (options.baseVisible && base[i + 3] > 0 && options.baseOpacity > 0) {
      res = blendSourceOver(
        res,
        { r: base[i], g: base[i + 1], b: base[i + 2], a: base[i + 3] },
        options.baseOpacity,
      );
    }
    if (options.outerVisible && outer[i + 3] > 0 && options.outerOpacity > 0) {
      res = blendSourceOver(
        res,
        { r: outer[i], g: outer[i + 1], b: outer[i + 2], a: outer[i + 3] },
        options.outerOpacity,
      );
    }
    out[i] = res.r;
    out[i + 1] = res.g;
    out[i + 2] = res.b;
    out[i + 3] = res.a;
  }

  return out;
}

/**
 * Applies layer opacity to a single layer buffer for independent base/outer 3D mesh textures.
 */
export function applyLayerOpacity(
  src: Uint8ClampedArray,
  format: SkinFormat,
  visible: boolean,
  opacity: number,
): Uint8ClampedArray {
  const out = createEmptyLayerBuffer(format);
  if (!visible || opacity <= 0) return out;
  const clamped = Math.max(0, Math.min(1, opacity));
  if (clamped >= 0.999) {
    out.set(src);
    return out;
  }
  const pixelCount = SKIN_WIDTH * getSkinHeight(format);
  for (let p = 0; p < pixelCount; p++) {
    const i = p * 4;
    out[i] = src[i];
    out[i + 1] = src[i + 1];
    out[i + 2] = src[i + 2];
    out[i + 3] = Math.round(src[i + 3] * clamped);
  }
  return out;
}

/**
 * Upgrades a legacy 64x32 skin buffer into a valid modern 64x64 buffer
 * by mirroring Right Arm -> Left Arm and Right Leg -> Left Leg.
 */
export function upgradeLegacyToModern(
  base32: Uint8ClampedArray,
  outer32: Uint8ClampedArray,
  model: SkinModelType,
): { base: Uint8ClampedArray; outer: Uint8ClampedArray } {
  const base = createEmptyLayerBuffer('64x64');
  const outer = createEmptyLayerBuffer('64x64');

  // Copy top 32 rows directly
  base.set(base32.subarray(0, SKIN_WIDTH * 32 * 4), 0);
  outer.set(outer32.subarray(0, SKIN_WIDTH * 32 * 4), 0);

  const mirrorPart = (
    srcPart: 'rightArm' | 'rightLeg',
    dstPart: 'leftArm' | 'leftLeg',
  ) => {
    const faces: Array<'top' | 'bottom' | 'front' | 'back' | 'left' | 'right'> = [
      'top',
      'bottom',
      'front',
      'back',
      'left',
      'right',
    ];
    const swapFace = (f: typeof faces[number]) =>
      f === 'left' ? 'right' : f === 'right' ? 'left' : f;

    for (const face of faces) {
      const sr = getPartFaceRect(srcPart, 'base', face, model, '64x64');
      const dr = getPartFaceRect(dstPart, 'base', swapFace(face), model, '64x64');
      if (!sr || !dr) continue;
      for (let ly = 0; ly < sr.h; ly++) {
        for (let lx = 0; lx < sr.w; lx++) {
          const px = getPixel(base32, '64x32', sr.x + lx, sr.y + ly);
          setPixel(base, '64x64', dr.x + (dr.w - 1 - lx), dr.y + ly, px);
        }
      }
    }
  };

  mirrorPart('rightArm', 'leftArm');
  mirrorPart('rightLeg', 'leftLeg');

  return { base, outer };
}

/**
 * Separates an imported Minecraft PNG RGBA pixel buffer into base layer & outer layer buffers
 * using official UV region coordinates.
 */
export function splitImportedSkinPixels(
  pixels: Uint8ClampedArray,
  format: SkinFormat,
  model: SkinModelType,
  uvRects: Array<{ x: number; y: number; w: number; h: number; layer: LayerId }>,
): { base: Uint8ClampedArray; outer: Uint8ClampedArray } {
  const base = createEmptyLayerBuffer(format);
  const outer = createEmptyLayerBuffer(format);
  const h = getSkinHeight(format);

  // Build mask of pixels belonging strictly to outer layer
  const isOuter = new Uint8Array(SKIN_WIDTH * h);
  for (const r of uvRects) {
    if (r.layer !== 'outer') continue;
    for (let y = r.y; y < r.y + r.h && y < h; y++) {
      for (let x = r.x; x < r.x + r.w && x < SKIN_WIDTH; x++) {
        isOuter[y * SKIN_WIDTH + x] = 1;
      }
    }
  }

  const total = SKIN_WIDTH * h;
  for (let idx = 0; idx < total; idx++) {
    const i = idx * 4;
    const dst = isOuter[idx] === 1 ? outer : base;
    dst[i] = pixels[i];
    dst[i + 1] = pixels[i + 1];
    dst[i + 2] = pixels[i + 2];
    dst[i + 3] = pixels[i + 3];
  }

  // Keep model param used meaningfully if future checks differ
  void model;
  return { base, outer };
}

export function resizeLayerBuffer(
  buffer: Uint8ClampedArray,
  fromFormat: SkinFormat,
  toFormat: SkinFormat,
): Uint8ClampedArray {
  if (fromFormat === toFormat) return cloneBuffer(buffer);
  const out = createEmptyLayerBuffer(toFormat);
  const copyLen = Math.min(buffer.length, out.length);
  out.set(buffer.subarray(0, copyLen), 0);
  return out;
}

const BLANK_MANNEQUIN_COLOR: RGBA = { r: 216, g: 220, b: 226, a: 255 }; // #d8dce2 clean matte neutral

/**
 * Creates a clean blank skin buffer pair (no preset character art).
 * - `'transparent'`: completely empty RGBA (0,0,0,0) on both Inner and Outer layers.
 * - `'mannequin'`: uniform neutral light-gray Inner Layer ready to paint, transparent Outer Layer.
 */
export function createBlankSkinBuffers(
  model: SkinModelType,
  format: SkinFormat,
  mode: 'transparent' | 'mannequin',
): { base: Uint8ClampedArray; outer: Uint8ClampedArray } {
  const base = createEmptyLayerBuffer(format);
  const outer = createEmptyLayerBuffer(format);

  if (mode === 'mannequin') {
    const parts: BodyPartId[] =
      format === '64x32'
        ? ['head', 'body', 'rightArm', 'rightLeg']
        : ['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg'];
    const faces: FaceId[] = ['top', 'bottom', 'right', 'front', 'left', 'back'];

    for (const part of parts) {
      for (const face of faces) {
        const rect = getPartFaceRect(part, 'base', face, model, format);
        if (!rect) continue;
        for (let ly = 0; ly < rect.h; ly++) {
          for (let lx = 0; lx < rect.w; lx++) {
            setPixel(base, format, rect.x + lx, rect.y + ly, BLANK_MANNEQUIN_COLOR);
          }
        }
      }
    }
  }

  return { base, outer };
}
