import type { BodyPartId, FaceId, LayerId, SkinFormat, SkinModelType } from '../types/skin';
import { getLinePixels } from './PaintingEngine';
import { getBoxFaceBasis, type Vec3Tuple } from './brushCursor';
import { getPartFaceRect } from './SkinUV';

export const PX_WORLD_UNIT = 1 / 16;

/** Maximum distance (in Minecraft px units) from the shared 90° edge to bridge a corner wrap. */
export const MAX_EDGE_BRIDGE_PX = 5.0;

/** Maximum total 3D surface chord distance (in Minecraft px units) allowed to bridge an adjacent edge. */
export const MAX_EDGE_CHORD_PX = 7.5;

export interface FaceClipRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Stroke3DSample {
  /** Integer skin texture coordinate (0..63, 0..63 or 0..31) */
  x: number;
  y: number;
  part: BodyPartId;
  layer: LayerId;
  face: FaceId;
  /** Integer local pixel inside the face slot [0..slotW-1, 0..slotH-1] */
  localX: number;
  localY: number;
  slotW: number;
  slotH: number;
  /** Exact raycast hit position in mesh-local box coordinates (centered at 0,0,0) */
  localPoint: Vec3Tuple;
  /** Box dimensions of the intersected mesh in world units (includes outer layer inflation) */
  boxDims: Vec3Tuple;
  /** Exact raycast hit position in world space */
  worldPoint: Vec3Tuple;
  /** Camera-facing world-space normal of the hit face */
  worldNormal: Vec3Tuple;
  /** Actual local geometric face normal on the cuboid (signed toward camera) */
  localNormal: Vec3Tuple;
}

export interface Stroke3DSegment {
  part: BodyPartId;
  layer: LayerId;
  face: FaceId;
  faceRect: FaceClipRect;
  pixels: Array<{ x: number; y: number }>;
}

export type Stroke3DReason =
  | 'start'
  | 'same-face'
  | 'adjacent-edge'
  | 'different-layer'
  | 'different-part'
  | 'opposite-face'
  | 'distance-jump'
  | 'invalid-rect'
  | 'invalid-coords';

export interface Stroke3DResult {
  continued: boolean;
  reason: Stroke3DReason;
  segments: Stroke3DSegment[];
  /** Flattened unique ordered pixel list across all segments (convenience for callers/tests) */
  pixels: Array<{ x: number; y: number }>;
}

function dot3(a: Vec3Tuple, b: Vec3Tuple): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function dist3(a: Vec3Tuple, b: Vec3Tuple): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function isFiniteVec3(v: Vec3Tuple): boolean {
  return Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getDominantAxis(n: Vec3Tuple): { axis: 0 | 1 | 2; sign: 1 | -1 } {
  const ax = Math.abs(n[0]);
  const ay = Math.abs(n[1]);
  const az = Math.abs(n[2]);
  if (ax >= ay && ax >= az) return { axis: 0, sign: n[0] >= 0 ? 1 : -1 };
  if (ay >= az) return { axis: 1, sign: n[1] >= 0 ? 1 : -1 };
  return { axis: 2, sign: n[2] >= 0 ? 1 : -1 };
}

/**
 * Projects a mesh-local point lying on (or on the boundary of) a cuboid face into
 * exact integer local face pixel coordinates [0..slotW-1, 0..slotH-1], matching
 * Three.js BoxGeometry UV orientation and Minecraft's V-flipped bottom face.
 */
export function projectLocalPointToFacePixel(
  face: FaceId,
  localPoint: Vec3Tuple,
  boxDims: Vec3Tuple,
  slotW: number,
  slotH: number,
): { localX: number; localY: number } {
  const basis = getBoxFaceBasis(boxDims[0], boxDims[1], boxDims[2], face);
  const uNorm = clamp(dot3(localPoint, basis.uAxis) / basis.faceWidth + 0.5, 0, 0.999999);
  const vRaw = dot3(localPoint, basis.vAxis) / basis.faceHeight + 0.5;
  const vNorm = clamp(basis.flipV ? 1 - vRaw : vRaw, 0, 0.999999);
  return {
    localX: clamp(Math.floor(uNorm * slotW), 0, slotW - 1),
    localY: clamp(Math.floor((1 - vNorm) * slotH), 0, slotH - 1),
  };
}

function mapFaceLocalLine(
  faceRect: FaceClipRect,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Array<{ x: number; y: number }> {
  const clamped0X = clamp(Math.round(x0), 0, faceRect.w - 1);
  const clamped0Y = clamp(Math.round(y0), 0, faceRect.h - 1);
  const clamped1X = clamp(Math.round(x1), 0, faceRect.w - 1);
  const clamped1Y = clamp(Math.round(y1), 0, faceRect.h - 1);
  const localPts = getLinePixels(clamped0X, clamped0Y, clamped1X, clamped1Y);
  return localPts.map((p) => ({
    x: faceRect.x + clamp(p.x, 0, faceRect.w - 1),
    y: faceRect.y + clamp(p.y, 0, faceRect.h - 1),
  }));
}

function flattenSegments(segments: Stroke3DSegment[]): Array<{ x: number; y: number }> {
  const seen = new Set<string>();
  const out: Array<{ x: number; y: number }> = [];
  for (const seg of segments) {
    for (const p of seg.pixels) {
      const k = `${p.x},${p.y}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push(p);
      }
    }
  }
  return out;
}

/**
 * Checks whether two faces on the same cuboid share a 90-degree edge and computes
 * the exact shared-edge crossing point `E` in mesh-local coordinates.
 */
function findSharedEdgePoint(
  prev: Stroke3DSample,
  curr: Stroke3DSample,
): { edgePoint: Vec3Tuple; distPrevPx: number; distCurrPx: number; chordPx: number } | null {
  const prevBasis = getBoxFaceBasis(prev.boxDims[0], prev.boxDims[1], prev.boxDims[2], prev.face);
  const currBasis = getBoxFaceBasis(curr.boxDims[0], curr.boxDims[1], curr.boxDims[2], curr.face);

  const normalDot = dot3(prevBasis.normal, currBasis.normal);
  // Orthogonal faces share an edge (dot == 0). Same or opposite faces (|dot| == 1) do not.
  if (Math.abs(normalDot) > 0.25) return null;

  const a = getDominantAxis(prevBasis.normal);
  const b = getDominantAxis(currBasis.normal);
  if (a.axis === b.axis) return null;

  const tAxis = (3 - a.axis - b.axis) as 0 | 1 | 2;
  const half: Vec3Tuple = [
    curr.boxDims[0] / 2,
    curr.boxDims[1] / 2,
    curr.boxDims[2] / 2,
  ];

  // Distance along the perpendicular axis from each sample to the shared edge line
  const edgeBVal = b.sign * half[b.axis];
  const edgeAVal = a.sign * half[a.axis];
  const dPrevToEdge = Math.abs(edgeBVal - prev.localPoint[b.axis]);
  const dCurrToEdge = Math.abs(edgeAVal - curr.localPoint[a.axis]);

  const totalDist = dPrevToEdge + dCurrToEdge;
  const frac = totalDist > 1e-6 ? dPrevToEdge / totalDist : 0.5;
  const tVal = clamp(
    prev.localPoint[tAxis] + (curr.localPoint[tAxis] - prev.localPoint[tAxis]) * frac,
    -half[tAxis],
    half[tAxis],
  );

  const edgePoint: Vec3Tuple = [0, 0, 0];
  edgePoint[a.axis] = edgeAVal;
  edgePoint[b.axis] = edgeBVal;
  edgePoint[tAxis] = tVal;

  const distPrev = dist3(prev.localPoint, edgePoint);
  const distCurr = dist3(curr.localPoint, edgePoint);
  const chord = dist3(prev.worldPoint, curr.worldPoint);

  return {
    edgePoint,
    distPrevPx: distPrev / PX_WORLD_UNIT,
    distCurrPx: distCurr / PX_WORLD_UNIT,
    chordPx: chord / PX_WORLD_UNIT,
  };
}

/**
 * Pure, surface-aware 3D stroke interpolator for Minecraft character skins.
 *
 * Guarantees:
 * - Never interpolates blindly in 64x64 texture atlas space across unrelated UV islands.
 * - Never connects separate body parts or different layers.
 * - Produces smooth, gap-free strokes on fast drags across a single face.
 * - Bridges valid 90° adjacent face crossings by splitting at the exact 3D shared edge
 *   and interpolating strictly inside each face's own UV rectangle (including V-flipped bottom faces).
 * - Immediately breaks the stroke on opposite-face jumps, distant corner teleports, or missing prev samples.
 */
export function interpolate3DStroke(
  prev: Stroke3DSample | null,
  curr: Stroke3DSample,
  model: SkinModelType,
  format: SkinFormat,
): Stroke3DResult {
  const currRect = getPartFaceRect(curr.part, curr.layer, curr.face, model, format);
  if (!currRect || !isFiniteVec3(curr.localPoint) || !isFiniteVec3(curr.worldPoint)) {
    return {
      continued: false,
      reason: !currRect ? 'invalid-rect' : 'invalid-coords',
      segments: [],
      pixels: [],
    };
  }

  const singleCurr: Stroke3DSegment = {
    part: curr.part,
    layer: curr.layer,
    face: curr.face,
    faceRect: { x: currRect.x, y: currRect.y, w: currRect.w, h: currRect.h },
    pixels: [{ x: curr.x, y: curr.y }],
  };

  if (!prev) {
    return {
      continued: false,
      reason: 'start',
      segments: [singleCurr],
      pixels: singleCurr.pixels,
    };
  }

  if (!isFiniteVec3(prev.localPoint) || !isFiniteVec3(prev.worldPoint)) {
    return {
      continued: false,
      reason: 'invalid-coords',
      segments: [singleCurr],
      pixels: singleCurr.pixels,
    };
  }

  // Never connect different layers (Inner <-> Outer)
  if (prev.layer !== curr.layer) {
    return {
      continued: false,
      reason: 'different-layer',
      segments: [singleCurr],
      pixels: singleCurr.pixels,
    };
  }

  // Never connect separate body parts (Head <-> Body <-> Arms <-> Legs)
  if (prev.part !== curr.part) {
    return {
      continued: false,
      reason: 'different-part',
      segments: [singleCurr],
      pixels: singleCurr.pixels,
    };
  }

  // Case A: Same face on the same part and layer -> continuous local-face Bresenham
  if (prev.face === curr.face) {
    // Guard against hitting the inside backface then the outside frontface of the same DoubleSide quad
    const normalDot = dot3(prev.worldNormal, curr.worldNormal);
    if (normalDot < 0.9) {
      return {
        continued: false,
        reason: 'opposite-face',
        segments: [singleCurr],
        pixels: singleCurr.pixels,
      };
    }

    const faceRect: FaceClipRect = { x: currRect.x, y: currRect.y, w: currRect.w, h: currRect.h };
    const pts = mapFaceLocalLine(faceRect, prev.localX, prev.localY, curr.localX, curr.localY);
    const seg: Stroke3DSegment = {
      part: curr.part,
      layer: curr.layer,
      face: curr.face,
      faceRect,
      pixels: pts,
    };
    return {
      continued: true,
      reason: 'same-face',
      segments: [seg],
      pixels: pts,
    };
  }

  // Case B: Different face on the same part and layer -> only bridge orthogonal 90° shared edges
  const prevRect = getPartFaceRect(prev.part, prev.layer, prev.face, model, format);
  if (!prevRect) {
    return {
      continued: false,
      reason: 'invalid-rect',
      segments: [singleCurr],
      pixels: singleCurr.pixels,
    };
  }

  const edge = findSharedEdgePoint(prev, curr);
  if (!edge) {
    // Opposite faces (e.g., front <-> back, top <-> bottom, left <-> right) never connect
    return {
      continued: false,
      reason: 'opposite-face',
      segments: [singleCurr],
      pixels: singleCurr.pixels,
    };
  }

  const prevOutward = getBoxFaceBasis(prev.boxDims[0], prev.boxDims[1], prev.boxDims[2], prev.face).normal;
  const currOutward = getBoxFaceBasis(curr.boxDims[0], curr.boxDims[1], curr.boxDims[2], curr.face).normal;
  if (dot3(prev.localNormal, prevOutward) < 0.5 || dot3(curr.localNormal, currOutward) < 0.5) {
    return {
      continued: false,
      reason: 'opposite-face',
      segments: [singleCurr],
      pixels: singleCurr.pixels,
    };
  }

  if (
    edge.distPrevPx > MAX_EDGE_BRIDGE_PX ||
    edge.distCurrPx > MAX_EDGE_BRIDGE_PX ||
    edge.chordPx > MAX_EDGE_CHORD_PX
  ) {
    // Cursor leaped across the body rather than smoothly crossing the shared 90° edge
    return {
      continued: false,
      reason: 'distance-jump',
      segments: [singleCurr],
      pixels: singleCurr.pixels,
    };
  }

  const prevFaceRect: FaceClipRect = { x: prevRect.x, y: prevRect.y, w: prevRect.w, h: prevRect.h };
  const currFaceRect: FaceClipRect = { x: currRect.x, y: currRect.y, w: currRect.w, h: currRect.h };

  const exitLocal = projectLocalPointToFacePixel(
    prev.face,
    edge.edgePoint,
    prev.boxDims,
    prev.slotW,
    prev.slotH,
  );
  const entryLocal = projectLocalPointToFacePixel(
    curr.face,
    edge.edgePoint,
    curr.boxDims,
    curr.slotW,
    curr.slotH,
  );

  const prevPts = mapFaceLocalLine(
    prevFaceRect,
    prev.localX,
    prev.localY,
    exitLocal.localX,
    exitLocal.localY,
  );
  const currPts = mapFaceLocalLine(
    currFaceRect,
    entryLocal.localX,
    entryLocal.localY,
    curr.localX,
    curr.localY,
  );

  const segments: Stroke3DSegment[] = [
    {
      part: prev.part,
      layer: prev.layer,
      face: prev.face,
      faceRect: prevFaceRect,
      pixels: prevPts,
    },
    {
      part: curr.part,
      layer: curr.layer,
      face: curr.face,
      faceRect: currFaceRect,
      pixels: currPts,
    },
  ];

  return {
    continued: true,
    reason: 'adjacent-edge',
    segments,
    pixels: flattenSegments(segments),
  };
}
