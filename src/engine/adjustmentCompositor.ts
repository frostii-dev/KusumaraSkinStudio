import type { AdjustmentLayerMeta, SelectionRect, SkinFormat } from '../types/skin';
import { SKIN_WIDTH, getSkinHeight } from './SkinTexture';
import { applyHsvPixelWithContext, prepareHsvContext } from './hsvAdjust';
import { applyRecolorPixelWithContext, prepareRecolorContext } from './recolor';
import { buildCurvesLUT, isIdentityCurve } from './curves';
import { makeOpaqueAlpha } from './alphaRule';
import {
  applyTonePixelWithContext,
  isIdentityTone,
  prepareToneContext,
  type ToneContext,
} from './toneAdjust';

/**
 * Evaluates a single pixel's mask opacity (0..255) from an RGBA mask buffer
 * (where paint tools draw grayscale/white/black/eraser alpha onto the mask sheet)
 * or a compact 1-byte-per-pixel mask buffer.
 */
export function sampleMaskValue(
  mask: Uint8Array | Uint8ClampedArray | undefined,
  pixelIndex: number,
  totalPixels: number,
): number {
  if (!mask) return 255;
  if (mask.length >= totalPixels * 4) {
    const o = pixelIndex * 4;
    const alpha = mask[o + 3];
    if (alpha === 0) return 0;
    const luma = 0.299 * mask[o] + 0.587 * mask[o + 1] + 0.114 * mask[o + 2];
    return Math.round(luma * (alpha / 255));
  }
  if (pixelIndex < mask.length) {
    return mask[pixelIndex];
  }
  return 255;
}

export function createFullWhiteMask(format: SkinFormat): Uint8ClampedArray {
  const height = getSkinHeight(format);
  const buf = new Uint8ClampedArray(SKIN_WIDTH * height * 4);
  buf.fill(255);
  return buf;
}

export function createFullBlackMask(format: SkinFormat): Uint8ClampedArray {
  const height = getSkinHeight(format);
  const buf = new Uint8ClampedArray(SKIN_WIDTH * height * 4);
  for (let i = 3; i < buf.length; i += 4) {
    buf[i] = 255;
  }
  return buf;
}

/**
 * Converts an active 2D selection (rectangular, freehand/irregular binary mask, or
 * feathered 0..255 coverage mask) into an exact-dimension RGBA grayscale layer mask.
 * White (255) reveals selected areas; black (0) hides unselected areas.
 */
export function createMaskFromSelection(
  selection: SelectionRect | null | undefined,
  format: SkinFormat,
): Uint8ClampedArray {
  const height = getSkinHeight(format);
  const out = createFullBlackMask(format);
  if (!selection || selection.w <= 0 || selection.h <= 0) {
    return out;
  }

  const totalPixels = SKIN_WIDTH * height;
  if (selection.mask && selection.mask.length >= totalPixels) {
    // Detect whether mask encodes binary 0/1 flags or grayscale 0..255 coverage
    let isGrayscaleCoverage = false;
    for (let i = 0; i < totalPixels; i++) {
      if (selection.mask[i] > 1) {
        isGrayscaleCoverage = true;
        break;
      }
    }
    for (let p = 0; p < totalPixels; p++) {
      const raw = selection.mask[p];
      if (raw === 0) continue;
      const val = isGrayscaleCoverage ? raw : 255;
      const o = p * 4;
      out[o] = val;
      out[o + 1] = val;
      out[o + 2] = val;
      out[o + 3] = 255;
    }
    return out;
  }

  const x0 = Math.max(0, Math.floor(selection.x));
  const y0 = Math.max(0, Math.floor(selection.y));
  const x1 = Math.min(SKIN_WIDTH, Math.ceil(selection.x + selection.w));
  const y1 = Math.min(height, Math.ceil(selection.y + selection.h));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * SKIN_WIDTH + x) * 4;
      out[o] = 255;
      out[o + 1] = 255;
      out[o + 2] = 255;
      out[o + 3] = 255;
    }
  }
  return out;
}

export function hasCustomMask(
  mask: Uint8Array | Uint8ClampedArray | undefined,
  format: SkinFormat,
): boolean {
  if (!mask) return false;
  const totalPixels = SKIN_WIDTH * getSkinHeight(format);
  for (let p = 0; p < totalPixels; p++) {
    if (sampleMaskValue(mask, p, totalPixels) < 255) return true;
  }
  return false;
}

export function applyAdjustmentLayerToBuffer(
  buffer: Uint8ClampedArray,
  layer: AdjustmentLayerMeta,
  mask: Uint8Array | Uint8ClampedArray | undefined,
  format: SkinFormat,
): void {
  if (!layer.visible || layer.opacity <= 0) return;
  const height = getSkinHeight(format);
  const totalPixels = SKIN_WIDTH * height;
  const opacity = Math.max(0, Math.min(1, layer.opacity));
  const maskEnabled = layer.maskEnabled !== false;
  const maskInverted = Boolean(layer.maskInverted);

  let lutR: Uint8Array | null = null;
  let lutG: Uint8Array | null = null;
  let lutB: Uint8Array | null = null;
  let recolorCtx = null;
  let hsvCtx = null;
  let toneCtx: ToneContext | null = null;

  if (layer.adjustmentType === 'alpha') {
    // Make Opaque as a non-destructive layer: only alpha changes, RGB is untouched.
    for (let p = 0; p < totalPixels; p++) {
      const i = p * 4;
      const origA = buffer[i + 3];
      if (origA === 0 || origA === 255) continue;
      let maskVal = maskEnabled ? sampleMaskValue(mask, p, totalPixels) : 255;
      if (maskEnabled && maskInverted) maskVal = 255 - maskVal;
      const weight = (maskVal / 255) * opacity;
      const nextA = makeOpaqueAlpha(origA, weight);
      if (nextA !== origA) buffer[i + 3] = nextA;
    }
    return;
  }

  if (layer.adjustmentType === 'curves' && layer.curves) {
    const c = layer.curves;
    const masterLut = isIdentityCurve(c.pointsRgb) ? null : buildCurvesLUT(c.pointsRgb);
    const rawR = isIdentityCurve(c.pointsR) ? null : buildCurvesLUT(c.pointsR);
    const rawG = isIdentityCurve(c.pointsG) ? null : buildCurvesLUT(c.pointsG);
    const rawB = isIdentityCurve(c.pointsB) ? null : buildCurvesLUT(c.pointsB);

    if (!masterLut && !rawR && !rawG && !rawB) {
      return;
    }

    lutR = new Uint8Array(256);
    lutG = new Uint8Array(256);
    lutB = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
      const r1 = rawR ? rawR[v] : v;
      const g1 = rawG ? rawG[v] : v;
      const b1 = rawB ? rawB[v] : v;
      lutR[v] = masterLut ? masterLut[r1] : r1;
      lutG[v] = masterLut ? masterLut[g1] : g1;
      lutB[v] = masterLut ? masterLut[b1] : b1;
    }
  } else if (layer.adjustmentType === 'recolor' && layer.recolor) {
    if (layer.recolor.strength <= 0) return;
    recolorCtx = prepareRecolorContext(layer.recolor);
  } else if (layer.adjustmentType === 'hsv' && layer.hsv) {
    if (layer.hsv.strength <= 0) return;
    hsvCtx = prepareHsvContext(layer.hsv);
  } else if (layer.adjustmentType === 'tone' && layer.tone) {
    if (isIdentityTone(layer.tone)) return;
    toneCtx = prepareToneContext(layer.tone);
  } else {
    return;
  }

  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    const origA = buffer[i + 3];
    if (origA === 0) continue;

    let maskVal = maskEnabled ? sampleMaskValue(mask, p, totalPixels) : 255;
    if (maskEnabled && maskInverted) {
      maskVal = 255 - maskVal;
    }
    if (maskVal === 0) continue;

    const maskWeight = (maskVal / 255) * opacity;
    if (maskWeight <= 0) continue;

    const origR = buffer[i];
    const origG = buffer[i + 1];
    const origB = buffer[i + 2];

    let resR = origR;
    let resG = origG;
    let resB = origB;

    if (recolorCtx) {
      [resR, resG, resB] = applyRecolorPixelWithContext(origR, origG, origB, origA, recolorCtx);
    } else if (hsvCtx) {
      [resR, resG, resB] = applyHsvPixelWithContext(origR, origG, origB, origA, hsvCtx);
    } else if (toneCtx) {
      [resR, resG, resB] = applyTonePixelWithContext(origR, origG, origB, toneCtx);
    } else if (lutR && lutG && lutB) {
      resR = lutR[origR];
      resG = lutG[origG];
      resB = lutB[origB];
    }

    if (resR === origR && resG === origG && resB === origB) continue;

    buffer[i] = Math.round(origR + (resR - origR) * maskWeight);
    buffer[i + 1] = Math.round(origG + (resG - origG) * maskWeight);
    buffer[i + 2] = Math.round(origB + (resB - origB) * maskWeight);
    buffer[i + 3] = origA;
  }
}

export function buildMaskVisualizationBuffer(
  mask: Uint8Array | Uint8ClampedArray | undefined,
  format: SkinFormat,
  inverted = false,
): Uint8ClampedArray {
  const height = getSkinHeight(format);
  const totalPixels = SKIN_WIDTH * height;
  const out = new Uint8ClampedArray(totalPixels * 4);
  for (let p = 0; p < totalPixels; p++) {
    let val = sampleMaskValue(mask, p, totalPixels);
    if (inverted) val = 255 - val;
    const o = p * 4;
    out[o] = val;
    out[o + 1] = val;
    out[o + 2] = val;
    out[o + 3] = 255;
  }
  return out;
}
