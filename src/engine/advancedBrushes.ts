import {
  CHECKER_PRESETS,
  isCheckerPattern,
  type CheckerPatternId,
  quarterTurnsFromDegrees,
  sampleCheckerWeight,
} from './checkerPatterns';
import type {
  BlendBrushMode,
  CloneSourcePoint,
  DitherPatternId,
  FaceId,
  GradientStop,
  PixelChange,
  RGBA,
  SelectionCombineMode,
  SelectionRect,
  ShadingDirection,
  ShadingMode,
  SkinFormat,
  TextureCustomStamp,
  TexturePatternId,
  ToolId,
  ToolSettings,
} from '../types/skin';
import { getClusterOffsets } from './skinDesignBrushes';
import {
  blendSourceOver,
  clampByte,
  colorDistance,
  hexToRgba,
  hsvToRgb,
  rgbToHsv,
} from './colorUtils';
import {
  expandBrushFootprint,
  expandWithSymmetry,
  isPixelAllowed,
  type PaintContext,
} from './PaintingEngine';
import { getSkinHeight, SKIN_WIDTH } from './SkinTexture';
import { findUVRectAt, getMirroredPixels } from './SkinUV';
import {
  inverseRotatePoint,
  mapCloneOffset,
  resolveBrushOrientation,
  resolveCloneTransform,
  type ResolvedOrientation,
} from './brushOrientation';

export interface RegionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Single pixel-writing choke point for brush strokes. Enforces the drawing-constraint
 * allow mask (`ctx.drawMask`) so no brush can write outside the permitted UV regions.
 */
function recordPixelWrite(
  ctx: { buffer: Uint8ClampedArray; drawMask?: Uint8Array | null },
  idx: number,
  next: RGBA,
  changeMap: Map<number, PixelChange>,
): boolean {
  if (ctx.drawMask && ctx.drawMask[idx] !== 1) return false;
  const buffer = ctx.buffer;
  const i = idx * 4;
  const oldR = buffer[i];
  const oldG = buffer[i + 1];
  const oldB = buffer[i + 2];
  const oldA = buffer[i + 3];

  const nr = clampByte(next.r);
  const ng = clampByte(next.g);
  const nb = clampByte(next.b);
  const na = clampByte(next.a);

  if (nr === oldR && ng === oldG && nb === oldB && na === oldA) {
    return false;
  }

  const existing = changeMap.get(idx);
  if (!existing) {
    changeMap.set(idx, {
      index: idx,
      oldR,
      oldG,
      oldB,
      oldA,
      newR: nr,
      newG: ng,
      newB: nb,
      newA: na,
    });
  } else {
    existing.newR = nr;
    existing.newG = ng;
    existing.newB = nb;
    existing.newA = na;
  }

  buffer[i] = nr;
  buffer[i + 1] = ng;
  buffer[i + 2] = nb;
  buffer[i + 3] = na;
  return true;
}

function readPixel(buffer: Uint8ClampedArray, x: number, y: number): RGBA {
  const i = (y * SKIN_WIDTH + x) * 4;
  return {
    r: buffer[i],
    g: buffer[i + 1],
    b: buffer[i + 2],
    a: buffer[i + 3],
  };
}

function resolveRegionRect(
  x: number,
  y: number,
  ctx: Pick<PaintContext, 'format' | 'model' | 'layer'>,
  clipRect?: RegionRect,
): RegionRect {
  if (clipRect) return clipRect;
  const uvRect = findUVRectAt(x, y, ctx.model, ctx.format, ctx.layer);
  if (uvRect) return { x: uvRect.x, y: uvRect.y, w: uvRect.w, h: uvRect.h };
  return { x: 0, y: 0, w: SKIN_WIDTH, h: getSkinHeight(ctx.format) };
}

function insideRegion(x: number, y: number, r: RegionRect): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

// ---------------------------------------------------------------------------
// 1. Color Blending Brush
// ---------------------------------------------------------------------------

export function applyBlendBrush(
  points: Array<{ x: number; y: number }>,
  primaryColor: RGBA,
  mode: BlendBrushMode,
  strength: number,
  opacity: number,
  brushSize: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
): boolean {
  const effWeight = Math.max(0.02, Math.min(1, strength * opacity));
  const snapshot = new Uint8ClampedArray(ctx.buffer);
  let mutated = false;

  const unique = expandBatchFootprints(points, brushSize, ctx, clipRect);

  for (const pt of unique) {
    const center = readPixel(snapshot, pt.x, pt.y);
    if (center.a === 0 && mode !== 'colorMix') continue;
    const region = resolveRegionRect(pt.x, pt.y, ctx, clipRect);

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumW = 0;
    let maxEdgeDist = 0;

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = pt.x + dx;
        const ny = pt.y + dy;
        if (!insideRegion(nx, ny, region)) continue;
        const nb = readPixel(snapshot, nx, ny);
        if (nb.a === 0) continue;

        let w = dx === 0 && dy === 0 ? 2.0 : dx === 0 || dy === 0 ? 1.4 : 0.85;
        const dist = colorDistance(center, nb);
        if (dist > maxEdgeDist) maxEdgeDist = dist;

        if (mode === 'smooth') {
          // Edge-preserving pixel-art smoothing: attenuate cross-outline neighbors
          const edgeAtten = dist > 110 ? 0.12 : dist > 55 ? 0.45 : 1.0;
          w *= edgeAtten;
        } else if (mode === 'softenEdges') {
          if (dx === 0 && dy === 0) {
            w = 1.0;
          } else {
            // Focus on immediate 4-neighbors to soften hard stair-steps cleanly
            w = dx === 0 || dy === 0 ? 1.15 : 0.35;
          }
        }

        const alphaWeight = w * (nb.a / 255);
        sumR += nb.r * alphaWeight;
        sumG += nb.g * alphaWeight;
        sumB += nb.b * alphaWeight;
        sumW += alphaWeight;
      }
    }

    if (sumW <= 0.001) continue;

    let avgR = sumR / sumW;
    let avgG = sumG / sumW;
    let avgB = sumB / sumW;

    if (mode === 'colorMix') {
      avgR = avgR * 0.65 + primaryColor.r * 0.35;
      avgG = avgG * 0.65 + primaryColor.g * 0.35;
      avgB = avgB * 0.65 + primaryColor.b * 0.35;
    }

    let localBlend = effWeight;
    if (mode === 'softenEdges') {
      // Strongest on sharp contrast edges, minimal on already flat areas
      const edgeFactor = Math.min(1, maxEdgeDist / 120);
      localBlend = effWeight * (0.25 + 0.75 * edgeFactor);
    }

    const baseR = center.a === 0 ? avgR : center.r;
    const baseG = center.a === 0 ? avgG : center.g;
    const baseB = center.a === 0 ? avgB : center.b;
    const nextA = center.a === 0 ? clampByte(effWeight * 255) : center.a;

    const next: RGBA = {
      r: baseR + (avgR - baseR) * localBlend,
      g: baseG + (avgG - baseG) * localBlend,
      b: baseB + (avgB - baseB) * localBlend,
      a: nextA,
    };

    if (recordPixelWrite(ctx, pt.y * SKIN_WIDTH + pt.x, next, changeMap)) {
      mutated = true;
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 2. Shading Brush (Hue-Preserving + Optional Directional Lighting)
// ---------------------------------------------------------------------------

function getDirectionVector(dir: ShadingDirection, customAngleDeg: number): { x: number; y: number } {
  switch (dir) {
    case 'top':
      return { x: 0, y: -1 };
    case 'bottom':
      return { x: 0, y: 1 };
    case 'left':
      return { x: -1, y: 0 };
    case 'right':
      return { x: 1, y: 0 };
    case 'custom': {
      const rad = (customAngleDeg * Math.PI) / 180;
      return { x: Math.cos(rad), y: Math.sin(rad) };
    }
    case 'none':
    default:
      return { x: 0, y: 0 };
  }
}

export function applyShadingBrush(
  centers: Array<{ x: number; y: number }>,
  mode: ShadingMode,
  intensity: number,
  opacity: number,
  brushSize: number,
  direction: ShadingDirection,
  directionAngleDeg: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
): boolean {
  const stepFactor = Math.max(0.02, Math.min(1, intensity * opacity));
  const dirVec = getDirectionVector(direction, directionAngleDeg);
  const hasDir = direction !== 'none';
  const visited = new Set<number>();
  let mutated = false;

  for (const center of centers) {
    const stamped = expandWithSymmetry(center.x, center.y, brushSize, ctx, clipRect);
    for (const pt of stamped) {
      const idx = pt.y * SKIN_WIDTH + pt.x;
      if (visited.has(idx)) continue;
      visited.add(idx);

      const cur = readPixel(ctx.buffer, pt.x, pt.y);
      if (cur.a === 0) continue;

      let dirMultiplier = 1;
      if (hasDir) {
        const region = resolveRegionRect(pt.x, pt.y, ctx, clipRect);
        const cx = region.x + (region.w - 1) / 2;
        const cy = region.y + (region.h - 1) / 2;
        const halfExtent = Math.max(1, Math.max(region.w, region.h) / 2);
        const nx = (pt.x - cx) / halfExtent;
        const ny = (pt.y - cy) / halfExtent;
        // Dot product along light axis gives smooth predictable weighting 0.4x .. 1.4x
        const proj = nx * dirVec.x + ny * dirVec.y;
        const isLightening = mode === 'dodge' || mode === 'highlight';
        const signed = isLightening ? proj : -proj;
        dirMultiplier = Math.max(0.35, Math.min(1.45, 0.9 + signed * 0.55));
      }

      const eff = Math.min(0.95, stepFactor * dirMultiplier);
      const { h, s, v } = rgbToHsv(cur.r, cur.g, cur.b);

      let nextS = s;
      let nextV = v;

      switch (mode) {
        case 'dodge':
          nextV = Math.min(1, v + (1 - v) * eff * 0.35 + eff * 0.14);
          nextS = Math.max(0, s - eff * 0.04);
          break;
        case 'burn':
          nextV = Math.max(0, v * (1 - eff * 0.35) - eff * 0.05);
          nextS = Math.min(1, s + eff * 0.04);
          break;
        case 'highlight':
          nextV = Math.min(1, v + (1 - v) * eff * 0.55 + eff * 0.18);
          nextS = Math.max(0, s * (1 - eff * 0.16));
          break;
        case 'shadow':
          nextV = Math.max(0, v * (1 - eff * 0.48) - eff * 0.08);
          nextS = Math.min(1, s + (1 - s) * eff * 0.1);
          break;
        case 'midtone':
          nextV = v + (0.52 - v) * eff * 0.55;
          break;
      }

      // Preserve exact hue `h` across every shading mode
      const rgb = hsvToRgb(h, nextS, nextV);
      if (
        recordPixelWrite(
          ctx,
          idx,
          { r: rgb.r, g: rgb.g, b: rgb.b, a: cur.a },
          changeMap,
        )
      ) {
        mutated = true;
      }
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 3. Clone Brush (UV-Aware + Orientation Modes + Continuous Offset)
// ---------------------------------------------------------------------------

export interface CloneStrokeOptions {
  sourcePoint: CloneSourcePoint;
  strokeOriginDest: { x: number; y: number };
  sourceBuffer: Uint8ClampedArray;
  sourceLayer: CloneSourcePoint['layer'];
  destFace?: FaceId;
  brushSize: number;
  opacity: number;
  hardness: number;
  cloneOrientation: ToolSettings['cloneOrientation'];
  cloneManualRotation: ToolSettings['cloneManualRotation'];
  globalOrientation?: ResolvedOrientation;
}

export function applyCloneBrush(
  centers: Array<{ x: number; y: number }>,
  opts: CloneStrokeOptions,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
): boolean {
  const h = getSkinHeight(ctx.format);
  const { angleDeg, flipH, flipV } = resolveCloneTransform(
    opts.cloneOrientation,
    opts.cloneManualRotation,
    opts.sourcePoint.face,
    opts.destFace,
    opts.globalOrientation,
  );

  // Maintain constant source-to-destination offset throughout the entire stroke
  const offsetX = opts.sourcePoint.x - opts.strokeOriginDest.x;
  const offsetY = opts.sourcePoint.y - opts.strokeOriginDest.y;

  // Source region UV boundary prevents accidental atlas wrapping across unrelated body parts
  const srcUvRect = findUVRectAt(
    opts.sourcePoint.x,
    opts.sourcePoint.y,
    ctx.model,
    ctx.format,
    opts.sourceLayer,
  );

  const radius = Math.max(0.5, opts.brushSize / 2);
  let mutated = false;

  for (const center of centers) {
    const stampOffsets = expandBrushFootprint(0, 0, opts.brushSize);

    for (const off of stampOffsets) {
      const dstX = center.x + off.x;
      const dstY = center.y + off.y;
      if (dstX < 0 || dstY < 0 || dstX >= SKIN_WIDTH || dstY >= h) continue;
      if (clipRect && !insideRegion(dstX, dstY, clipRect)) continue;

      // Map destination stamp offset back to rotated/flipped source offset
      const { sx: srcOffX, sy: srcOffY } = mapCloneOffset(off.x, off.y, angleDeg, flipH, flipV);
      const srcX = center.x + offsetX + srcOffX;
      const srcY = center.y + offsetY + srcOffY;

      if (srcX < 0 || srcY < 0 || srcX >= SKIN_WIDTH || srcY >= h) continue;
      if (
        srcUvRect &&
        (srcX < srcUvRect.x ||
          srcX >= srcUvRect.x + srcUvRect.w ||
          srcY < srcUvRect.y ||
          srcY >= srcUvRect.y + srcUvRect.h)
      ) {
        continue;
      }

      const sampled = readPixel(opts.sourceBuffer, srcX, srcY);
      if (sampled.a === 0) continue;

      const dist = Math.hypot(off.x, off.y);
      const softStart = radius * opts.hardness;
      let falloff = 1;
      if (opts.brushSize > 1 && opts.hardness < 0.99 && dist > softStart) {
        falloff = Math.max(0.15, 1 - (dist - softStart) / Math.max(0.5, radius - softStart));
      }
      const effOpacity = Math.max(0.02, Math.min(1, opts.opacity * falloff));

      const mirrorTargets = ctx.mirror.enabled
        ? getMirroredPixels(
            dstX,
            dstY,
            ctx.model,
            ctx.format,
            ctx.layer,
            ctx.mirror.horizontal,
            ctx.mirror.vertical,
          )
        : [{ x: dstX, y: dstY }];

      for (const mp of mirrorTargets) {
        if (!isPixelAllowed(mp.x, mp.y, ctx)) continue;
        const idx = mp.y * SKIN_WIDTH + mp.x;
        const cur = readPixel(ctx.buffer, mp.x, mp.y);
        const next =
          effOpacity >= 0.999 && sampled.a === 255
            ? sampled
            : blendSourceOver(cur, sampled, effOpacity);
        if (recordPixelWrite(ctx, idx, next, changeMap)) {
          mutated = true;
        }
      }
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 4A. Pixel Perfect Filter (L-Corner Elimination)
// ---------------------------------------------------------------------------

/**
 * Pure L-corner pixel-perfect stroke filter.
 * Buffer maintains recent raw integer coordinates; when `p_{k-1}` forms a 90-degree
 * L-corner between two diagonally adjacent pixels `p_{k-2}` and `p_k`, `p_{k-1}` is discarded
 * so crisp 1px pixel-art curves are produced without double-thick stairs.
 */
export class PixelPerfectStrokeFilter {
  private buffer: Array<{ x: number; y: number }> = [];

  public reset(): void {
    this.buffer = [];
  }

  public push(pt: { x: number; y: number }): Array<{ x: number; y: number }> {
    const last = this.buffer[this.buffer.length - 1];
    if (last && last.x === pt.x && last.y === pt.y) {
      return [];
    }

    this.buffer.push({ x: pt.x, y: pt.y });
    if (this.buffer.length < 3) {
      return [];
    }

    const p0 = this.buffer[0];
    const p1 = this.buffer[1];
    const p2 = this.buffer[2];

    const isDiagonal = Math.abs(p2.x - p0.x) === 1 && Math.abs(p2.y - p0.y) === 1;
    const isCorner =
      (p1.x === p0.x && p1.y === p2.y) || (p1.y === p0.y && p1.x === p2.x);

    if (isDiagonal && isCorner) {
      // Drop L-corner pixel p1
      this.buffer.splice(1, 1);
      return [];
    }

    const emitted = this.buffer.shift()!;
    return [emitted];
  }

  public flush(): Array<{ x: number; y: number }> {
    const out = this.buffer.slice();
    this.buffer = [];
    return out;
  }
}

// ---------------------------------------------------------------------------
// 4B. Dithering Brush
// ---------------------------------------------------------------------------

const DITHER_4X4: Record<Exclude<DitherPatternId, 'custom'>, number[]> = {
  checkerboard: [
    1, 0, 1, 0,
    0, 1, 0, 1,
    1, 0, 1, 0,
    0, 1, 0, 1,
  ],
  density25: [
    1, 0, 0, 0,
    0, 0, 1, 0,
    1, 0, 0, 0,
    0, 0, 1, 0,
  ],
  density50: [
    1, 0, 1, 0,
    0, 1, 0, 1,
    1, 0, 1, 0,
    0, 1, 0, 1,
  ],
  density75: [
    1, 1, 1, 0,
    1, 0, 1, 1,
    1, 1, 0, 1,
    0, 1, 1, 1,
  ],
};

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function sampleDitherMask(
  x: number,
  y: number,
  pattern: DitherPatternId,
  customMatrix: number[],
  orientationAngleDeg: number,
): 0 | 1 {
  const { rx, ry } = inverseRotatePoint(x, y, orientationAngleDeg);
  const px = mod(Math.round(rx), 4);
  const py = mod(Math.round(ry), 4);
  const mat =
    pattern === 'custom' && customMatrix.length >= 16
      ? customMatrix
      : DITHER_4X4[pattern === 'custom' ? 'checkerboard' : pattern];
  return mat[py * 4 + px] ? 1 : 0;
}

export function applyDitherBrush(
  centers: Array<{ x: number; y: number }>,
  fgColor: RGBA,
  bgColor: RGBA,
  opacity: number,
  brushSize: number,
  pattern: DitherPatternId,
  customMatrix: number[],
  orientationAngleDeg: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
): boolean {
  const targets = expandBatchFootprints(centers, brushSize, ctx, clipRect);
  let mutated = false;

  for (const pt of targets) {
    const bit = sampleDitherMask(pt.x, pt.y, pattern, customMatrix, orientationAngleDeg);
    const chosen = bit === 1 ? fgColor : bgColor;
    const cur = readPixel(ctx.buffer, pt.x, pt.y);
    const next =
      opacity >= 0.999 && chosen.a === 255 ? chosen : blendSourceOver(cur, chosen, opacity);
    if (recordPixelWrite(ctx, pt.y * SKIN_WIDTH + pt.x, next, changeMap)) {
      mutated = true;
    }
  }
  return mutated;
}

// ---------------------------------------------------------------------------
// 4C. Texture Brush
// ---------------------------------------------------------------------------

export interface TexturePatternDef {
  size: number;
  weights: number[]; // 0 = transparent, 0..1 = alpha weight
}

// Checkerboard presets are generated from checkerPatterns.ts, not stored here.
export const BUILTIN_TEXTURE_PATTERNS: Record<
  Exclude<TexturePatternId, 'custom' | CheckerPatternId>,
  TexturePatternDef
> = {
  stripes: {
    size: 4,
    weights: [
      1, 1, 0, 0,
      0, 1, 1, 0,
      0, 0, 1, 1,
      1, 0, 0, 1,
    ],
  },
  checkerboard: {
    size: 4,
    weights: [
      1, 0, 1, 0,
      0, 1, 0, 1,
      1, 0, 1, 0,
      0, 1, 0, 1,
    ],
  },
  dots: {
    size: 4,
    weights: [
      1, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 1, 0,
      0, 0, 0, 0,
    ],
  },
  crosses: {
    size: 5,
    weights: [
      0, 0, 1, 0, 0,
      0, 0, 1, 0, 0,
      1, 1, 1, 1, 1,
      0, 0, 1, 0, 0,
      0, 0, 1, 0, 0,
    ],
  },
  diamond: {
    size: 5,
    weights: [
      0, 0, 1, 0, 0,
      0, 1, 0.4, 1, 0,
      1, 0.4, 1, 0.4, 1,
      0, 1, 0.4, 1, 0,
      0, 0, 1, 0, 0,
    ],
  },
  bricks: {
    size: 4,
    weights: [
      1, 1, 1, 0,
      0.2, 0.2, 0.2, 0,
      1, 0, 1, 1,
      0.2, 0, 0.2, 0.2,
    ],
  },
  weave: {
    size: 4,
    weights: [
      1, 1, 0.25, 0,
      0, 0.25, 1, 1,
      1, 0, 1, 0.25,
      0.25, 1, 0, 1,
    ],
  },
  scales: {
    size: 4,
    weights: [
      0, 1, 1, 0,
      1, 0.3, 0.3, 1,
      0, 0.5, 0.5, 0,
      1, 0, 0, 1,
    ],
  },
  bark: {
    size: 4,
    weights: [
      1, 0, 0.7, 0,
      0.8, 0, 1, 0,
      0.5, 0.3, 0.8, 0,
      1, 0, 0.4, 0.2,
    ],
  },
};

export function sampleTexturePatternWeight(
  dx: number,
  dy: number,
  pattern: TexturePatternId,
  customMatrix: number[],
  scale: number,
  rotationDeg: number,
  flipH = false,
  flipV = false,
): number {
  const s = Math.max(1, Math.min(3, Math.round(scale)));
  if (isCheckerPattern(pattern)) {
    return sampleCheckerWeight(dx, dy, CHECKER_PRESETS[pattern], flipH, flipV, quarterTurnsFromDegrees(rotationDeg));
  }
  const { rx, ry } = inverseRotatePoint(dx, dy, rotationDeg);
  const fx = flipH ? -rx : rx;
  const fy = flipV ? -ry : ry;
  const sx = Math.floor(Math.round(fx) / s);
  const sy = Math.floor(Math.round(fy) / s);

  if (pattern === 'custom' && customMatrix.length >= 25) {
    const px = mod(sx + 2, 5);
    const py = mod(sy + 2, 5);
    return customMatrix[py * 5 + px] ? 1 : 0;
  }

  const def = BUILTIN_TEXTURE_PATTERNS[pattern === 'custom' ? 'stripes' : pattern];
  const px = mod(sx, def.size);
  const py = mod(sy, def.size);
  return def.weights[py * def.size + px] ?? 0;
}

function sampleCustomStampRgba(
  offX: number,
  offY: number,
  stamp: TextureCustomStamp,
  scale: number,
  rotationDeg: number,
  flipH: boolean,
  flipV: boolean,
): RGBA | null {
  const s = Math.max(1, Math.min(3, Math.round(scale)));
  const { rx, ry } = inverseRotatePoint(offX, offY, rotationDeg);
  const fx = flipH ? -rx : rx;
  const fy = flipV ? -ry : ry;
  const sx = Math.floor(Math.round(fx) / s) + Math.floor(stamp.width / 2);
  const sy = Math.floor(Math.round(fy) / s) + Math.floor(stamp.height / 2);
  if (sx < 0 || sx >= stamp.width || sy < 0 || sy >= stamp.height) return null;
  const idx = (sy * stamp.width + sx) * 4;
  const a = stamp.pixels[idx + 3] ?? 0;
  if (a <= 0) return null;
  return {
    r: stamp.pixels[idx] ?? 0,
    g: stamp.pixels[idx + 1] ?? 0,
    b: stamp.pixels[idx + 2] ?? 0,
    a,
  };
}

export function applyTextureBrush(
  centers: Array<{ x: number; y: number }>,
  fgColor: RGBA,
  opacity: number,
  brushSize: number,
  pattern: TexturePatternId,
  customMatrix: number[],
  scale: number,
  rotationDeg: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
  flipH = false,
  flipV = false,
  customStamp: TextureCustomStamp | null = null,
): boolean {
  let mutated = false;
  const seen = new Set<number>();
  const s = Math.max(1, Math.min(3, Math.round(scale)));

  for (const center of centers) {
    if (isCheckerPattern(pattern)) {
      // Absolute-anchored checkerboard: same output for any stroke, 2D or 3D input.
      const preset = CHECKER_PRESETS[pattern];
      const turns = quarterTurnsFromDegrees(rotationDeg);
      const checkOffsets = expandBrushFootprint(0, 0, brushSize);
      for (const off of checkOffsets) {
        const px = center.x + off.x;
        const py = center.y + off.y;
        if (sampleCheckerWeight(px, py, preset, flipH, flipV, turns) === 0) continue;
        const targets = expandWithSymmetry(px, py, 1, ctx, clipRect);
        for (const pt of targets) {
          const idx = pt.y * SKIN_WIDTH + pt.x;
          if (seen.has(idx)) continue;
          seen.add(idx);
          const cur = readPixel(ctx.buffer, pt.x, pt.y);
          const effOp = Math.max(0.02, Math.min(1, opacity));
          const next =
            effOp >= 0.999 && fgColor.a === 255 ? fgColor : blendSourceOver(cur, fgColor, effOp);
          if (recordPixelWrite(ctx, idx, next, changeMap)) {
            mutated = true;
          }
        }
      }
      continue;
    }

    if (pattern === 'custom' && customStamp && customStamp.width > 0 && customStamp.height > 0) {
      const spanW = customStamp.width * s;
      const spanH = customStamp.height * s;
      const maxRadius = Math.ceil(Math.max(spanW, spanH) / 2) + 1;
      for (let oy = -maxRadius; oy <= maxRadius; oy++) {
        for (let ox = -maxRadius; ox <= maxRadius; ox++) {
          const sampled = sampleCustomStampRgba(
            ox,
            oy,
            customStamp,
            s,
            rotationDeg,
            flipH,
            flipV,
          );
          if (!sampled || sampled.a <= 0) continue;

          const targets = expandWithSymmetry(center.x + ox, center.y + oy, 1, ctx, clipRect);
          for (const pt of targets) {
            const idx = pt.y * SKIN_WIDTH + pt.x;
            if (seen.has(idx)) continue;
            seen.add(idx);

            const cur = readPixel(ctx.buffer, pt.x, pt.y);
            const effOp = Math.max(0.02, Math.min(1, opacity * (sampled.a / 255)));
            const srcColor: RGBA = { r: sampled.r, g: sampled.g, b: sampled.b, a: 255 };
            const next =
              effOp >= 0.999 ? srcColor : blendSourceOver(cur, srcColor, effOp);
            if (recordPixelWrite(ctx, idx, next, changeMap)) {
              mutated = true;
            }
          }
        }
      }
      continue;
    }

    const offsets = expandBrushFootprint(0, 0, brushSize);
    for (const off of offsets) {
      const weight = sampleTexturePatternWeight(
        center.x + off.x,
        center.y + off.y,
        pattern,
        customMatrix,
        scale,
        rotationDeg,
        flipH,
        flipV,
      );
      if (weight <= 0.01) continue; // Preserve transparent pattern cells!

      const targets = expandWithSymmetry(center.x + off.x, center.y + off.y, 1, ctx, clipRect);
      for (const pt of targets) {
        const idx = pt.y * SKIN_WIDTH + pt.x;
        if (seen.has(idx)) continue;
        seen.add(idx);

        const cur = readPixel(ctx.buffer, pt.x, pt.y);
        const effOp = Math.max(0.02, Math.min(1, opacity * weight));
        const next =
          effOp >= 0.999 && fgColor.a === 255 ? fgColor : blendSourceOver(cur, fgColor, effOp);
        if (recordPixelWrite(ctx, idx, next, changeMap)) {
          mutated = true;
        }
      }
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 4D. Selection Rasterizer, Combiner & Selection-Based Fill Brush
// ---------------------------------------------------------------------------

function pointInPolygon(px: number, py: number, poly: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x + 0.5;
    const yi = poly[i].y + 0.5;
    const xj = poly[j].x + 0.5;
    const yj = poly[j].y + 0.5;

    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function selectionToMask(sel: SelectionRect | null, format: SkinFormat): Uint8Array {
  const h = getSkinHeight(format);
  const mask = new Uint8Array(SKIN_WIDTH * h);
  if (!sel) return mask;
  if (sel.mask && sel.mask.length === mask.length) {
    mask.set(sel.mask);
    return mask;
  }
  for (let y = Math.max(0, sel.y); y < Math.min(h, sel.y + sel.h); y++) {
    for (let x = Math.max(0, sel.x); x < Math.min(SKIN_WIDTH, sel.x + sel.w); x++) {
      mask[y * SKIN_WIDTH + x] = 1;
    }
  }
  return mask;
}

export function maskToSelectionRect(mask: Uint8Array, format: SkinFormat): SelectionRect | null {
  const h = getSkinHeight(format);
  let minX = SKIN_WIDTH;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < SKIN_WIDTH; x++) {
      if (mask[y * SKIN_WIDTH + x] === 1) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return {
    x: minX,
    y: minY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
    mask,
  };
}

export function rasterizeFreehandSelection(
  points: Array<{ x: number; y: number }>,
  format: SkinFormat,
): SelectionRect | null {
  if (points.length === 0) return null;
  const h = getSkinHeight(format);
  const mask = new Uint8Array(SKIN_WIDTH * h);

  if (points.length < 3) {
    for (const p of points) {
      if (p.x >= 0 && p.x < SKIN_WIDTH && p.y >= 0 && p.y < h) {
        mask[p.y * SKIN_WIDTH + p.x] = 1;
      }
    }
    return maskToSelectionRect(mask, format);
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < SKIN_WIDTH; x++) {
      if (pointInPolygon(x + 0.5, y + 0.5, points)) {
        mask[y * SKIN_WIDTH + x] = 1;
      }
    }
  }
  // Ensure boundary stroke points are included cleanly
  for (const p of points) {
    if (p.x >= 0 && p.x < SKIN_WIDTH && p.y >= 0 && p.y < h) {
      mask[p.y * SKIN_WIDTH + p.x] = 1;
    }
  }

  return maskToSelectionRect(mask, format);
}

export function combineSelections(
  existing: SelectionRect | null,
  incoming: SelectionRect | null,
  mode: SelectionCombineMode,
  format: SkinFormat,
): SelectionRect | null {
  if (!incoming) return mode === 'replace' ? null : existing;
  if (mode === 'replace' || !existing) return incoming;

  const prevMask = selectionToMask(existing, format);
  const nextMask = selectionToMask(incoming, format);
  const out = new Uint8Array(prevMask.length);

  for (let i = 0; i < out.length; i++) {
    if (mode === 'add') {
      out[i] = prevMask[i] || nextMask[i] ? 1 : 0;
    } else {
      out[i] = prevMask[i] && !nextMask[i] ? 1 : 0;
    }
  }

  return maskToSelectionRect(out, format);
}

export function applySelectionFillBrush(
  centers: Array<{ x: number; y: number }>,
  fgColor: RGBA,
  opacity: number,
  brushSize: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
): boolean {
  if (!ctx.selection) return false;
  const targets = expandBatchFootprints(centers, brushSize, ctx, clipRect);
  let mutated = false;
  for (const pt of targets) {
    const cur = readPixel(ctx.buffer, pt.x, pt.y);
    const next =
      opacity >= 0.999 && fgColor.a === 255 ? fgColor : blendSourceOver(cur, fgColor, opacity);
    if (recordPixelWrite(ctx, pt.y * SKIN_WIDTH + pt.x, next, changeMap)) {
      mutated = true;
    }
  }
  return mutated;
}

// ---------------------------------------------------------------------------
// 4E. Replace Color Brush
// ---------------------------------------------------------------------------

export function applyReplaceColorBrush(
  centers: Array<{ x: number; y: number }>,
  targetColor: RGBA,
  replacementColor: RGBA,
  tolerance: number,
  opacity: number,
  brushSize: number,
  bodyPartOnly: boolean,
  anchorPart: ReturnType<typeof findUVRectAt>,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
): boolean {
  if (targetColor.a === 0) return false;
  // RGB Euclidean distance max is sqrt(3 * 255^2) ≈ 441.67
  const maxDist = (Math.max(0, Math.min(100, tolerance)) / 100) * 441.7;
  const targets = expandBatchFootprints(centers, brushSize, ctx, clipRect);
  let mutated = false;

  for (const pt of targets) {
    if (bodyPartOnly && anchorPart) {
      const ptUv = findUVRectAt(pt.x, pt.y, ctx.model, ctx.format, ctx.layer);
      if (!ptUv || ptUv.part !== anchorPart.part) continue;
    }

    const cur = readPixel(ctx.buffer, pt.x, pt.y);
    if (cur.a === 0) continue; // Strictly preserve transparency!

    const dist = Math.hypot(cur.r - targetColor.r, cur.g - targetColor.g, cur.b - targetColor.b);
    if (dist > maxDist) continue;

    const mixed: RGBA = {
      r: cur.r + (replacementColor.r - cur.r) * opacity,
      g: cur.g + (replacementColor.g - cur.g) * opacity,
      b: cur.b + (replacementColor.b - cur.b) * opacity,
      a: cur.a,
    };

    if (recordPixelWrite(ctx, pt.y * SKIN_WIDTH + pt.x, mixed, changeMap)) {
      mutated = true;
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 4F. Gradient Brush (Linear / Radial + Multi-Stop + Transparent Mode)
// ---------------------------------------------------------------------------

function sampleGradientStops(
  t: number,
  stops: GradientStop[],
  fgHex: string,
  bgHex: string,
  colorMode: ToolSettings['gradientColorMode'],
): RGBA {
  const clampedT = Math.max(0, Math.min(1, t));
  if (colorMode === 'fgToTransparent') {
    const fg = hexToRgba(fgHex, 255);
    return { r: fg.r, g: fg.g, b: fg.b, a: clampByte((1 - clampedT) * 255) };
  }

  const ordered =
    stops.length >= 2
      ? [...stops].sort((a, b) => a.offset - b.offset)
      : [
          { offset: 0, color: fgHex },
          { offset: 1, color: bgHex },
        ];

  if (clampedT <= ordered[0].offset) return hexToRgba(ordered[0].color, 255);
  const last = ordered[ordered.length - 1];
  if (clampedT >= last.offset) return hexToRgba(last.color, 255);

  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i];
    const b = ordered[i + 1];
    if (clampedT >= a.offset && clampedT <= b.offset) {
      const span = Math.max(1e-5, b.offset - a.offset);
      const localT = (clampedT - a.offset) / span;
      const ca = hexToRgba(a.color, 255);
      const cb = hexToRgba(b.color, 255);
      return {
        r: clampByte(ca.r + (cb.r - ca.r) * localT),
        g: clampByte(ca.g + (cb.g - ca.g) * localT),
        b: clampByte(ca.b + (cb.b - ca.b) * localT),
        a: 255,
      };
    }
  }
  return hexToRgba(fgHex, 255);
}

export function applyGradientBrush(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  gradientType: ToolSettings['gradientType'],
  colorMode: ToolSettings['gradientColorMode'],
  stops: GradientStop[],
  fgHex: string,
  bgHex: string,
  opacity: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
): boolean {
  const region = clipRect ?? (() => {
    if (ctx.selection) {
      return { x: ctx.selection.x, y: ctx.selection.y, w: ctx.selection.w, h: ctx.selection.h };
    }
    const uv = findUVRectAt(Math.round(x0), Math.round(y0), ctx.model, ctx.format, ctx.layer);
    if (uv) return { x: uv.x, y: uv.y, w: uv.w, h: uv.h };
    return { x: 0, y: 0, w: SKIN_WIDTH, h: getSkinHeight(ctx.format) };
  })();

  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  const radius = Math.max(1, Math.hypot(dx, dy));
  let mutated = false;

  for (let y = region.y; y < region.y + region.h; y++) {
    for (let x = region.x; x < region.x + region.w; x++) {
      const t =
        lenSq < 0.001
          ? 0
          : gradientType === 'radial'
            ? Math.hypot(x - x0, y - y0) / radius
            : ((x - x0) * dx + (y - y0) * dy) / lenSq;

      const gradColor = sampleGradientStops(t, stops, fgHex, bgHex, colorMode);
      if (gradColor.a === 0) continue;

      const mirrorTargets = ctx.mirror.enabled
        ? getMirroredPixels(
            x,
            y,
            ctx.model,
            ctx.format,
            ctx.layer,
            ctx.mirror.horizontal,
            ctx.mirror.vertical,
          )
        : [{ x, y }];

      for (const mp of mirrorTargets) {
        if (!isPixelAllowed(mp.x, mp.y, ctx)) continue;
        const idx = mp.y * SKIN_WIDTH + mp.x;
        const cur = readPixel(ctx.buffer, mp.x, mp.y);
        const effOp = opacity * (gradColor.a / 255);
        const next =
          effOp >= 0.999 && gradColor.a === 255
            ? gradColor
            : blendSourceOver(cur, { ...gradColor, a: 255 }, effOp);
        if (recordPixelWrite(ctx, idx, next, changeMap)) {
          mutated = true;
        }
      }
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 4G. Smudge Brush
// ---------------------------------------------------------------------------

export class SmudgeCarryState {
  private carry: Map<string, RGBA> = new Map();

  public reset(): void {
    this.carry.clear();
  }

  public getCell(ox: number, oy: number): RGBA | undefined {
    return this.carry.get(`${ox},${oy}`);
  }

  public setCell(ox: number, oy: number, color: RGBA): void {
    this.carry.set(`${ox},${oy}`, color);
  }
}

export function applySmudgeBrush(
  centers: Array<{ x: number; y: number }>,
  carryState: SmudgeCarryState,
  strength: number,
  opacity: number,
  brushSize: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
): boolean {
  const s = Math.max(0.05, Math.min(0.95, strength * opacity));
  let mutated = false;

  for (const center of centers) {
    const offsets = expandBrushFootprint(0, 0, brushSize);
    for (const off of offsets) {
      const px = center.x + off.x;
      const py = center.y + off.y;
      if (clipRect && !insideRegion(px, py, clipRect)) continue;
      if (!isPixelAllowed(px, py, ctx)) continue;

      const cur = readPixel(ctx.buffer, px, py);
      const prevCarry = carryState.getCell(off.x, off.y);

      if (!prevCarry) {
        if (cur.a > 0) {
          carryState.setCell(off.x, off.y, cur);
        }
        continue;
      }

      if (cur.a === 0 && prevCarry.a === 0) continue;

      // Avoid unwanted transparency loss: keep destination alpha intact when smudging opaque areas
      const nextR = cur.a === 0 ? prevCarry.r : cur.r + (prevCarry.r - cur.r) * s;
      const nextG = cur.a === 0 ? prevCarry.g : cur.g + (prevCarry.g - cur.g) * s;
      const nextB = cur.a === 0 ? prevCarry.b : cur.b + (prevCarry.b - cur.b) * s;
      const nextA = cur.a;

      const nextCarry: RGBA = {
        r: clampByte(prevCarry.r * 0.72 + cur.r * 0.28),
        g: clampByte(prevCarry.g * 0.72 + cur.g * 0.28),
        b: clampByte(prevCarry.b * 0.72 + cur.b * 0.28),
        a: Math.max(cur.a, prevCarry.a),
      };
      if (cur.a > 0) {
        carryState.setCell(off.x, off.y, nextCarry);
      }

      if (nextA === 0) continue;

      const targets = ctx.mirror.enabled
        ? getMirroredPixels(
            px,
            py,
            ctx.model,
            ctx.format,
            ctx.layer,
            ctx.mirror.horizontal,
            ctx.mirror.vertical,
          )
        : [{ x: px, y: py }];

      for (const mp of targets) {
        if (!isPixelAllowed(mp.x, mp.y, ctx)) continue;
        if (
          recordPixelWrite(
            ctx,
            mp.y * SKIN_WIDTH + mp.x,
            { r: nextR, g: nextG, b: nextB, a: nextA },
            changeMap,
          )
        ) {
          mutated = true;
        }
      }
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 4H. Noise Brush
// ---------------------------------------------------------------------------

export function applyNoiseBrush(
  centers: Array<{ x: number; y: number }>,
  fgColor: RGBA,
  intensity: number,
  density: number,
  opacity: number,
  preserveColor: boolean,
  brushSize: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: RegionRect,
  rng: () => number = Math.random,
): boolean {
  const targets = expandBatchFootprints(centers, brushSize, ctx, clipRect);
  const spread = Math.max(4, intensity * 64);
  let mutated = false;

  for (const pt of targets) {
    if (rng() > density) continue;

    const cur = readPixel(ctx.buffer, pt.x, pt.y);
    if (preserveColor && cur.a === 0) continue;

    const jitter = (rng() * 2 - 1) * spread;
    const channelBias = (rng() * 2 - 1) * (spread * 0.25);

    const base = preserveColor ? cur : fgColor;
    const noisy: RGBA = {
      r: clampByte(base.r + jitter + channelBias),
      g: clampByte(base.g + jitter),
      b: clampByte(base.b + jitter - channelBias),
      a: preserveColor ? cur.a : 255,
    };

    const next =
      preserveColor
        ? {
            r: clampByte(cur.r + (noisy.r - cur.r) * opacity),
            g: clampByte(cur.g + (noisy.g - cur.g) * opacity),
            b: clampByte(cur.b + (noisy.b - cur.b) * opacity),
            a: cur.a,
          }
        : opacity >= 0.999
          ? noisy
          : blendSourceOver(cur, noisy, opacity);

    if (recordPixelWrite(ctx, pt.y * SKIN_WIDTH + pt.x, next, changeMap)) {
      mutated = true;
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// Shared Footprint & Preview Utilities
// ---------------------------------------------------------------------------

function expandBatchFootprints(
  centers: Array<{ x: number; y: number }>,
  brushSize: number,
  ctx: PaintContext,
  clipRect?: RegionRect,
): Array<{ x: number; y: number }> {
  const seen = new Set<number>();
  const out: Array<{ x: number; y: number }> = [];
  for (const c of centers) {
    const stamped = expandWithSymmetry(c.x, c.y, brushSize, ctx, clipRect);
    for (const pt of stamped) {
      const idx = pt.y * SKIN_WIDTH + pt.x;
      if (!seen.has(idx)) {
        seen.add(idx);
        out.push(pt);
      }
    }
  }
  return out;
}

/**
 * Computes exact preview pixels for 2D/3D affected-area and pattern hover indicators.
 */
export function getBrushPreviewPixels(
  tool: ToolId,
  cx: number,
  cy: number,
  settings: ToolSettings,
  ctx: Pick<
    PaintContext,
    'format' | 'model' | 'layer' | 'mirror' | 'selection' | 'bodyPartRestriction' | 'drawMask'
  >,
  clipRect?: RegionRect,
  face?: FaceId,
): Array<{ x: number; y: number; weight: number }> {
  const orientation = resolveBrushOrientation(tool, settings, { face });
  const size =
    tool === 'eyedropper' || tool === 'bucket' || tool === 'select' || tool === 'move' || tool === 'gradient'
      ? 1
      : settings.brushSize;

  if (tool === 'texture') {
    const rotDeg =
      orientation.mode === 'manual' || orientation.mode === 'vertical' || orientation.mode === 'followSurface'
        ? orientation.angleDeg
        : settings.brushRotation;
    if (
      settings.texturePattern === 'custom' &&
      settings.textureCustomStamp &&
      settings.textureCustomStamp.width > 0 &&
      settings.textureCustomStamp.height > 0
    ) {
      const stamp = settings.textureCustomStamp;
      const s = Math.max(1, Math.min(3, Math.round(settings.textureScale)));
      const maxRadius = Math.ceil(Math.max(stamp.width * s, stamp.height * s) / 2) + 1;
      const out: Array<{ x: number; y: number; weight: number }> = [];
      for (let oy = -maxRadius; oy <= maxRadius; oy++) {
        for (let ox = -maxRadius; ox <= maxRadius; ox++) {
          const sampled = sampleCustomStampRgba(
            ox,
            oy,
            stamp,
            s,
            rotDeg,
            settings.textureFlipH,
            settings.textureFlipV,
          );
          if (!sampled || sampled.a <= 0) continue;
          const pts = expandWithSymmetry(cx + ox, cy + oy, 1, ctx, clipRect);
          for (const p of pts) out.push({ x: p.x, y: p.y, weight: sampled.a / 255 });
        }
      }
      return out;
    }

    const offsets = expandBrushFootprint(0, 0, size);
    const out: Array<{ x: number; y: number; weight: number }> = [];
    for (const off of offsets) {
      const w = sampleTexturePatternWeight(
        cx + off.x,
        cy + off.y,
        settings.texturePattern,
        settings.textureCustomMatrix,
        settings.textureScale,
        rotDeg,
        settings.textureFlipH,
        settings.textureFlipV,
      );
      if (w <= 0.01) continue;
      const pts = expandWithSymmetry(cx + off.x, cy + off.y, 1, ctx, clipRect);
      for (const p of pts) out.push({ x: p.x, y: p.y, weight: w });
    }
    return out;
  }

  if (tool === 'cluster') {
    const rotDeg =
      orientation.mode === 'fixed'
        ? settings.brushRotation
        : (orientation.angleDeg + settings.brushRotation) % 360;
    const offsets = getClusterOffsets(
      settings.clusterShape,
      settings.clusterSize,
      settings.clusterCustomMatrix,
      rotDeg,
    );
    const out: Array<{ x: number; y: number; weight: number }> = [];
    const seen = new Set<number>();
    for (const off of offsets) {
      const pts = expandWithSymmetry(cx + off.x, cy + off.y, 1, ctx, clipRect);
      for (const p of pts) {
        const idx = p.y * SKIN_WIDTH + p.x;
        if (seen.has(idx)) continue;
        seen.add(idx);
        out.push({ x: p.x, y: p.y, weight: 1 });
      }
    }
    return out;
  }

  if (tool === 'dither') {
    const pts = expandWithSymmetry(cx, cy, size, ctx, clipRect);
    return pts.map((p) => ({
      x: p.x,
      y: p.y,
      weight:
        sampleDitherMask(
          p.x,
          p.y,
          settings.ditherPattern,
          settings.ditherCustomMatrix,
          orientation.angleDeg,
        ) === 1
          ? 1
          : 0.4,
    }));
  }

  const pts = expandWithSymmetry(cx, cy, size, ctx, clipRect);
  return pts.map((p) => ({ x: p.x, y: p.y, weight: 1 }));
}
