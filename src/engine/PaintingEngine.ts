import type {
  BodyPartId,
  LayerId,
  MirrorSettings,
  PixelChange,
  RGBA,
  SelectionRect,
  SkinFormat,
  SkinModelType,
} from '../types/skin';
import { blendSourceOver, colorDistance } from './colorUtils';
import { getSkinHeight, SKIN_WIDTH } from './SkinTexture';
import { findUVRectAt, getMirroredPixels } from './SkinUV';

export interface PaintContext {
  buffer: Uint8ClampedArray;
  format: SkinFormat;
  model: SkinModelType;
  layer: LayerId;
  mirror: MirrorSettings;
  selection: SelectionRect | null;
  bodyPartRestriction?: BodyPartId | null;
  /** Drawing-constraint allow mask (1 = drawable). Null/undefined = unrestricted. */
  drawMask?: Uint8Array | null;
}

/**
 * Generates integer pixel coordinates along a straight line using Bresenham's algorithm.
 */
export function getLinePixels(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);

  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  while (true) {
    pts.push({ x: cx, y: cy });
    if (cx === tx && cy === ty) break;
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return pts;
}

export function getRectPixels(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  filled: boolean,
): Array<{ x: number; y: number }> {
  const minX = Math.min(Math.round(x0), Math.round(x1));
  const maxX = Math.max(Math.round(x0), Math.round(x1));
  const minY = Math.min(Math.round(y0), Math.round(y1));
  const maxY = Math.max(Math.round(y0), Math.round(y1));
  const pts: Array<{ x: number; y: number }> = [];

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (filled || x === minX || x === maxX || y === minY || y === maxY) {
        pts.push({ x, y });
      }
    }
  }
  return pts;
}

export function expandBrushFootprint(
  cx: number,
  cy: number,
  size: number,
): Array<{ x: number; y: number }> {
  const s = Math.max(1, Math.min(8, Math.round(size)));
  if (s === 1) return [{ x: Math.round(cx), y: Math.round(cy) }];
  const pts: Array<{ x: number; y: number }> = [];
  const startOffset = -Math.floor((s - 1) / 2);
  for (let dy = 0; dy < s; dy++) {
    for (let dx = 0; dx < s; dx++) {
      pts.push({ x: Math.round(cx) + startOffset + dx, y: Math.round(cy) + startOffset + dy });
    }
  }
  return pts;
}

export function isInsideSelection(x: number, y: number, sel: SelectionRect | null): boolean {
  if (!sel) return true;
  if (x < sel.x || x >= sel.x + sel.w || y < sel.y || y >= sel.y + sel.h) return false;
  if (sel.mask) {
    const idx = y * SKIN_WIDTH + x;
    return sel.mask[idx] === 1;
  }
  return true;
}

/** Selection + drawing-constraint check used by flood fill traversal. */
function isFloodAllowed(
  x: number,
  y: number,
  ctx: Pick<PaintContext, 'selection' | 'drawMask' | 'format'>,
): boolean {
  if (!isInsideSelection(x, y, ctx.selection)) return false;
  return !ctx.drawMask || ctx.drawMask[y * SKIN_WIDTH + x] === 1;
}

export function isPixelAllowed(
  x: number,
  y: number,
  ctx: Pick<
    PaintContext,
    'format' | 'model' | 'layer' | 'selection' | 'bodyPartRestriction' | 'drawMask'
  >,
): boolean {
  const h = getSkinHeight(ctx.format);
  if (x < 0 || y < 0 || x >= SKIN_WIDTH || y >= h) return false;
  if (!isInsideSelection(x, y, ctx.selection)) return false;
  if (ctx.drawMask && ctx.drawMask[y * SKIN_WIDTH + x] !== 1) return false;
  if (ctx.bodyPartRestriction) {
    const rect = findUVRectAt(x, y, ctx.model, ctx.format, ctx.layer);
    if (!rect || rect.part !== ctx.bodyPartRestriction) return false;
  }
  return true;
}

/**
 * Expands a point through brush size and mirror symmetry settings, clamped to texture & selection bounds.
 */
export function expandWithSymmetry(
  cx: number,
  cy: number,
  size: number,
  ctx: Pick<
    PaintContext,
    'format' | 'model' | 'layer' | 'mirror' | 'selection' | 'bodyPartRestriction' | 'drawMask'
  >,
  clipRect?: { x: number; y: number; w: number; h: number },
): Array<{ x: number; y: number }> {
  const h = getSkinHeight(ctx.format);
  const stamp = expandBrushFootprint(cx, cy, size);
  const seen = new Set<string>();
  const out: Array<{ x: number; y: number }> = [];

  for (const pt of stamp) {
    if (pt.x < 0 || pt.y < 0 || pt.x >= SKIN_WIDTH || pt.y >= h) continue;
    if (
      clipRect &&
      (pt.x < clipRect.x ||
        pt.x >= clipRect.x + clipRect.w ||
        pt.y < clipRect.y ||
        pt.y >= clipRect.y + clipRect.h)
    ) {
      continue;
    }
    const expanded = ctx.mirror.enabled
      ? getMirroredPixels(
          pt.x,
          pt.y,
          ctx.model,
          ctx.format,
          ctx.layer,
          ctx.mirror.horizontal,
          ctx.mirror.vertical,
        )
      : [pt];

    for (const ep of expanded) {
      if (!isPixelAllowed(ep.x, ep.y, ctx)) continue;
      const key = `${ep.x},${ep.y}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(ep);
      }
    }
  }
  return out;
}

/**
 * Applies a color or erase operation to a list of pixels and records original values
 * inside `changeMap` so a multi-step stroke produces one clean undo entry.
 */
export function applyPixelsToBuffer(
  points: Array<{ x: number; y: number }>,
  color: RGBA,
  opacity: number,
  erase: boolean,
  ctx: PaintContext,
  changeMap: Map<number, PixelChange>,
): boolean {
  let mutated = false;

  for (const pt of points) {
    if (!isPixelAllowed(pt.x, pt.y, ctx)) continue;
    const idx = pt.y * SKIN_WIDTH + pt.x;
    const i = idx * 4;

    const oldR = ctx.buffer[i];
    const oldG = ctx.buffer[i + 1];
    const oldB = ctx.buffer[i + 2];
    const oldA = ctx.buffer[i + 3];

    let next: RGBA;
    if (erase) {
      if (opacity >= 0.999) {
        next = { r: 0, g: 0, b: 0, a: 0 };
      } else {
        const nextA = Math.max(0, Math.round(oldA * (1 - opacity)));
        next = nextA === 0 ? { r: 0, g: 0, b: 0, a: 0 } : { r: oldR, g: oldG, b: oldB, a: nextA };
      }
    } else if (opacity >= 0.999 && color.a === 255) {
      next = { r: color.r, g: color.g, b: color.b, a: 255 };
    } else {
      next = blendSourceOver({ r: oldR, g: oldG, b: oldB, a: oldA }, color, opacity);
    }

    if (next.r === oldR && next.g === oldG && next.b === oldB && next.a === oldA) {
      continue;
    }

    if (!changeMap.has(idx)) {
      changeMap.set(idx, {
        index: idx,
        oldR,
        oldG,
        oldB,
        oldA,
        newR: next.r,
        newG: next.g,
        newB: next.b,
        newA: next.a,
      });
    } else {
      const existing = changeMap.get(idx)!;
      existing.newR = next.r;
      existing.newG = next.g;
      existing.newB = next.b;
      existing.newA = next.a;
    }

    ctx.buffer[i] = next.r;
    ctx.buffer[i + 1] = next.g;
    ctx.buffer[i + 2] = next.b;
    ctx.buffer[i + 3] = next.a;
    mutated = true;
  }

  return mutated;
}

/**
 * Flood-fills connected pixels matching the target color within tolerance (0..100).
 */
export function floodFillBuffer(
  startX: number,
  startY: number,
  fillColor: RGBA,
  opacity: number,
  tolerance: number,
  ctx: PaintContext,
): PixelChange[] {
  const h = getSkinHeight(ctx.format);
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sy < 0 || sx >= SKIN_WIDTH || sy >= h) return [];
  if (!isFloodAllowed(sx, sy, ctx)) return [];

  const seedPoints = ctx.mirror.enabled
    ? getMirroredPixels(
        sx,
        sy,
        ctx.model,
        ctx.format,
        ctx.layer,
        ctx.mirror.horizontal,
        ctx.mirror.vertical,
      )
    : [{ x: sx, y: sy }];

  // Maximum RGBA Euclidean distance is sqrt(4 * 255^2) = 510
  const maxDist = (Math.max(0, Math.min(100, tolerance)) / 100) * 510;
  const changeMap = new Map<number, PixelChange>();

  for (const seed of seedPoints) {
    if (seed.x < 0 || seed.y < 0 || seed.x >= SKIN_WIDTH || seed.y >= h) continue;
    if (!isFloodAllowed(seed.x, seed.y, ctx)) continue;

    const si = (seed.y * SKIN_WIDTH + seed.x) * 4;
    const target: RGBA = {
      r: ctx.buffer[si],
      g: ctx.buffer[si + 1],
      b: ctx.buffer[si + 2],
      a: ctx.buffer[si + 3],
    };

    const visited = new Uint8Array(SKIN_WIDTH * h);
    const stack: Array<[number, number]> = [[seed.x, seed.y]];
    const matched: Array<{ x: number; y: number }> = [];

    while (stack.length > 0) {
      const [x, y] = stack.pop()!;
      if (x < 0 || y < 0 || x >= SKIN_WIDTH || y >= h) continue;
      if (!isFloodAllowed(x, y, ctx)) continue;
      const idx = y * SKIN_WIDTH + x;
      if (visited[idx]) continue;
      visited[idx] = 1;

      const i = idx * 4;
      const cur: RGBA = {
        r: ctx.buffer[i],
        g: ctx.buffer[i + 1],
        b: ctx.buffer[i + 2],
        a: ctx.buffer[i + 3],
      };

      if (colorDistance(cur, target) > maxDist) continue;
      matched.push({ x, y });

      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }

    applyPixelsToBuffer(matched, fillColor, opacity, false, ctx, changeMap);
  }

  return Array.from(changeMap.values()).filter(
    (c) =>
      c.oldR !== c.newR ||
      c.oldG !== c.newG ||
      c.oldB !== c.newB ||
      c.oldA !== c.newA,
  );
}

/**
 * Moves a rectangular selection (or entire layer when no selection exists) by (dx, dy)
 * relative to a snapshot captured at drag start.
 */
export function translateRegion(
  snapshot: Uint8ClampedArray,
  target: Uint8ClampedArray,
  format: SkinFormat,
  region: SelectionRect | null,
  dx: number,
  dy: number,
): PixelChange[] {
  const h = getSkinHeight(format);
  const srcRect = region ?? { x: 0, y: 0, w: SKIN_WIDTH, h };
  const changes = new Map<number, PixelChange>();

  // Start from snapshot copy without the moving region
  target.set(snapshot);
  for (let y = srcRect.y; y < srcRect.y + srcRect.h; y++) {
    for (let x = srcRect.x; x < srcRect.x + srcRect.w; x++) {
      if (x < 0 || y < 0 || x >= SKIN_WIDTH || y >= h) continue;
      const i = (y * SKIN_WIDTH + x) * 4;
      target[i] = 0;
      target[i + 1] = 0;
      target[i + 2] = 0;
      target[i + 3] = 0;
    }
  }

  // Stamp moved pixels into destination
  for (let y = srcRect.y; y < srcRect.y + srcRect.h; y++) {
    for (let x = srcRect.x; x < srcRect.x + srcRect.w; x++) {
      if (x < 0 || y < 0 || x >= SKIN_WIDTH || y >= h) continue;
      const nx = x + Math.round(dx);
      const ny = y + Math.round(dy);
      if (nx < 0 || ny < 0 || nx >= SKIN_WIDTH || ny >= h) continue;
      const si = (y * SKIN_WIDTH + x) * 4;
      const di = (ny * SKIN_WIDTH + nx) * 4;
      target[di] = snapshot[si];
      target[di + 1] = snapshot[si + 1];
      target[di + 2] = snapshot[si + 2];
      target[di + 3] = snapshot[si + 3];
    }
  }

  const total = SKIN_WIDTH * h;
  for (let idx = 0; idx < total; idx++) {
    const i = idx * 4;
    if (
      snapshot[i] !== target[i] ||
      snapshot[i + 1] !== target[i + 1] ||
      snapshot[i + 2] !== target[i + 2] ||
      snapshot[i + 3] !== target[i + 3]
    ) {
      changes.set(idx, {
        index: idx,
        oldR: snapshot[i],
        oldG: snapshot[i + 1],
        oldB: snapshot[i + 2],
        oldA: snapshot[i + 3],
        newR: target[i],
        newG: target[i + 1],
        newB: target[i + 2],
        newA: target[i + 3],
      });
    }
  }

  return Array.from(changes.values());
}

export function applyHistoryChanges(
  buffer: Uint8ClampedArray,
  changes: PixelChange[],
  direction: 'undo' | 'redo',
): void {
  for (const c of changes) {
    const i = c.index * 4;
    if (i < 0 || i + 3 >= buffer.length) continue;
    if (direction === 'undo') {
      buffer[i] = c.oldR;
      buffer[i + 1] = c.oldG;
      buffer[i + 2] = c.oldB;
      buffer[i + 3] = c.oldA;
    } else {
      buffer[i] = c.newR;
      buffer[i + 1] = c.newG;
      buffer[i + 2] = c.newB;
      buffer[i + 3] = c.newA;
    }
  }
}
