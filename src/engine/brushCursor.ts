import type { FaceId } from '../types/skin';
import { expandBrushFootprint } from './PaintingEngine';
import { isFaceVFlipped } from './SkinUV';

export type Vec3Tuple = [number, number, number];

export interface FaceBasis {
  normal: Vec3Tuple;
  uAxis: Vec3Tuple;
  vAxis: Vec3Tuple;
  /** Center offset from box center along face normal (half-dimension along normal) */
  depthHalf: number;
  /** Full local width of the box face along uAxis */
  faceWidth: number;
  /** Full local height of the box face along vAxis */
  faceHeight: number;
  /** True when texture Y runs along +vAxis instead of -vAxis (matches Minecraft bottom face UV) */
  flipV?: boolean;
}

export interface BrushFaceOverlayRect {
  /** Local center position on the box face surface (including normalOffset) */
  center: Vec3Tuple;
  /** Exact right-handed orthonormal basis axes */
  uAxis: Vec3Tuple;
  vAxis: Vec3Tuple;
  normal: Vec3Tuple;
  /** Full width of the highlight in local units */
  width: number;
  /** Full height of the highlight in local units */
  height: number;
  /** Number of covered texture pixels horizontally and vertically */
  cols: number;
  rows: number;
  /** Clamped texel bounds inside the face [minLx..maxLx] x [minLy..maxLy] */
  minLx: number;
  maxLx: number;
  minLy: number;
  maxLy: number;
}

/**
 * Returns the exact right-handed surface frame (uAxis x vAxis = normal) matching
 * Three.js BoxGeometry vertex & UV ordering for every Minecraft body part face.
 * - +uAxis runs left-to-right across the face texture (increasing localX).
 * - +vAxis runs bottom-to-top across the face texture (decreasing localY).
 */
export function getBoxFaceBasis(
  boxW: number,
  boxH: number,
  boxD: number,
  face: FaceId,
): FaceBasis {
  const hx = boxW / 2;
  const hy = boxH / 2;
  const hz = boxD / 2;

  switch (face) {
    case 'left': // +X
      return {
        normal: [1, 0, 0],
        uAxis: [0, 0, -1],
        vAxis: [0, 1, 0],
        depthHalf: hx,
        faceWidth: boxD,
        faceHeight: boxH,
      };
    case 'right': // -X
      return {
        normal: [-1, 0, 0],
        uAxis: [0, 0, 1],
        vAxis: [0, 1, 0],
        depthHalf: hx,
        faceWidth: boxD,
        faceHeight: boxH,
      };
    case 'top': // +Y
      return {
        normal: [0, 1, 0],
        uAxis: [1, 0, 0],
        vAxis: [0, 0, -1],
        depthHalf: hy,
        faceWidth: boxW,
        faceHeight: boxD,
      };
    case 'bottom': // -Y (texture top/srcY sits at back -Z, texture bottom/srcY+d sits at front +Z)
      return {
        normal: [0, -1, 0],
        uAxis: [1, 0, 0],
        vAxis: [0, 0, 1],
        depthHalf: hy,
        faceWidth: boxW,
        faceHeight: boxD,
        flipV: isFaceVFlipped('bottom'),
      };
    case 'front': // +Z
      return {
        normal: [0, 0, 1],
        uAxis: [1, 0, 0],
        vAxis: [0, 1, 0],
        depthHalf: hz,
        faceWidth: boxW,
        faceHeight: boxH,
      };
    case 'back': // -Z
      return {
        normal: [0, 0, -1],
        uAxis: [-1, 0, 0],
        vAxis: [0, 1, 0],
        depthHalf: hz,
        faceWidth: boxW,
        faceHeight: boxH,
      };
  }
}

/**
 * Computes a surface-aligned local quad rectangle covering the exact texture pixel(s)
 * stamped by `brushSize` centered on (localX, localY) of a box face, clamped so the
 * preview never overflows past the face edges or intersects neighboring faces.
 */
export function computeBrushFaceOverlay(
  boxW: number,
  boxH: number,
  boxD: number,
  face: FaceId,
  slotW: number,
  slotH: number,
  localX: number,
  localY: number,
  brushSize: number,
  normalOffset = 0.0025,
): BrushFaceOverlayRect {
  const basis = getBoxFaceBasis(boxW, boxH, boxD, face);
  const clampedX = Math.max(0, Math.min(slotW - 1, Math.floor(localX)));
  const clampedY = Math.max(0, Math.min(slotH - 1, Math.floor(localY)));

  const footprint = expandBrushFootprint(clampedX, clampedY, brushSize);
  let minLx = slotW - 1;
  let maxLx = 0;
  let minLy = slotH - 1;
  let maxLy = 0;

  for (const pt of footprint) {
    const px = Math.max(0, Math.min(slotW - 1, pt.x));
    const py = Math.max(0, Math.min(slotH - 1, pt.y));
    if (px < minLx) minLx = px;
    if (px > maxLx) maxLx = px;
    if (py < minLy) minLy = py;
    if (py > maxLy) maxLy = py;
  }

  const cols = maxLx - minLx + 1;
  const rows = maxLy - minLy + 1;

  // Normalized UV center of the covered pixel rectangle (0..1)
  const uCenterNorm = (minLx + maxLx + 1) / (2 * slotW);
  const vCenterNorm = 1 - (minLy + maxLy + 1) / (2 * slotH);

  // Offset from face center along uAxis and vAxis
  const uOffset = (uCenterNorm - 0.5) * basis.faceWidth;
  const vOffset = (basis.flipV ? -(vCenterNorm - 0.5) : vCenterNorm - 0.5) * basis.faceHeight;
  const nOffset = basis.depthHalf + normalOffset;

  const center: Vec3Tuple = [
    basis.normal[0] * nOffset + basis.uAxis[0] * uOffset + basis.vAxis[0] * vOffset,
    basis.normal[1] * nOffset + basis.uAxis[1] * uOffset + basis.vAxis[1] * vOffset,
    basis.normal[2] * nOffset + basis.uAxis[2] * uOffset + basis.vAxis[2] * vOffset,
  ];

  const width = (cols / slotW) * basis.faceWidth;
  const height = (rows / slotH) * basis.faceHeight;

  return {
    center,
    uAxis: basis.uAxis,
    vAxis: basis.vAxis,
    normal: basis.normal,
    width,
    height,
    cols,
    rows,
    minLx,
    maxLx,
    minLy,
    maxLy,
  };
}
