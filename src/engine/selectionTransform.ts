import type { PixelChange, RGBA, SelectionRect, SkinFormat } from '../types/skin';
import { blendSourceOver } from './colorUtils';
import { cloneBuffer, getSkinHeight, SKIN_WIDTH } from './SkinTexture';

export type TransformHandleId =
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'rotate';

export type TransformHitTarget = TransformHandleId | 'inside' | null;

export interface SelectionTransformState {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  angleDeg: number;
  flipH: boolean;
  flipV: boolean;
}

export interface SelectionTransformSession {
  mode: 'transform' | 'paste';
  layerId: string;
  format: SkinFormat;
  origSelection: SelectionRect;
  /** Full layer buffer snapshot prior to entering Transform/Paste mode. */
  originalBuffer: Uint8ClampedArray;
  /** Underlay buffer with the selected pixels cleared to transparent (or full buffer in 'paste' mode). */
  underlayBuffer: Uint8ClampedArray;
  /** Extracted patch pixels (patchWidth * patchHeight * 4). */
  patchPixels: Uint8ClampedArray;
  /** Extracted selection mask (patchWidth * patchHeight, 1 = inside selection). */
  patchMask: Uint8Array;
  patchWidth: number;
  patchHeight: number;
  initialTransform: SelectionTransformState;
  transform: SelectionTransformState;
}

export interface SelectionClipboard {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  mask: Uint8Array;
  sourceRect: SelectionRect;
}

export interface TransformRenderResult {
  previewBuffer: Uint8ClampedArray;
  transformedSelection: SelectionRect | null;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface TransformHandlePositions {
  corners: [Point2D, Point2D, Point2D, Point2D]; // NW, NE, SE, SW in texels
  handles: Record<TransformHandleId, Point2D>; // CSS pixel coordinates relative to canvas top-left
  rotateStemStart: Point2D; // CSS pixel coordinates of top-mid N handle
}

export interface SelectionEdgeSegment {
  orientation: 'h' | 'v';
  coord: number;
  start: number;
  end: number;
}

export const ROTATE_HANDLE_STEM_CSS = 20;

export function wrapAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let wrapped = ((deg % 360) + 360) % 360;
  if (Math.abs(wrapped - 360) < 1e-6 || Math.abs(wrapped) < 1e-6) {
    wrapped = 0;
  }
  return Math.round(wrapped * 10) / 10;
}

export function clampSelectionToTexture(
  selection: SelectionRect,
  format: SkinFormat,
): { x: number; y: number; w: number; h: number } | null {
  const texH = getSkinHeight(format);
  const x0 = Math.max(0, Math.floor(selection.x));
  const y0 = Math.max(0, Math.floor(selection.y));
  const x1 = Math.min(SKIN_WIDTH, Math.ceil(selection.x + selection.w));
  const y1 = Math.min(texH, Math.ceil(selection.y + selection.h));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function extractPatchFromSelection(
  format: SkinFormat,
  buffer: Uint8ClampedArray,
  selection: SelectionRect,
): {
  clamped: { x: number; y: number; w: number; h: number };
  pixels: Uint8ClampedArray;
  mask: Uint8Array;
} | null {
  const clamped = clampSelectionToTexture(selection, format);
  if (!clamped) return null;
  const { x, y, w, h } = clamped;
  const pixels = new Uint8ClampedArray(w * h * 4);
  const mask = new Uint8Array(w * h);
  let hasAnyCell = false;

  for (let py = 0; py < h; py++) {
    const sy = y + py;
    for (let px = 0; px < w; px++) {
      const sx = x + px;
      const texIdx = sy * SKIN_WIDTH + sx;
      const selected = selection.mask ? selection.mask[texIdx] === 1 : true;
      if (!selected) continue;
      hasAnyCell = true;
      const pIdx = py * w + px;
      mask[pIdx] = 1;
      const si = texIdx * 4;
      const di = pIdx * 4;
      pixels[di] = buffer[si];
      pixels[di + 1] = buffer[si + 1];
      pixels[di + 2] = buffer[si + 2];
      pixels[di + 3] = buffer[si + 3];
    }
  }

  if (!hasAnyCell) return null;
  return { clamped, pixels, mask };
}

/**
 * Extracts selected pixels and clears the lifted region from `underlayBuffer` to start
 * an interactive non-destructive selection transformation session.
 */
export function createSelectionTransformSession(
  layerId: string,
  format: SkinFormat,
  sourceBuffer: Uint8ClampedArray,
  selection: SelectionRect,
): SelectionTransformSession | null {
  const extracted = extractPatchFromSelection(format, sourceBuffer, selection);
  if (!extracted) return null;

  const { clamped, pixels, mask } = extracted;
  const originalBuffer = cloneBuffer(sourceBuffer);
  const underlayBuffer = cloneBuffer(sourceBuffer);

  for (let py = 0; py < clamped.h; py++) {
    const sy = clamped.y + py;
    for (let px = 0; px < clamped.w; px++) {
      if (mask[py * clamped.w + px] !== 1) continue;
      const si = (sy * SKIN_WIDTH + (clamped.x + px)) * 4;
      underlayBuffer[si] = 0;
      underlayBuffer[si + 1] = 0;
      underlayBuffer[si + 2] = 0;
      underlayBuffer[si + 3] = 0;
    }
  }

  const initialTransform: SelectionTransformState = {
    centerX: clamped.x + clamped.w / 2,
    centerY: clamped.y + clamped.h / 2,
    width: clamped.w,
    height: clamped.h,
    angleDeg: 0,
    flipH: false,
    flipV: false,
  };

  return {
    mode: 'transform',
    layerId,
    format,
    origSelection: {
      x: clamped.x,
      y: clamped.y,
      w: clamped.w,
      h: clamped.h,
      ...(selection.mask ? { mask: new Uint8Array(selection.mask) } : {}),
    },
    originalBuffer,
    underlayBuffer,
    patchPixels: pixels,
    patchMask: mask,
    patchWidth: clamped.w,
    patchHeight: clamped.h,
    initialTransform,
    transform: { ...initialTransform },
  };
}

export function copySelectionToClipboard(
  format: SkinFormat,
  buffer: Uint8ClampedArray,
  selection: SelectionRect | null,
): SelectionClipboard | null {
  if (!selection) return null;
  const extracted = extractPatchFromSelection(format, buffer, selection);
  if (!extracted) return null;
  return {
    width: extracted.clamped.w,
    height: extracted.clamped.h,
    pixels: extracted.pixels,
    mask: extracted.mask,
    sourceRect: {
      x: extracted.clamped.x,
      y: extracted.clamped.y,
      w: extracted.clamped.w,
      h: extracted.clamped.h,
      ...(selection.mask ? { mask: new Uint8Array(selection.mask) } : {}),
    },
  };
}

export function clearSelectionPixels(
  format: SkinFormat,
  buffer: Uint8ClampedArray,
  selection: SelectionRect | null,
): PixelChange[] {
  if (!selection) return [];
  const clamped = clampSelectionToTexture(selection, format);
  if (!clamped) return [];
  const changes: PixelChange[] = [];

  for (let sy = clamped.y; sy < clamped.y + clamped.h; sy++) {
    for (let sx = clamped.x; sx < clamped.x + clamped.w; sx++) {
      const texIdx = sy * SKIN_WIDTH + sx;
      if (selection.mask && selection.mask[texIdx] !== 1) continue;
      const i = texIdx * 4;
      if (buffer[i] === 0 && buffer[i + 1] === 0 && buffer[i + 2] === 0 && buffer[i + 3] === 0) {
        continue;
      }
      changes.push({
        index: texIdx,
        oldR: buffer[i],
        oldG: buffer[i + 1],
        oldB: buffer[i + 2],
        oldA: buffer[i + 3],
        newR: 0,
        newG: 0,
        newB: 0,
        newA: 0,
      });
      buffer[i] = 0;
      buffer[i + 1] = 0;
      buffer[i + 2] = 0;
      buffer[i + 3] = 0;
    }
  }
  return changes;
}

export function cutSelectionToClipboard(
  format: SkinFormat,
  buffer: Uint8ClampedArray,
  selection: SelectionRect | null,
): { clipboard: SelectionClipboard; changes: PixelChange[] } | null {
  const clipboard = copySelectionToClipboard(format, buffer, selection);
  if (!clipboard) return null;
  const changes = clearSelectionPixels(format, buffer, selection);
  return { clipboard, changes };
}

export function createPasteTransformSession(
  layerId: string,
  format: SkinFormat,
  buffer: Uint8ClampedArray,
  clipboard: SelectionClipboard,
): SelectionTransformSession {
  const texH = getSkinHeight(format);
  const w = Math.max(1, clipboard.width);
  const h = Math.max(1, clipboard.height);
  const pasteX = Math.max(0, Math.min(SKIN_WIDTH - w, clipboard.sourceRect.x));
  const pasteY = Math.max(0, Math.min(texH - h, clipboard.sourceRect.y));

  const originalBuffer = cloneBuffer(buffer);
  const underlayBuffer = cloneBuffer(buffer);
  const fullMask = new Uint8Array(SKIN_WIDTH * texH);
  let isFullRect = true;

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const m = clipboard.mask[py * w + px] === 1;
      if (!m) {
        isFullRect = false;
        continue;
      }
      const dx = pasteX + px;
      const dy = pasteY + py;
      if (dx >= 0 && dx < SKIN_WIDTH && dy >= 0 && dy < texH) {
        fullMask[dy * SKIN_WIDTH + dx] = 1;
      }
    }
  }

  const origSelection: SelectionRect = {
    x: pasteX,
    y: pasteY,
    w,
    h,
    ...(!isFullRect ? { mask: fullMask } : {}),
  };

  const initialTransform: SelectionTransformState = {
    centerX: pasteX + w / 2,
    centerY: pasteY + h / 2,
    width: w,
    height: h,
    angleDeg: 0,
    flipH: false,
    flipV: false,
  };

  return {
    mode: 'paste',
    layerId,
    format,
    origSelection,
    originalBuffer,
    underlayBuffer,
    patchPixels: new Uint8ClampedArray(clipboard.pixels),
    patchMask: new Uint8Array(clipboard.mask),
    patchWidth: w,
    patchHeight: h,
    initialTransform,
    transform: { ...initialTransform },
  };
}

/**
 * Nearest-neighbor pixel-perfect renderer & compositor for transformed selection patches.
 * Supports cardinal 90° multiples with exact integer grid alignment, arbitrary custom
 * angles, integer/non-integer scaling, H/V flipping, irregular masks, and strict clamping
 * to 64x64 / 64x32 skin boundaries without texture wrap-around.
 */
export function renderSelectionTransform(
  session: SelectionTransformSession,
  overrideTransform?: SelectionTransformState,
): TransformRenderResult {
  const t = overrideTransform ?? session.transform;
  const texH = getSkinHeight(session.format);
  const previewBuffer = cloneBuffer(session.underlayBuffer);
  const destMask = new Uint8Array(SKIN_WIDTH * texH);

  const srcW = session.patchWidth;
  const srcH = session.patchHeight;
  const locW = Math.max(1, Math.round(t.width));
  const locH = Math.max(1, Math.round(t.height));

  let minX = SKIN_WIDTH;
  let minY = texH;
  let maxX = -1;
  let maxY = -1;

  const stampTarget = (px: number, py: number, sx: number, sy: number) => {
    if (px < 0 || py < 0 || px >= SKIN_WIDTH || py >= texH) return;
    if (sx < 0 || sy < 0 || sx >= srcW || sy >= srcH) return;
    const pIdx = sy * srcW + sx;
    if (session.patchMask[pIdx] !== 1) return;

    const dTexIdx = py * SKIN_WIDTH + px;
    destMask[dTexIdx] = 1;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;

    const si = pIdx * 4;
    const srcA = session.patchPixels[si + 3];
    if (srcA === 0) {
      // Preserve transparency cleanly without punching holes into underlay pixels
      return;
    }

    const di = dTexIdx * 4;
    const srcColor: RGBA = {
      r: session.patchPixels[si],
      g: session.patchPixels[si + 1],
      b: session.patchPixels[si + 2],
      a: srcA,
    };

    if (srcA === 255) {
      previewBuffer[di] = srcColor.r;
      previewBuffer[di + 1] = srcColor.g;
      previewBuffer[di + 2] = srcColor.b;
      previewBuffer[di + 3] = 255;
    } else {
      const dstColor: RGBA = {
        r: previewBuffer[di],
        g: previewBuffer[di + 1],
        b: previewBuffer[di + 2],
        a: previewBuffer[di + 3],
      };
      const blended = blendSourceOver(dstColor, srcColor, 1);
      previewBuffer[di] = blended.r;
      previewBuffer[di + 1] = blended.g;
      previewBuffer[di + 2] = blended.b;
      previewBuffer[di + 3] = blended.a;
    }
  };

  const q = Math.round(t.angleDeg / 90);
  const isCardinal = Math.abs(t.angleDeg - q * 90) < 1e-4;

  if (isCardinal) {
    const cardinal = ((q % 4) + 4) % 4;
    const outW = cardinal % 2 === 1 ? locH : locW;
    const outH = cardinal % 2 === 1 ? locW : locH;
    const outX = Math.round(t.centerX - outW / 2);
    const outY = Math.round(t.centerY - outH / 2);

    for (let oy = 0; oy < outH; oy++) {
      const py = outY + oy;
      if (py < 0 || py >= texH) continue;
      for (let ox = 0; ox < outW; ox++) {
        const px = outX + ox;
        if (px < 0 || px >= SKIN_WIDTH) continue;

        let lu: number;
        let lv: number;
        if (cardinal === 0) {
          lu = (ox + 0.5) / locW;
          lv = (oy + 0.5) / locH;
        } else if (cardinal === 1) {
          // 90 deg CW: x' = -y, y' = x  => inverse: x = y', y = -x'
          lu = (oy + 0.5) / locW;
          lv = 1 - (ox + 0.5) / locH;
        } else if (cardinal === 2) {
          // 180 deg
          lu = 1 - (ox + 0.5) / locW;
          lv = 1 - (oy + 0.5) / locH;
        } else {
          // 270 deg CW (90 deg CCW): x' = y, y' = -x => inverse: x = -y', y = x'
          lu = 1 - (oy + 0.5) / locW;
          lv = (ox + 0.5) / locH;
        }

        if (t.flipH) lu = 1 - lu;
        if (t.flipV) lv = 1 - lv;

        const sx = Math.min(srcW - 1, Math.max(0, Math.floor(lu * srcW)));
        const sy = Math.min(srcH - 1, Math.max(0, Math.floor(lv * srcH)));
        stampTarget(px, py, sx, sy);
      }
    }
  } else {
    const corners = getTransformOBBCorners(t);
    let scanMinX = SKIN_WIDTH;
    let scanMaxX = -1;
    let scanMinY = texH;
    let scanMaxY = -1;
    for (const c of corners) {
      scanMinX = Math.min(scanMinX, Math.floor(c.x) - 1);
      scanMaxX = Math.max(scanMaxX, Math.ceil(c.x) + 1);
      scanMinY = Math.min(scanMinY, Math.floor(c.y) - 1);
      scanMaxY = Math.max(scanMaxY, Math.ceil(c.y) + 1);
    }

    scanMinX = Math.max(0, scanMinX);
    scanMaxX = Math.min(SKIN_WIDTH - 1, scanMaxX);
    scanMinY = Math.max(0, scanMinY);
    scanMaxY = Math.min(texH - 1, scanMaxY);

    const rad = (t.angleDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    const w = Math.max(1, t.width);
    const h = Math.max(1, t.height);

    for (let py = scanMinY; py <= scanMaxY; py++) {
      for (let px = scanMinX; px <= scanMaxX; px++) {
        const dx = px + 0.5 - t.centerX;
        const dy = py + 0.5 - t.centerY;
        const lx = dx * cosA + dy * sinA;
        const ly = -dx * sinA + dy * cosA;
        let lu = lx / w + 0.5;
        let lv = ly / h + 0.5;
        if (lu < 0 || lu >= 1 || lv < 0 || lv >= 1) continue;

        if (t.flipH) lu = 1 - lu;
        if (t.flipV) lv = 1 - lv;

        const sx = Math.min(srcW - 1, Math.max(0, Math.floor(lu * srcW)));
        const sy = Math.min(srcH - 1, Math.max(0, Math.floor(lv * srcH)));
        stampTarget(px, py, sx, sy);
      }
    }
  }

  let transformedSelection: SelectionRect | null = null;
  if (maxX >= minX && maxY >= minY) {
    const selW = maxX - minX + 1;
    const selH = maxY - minY + 1;
    let isFullRect = true;
    for (let y = minY; y <= maxY && isFullRect; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (destMask[y * SKIN_WIDTH + x] !== 1) {
          isFullRect = false;
          break;
        }
      }
    }
    transformedSelection =
      isFullRect && !session.origSelection.mask && isCardinal
        ? { x: minX, y: minY, w: selW, h: selH }
        : { x: minX, y: minY, w: selW, h: selH, mask: destMask };
  }

  return { previewBuffer, transformedSelection };
}

/**
 * Returns the 4 oriented bounding box corners [NW, NE, SE, SW] in skin texel coordinates.
 */
export function getTransformOBBCorners(
  t: SelectionTransformState,
): [Point2D, Point2D, Point2D, Point2D] {
  const rad = (t.angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const hw = Math.max(1, t.width) / 2;
  const hh = Math.max(1, t.height) / 2;

  const toWorld = (lx: number, ly: number): Point2D => ({
    x: t.centerX + lx * cosA - ly * sinA,
    y: t.centerY + lx * sinA + ly * cosA,
  });

  return [
    toWorld(-hw, -hh), // NW
    toWorld(hw, -hh),  // NE
    toWorld(hw, hh),   // SE
    toWorld(-hw, hh),  // SW
  ];
}

/**
 * Computes CSS-pixel handle centers relative to canvas top-left for all 8 resize
 * handles plus the external rotation handle.
 */
export function getTransformHandlePositions(
  t: SelectionTransformState,
  zoom: number,
  stemOffsetCss = ROTATE_HANDLE_STEM_CSS,
): TransformHandlePositions {
  const [nw, ne, se, sw] = getTransformOBBCorners(t);
  const corners: [Point2D, Point2D, Point2D, Point2D] = [nw, ne, se, sw];
  const scale = (p: Point2D): Point2D => ({ x: p.x * zoom, y: p.y * zoom });
  const mid = (a: Point2D, b: Point2D): Point2D => ({
    x: (a.x + b.x) * 0.5 * zoom,
    y: (a.y + b.y) * 0.5 * zoom,
  });

  const rad = (t.angleDeg * Math.PI) / 180;
  // Outward normal of the top edge (N) is (sin(theta), -cos(theta))
  const nx = Math.sin(rad);
  const ny = -Math.cos(rad);

  const nCss = mid(nw, ne);
  const rotateHandle: Point2D = {
    x: nCss.x + nx * stemOffsetCss,
    y: nCss.y + ny * stemOffsetCss,
  };

  return {
    corners,
    rotateStemStart: nCss,
    handles: {
      nw: scale(nw),
      n: nCss,
      ne: scale(ne),
      e: mid(ne, se),
      se: scale(se),
      s: mid(se, sw),
      sw: scale(sw),
      w: mid(sw, nw),
      rotate: rotateHandle,
    },
  };
}

function isPointInsideOBB(
  texelX: number,
  texelY: number,
  t: SelectionTransformState,
  padTexels = 0,
): boolean {
  const rad = (t.angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const dx = texelX - t.centerX;
  const dy = texelY - t.centerY;
  const lx = dx * cosA + dy * sinA;
  const ly = -dx * sinA + dy * cosA;
  return (
    Math.abs(lx) <= Math.max(1, t.width) / 2 + padTexels &&
    Math.abs(ly) <= Math.max(1, t.height) / 2 + padTexels
  );
}

/**
 * Hit-tests transform gizmo handles in CSS pixel coordinates relative to canvas top-left.
 */
export function hitTestTransformHandle(
  cssX: number,
  cssY: number,
  t: SelectionTransformState,
  zoom: number,
  hitRadiusCss = 8,
): TransformHitTarget {
  const { handles } = getTransformHandlePositions(t, zoom);
  const order: TransformHandleId[] = ['rotate', 'nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'];
  const r2 = hitRadiusCss * hitRadiusCss;

  for (const id of order) {
    const h = handles[id];
    const dx = cssX - h.x;
    const dy = cssY - h.y;
    if (dx * dx + dy * dy <= r2) {
      return id;
    }
  }

  if (isPointInsideOBB(cssX / Math.max(1, zoom), cssY / Math.max(1, zoom), t, 0.25)) {
    return 'inside';
  }
  return null;
}

const HANDLE_SIGNS: Record<Exclude<TransformHandleId, 'rotate'>, { hx: -1 | 0 | 1; hy: -1 | 0 | 1 }> = {
  nw: { hx: -1, hy: -1 },
  n: { hx: 0, hy: -1 },
  ne: { hx: 1, hy: -1 },
  e: { hx: 1, hy: 0 },
  se: { hx: 1, hy: 1 },
  s: { hx: 0, hy: 1 },
  sw: { hx: -1, hy: 1 },
  w: { hx: -1, hy: 0 },
};

/**
 * Computes resized transform keeping the opposite corner/edge anchor pinned in skin space.
 */
export function computeResizedTransform(
  startT: SelectionTransformState,
  handle: Exclude<TransformHandleId, 'rotate'>,
  pointerTexelX: number,
  pointerTexelY: number,
  keepAspect = false,
): SelectionTransformState {
  const { hx, hy } = HANDLE_SIGNS[handle];
  const rad = (startT.angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const vx = -Math.sin(rad);
  const vy = Math.cos(rad);

  const halfW = startT.width / 2;
  const halfH = startT.height / 2;

  // Opposite anchor point stays pinned in world texel coordinates
  const ax = startT.centerX + (-hx * halfW) * ux + (-hy * halfH) * vx;
  const ay = startT.centerY + (-hx * halfW) * uy + (-hy * halfH) * vy;

  const dx = pointerTexelX - ax;
  const dy = pointerTexelY - ay;
  const projU = dx * ux + dy * uy;
  const projV = dx * vx + dy * vy;

  let nextW = startT.width;
  let nextH = startT.height;

  if (hx !== 0) {
    nextW = Math.max(1, Math.round(hx * projU));
  }
  if (hy !== 0) {
    nextH = Math.max(1, Math.round(hy * projV));
  }

  if (keepAspect && hx !== 0 && hy !== 0 && startT.height > 0 && startT.width > 0) {
    const ratio = startT.width / startT.height;
    if (nextW / startT.width >= nextH / startT.height) {
      nextH = Math.max(1, Math.round(nextW / ratio));
    } else {
      nextW = Math.max(1, Math.round(nextH * ratio));
    }
  }

  const nextCenterX = ax + (hx * nextW * 0.5) * ux + (hy * nextH * 0.5) * vx;
  const nextCenterY = ay + (hx * nextW * 0.5) * uy + (hy * nextH * 0.5) * vy;

  return {
    ...startT,
    centerX: nextCenterX,
    centerY: nextCenterY,
    width: nextW,
    height: nextH,
  };
}

/**
 * Computes rotated angle in degrees around transform center from start pointer to current pointer.
 */
export function computeRotatedTransformAngle(
  centerX: number,
  centerY: number,
  startPointerX: number,
  startPointerY: number,
  curPointerX: number,
  curPointerY: number,
  startAngleDeg: number,
  snap15 = false,
): number {
  const a0 = Math.atan2(startPointerY - centerY, startPointerX - centerX);
  const a1 = Math.atan2(curPointerY - centerY, curPointerX - centerX);
  let deltaDeg = ((a1 - a0) * 180) / Math.PI;
  if (deltaDeg > 180) deltaDeg -= 360;
  if (deltaDeg < -180) deltaDeg += 360;
  let nextAngle = startAngleDeg + deltaDeg;
  if (snap15) {
    nextAngle = Math.round(nextAngle / 15) * 15;
  } else {
    nextAngle = Math.round(nextAngle * 10) / 10;
  }
  return wrapAngleDeg(nextAngle);
}

/**
 * Returns rotated resize CSS cursor string matching the handle's screen orientation.
 */
export function getTransformCursorForTarget(
  target: TransformHitTarget,
  angleDeg: number,
  isDragging = false,
): string {
  if (!target) return 'crosshair';
  if (target === 'inside') return isDragging ? 'grabbing' : 'move';
  if (target === 'rotate') return isDragging ? 'grabbing' : 'grab';

  const baseAngles: Record<Exclude<TransformHandleId, 'rotate'>, number> = {
    e: 0,
    se: 45,
    s: 90,
    sw: 135,
    w: 180,
    nw: 225,
    n: 270,
    ne: 315,
  };
  const total = (((baseAngles[target] + angleDeg) % 180) + 180) % 180;
  if (total < 22.5 || total >= 157.5) return 'ew-resize';
  if (total < 67.5) return 'nwse-resize';
  if (total < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

/**
 * Extracts merged horizontal & vertical pixel-aligned boundary edges for any
 * rectangular or irregular mask selection (including fully transparent selections).
 */
export function extractSelectionBoundarySegments(
  selection: SelectionRect | null,
  format: SkinFormat,
): SelectionEdgeSegment[] {
  if (!selection || selection.w <= 0 || selection.h <= 0) return [];
  const texH = getSkinHeight(format);
  if (!selection.mask) {
    const x0 = Math.max(0, selection.x);
    const y0 = Math.max(0, selection.y);
    const x1 = Math.min(SKIN_WIDTH, selection.x + selection.w);
    const y1 = Math.min(texH, selection.y + selection.h);
    if (x1 <= x0 || y1 <= y0) return [];
    return [
      { orientation: 'h', coord: y0, start: x0, end: x1 },
      { orientation: 'h', coord: y1, start: x0, end: x1 },
      { orientation: 'v', coord: x0, start: y0, end: y1 },
      { orientation: 'v', coord: x1, start: y0, end: y1 },
    ];
  }

  const mask = selection.mask;
  const xMin = Math.max(0, selection.x);
  const yMin = Math.max(0, selection.y);
  const xMax = Math.min(SKIN_WIDTH - 1, selection.x + selection.w - 1);
  const yMax = Math.min(texH - 1, selection.y + selection.h - 1);
  const raw: SelectionEdgeSegment[] = [];

  for (let y = yMin; y <= yMax; y++) {
    for (let x = xMin; x <= xMax; x++) {
      if (mask[y * SKIN_WIDTH + x] !== 1) continue;
      const hasTop = y > 0 && mask[(y - 1) * SKIN_WIDTH + x] === 1;
      const hasBottom = y + 1 < texH && mask[(y + 1) * SKIN_WIDTH + x] === 1;
      const hasLeft = x > 0 && mask[y * SKIN_WIDTH + (x - 1)] === 1;
      const hasRight = x + 1 < SKIN_WIDTH && mask[y * SKIN_WIDTH + (x + 1)] === 1;

      if (!hasTop) raw.push({ orientation: 'h', coord: y, start: x, end: x + 1 });
      if (!hasBottom) raw.push({ orientation: 'h', coord: y + 1, start: x, end: x + 1 });
      if (!hasLeft) raw.push({ orientation: 'v', coord: x, start: y, end: y + 1 });
      if (!hasRight) raw.push({ orientation: 'v', coord: x + 1, start: y, end: y + 1 });
    }
  }

  raw.sort((a, b) => {
    if (a.orientation !== b.orientation) return a.orientation < b.orientation ? -1 : 1;
    if (a.coord !== b.coord) return a.coord - b.coord;
    return a.start - b.start;
  });

  const merged: SelectionEdgeSegment[] = [];
  for (const seg of raw) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.orientation === seg.orientation &&
      prev.coord === seg.coord &&
      prev.end === seg.start
    ) {
      prev.end = seg.end;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Counts the texels covered by a selection (rectangle or irregular mask),
 * after clamping to the texture bounds. Returns 0 when nothing is selected.
 */
export function countSelectedPixels(selection: SelectionRect | null, format: SkinFormat): number {
  if (!selection) return 0;
  const clamped = clampSelectionToTexture(selection, format);
  if (!clamped) return 0;
  let count = 0;
  for (let sy = clamped.y; sy < clamped.y + clamped.h; sy++) {
    for (let sx = clamped.x; sx < clamped.x + clamped.w; sx++) {
      const texIdx = sy * SKIN_WIDTH + sx;
      if (selection.mask && selection.mask[texIdx] !== 1) continue;
      count++;
    }
  }
  return count;
}

/**
 * Builds a full-texture RGBA buffer that contains only the selected pixels of
 * `buffer`, each at its original texel index. Everything outside the selection
 * is transparent (0,0,0,0). The source buffer is never modified.
 * Returns null when the selection covers no texels.
 */
export function extractSelectionToBuffer(
  format: SkinFormat,
  buffer: Uint8ClampedArray,
  selection: SelectionRect | null,
): Uint8ClampedArray | null {
  if (!selection) return null;
  const clamped = clampSelectionToTexture(selection, format);
  if (!clamped) return null;
  const out = new Uint8ClampedArray(buffer.length);
  let copied = 0;
  for (let sy = clamped.y; sy < clamped.y + clamped.h; sy++) {
    for (let sx = clamped.x; sx < clamped.x + clamped.w; sx++) {
      const texIdx = sy * SKIN_WIDTH + sx;
      if (selection.mask && selection.mask[texIdx] !== 1) continue;
      const i = texIdx * 4;
      out[i] = buffer[i];
      out[i + 1] = buffer[i + 1];
      out[i + 2] = buffer[i + 2];
      out[i + 3] = buffer[i + 3];
      copied++;
    }
  }
  return copied > 0 ? out : null;
}
