import type {
  AdjustmentLayerMeta,
  LayerBlendMode,
  PixelChange,
  SkinFormat,
  SkinLayer,
  SkinModelType,
  UVRect,
} from '../types/skin';
import {
  SKIN_WIDTH,
  createEmptyLayerBuffer,
  getSkinHeight,
  splitImportedSkinPixels,
} from './SkinTexture';
import { applyAdjustmentLayerToBuffer, sampleMaskValue } from './adjustmentCompositor';

export type LayerMaskMap = Map<string, Uint8Array | Uint8ClampedArray>;

export interface BlendModeOption {
  id: LayerBlendMode;
  label: string;
}

export const BLEND_MODE_OPTIONS: BlendModeOption[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'darken', label: 'Darken' },
  { id: 'lighten', label: 'Lighten' },
  { id: 'additive', label: 'Additive' },
];

export const VALID_BLEND_MODES = new Set<LayerBlendMode>(
  BLEND_MODE_OPTIONS.map((opt) => opt.id),
);

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/**
 * Evaluates a normalized [0,1] separable blend channel for backdrop `d` and source `s`.
 */
function applyChannelBlend(d: number, s: number, mode: LayerBlendMode): number {
  switch (mode) {
    case 'normal':
      return s;
    case 'multiply':
      return d * s;
    case 'screen':
      return 1 - (1 - d) * (1 - s);
    case 'overlay':
      return d < 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s);
    case 'darken':
      return Math.min(d, s);
    case 'lighten':
      return Math.max(d, s);
    case 'additive':
      return Math.min(1, d + s);
  }
}

/**
 * Real pixel-level Porter-Duff + W3C separable blend compositing of `src` over `dst`
 * into `out` at byte offset `offset`. Operates on straight (non-premultiplied) RGBA bytes.
 */
export function blendPixelInto(
  dst: Uint8ClampedArray,
  src: Uint8ClampedArray,
  offset: number,
  layerOpacity: number,
  mode: LayerBlendMode,
): void {
  const rawSrcA = src[offset + 3];
  if (rawSrcA === 0 || layerOpacity <= 0) return;

  const sA = (rawSrcA / 255) * clamp01(layerOpacity);
  if (sA <= 0) return;

  const dA = dst[offset + 3] / 255;

  // Fast path when destination is completely transparent (no backdrop to blend with)
  if (dA <= 0) {
    dst[offset] = src[offset];
    dst[offset + 1] = src[offset + 1];
    dst[offset + 2] = src[offset + 2];
    dst[offset + 3] = Math.round(sA * 255);
    return;
  }

  // Fast path for opaque normal blend
  if (mode === 'normal' && sA >= 1) {
    dst[offset] = src[offset];
    dst[offset + 1] = src[offset + 1];
    dst[offset + 2] = src[offset + 2];
    dst[offset + 3] = 255;
    return;
  }

  const dR = dst[offset] / 255;
  const dG = dst[offset + 1] / 255;
  const dB = dst[offset + 2] / 255;

  const sR = src[offset] / 255;
  const sG = src[offset + 1] / 255;
  const sB = src[offset + 2] / 255;

  // W3C Compositing & Blending Level 1 formula for non-premultiplied straight alpha:
  // Cs_blended = (1 - dA) * Cs + dA * B(Cd, Cs)
  // outA = sA + dA * (1 - sA)
  // outC = (dA * (1 - sA) * Cd + sA * Cs_blended) / outA
  const bR = applyChannelBlend(dR, sR, mode);
  const bG = applyChannelBlend(dG, sG, mode);
  const bB = applyChannelBlend(dB, sB, mode);

  const outA = sA + dA * (1 - sA);
  if (outA <= 0) {
    dst[offset] = 0;
    dst[offset + 1] = 0;
    dst[offset + 2] = 0;
    dst[offset + 3] = 0;
    return;
  }

  const dstWeight = dA * (1 - sA);
  const invOutA = 1 / outA;

  const outR = (dstWeight * dR + sA * ((1 - dA) * sR + dA * bR)) * invOutA;
  const outG = (dstWeight * dG + sA * ((1 - dA) * sG + dA * bG)) * invOutA;
  const outB = (dstWeight * dB + sA * ((1 - dA) * sB + dA * bB)) * invOutA;

  dst[offset] = Math.round(clamp01(outR) * 255);
  dst[offset + 1] = Math.round(clamp01(outG) * 255);
  dst[offset + 2] = Math.round(clamp01(outB) * 255);
  dst[offset + 3] = Math.round(clamp01(outA) * 255);
}

/**
 * Composites a full ordered layer stack (index 0 = bottom, last index = top)
 * into a single RGBA buffer. Respects visibility, opacity, blend modes,
 * non-destructive adjustment layers with editable masks, and optional
 * Isolated Layer Mode (`isolatedLayerId`).
 *
 * Accepts either the legacy `(layers, buffers, format, isolated, target)`
 * or the mask-aware `(layers, buffers, masks, format, isolated, target)` signature.
 */
export function compositeLayerStack(
  layers: SkinLayer[],
  buffers: Map<string, Uint8ClampedArray>,
  masks: LayerMaskMap,
  format: SkinFormat,
  isolatedLayerId?: string | null,
  targetBuffer?: Uint8ClampedArray,
): Uint8ClampedArray;
export function compositeLayerStack(
  layers: SkinLayer[],
  buffers: Map<string, Uint8ClampedArray>,
  format: SkinFormat,
  isolatedLayerId?: string | null,
  targetBuffer?: Uint8ClampedArray,
): Uint8ClampedArray;
export function compositeLayerStack(
  layers: SkinLayer[],
  buffers: Map<string, Uint8ClampedArray>,
  masksOrFormat: LayerMaskMap | SkinFormat,
  formatOrIsolated: SkinFormat | string | null = null,
  isolatedOrTarget: string | null | Uint8ClampedArray = null,
  maybeTarget?: Uint8ClampedArray,
): Uint8ClampedArray {
  const hasMasks = masksOrFormat instanceof Map;
  const masks: LayerMaskMap | undefined = hasMasks ? masksOrFormat : undefined;
  const format: SkinFormat = hasMasks
    ? (formatOrIsolated as SkinFormat)
    : (masksOrFormat as SkinFormat);
  const isolated: string | null = hasMasks
    ? ((isolatedOrTarget as string | null) ?? null)
    : ((formatOrIsolated as string | null) ?? null);
  const targetBuffer: Uint8ClampedArray | undefined = hasMasks
    ? maybeTarget
    : isolatedOrTarget instanceof Uint8ClampedArray
      ? isolatedOrTarget
      : undefined;

  const height = getSkinHeight(format);
  const expectedLen = SKIN_WIDTH * height * 4;
  const out =
    targetBuffer && targetBuffer.length === expectedLen
      ? targetBuffer
      : createEmptyLayerBuffer(format);
  out.fill(0);

  const totalPixels = SKIN_WIDTH * height;

  if (isolated) {
    const isolatedIdx = layers.findIndex((l) => l.id === isolated);
    const isolatedLayer = isolatedIdx >= 0 ? layers[isolatedIdx] : undefined;
    if (!isolatedLayer) return out;

    if (isolatedLayer.type === 'adjustment' && isolatedLayer.adjustmentType) {
      // Preview an isolated adjustment layer over the visible stack directly beneath it
      for (let li = 0; li < isolatedIdx; li++) {
        const below = layers[li];
        if (!below.visible || below.opacity <= 0) continue;
        if (below.type === 'adjustment' && below.adjustmentType) {
          applyAdjustmentLayerToBuffer(
            out,
            below as AdjustmentLayerMeta,
            masks?.get(below.id),
            format,
          );
          continue;
        }
        const src = buffers.get(below.id);
        if (!src) continue;
        const len = Math.min(src.length, expectedLen);
        const opacity = clamp01(below.opacity);
        const belowMask = below.maskEnabled !== false ? masks?.get(below.id) : undefined;
        const belowInv = Boolean(below.maskInverted);
        if (belowMask) {
          for (let offset = 0, p = 0; offset < len; offset += 4, p++) {
            if (src[offset + 3] === 0) continue;
            let mv = sampleMaskValue(belowMask, p, totalPixels);
            if (belowInv) mv = 255 - mv;
            if (mv === 0) continue;
            blendPixelInto(out, src, offset, opacity * (mv / 255), below.blendMode);
          }
        } else {
          for (let offset = 0; offset < len; offset += 4) {
            if (src[offset + 3] === 0) continue;
            blendPixelInto(out, src, offset, opacity, below.blendMode);
          }
        }
      }
      applyAdjustmentLayerToBuffer(
        out,
        { ...(isolatedLayer as AdjustmentLayerMeta), visible: true },
        masks?.get(isolatedLayer.id),
        format,
      );
      return out;
    }

    const buf = buffers.get(isolatedLayer.id);
    if (buf) {
      const opacity = clamp01(isolatedLayer.opacity);
      const isoMask =
        isolatedLayer.maskEnabled !== false ? masks?.get(isolatedLayer.id) : undefined;
      const isoInv = Boolean(isolatedLayer.maskInverted);
      if (isoMask) {
        for (let i = 0, p = 0; i < expectedLen; i += 4, p++) {
          const a = buf[i + 3];
          if (a === 0) continue;
          let mv = sampleMaskValue(isoMask, p, totalPixels);
          if (isoInv) mv = 255 - mv;
          if (mv === 0) continue;
          out[i] = buf[i];
          out[i + 1] = buf[i + 1];
          out[i + 2] = buf[i + 2];
          out[i + 3] = Math.round(a * opacity * (mv / 255));
        }
      } else if (opacity >= 1) {
        out.set(buf.subarray(0, expectedLen));
      } else if (opacity > 0) {
        for (let i = 0; i < expectedLen; i += 4) {
          const a = buf[i + 3];
          if (a === 0) continue;
          out[i] = buf[i];
          out[i + 1] = buf[i + 1];
          out[i + 2] = buf[i + 2];
          out[i + 3] = Math.round(a * opacity);
        }
      }
    }
    return out;
  }

  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    if (!layer.visible || layer.opacity <= 0) continue;

    if (layer.type === 'adjustment' && layer.adjustmentType) {
      applyAdjustmentLayerToBuffer(
        out,
        layer as AdjustmentLayerMeta,
        masks?.get(layer.id),
        format,
      );
      continue;
    }

    const src = buffers.get(layer.id);
    if (!src) continue;
    const len = Math.min(src.length, expectedLen);
    const opacity = clamp01(layer.opacity);
    const mode = layer.blendMode;
    const layerMask = layer.maskEnabled !== false ? masks?.get(layer.id) : undefined;
    const maskInverted = Boolean(layer.maskInverted);

    if (layerMask) {
      for (let offset = 0, p = 0; offset < len; offset += 4, p++) {
        if (src[offset + 3] === 0) continue;
        let mv = sampleMaskValue(layerMask, p, totalPixels);
        if (maskInverted) mv = 255 - mv;
        if (mv === 0) continue;
        blendPixelInto(out, src, offset, opacity * (mv / 255), mode);
      }
    } else {
      for (let offset = 0; offset < len; offset += 4) {
        if (src[offset + 3] === 0) continue;
        blendPixelInto(out, src, offset, opacity, mode);
      }
    }
  }

  return out;
}

/**
 * Merges `topLayer` directly onto `bottomLayer`, producing a new independent RGBA buffer.
 * Preserves bottom layer's effective opacity and blend semantics when flattened together,
 * and applies adjustment layers with optional masks when merging downward.
 */
export function mergeTwoLayers(
  bottomLayer: SkinLayer,
  bottomBuf: Uint8ClampedArray,
  topLayer: SkinLayer,
  topBuf: Uint8ClampedArray,
  format: SkinFormat,
  masks?: LayerMaskMap,
): Uint8ClampedArray {
  const buffers = new Map<string, Uint8ClampedArray>([
    [bottomLayer.id, bottomBuf],
    [topLayer.id, topBuf],
  ]);
  if (masks) {
    return compositeLayerStack([bottomLayer, topLayer], buffers, masks, format, null);
  }
  return compositeLayerStack([bottomLayer, topLayer], buffers, format, null);
}

/**
 * Computes a sparse pixel diff between two equally sized RGBA buffers.
 * Used for memory-efficient undo/redo on layer replacements and clears.
 */
export function computeLayerPixelDiff(
  before: Uint8ClampedArray,
  after: Uint8ClampedArray,
): PixelChange[] {
  const changes: PixelChange[] = [];
  const totalPixels = Math.min(before.length, after.length) / 4;
  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    if (
      before[i] !== after[i] ||
      before[i + 1] !== after[i + 1] ||
      before[i + 2] !== after[i + 2] ||
      before[i + 3] !== after[i + 3]
    ) {
      changes.push({
        index: p,
        oldR: before[i],
        oldG: before[i + 1],
        oldB: before[i + 2],
        oldA: before[i + 3],
        newR: after[i],
        newG: after[i + 1],
        newB: after[i + 2],
        newA: after[i + 3],
      });
    }
  }
  return changes;
}

/**
 * Caches the composited full-sheet RGBA buffer and the split `{ base, outer }`
 * buffers used by the 3D skin renderer. Invalidates lazily only when revision,
 * format, model, or isolation state changes.
 */
export class LayerCompositeCache {
  private cachedRevision = -1;
  private cachedFormat: SkinFormat | null = null;
  private cachedIsolatedId: string | null | undefined = undefined;
  private compositeBuffer: Uint8ClampedArray | null = null;

  private cachedSplitRevision = -1;
  private cachedSplitFormat: SkinFormat | null = null;
  private cachedSplitModel: SkinModelType | null = null;
  private cachedSplitIsolatedId: string | null | undefined = undefined;
  private splitBuffers: { base: Uint8ClampedArray; outer: Uint8ClampedArray } | null = null;

  public compositeHits = 0;
  public compositeMisses = 0;

  public getComposite(
    revision: number,
    layers: SkinLayer[],
    buffers: Map<string, Uint8ClampedArray>,
    masks: LayerMaskMap,
    format: SkinFormat,
    isolatedLayerId: string | null,
  ): Uint8ClampedArray;
  public getComposite(
    revision: number,
    layers: SkinLayer[],
    buffers: Map<string, Uint8ClampedArray>,
    format: SkinFormat,
    isolatedLayerId: string | null,
  ): Uint8ClampedArray;
  public getComposite(
    revision: number,
    layers: SkinLayer[],
    buffers: Map<string, Uint8ClampedArray>,
    masksOrFormat: LayerMaskMap | SkinFormat,
    formatOrIsolated: SkinFormat | string | null,
    maybeIsolated?: string | null,
  ): Uint8ClampedArray {
    const hasMasks = masksOrFormat instanceof Map;
    const masks = hasMasks ? masksOrFormat : undefined;
    const format: SkinFormat = hasMasks
      ? (formatOrIsolated as SkinFormat)
      : (masksOrFormat as SkinFormat);
    const isolatedLayerId: string | null = hasMasks
      ? (maybeIsolated ?? null)
      : ((formatOrIsolated as string | null) ?? null);

    if (
      this.compositeBuffer &&
      this.cachedRevision === revision &&
      this.cachedFormat === format &&
      this.cachedIsolatedId === isolatedLayerId
    ) {
      this.compositeHits += 1;
      return this.compositeBuffer;
    }

    this.compositeMisses += 1;
    const nextBuf = masks
      ? compositeLayerStack(
          layers,
          buffers,
          masks,
          format,
          isolatedLayerId,
          this.compositeBuffer ?? undefined,
        )
      : compositeLayerStack(
          layers,
          buffers,
          format,
          isolatedLayerId,
          this.compositeBuffer ?? undefined,
        );
    this.compositeBuffer = nextBuf;
    this.cachedRevision = revision;
    this.cachedFormat = format;
    this.cachedIsolatedId = isolatedLayerId;
    return nextBuf;
  }

  public getSplitFor3D(
    revision: number,
    layers: SkinLayer[],
    buffers: Map<string, Uint8ClampedArray>,
    masks: LayerMaskMap,
    format: SkinFormat,
    model: SkinModelType,
    isolatedLayerId: string | null,
    uvRects: UVRect[],
  ): { base: Uint8ClampedArray; outer: Uint8ClampedArray };
  public getSplitFor3D(
    revision: number,
    layers: SkinLayer[],
    buffers: Map<string, Uint8ClampedArray>,
    format: SkinFormat,
    model: SkinModelType,
    isolatedLayerId: string | null,
    uvRects: UVRect[],
  ): { base: Uint8ClampedArray; outer: Uint8ClampedArray };
  public getSplitFor3D(
    revision: number,
    layers: SkinLayer[],
    buffers: Map<string, Uint8ClampedArray>,
    masksOrFormat: LayerMaskMap | SkinFormat,
    formatOrModel: SkinFormat | SkinModelType,
    modelOrIsolated: SkinModelType | string | null,
    isolatedOrRects: string | null | UVRect[],
    maybeRects?: UVRect[],
  ): { base: Uint8ClampedArray; outer: Uint8ClampedArray } {
    const hasMasks = masksOrFormat instanceof Map;
    const masks = hasMasks ? masksOrFormat : undefined;
    const format: SkinFormat = hasMasks
      ? (formatOrModel as SkinFormat)
      : (masksOrFormat as SkinFormat);
    const model: SkinModelType = hasMasks
      ? (modelOrIsolated as SkinModelType)
      : (formatOrModel as SkinModelType);
    const isolatedLayerId: string | null = hasMasks
      ? (isolatedOrRects as string | null)
      : (modelOrIsolated as string | null);
    const uvRects: UVRect[] = hasMasks
      ? (maybeRects as UVRect[])
      : (isolatedOrRects as UVRect[]);

    if (
      this.splitBuffers &&
      this.cachedSplitRevision === revision &&
      this.cachedSplitFormat === format &&
      this.cachedSplitModel === model &&
      this.cachedSplitIsolatedId === isolatedLayerId
    ) {
      return this.splitBuffers;
    }

    const comp = masks
      ? this.getComposite(revision, layers, buffers, masks, format, isolatedLayerId)
      : this.getComposite(revision, layers, buffers, format, isolatedLayerId);
    const split = splitImportedSkinPixels(comp, format, model, uvRects);
    this.splitBuffers = split;
    this.cachedSplitRevision = revision;
    this.cachedSplitFormat = format;
    this.cachedSplitModel = model;
    this.cachedSplitIsolatedId = isolatedLayerId;
    return split;
  }

  public invalidate(): void {
    this.cachedRevision = -1;
    this.cachedSplitRevision = -1;
  }

  public reset(): void {
    this.invalidate();
    this.compositeBuffer = null;
    this.splitBuffers = null;
    this.cachedFormat = null;
    this.cachedSplitFormat = null;
    this.cachedSplitModel = null;
    this.cachedIsolatedId = undefined;
    this.cachedSplitIsolatedId = undefined;
  }
}

/**
 * Checks whether a buffer has any non-transparent pixel.
 */
export function hasVisiblePixels(buffer: Uint8ClampedArray): boolean {
  for (let i = 3; i < buffer.length; i += 4) {
    if (buffer[i] > 0) return true;
  }
  return false;
}

/**
 * Creates a clean deep copy of a SkinLayer descriptor, including adjustment metadata.
 */
export function cloneSkinLayerMeta(layer: SkinLayer): SkinLayer {
  return {
    id: layer.id,
    name: layer.name,
    visible: layer.visible,
    opacity: layer.opacity,
    blendMode: layer.blendMode,
    locked: layer.locked,
    ...(layer.isBase ? { isBase: true } : {}),
    ...(layer.isModified ? { isModified: true } : {}),
    ...(layer.type ? { type: layer.type } : {}),
    ...(layer.adjustmentType ? { adjustmentType: layer.adjustmentType } : {}),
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
    ...(layer.maskEnabled !== undefined ? { maskEnabled: layer.maskEnabled } : {}),
    ...(layer.maskVisible !== undefined ? { maskVisible: layer.maskVisible } : {}),
    ...(layer.maskInverted !== undefined ? { maskInverted: layer.maskInverted } : {}),
  };
}
