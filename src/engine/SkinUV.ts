import type {
  BodyPartId,
  FaceId,
  LayerId,
  PartDimensions,
  SkinFormat,
  SkinModelType,
  UVRect,
} from '../types/skin';

export const BODY_PART_LABELS: Record<BodyPartId, string> = {
  head: 'Head',
  body: 'Body',
  rightArm: 'Right Arm',
  leftArm: 'Left Arm',
  rightLeg: 'Right Leg',
  leftLeg: 'Left Leg',
};

export const PART_ACCENT_COLORS: Record<BodyPartId, string> = {
  head: '#84cc16',
  body: '#38bdf8',
  rightArm: '#f59e0b',
  leftArm: '#fb923c',
  rightLeg: '#a78bfa',
  leftLeg: '#f472b6',
};

export function getPartDimensions(
  part: BodyPartId,
  model: SkinModelType,
): PartDimensions {
  const armWidth = model === 'slim' ? 3 : 4;
  switch (part) {
    case 'head':
      return { width: 8, height: 8, depth: 8 };
    case 'body':
      return { width: 8, height: 12, depth: 4 };
    case 'rightArm':
    case 'leftArm':
      return { width: armWidth, height: 12, depth: 4 };
    case 'rightLeg':
    case 'leftLeg':
      return { width: 4, height: 12, depth: 4 };
  }
}

interface UVAnchor {
  u: number;
  v: number;
  part: BodyPartId;
  layer: LayerId;
}

const UV_ANCHORS_64x64: UVAnchor[] = [
  // Base layer
  { u: 0, v: 0, part: 'head', layer: 'base' },
  { u: 16, v: 16, part: 'body', layer: 'base' },
  { u: 40, v: 16, part: 'rightArm', layer: 'base' },
  { u: 32, v: 48, part: 'leftArm', layer: 'base' },
  { u: 0, v: 16, part: 'rightLeg', layer: 'base' },
  { u: 16, v: 48, part: 'leftLeg', layer: 'base' },
  // Outer layer
  { u: 32, v: 0, part: 'head', layer: 'outer' },
  { u: 16, v: 32, part: 'body', layer: 'outer' },
  { u: 40, v: 32, part: 'rightArm', layer: 'outer' },
  { u: 48, v: 48, part: 'leftArm', layer: 'outer' },
  { u: 0, v: 32, part: 'rightLeg', layer: 'outer' },
  { u: 0, v: 48, part: 'leftLeg', layer: 'outer' },
];

const UV_ANCHORS_64x32: UVAnchor[] = [
  { u: 0, v: 0, part: 'head', layer: 'base' },
  { u: 16, v: 16, part: 'body', layer: 'base' },
  { u: 40, v: 16, part: 'rightArm', layer: 'base' },
  { u: 0, v: 16, part: 'rightLeg', layer: 'base' },
  { u: 32, v: 0, part: 'head', layer: 'outer' },
];

function buildBoxFaceRects(
  u: number,
  v: number,
  dims: PartDimensions,
  part: BodyPartId,
  layer: LayerId,
): UVRect[] {
  const { width: w, height: h, depth: d } = dims;
  const partName = BODY_PART_LABELS[part];
  return [
    { x: u + d, y: v, w, h: d, part, layer, face: 'top', label: `${partName} Top` },
    { x: u + d + w, y: v, w, h: d, part, layer, face: 'bottom', label: `${partName} Bottom` },
    { x: u, y: v + d, w: d, h, part, layer, face: 'right', label: `${partName} Right` },
    { x: u + d, y: v + d, w, h, part, layer, face: 'front', label: `${partName} Front` },
    { x: u + d + w, y: v + d, w: d, h, part, layer, face: 'left', label: `${partName} Left` },
    { x: u + d + w + d, y: v + d, w, h, part, layer, face: 'back', label: `${partName} Back` },
  ];
}

export function getSkinUVRects(
  model: SkinModelType,
  format: SkinFormat,
  layerFilter?: LayerId,
): UVRect[] {
  const anchors = format === '64x32' ? UV_ANCHORS_64x32 : UV_ANCHORS_64x64;
  const rects: UVRect[] = [];
  for (const anchor of anchors) {
    if (layerFilter && anchor.layer !== layerFilter) continue;
    const dims = getPartDimensions(anchor.part, model);
    rects.push(...buildBoxFaceRects(anchor.u, anchor.v, dims, anchor.part, anchor.layer));
  }
  return rects;
}

export function getPartFaceRect(
  part: BodyPartId,
  layer: LayerId,
  face: FaceId,
  model: SkinModelType,
  format: SkinFormat,
): UVRect | null {
  const rects = getSkinUVRects(model, format, layer);
  return rects.find((r) => r.part === part && r.face === face) ?? null;
}

export function getPartBoundingBox(
  part: BodyPartId,
  layer: LayerId,
  model: SkinModelType,
  format: SkinFormat,
): { x: number; y: number; w: number; h: number } | null {
  const rects = getSkinUVRects(model, format, layer).filter((r) => r.part === part);
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function findUVRectAt(
  px: number,
  py: number,
  model: SkinModelType,
  format: SkinFormat,
  layer: LayerId,
): UVRect | null {
  const rects = getSkinUVRects(model, format, layer);
  for (const rect of rects) {
    if (px >= rect.x && px < rect.x + rect.w && py >= rect.y && py < rect.y + rect.h) {
      return rect;
    }
  }
  return null;
}

const SYMMETRIC_PAIR: Record<BodyPartId, BodyPartId> = {
  head: 'head',
  body: 'body',
  rightArm: 'leftArm',
  leftArm: 'rightArm',
  rightLeg: 'leftLeg',
  leftLeg: 'rightLeg',
};

const MIRROR_FACE_MAP: Record<FaceId, FaceId> = {
  front: 'front',
  back: 'back',
  top: 'top',
  bottom: 'bottom',
  left: 'right',
  right: 'left',
};

/**
 * Computes mirrored pixel coordinates following Minecraft's exact character UV symmetry.
 * - Horizontal symmetry mirrors left<->right across the character's midline (swapping leftArm<->rightArm,
 *   leftLeg<->rightLeg, and swapping left<->right faces).
 * - Vertical symmetry mirrors top<->bottom within the same UV face.
 */
export function getMirroredPixels(
  px: number,
  py: number,
  model: SkinModelType,
  format: SkinFormat,
  layer: LayerId,
  horizontal: boolean,
  vertical: boolean,
): Array<{ x: number; y: number }> {
  const results: Array<{ x: number; y: number }> = [{ x: px, y: py }];
  const rect = findUVRectAt(px, py, model, format, layer);

  if (!rect) {
    const height = format === '64x32' ? 32 : 64;
    if (horizontal) results.push({ x: 63 - px, y: py });
    if (vertical) results.push({ x: px, y: height - 1 - py });
    if (horizontal && vertical) results.push({ x: 63 - px, y: height - 1 - py });
    return dedupePoints(results);
  }

  const localX = px - rect.x;
  const localY = py - rect.y;

  const mirrorHPoint = (x: number, y: number, r: UVRect): { x: number; y: number } | null => {
    const lx = x - r.x;
    const ly = y - r.y;
    const targetPart = SYMMETRIC_PAIR[r.part];
    const targetFace = MIRROR_FACE_MAP[r.face];
    const targetRect = getPartFaceRect(targetPart, r.layer, targetFace, model, format);
    if (!targetRect) {
      // Legacy 64x32 has no leftArm/leftLeg UV islands — mirror in-place on self only for head/body.
      if (r.part === 'head' || r.part === 'body') {
        return { x: r.x + (r.w - 1 - lx), y };
      }
      return null;
    }
    // Mirror horizontally inside the target face
    return {
      x: targetRect.x + (targetRect.w - 1 - lx),
      y: targetRect.y + ly,
    };
  };

  if (horizontal) {
    const h = mirrorHPoint(px, py, rect);
    if (h) results.push(h);
  }

  if (vertical) {
    const v = { x: px, y: rect.y + (rect.h - 1 - localY) };
    results.push(v);
    if (horizontal) {
      const targetPart = SYMMETRIC_PAIR[rect.part];
      const targetFace = MIRROR_FACE_MAP[rect.face];
      const targetRect = getPartFaceRect(targetPart, rect.layer, targetFace, model, format);
      if (targetRect) {
        results.push({
          x: targetRect.x + (targetRect.w - 1 - localX),
          y: targetRect.y + (targetRect.h - 1 - localY),
        });
      }
    }
  }

  return dedupePoints(results);
}

function dedupePoints(pts: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  const seen = new Set<string>();
  const out: Array<{ x: number; y: number }> = [];
  for (const p of pts) {
    const key = `${p.x},${p.y}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

/**
 * Returns whether a face's vertical (V) texture coordinate is inverted relative to Three.js
 * BoxGeometry's default vertex order. In official Minecraft Java Edition (ModelPart.Cube /
 * ModelBox quadList[3]), the bottom (-Y) face maps texture top (srcY) to the back (-Z) edge
 * and texture bottom (srcY + d) to the front (+Z) edge, matching top (+Y) in world XZ.
 */
export function isFaceVFlipped(face: FaceId): boolean {
  return face === 'bottom';
}

/**
 * Normalized [uNorm, vNorm] corner assignments for the 4 vertices of each Three.js BoxGeometry
 * face ([0: top-left, 1: top-right, 2: bottom-left, 3: bottom-right] in BoxGeometry's native
 * face order: [+X (left), -X (right), +Y (top), -Y (bottom), +Z (front), -Z (back)]).
 * Here uNorm=0 -> u0 (srcX), uNorm=1 -> u1 (srcX+w), vNorm=1 -> v1 (srcY, image top),
 * vNorm=0 -> v0 (srcY+h, image bottom) when flipY=true.
 */
export type FaceUvCornerTuple = [
  [0 | 1, 0 | 1],
  [0 | 1, 0 | 1],
  [0 | 1, 0 | 1],
  [0 | 1, 0 | 1],
];

const DEFAULT_FACE_UV_CORNERS: FaceUvCornerTuple = [
  [0, 1],
  [1, 1],
  [0, 0],
  [1, 0],
];

// Bottom (-Y) vertices in Three.js BoxGeometry:
//   v0 = (-hx, -hy, +hz) -> RIGHT, FRONT -> (u0, v0) = (srcX,   srcY+d)
//   v1 = (+hx, -hy, +hz) -> LEFT,  FRONT -> (u1, v0) = (srcX+w, srcY+d)
//   v2 = (-hx, -hy, -hz) -> RIGHT, BACK  -> (u0, v1) = (srcX,   srcY)
//   v3 = (+hx, -hy, -hz) -> LEFT,  BACK  -> (u1, v1) = (srcX+w, srcY)
const BOTTOM_FACE_UV_CORNERS: FaceUvCornerTuple = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
];

export function getBoxFaceUvCorners(face: FaceId): FaceUvCornerTuple {
  return isFaceVFlipped(face) ? BOTTOM_FACE_UV_CORNERS : DEFAULT_FACE_UV_CORNERS;
}

/**
 * Generates normalized Three.js BoxGeometry UV bounds [u0, v0, u1, v1] for a given Minecraft
 * body part face (pair with `getBoxFaceUvCorners(face)` when assigning to BoxGeometry vertices).
 * Note: Three.js BoxGeometry face order is [+X (left), -X (right), +Y (top), -Y (bottom), +Z (front), -Z (back)].
 */
export function getThreeFaceUVCoords(
  part: BodyPartId,
  layer: LayerId,
  model: SkinModelType,
  format: SkinFormat,
  insetPx = 0.04,
): Record<FaceId, [number, number, number, number]> {
  const texW = 64;
  const texH = format === '64x32' ? 32 : 64;
  const fallback: [number, number, number, number] = [0, 0, 0, 0];

  const resolveFace = (face: FaceId): [number, number, number, number] => {
    const r = getPartFaceRect(part, layer, face, model, format);
    if (!r) return fallback;
    const inset = Math.max(0, Math.min(0.25, insetPx));
    const u0 = (r.x + inset) / texW;
    const u1 = (r.x + r.w - inset) / texW;
    const v1 = 1 - (r.y + inset) / texH;
    const v0 = 1 - (r.y + r.h - inset) / texH;
    return [u0, v0, u1, v1];
  };

  return {
    left: resolveFace('left'),
    right: resolveFace('right'),
    top: resolveFace('top'),
    bottom: resolveFace('bottom'),
    front: resolveFace('front'),
    back: resolveFace('back'),
  };
}
