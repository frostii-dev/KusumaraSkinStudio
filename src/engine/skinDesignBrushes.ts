import type {
  ClusterShapeId,
  EdgeHighlightDirection,
  EdgeHighlightMode,
  OutlinePlacement,
  PaletteRemapRule,
  PixelChange,
  RGBA,
  SelectionRect,
  SkinFormat,
  TextureCustomStamp,
} from '../types/skin';
import {
  blendSourceOver,
  clampByte,
  colorDistance,
  hexToRgba,
  hsvToRgb,
  rgbToHsv,
} from './colorUtils';
import { rgbToHsl, hslToRgb } from './colorAdjust';
import {
  expandWithSymmetry,
  isPixelAllowed,
  type PaintContext,
} from './PaintingEngine';
import { getSkinHeight, SKIN_WIDTH } from './SkinTexture';
import { findUVRectAt, getMirroredPixels } from './SkinUV';
import { inverseRotatePoint } from './brushOrientation';

export interface BrushRegionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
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

function resolveRegion(
  x: number,
  y: number,
  ctx: Pick<PaintContext, 'format' | 'model' | 'layer'>,
  clipRect?: BrushRegionRect,
): BrushRegionRect {
  if (clipRect) return clipRect;
  const uv = findUVRectAt(x, y, ctx.model, ctx.format, ctx.layer);
  if (uv) return { x: uv.x, y: uv.y, w: uv.w, h: uv.h };
  return { x: 0, y: 0, w: SKIN_WIDTH, h: getSkinHeight(ctx.format) };
}

function insideRegion(x: number, y: number, r: BrushRegionRect): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

function isInSelectionMask(x: number, y: number, sel: SelectionRect | null): boolean {
  if (!sel) return false;
  if (x < sel.x || x >= sel.x + sel.w || y < sel.y || y >= sel.y + sel.h) return false;
  if (!sel.mask) return true;
  return sel.mask[y * SKIN_WIDTH + x] === 1;
}

// ---------------------------------------------------------------------------
// 1. Outline Brush (Inside / Outside / Centered around Shapes & Selections)
// ---------------------------------------------------------------------------

export interface OutlineBrushOptions {
  color: RGBA;
  thickness: number;
  placement: OutlinePlacement;
  alphaThreshold: number;
  opacity: number;
  brushSize: number;
}

function isOutlinePixelAllowed(
  x: number,
  y: number,
  ctx: PaintContext,
  allowOutsideSelection: boolean,
): boolean {
  if (!allowOutsideSelection) {
    return isPixelAllowed(x, y, ctx);
  }
  const h = getSkinHeight(ctx.format);
  if (x < 0 || x >= SKIN_WIDTH || y < 0 || y >= h) return false;
  if (ctx.bodyPartRestriction) {
    const uv = findUVRectAt(x, y, ctx.model, ctx.format, ctx.layer);
    if (!uv || uv.part !== ctx.bodyPartRestriction) return false;
  }
  return true;
}

export function applyOutlineBrush(
  centers: Array<{ x: number; y: number }>,
  snapshot: Uint8ClampedArray,
  opts: OutlineBrushOptions,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: BrushRegionRect,
): boolean {
  const thickness = Math.max(1, Math.min(3, Math.round(opts.thickness)));
  const threshold = Math.max(1, Math.min(255, Math.round(opts.alphaThreshold)));
  const skinH = getSkinHeight(ctx.format);
  const useSelectionBoundary = Boolean(ctx.selection);
  const searchRadius = Math.max(1, Math.ceil(opts.brushSize / 2) + thickness);
  let mutated = false;
  const visited = new Set<number>();

  // Expand slightly around cursor centers so outside/centered outlines adjacent to shapes/selections catch cleanly
  const candidatePixels: Array<{ x: number; y: number }> = [];
  const candidateSet = new Set<number>();
  for (const center of centers) {
    const baseTargets = expandWithSymmetry(
      center.x,
      center.y,
      Math.max(opts.brushSize, searchRadius * 2 - 1),
      { ...ctx, selection: null },
      clipRect,
    );
    for (const pt of baseTargets) {
      const idx = pt.y * SKIN_WIDTH + pt.x;
      if (!candidateSet.has(idx)) {
        candidateSet.add(idx);
        candidatePixels.push(pt);
      }
    }
  }

  const isInterior = (px: number, py: number, region: BrushRegionRect): boolean => {
    if (!insideRegion(px, py, region)) return false;
    if (useSelectionBoundary) {
      return isInSelectionMask(px, py, ctx.selection);
    }
    return snapshot[(py * SKIN_WIDTH + px) * 4 + 3] >= threshold;
  };

  const inDepth =
    opts.placement === 'inside'
      ? thickness
      : opts.placement === 'outside'
        ? 0
        : Math.max(1, Math.ceil(thickness / 2));
  const outDepth =
    opts.placement === 'outside'
      ? thickness
      : opts.placement === 'inside'
        ? 0
        : thickness === 1
          ? 1
          : Math.floor(thickness / 2);

  for (const pt of candidatePixels) {
    if (pt.x < 0 || pt.x >= SKIN_WIDTH || pt.y < 0 || pt.y >= skinH) continue;
    const idx = pt.y * SKIN_WIDTH + pt.x;
    if (visited.has(idx)) continue;
    visited.add(idx);

    const region = resolveRegion(pt.x, pt.y, ctx, clipRect);
    if (!insideRegion(pt.x, pt.y, region)) continue;

    // Limit action strictly to brush reach + thickness margin around centers (respecting mirror)
    let withinStrokeReach = false;
    for (const c of centers) {
      const reachPts = ctx.mirror.enabled
        ? getMirroredPixels(
            c.x,
            c.y,
            ctx.model,
            ctx.format,
            ctx.layer,
            ctx.mirror.horizontal,
            ctx.mirror.vertical,
          )
        : [c];
      for (const rc of reachPts) {
        if (
          Math.max(Math.abs(pt.x - rc.x), Math.abs(pt.y - rc.y)) <=
          Math.floor(opts.brushSize / 2) + thickness
        ) {
          withinStrokeReach = true;
          break;
        }
      }
      if (withinStrokeReach) break;
    }
    if (!withinStrokeReach) continue;

    const allowOutSel =
      useSelectionBoundary && (opts.placement === 'outside' || opts.placement === 'centered');
    if (!isOutlinePixelAllowed(pt.x, pt.y, ctx, allowOutSel)) continue;

    const selfInside = isInterior(pt.x, pt.y, region);
    let shouldOutline = false;

    if (selfInside && inDepth > 0) {
      // Interior pixel: outline if any neighbor within Chebyshev distance `inDepth` inside region is exterior
      outerIn: for (let dy = -inDepth; dy <= inDepth; dy++) {
        for (let dx = -inDepth; dx <= inDepth; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = pt.x + dx;
          const ny = pt.y + dy;
          if (!insideRegion(nx, ny, region)) continue;
          if (!isInterior(nx, ny, region)) {
            shouldOutline = true;
            break outerIn;
          }
        }
      }
    } else if (!selfInside && outDepth > 0) {
      // Exterior pixel: outline if any neighbor within Chebyshev distance `outDepth` inside region is interior
      outerOut: for (let dy = -outDepth; dy <= outDepth; dy++) {
        for (let dx = -outDepth; dx <= outDepth; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = pt.x + dx;
          const ny = pt.y + dy;
          if (!insideRegion(nx, ny, region)) continue;
          if (isInterior(nx, ny, region)) {
            shouldOutline = true;
            break outerOut;
          }
        }
      }
    }

    if (!shouldOutline) continue;

    const cur = readPixel(ctx.buffer, pt.x, pt.y);
    const next =
      opts.opacity >= 0.999 && opts.color.a === 255
        ? opts.color
        : blendSourceOver(cur, opts.color, opts.opacity);
    if (recordPixelWrite(ctx, idx, next, changeMap)) {
      mutated = true;
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 2. Pattern Stamp Custom Selection Capture Helper
// ---------------------------------------------------------------------------

export function captureSelectionAsTextureStamp(
  buffer: Uint8ClampedArray,
  selection: SelectionRect | null,
  format: SkinFormat,
): TextureCustomStamp | null {
  if (!selection || selection.w <= 0 || selection.h <= 0) return null;
  const h = getSkinHeight(format);
  const x0 = Math.max(0, selection.x);
  const y0 = Math.max(0, selection.y);
  const x1 = Math.min(SKIN_WIDTH, selection.x + selection.w);
  const y1 = Math.min(h, selection.y + selection.h);
  const w = x1 - x0;
  const height = y1 - y0;
  if (w <= 0 || height <= 0) return null;

  const pixels: number[] = new Array(w * height * 4).fill(0);
  let hasOpaque = false;

  for (let sy = 0; sy < height; sy++) {
    for (let sx = 0; sx < w; sx++) {
      const gx = x0 + sx;
      const gy = y0 + sy;
      if (selection.mask && selection.mask[gy * SKIN_WIDTH + gx] !== 1) {
        continue;
      }
      const srcIdx = (gy * SKIN_WIDTH + gx) * 4;
      const dstIdx = (sy * w + sx) * 4;
      const a = buffer[srcIdx + 3];
      pixels[dstIdx] = buffer[srcIdx];
      pixels[dstIdx + 1] = buffer[srcIdx + 1];
      pixels[dstIdx + 2] = buffer[srcIdx + 2];
      pixels[dstIdx + 3] = a;
      if (a > 0) hasOpaque = true;
    }
  }

  if (!hasOpaque) return null;
  return { width: w, height, pixels };
}

// ---------------------------------------------------------------------------
// 3. Cluster Brush (Cohesive Pixel-Art Cluster Shapes)
// ---------------------------------------------------------------------------

export function getClusterOffsets(
  shape: ClusterShapeId,
  clusterSize: number,
  customMatrix: number[],
  rotationDeg = 0,
): Array<{ x: number; y: number }> {
  const size = Math.max(2, Math.min(7, Math.round(clusterSize)));
  const raw: Array<{ x: number; y: number }> = [];

  if (shape === 'custom' && customMatrix.length >= 25) {
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        if (customMatrix[y * 5 + x]) {
          raw.push({ x: x - 2, y: y - 2 });
        }
      }
    }
  } else if (shape === 'square') {
    const start = -Math.floor((size - 1) / 2);
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        raw.push({ x: start + dx, y: start + dy });
      }
    }
  } else if (shape === 'diamond') {
    const rad = Math.max(1, Math.floor(size / 2));
    if (size === 2) {
      raw.push({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 });
    } else {
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.abs(dx) + Math.abs(dy) <= rad) {
            raw.push({ x: dx, y: dy });
          }
        }
      }
    }
  } else if (shape === 'cross') {
    const rad = Math.max(1, Math.floor(size / 2));
    for (let d = -rad; d <= rad; d++) {
      raw.push({ x: d, y: 0 });
      if (d !== 0) raw.push({ x: 0, y: d });
    }
  } else if (shape === 'diagonal') {
    // Cohesive 8-connected diagonal rib (2px thick rib for size >= 4)
    const start = -Math.floor((size - 1) / 2);
    for (let k = 0; k < size; k++) {
      const p = start + k;
      raw.push({ x: p, y: p });
      if (size >= 4 && k + 1 < size) {
        raw.push({ x: p + 1, y: p });
      }
    }
  } else {
    // 'stepped': connected cohesive pixel-art staircase cluster
    const start = -Math.floor((size - 1) / 2);
    let cx = start;
    let cy = start;
    raw.push({ x: cx, y: cy });
    for (let step = 1; step < size; step++) {
      cx += 1;
      raw.push({ x: cx, y: cy });
      cy += 1;
      raw.push({ x: cx, y: cy });
    }
  }

  if (raw.length === 0) return [{ x: 0, y: 0 }];

  const normalizedAngle = ((rotationDeg % 360) + 360) % 360;
  if (normalizedAngle < 1) return raw;

  const seen = new Set<string>();
  const rotated: Array<{ x: number; y: number }> = [];
  for (const pt of raw) {
    const { rx, ry } = inverseRotatePoint(pt.x, pt.y, -normalizedAngle);
    const x = Math.round(rx);
    const y = Math.round(ry);
    const key = `${x},${y}`;
    if (!seen.has(key)) {
      seen.add(key);
      rotated.push({ x, y });
    }
  }
  return rotated;
}

export function applyClusterBrush(
  centers: Array<{ x: number; y: number }>,
  fgColor: RGBA,
  opacity: number,
  shape: ClusterShapeId,
  clusterSize: number,
  customMatrix: number[],
  rotationDeg: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: BrushRegionRect,
): boolean {
  const offsets = getClusterOffsets(shape, clusterSize, customMatrix, rotationDeg);
  const visited = new Set<number>();
  let mutated = false;

  for (const center of centers) {
    for (const off of offsets) {
      const gx = center.x + off.x;
      const gy = center.y + off.y;
      if (clipRect && !insideRegion(gx, gy, clipRect)) continue;
      const targets = expandWithSymmetry(gx, gy, 1, ctx, clipRect);
      for (const pt of targets) {
        const idx = pt.y * SKIN_WIDTH + pt.x;
        if (visited.has(idx)) continue;
        visited.add(idx);

        const cur = readPixel(ctx.buffer, pt.x, pt.y);
        const next =
          opacity >= 0.999 && fgColor.a === 255
            ? fgColor
            : blendSourceOver(cur, fgColor, opacity);
        if (recordPixelWrite(ctx, idx, next, changeMap)) {
          mutated = true;
        }
      }
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 4. Edge Highlight Brush (Boundary Contour & Color-Contrast Rim Lighting)
// ---------------------------------------------------------------------------

function directionMatchesOutwardNormal(
  nx: number,
  ny: number,
  dir: EdgeHighlightDirection,
): boolean {
  switch (dir) {
    case 'all':
      return true;
    case 'top':
      return ny < 0;
    case 'bottom':
      return ny > 0;
    case 'left':
      return nx < 0;
    case 'right':
      return nx > 0;
    case 'topLeft':
      return nx < 0 || ny < 0;
    case 'topRight':
      return nx > 0 || ny < 0;
  }
}

export function applyEdgeHighlightBrush(
  centers: Array<{ x: number; y: number }>,
  snapshot: Uint8ClampedArray,
  fgColor: RGBA,
  mode: EdgeHighlightMode,
  direction: EdgeHighlightDirection,
  intensity: number,
  threshold: number,
  opacity: number,
  brushSize: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: BrushRegionRect,
): boolean {
  const visited = new Set<number>();
  const effStrength = Math.max(0.04, Math.min(1, intensity * opacity));
  let mutated = false;

  for (const center of centers) {
    const targets = expandWithSymmetry(center.x, center.y, brushSize, ctx, clipRect);
    for (const pt of targets) {
      const idx = pt.y * SKIN_WIDTH + pt.x;
      if (visited.has(idx)) continue;
      visited.add(idx);

      const region = resolveRegion(pt.x, pt.y, ctx, clipRect);
      if (!insideRegion(pt.x, pt.y, region)) continue;

      const cur = readPixel(snapshot, pt.x, pt.y);

      if (mode === 'inner') {
        if (cur.a === 0) continue;

        let edgeScore = 0;
        const dirs = [
          { dx: 0, dy: -1 },
          { dx: 0, dy: 1 },
          { dx: -1, dy: 0 },
          { dx: 1, dy: 0 },
        ];
        for (const d of dirs) {
          const nx = pt.x + d.dx;
          const ny = pt.y + d.dy;
          if (!insideRegion(nx, ny, region)) continue;
          const nb = readPixel(snapshot, nx, ny);
          const isTransparentEdge = nb.a === 0;
          const isColorEdge = nb.a > 0 && colorDistance(cur, nb) >= threshold;
          if ((isTransparentEdge || isColorEdge) && directionMatchesOutwardNormal(d.dx, d.dy, direction)) {
            edgeScore += isTransparentEdge ? 1 : Math.min(1, colorDistance(cur, nb) / Math.max(1, threshold));
          }
        }
        if (edgeScore <= 0) continue;

        const { h, s, v } = rgbToHsv(cur.r, cur.g, cur.b);
        const lift = Math.min(1, effStrength * Math.min(1.25, 0.7 + edgeScore * 0.25));
        const nextV = Math.min(1, v + (1 - v) * lift * 0.65 + lift * 0.18);
        const nextS = Math.max(0, s * (1 - lift * 0.18));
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
      } else {
        // 'outer': paint crisp rim highlight on transparent pixels adjacent to opaque edges
        if (cur.a > 0) continue;
        let matchingNeighbor: RGBA | null = null;
        const dirs = [
          { dx: 0, dy: -1 },
          { dx: 0, dy: 1 },
          { dx: -1, dy: 0 },
          { dx: 1, dy: 0 },
        ];
        for (const d of dirs) {
          const nx = pt.x + d.dx;
          const ny = pt.y + d.dy;
          if (!insideRegion(nx, ny, region)) continue;
          const nb = readPixel(snapshot, nx, ny);
          if (nb.a === 0) continue;
          // Outward normal points from neighbor shape (nx, ny) -> transparent pixel (pt.x, pt.y) = (-dx, -dy)
          if (directionMatchesOutwardNormal(-d.dx, -d.dy, direction)) {
            matchingNeighbor = nb;
            break;
          }
        }
        if (!matchingNeighbor) continue;

        // Crisp highlighted rim mixing lightened neighbor with user's FG color
        const { h, s, v } = rgbToHsv(matchingNeighbor.r, matchingNeighbor.g, matchingNeighbor.b);
        const rimBase = hsvToRgb(h, Math.max(0, s * 0.75), Math.min(1, v + (1 - v) * 0.75 + 0.18));
        const mixR = Math.round(rimBase.r * (1 - effStrength) + fgColor.r * effStrength);
        const mixG = Math.round(rimBase.g * (1 - effStrength) + fgColor.g * effStrength);
        const mixB = Math.round(rimBase.b * (1 - effStrength) + fgColor.b * effStrength);
        const rimAlpha = clampByte(Math.round(opacity * 255));
        if (
          recordPixelWrite(
            ctx,
            idx,
            { r: mixR, g: mixG, b: mixB, a: rimAlpha },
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
// 5. Pixel Scatter Brush (Deterministic Seeded Spatial Speck/Cluster Emitter)
// ---------------------------------------------------------------------------

function createSeededRng(seed: number, x: number, y: number, stepIndex: number): () => number {
  let state = (seed ^ (x * 73856093) ^ (y * 19349663) ^ (stepIndex * 83492791)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getFragmentOffsets(size: 1 | 2 | 3, variant: number): Array<{ dx: number; dy: number }> {
  if (size === 1) return [{ dx: 0, dy: 0 }];
  if (size === 2) {
    return variant % 2 === 0
      ? [{ dx: 0, dy: 0 }, { dx: 1, dy: 0 }]
      : [{ dx: 0, dy: 0 }, { dx: 0, dy: 1 }];
  }
  // 3px connected mini-cluster
  return variant % 2 === 0
    ? [{ dx: 0, dy: 0 }, { dx: 1, dy: 0 }, { dx: 0, dy: 1 }]
    : [{ dx: 0, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: -1 }];
}

export interface ScatterBrushOptions {
  fgColor: RGBA;
  opacity: number;
  brushSize: number;
  density: number;
  fragmentSize: 1 | 2 | 3;
  randomness: number;
  colorVariation: number;
  seed: number;
  stepIndex: number;
}

export function applyScatterBrush(
  centers: Array<{ x: number; y: number }>,
  opts: ScatterBrushOptions,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: BrushRegionRect,
): boolean {
  const radius = Math.max(1, Math.round(opts.brushSize));
  const density = Math.max(0.1, Math.min(1, opts.density));
  const randomness = Math.max(0, Math.min(1, opts.randomness));
  const colorVar = Math.max(0, Math.min(1, opts.colorVariation));
  const baseHsv = rgbToHsv(opts.fgColor.r, opts.fgColor.g, opts.fgColor.b);
  let mutated = false;

  for (let cIdx = 0; cIdx < centers.length; cIdx++) {
    const center = centers[cIdx];
    const rng = createSeededRng(opts.seed, center.x, center.y, opts.stepIndex + cIdx);
    const area = (radius * 2 + 1) * (radius * 2 + 1);
    const fragmentDivisor = opts.fragmentSize === 1 ? 1 : opts.fragmentSize === 2 ? 2.2 : 3.4;
    const targetCount = Math.max(1, Math.round((area * density * 0.42) / fragmentDivisor));
    const placedCenters: Array<{ x: number; y: number }> = [];
    const minSep = opts.fragmentSize === 1 ? 1.2 : opts.fragmentSize === 2 ? 1.8 : 2.3;

    let attempts = 0;
    while (placedCenters.length < targetCount && attempts < targetCount * 4) {
      attempts++;
      let ox: number;
      let oy: number;
      if (randomness < 0.35) {
        // Stratified quasi-grid distribution for controlled texture
        const cols = Math.max(2, Math.ceil(Math.sqrt(targetCount)));
        const cell = placedCenters.length % (cols * cols);
        const gx = (cell % cols) / cols - 0.5;
        const gy = Math.floor(cell / cols) / cols - 0.5;
        ox = Math.round((gx + (rng() - 0.5) * 0.6 * randomness) * radius * 2);
        oy = Math.round((gy + (rng() - 0.5) * 0.6 * randomness) * radius * 2);
      } else {
        const angle = rng() * Math.PI * 2;
        const dist = Math.sqrt(rng()) * radius;
        ox = Math.round(Math.cos(angle) * dist);
        oy = Math.round(Math.sin(angle) * dist);
      }

      const px = center.x + ox;
      const py = center.y + oy;
      if (placedCenters.some((p) => Math.hypot(p.x - px, p.y - py) < minSep)) {
        continue;
      }
      placedCenters.push({ x: px, y: py });

      // Harmonious per-fragment HSV variation
      let fragColor = opts.fgColor;
      if (colorVar > 0.01) {
        const dh = (rng() * 2 - 1) * colorVar * 14;
        const ds = (rng() * 2 - 1) * colorVar * 0.16;
        const dv = (rng() * 2 - 1) * colorVar * 0.26;
        const h = (baseHsv.h + dh + 360) % 360;
        const s = Math.max(0, Math.min(1, baseHsv.s + ds));
        const v = Math.max(0.03, Math.min(1, baseHsv.v + dv));
        const rgb = hsvToRgb(h, s, v);
        fragColor = { r: rgb.r, g: rgb.g, b: rgb.b, a: opts.fgColor.a };
      }

      const fragOffsets = getFragmentOffsets(opts.fragmentSize, Math.floor(rng() * 10));
      for (const fo of fragOffsets) {
        const fx = px + fo.dx;
        const fy = py + fo.dy;
        if (clipRect && !insideRegion(fx, fy, clipRect)) continue;
        const targets = expandWithSymmetry(fx, fy, 1, ctx, clipRect);
        for (const tp of targets) {
          const cur = readPixel(ctx.buffer, tp.x, tp.y);
          const next =
            opts.opacity >= 0.999 && fragColor.a === 255
              ? fragColor
              : blendSourceOver(cur, fragColor, opts.opacity);
          if (recordPixelWrite(ctx, tp.y * SKIN_WIDTH + tp.x, next, changeMap)) {
            mutated = true;
          }
        }
      }
    }
  }

  return mutated;
}

// ---------------------------------------------------------------------------
// 6. Palette Remap Brush (Multi-Pair Mapping + Optional Luminance Preservation)
// ---------------------------------------------------------------------------

export function applyPaletteRemapBrush(
  centers: Array<{ x: number; y: number }>,
  snapshot: Uint8ClampedArray,
  rules: PaletteRemapRule[],
  tolerance: number,
  preserveLuminance: boolean,
  opacity: number,
  brushSize: number,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
  clipRect?: BrushRegionRect,
): boolean {
  const activeRules = rules
    .filter((r) => r.enabled)
    .map((r) => ({
      source: hexToRgba(r.source, 255),
      target: hexToRgba(r.target, 255),
    }));
  if (activeRules.length === 0) return false;

  const maxDist = (Math.max(0, Math.min(100, tolerance)) / 100) * 441.7;
  const visited = new Set<number>();
  let mutated = false;

  for (const center of centers) {
    const targets = expandWithSymmetry(center.x, center.y, brushSize, ctx, clipRect);
    for (const pt of targets) {
      const idx = pt.y * SKIN_WIDTH + pt.x;
      if (visited.has(idx)) continue;
      visited.add(idx);

      const cur = readPixel(snapshot, pt.x, pt.y);
      if (cur.a === 0) continue; // Strictly leave transparent pixels untouched

      let bestRule: (typeof activeRules)[number] | null = null;
      let bestDist = Infinity;
      for (const rule of activeRules) {
        const d = colorDistance(cur, rule.source);
        if (d <= maxDist && d < bestDist) {
          bestDist = d;
          bestRule = rule;
        }
      }
      if (!bestRule) continue;

      let mappedRgb: { r: number; g: number; b: number };
      if (preserveLuminance) {
        const [, , curL] = rgbToHsl(cur.r / 255, cur.g / 255, cur.b / 255);
        const [, , srcL] = rgbToHsl(
          bestRule.source.r / 255,
          bestRule.source.g / 255,
          bestRule.source.b / 255,
        );
        const [dstH, dstS, dstL] = rgbToHsl(
          bestRule.target.r / 255,
          bestRule.target.g / 255,
          bestRule.target.b / 255,
        );
        const deltaL = curL - srcL;
        const targetL = Math.max(0.02, Math.min(0.98, dstL + deltaL));
        const [nr, ng, nb] = hslToRgb(dstH, dstS, targetL);
        mappedRgb = {
          r: nr * 255,
          g: ng * 255,
          b: nb * 255,
        };
      } else {
        mappedRgb = {
          r: bestRule.target.r,
          g: bestRule.target.g,
          b: bestRule.target.b,
        };
      }

      const next: RGBA = {
        r: clampByte(cur.r + (mappedRgb.r - cur.r) * opacity),
        g: clampByte(cur.g + (mappedRgb.g - cur.g) * opacity),
        b: clampByte(cur.b + (mappedRgb.b - cur.b) * opacity),
        a: cur.a,
      };
      if (recordPixelWrite(ctx, idx, next, changeMap)) {
        mutated = true;
      }
    }
  }

  return mutated;
}
