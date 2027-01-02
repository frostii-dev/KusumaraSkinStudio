import type { AnimationMode, FaceId } from '../types/skin';
import { getPosePreset, type Vec3 } from './poses';
import { sampleAnimationRig } from './animations';

export const CAPE_WIDTH_PX = 10;
export const CAPE_HEIGHT_PX = 16;
export const CAPE_DEPTH_PX = 1;
export const CAPE_TEX_WIDTH = 64;
export const CAPE_TEX_HEIGHT = 32;

export interface CapeUvRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Official Minecraft Java Edition 64x32 cape UV layout.
 * Note: Player faces +Z, so looking at the character from behind (-Z):
 * - `back` (-Z box face) displays the main outer emblem (1, 1, 10, 16)
 * - `front` (+Z box face) faces the torso back (12, 1, 10, 16)
 * - `left` (+X box face, left from rear view) maps (0, 1, 1, 16)
 * - `right` (-X box face, right from rear view) maps (11, 1, 1, 16)
 * - `top` (+Y box face) maps (1, 0, 10, 1)
 * - `bottom` (-Y box face) maps (11, 0, 10, 1)
 */
export const CAPE_UV_RECTS: Record<FaceId, CapeUvRect> = {
  back: { x: 1, y: 1, w: 10, h: 16 },
  front: { x: 12, y: 1, w: 10, h: 16 },
  left: { x: 0, y: 1, w: 1, h: 16 },
  right: { x: 11, y: 1, w: 1, h: 16 },
  top: { x: 1, y: 0, w: 10, h: 1 },
  bottom: { x: 11, y: 0, w: 10, h: 1 },
};

export type CapeUvCornerTuple = [
  [0 | 1, 0 | 1],
  [0 | 1, 0 | 1],
  [0 | 1, 0 | 1],
  [0 | 1, 0 | 1],
];

const DEFAULT_CORNERS: CapeUvCornerTuple = [
  [0, 1],
  [1, 1],
  [0, 0],
  [1, 0],
];

// Align top (+Y) and bottom (-Y) horizontal U axes so x=1..11 matches the outer (-Z) artwork left-to-right
const TOP_EDGE_CORNERS: CapeUvCornerTuple = [
  [1, 1],
  [0, 1],
  [1, 0],
  [0, 0],
];

const BOTTOM_EDGE_CORNERS: CapeUvCornerTuple = [
  [1, 0],
  [0, 0],
  [1, 1],
  [0, 1],
];

export function getCapeBoxFaceUvCorners(face: FaceId): CapeUvCornerTuple {
  if (face === 'top') return TOP_EDGE_CORNERS;
  if (face === 'bottom') return BOTTOM_EDGE_CORNERS;
  return DEFAULT_CORNERS;
}

/**
 * Generates normalized Three.js BoxGeometry UV bounds [u0, v0, u1, v1] for all 6 faces
 * of a standard 10x16x1 Minecraft cape with inset gutter tolerance against texture bleeding.
 */
export function getCapeThreeFaceUVCoords(
  insetPx = 0.03,
): Record<FaceId, [number, number, number, number]> {
  const inset = Math.max(0, Math.min(0.25, insetPx));
  const resolveFace = (face: FaceId): [number, number, number, number] => {
    const r = CAPE_UV_RECTS[face];
    const u0 = (r.x + inset) / CAPE_TEX_WIDTH;
    const u1 = (r.x + r.w - inset) / CAPE_TEX_WIDTH;
    const v1 = 1 - (r.y + inset) / CAPE_TEX_HEIGHT;
    const v0 = 1 - (r.y + r.h - inset) / CAPE_TEX_HEIGHT;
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

/**
 * Computes cape pivot Z offset inside `upperBodyGroup` (in Minecraft pixel units, negative Z = behind torso)
 * so the cape clears both the base torso (`z = -2px`) and active/inflated outer jacket without Z-fighting.
 */
export function computeCapePivotZPx(
  showOuterLayer: boolean,
  outerInflation: number,
  bodyOuterInflatePx = 0.28,
): number {
  const baseTorsoBackPx = 2.0;
  const jacketExtraPx = showOuterLayer
    ? bodyOuterInflatePx + Math.max(0, outerInflation) * 0.5
    : 0;
  const clearancePx = 0.22;
  return -(baseTorsoBackPx + jacketExtraPx + clearancePx);
}

export interface CapeTransformSample {
  /** Rotation around local X axis in degrees (+deg swings cape backward toward -Z away from torso/legs). */
  pitchDeg: number;
  /** Subtle lateral flutter around local Z axis in degrees. */
  rollDeg: number;
  /** Subtle yaw twist around local Y axis in degrees. */
  yawDeg: number;
}

/**
 * Computes the minimum backward cape pitch (in degrees >= 0) needed so the cape stays
 * outside the back torso and any backward-swinging legs/poses without clipping.
 */
export function computeCapeClearancePitchDeg(
  upperBodyRxDeg: number,
  rightLegRxDeg: number,
  leftLegRxDeg: number,
  showOuterLayer: boolean,
): number {
  const baseHover = showOuterLayer ? 7.5 : 6.0;
  // Positive leg rx swings legs backward (-Z); ensure cape clears furthest backward leg
  const maxBackwardLeg = Math.max(0, rightLegRxDeg, leftLegRxDeg);
  // If torso pitches backward (+rx) or forward (-rx), compensate partially so cape hangs naturally behind hips
  const torsoComp = upperBodyRxDeg > 0 ? upperBodyRxDeg * 0.2 : Math.abs(upperBodyRxDeg) * 0.35;
  return Math.max(baseHover, baseHover + maxBackwardLeg * 0.78 + torsoComp);
}

/**
 * Evaluates cape pitch/roll/yaw for static poses and animations without ever altering character root Y.
 */
export function sampleCapeKinematics(params: {
  poseId: string;
  animationMode: AnimationMode;
  timeSec: number;
  capeAnimated: boolean;
  showOuterLayer: boolean;
}): CapeTransformSample {
  const { poseId, animationMode, timeSec, capeAnimated, showOuterLayer } = params;

  let upperBodyRx = 0;
  let rightLegRx = 0;
  let leftLegRx = 0;
  let forwardMotionPitch = 0;
  let flutterPitch = 0;
  let rollDeg = 0;
  let yawDeg = 0;

  if (animationMode !== 'none') {
    const rig = sampleAnimationRig(animationMode, timeSec);
    if (rig) {
      upperBodyRx = rig.upperBody.rx;
      rightLegRx = rig.rightLeg.rx;
      leftLegRx = rig.leftLeg.rx;
      if (capeAnimated) {
        if (animationMode === 'idle') {
          flutterPitch = Math.sin(timeSec * 2.1) * 2.2 + Math.cos(timeSec * 1.15) * 0.9;
          rollDeg = Math.sin(timeSec * 1.35) * 1.1;
          yawDeg = Math.cos(timeSec * 1.05) * 0.8;
        } else if (animationMode === 'walk') {
          forwardMotionPitch = 14.0;
          flutterPitch = Math.sin(timeSec * 8.4) * 5.2 + Math.cos(timeSec * 4.2) * 1.6;
          rollDeg = Math.sin(timeSec * 4.2) * 1.8;
          yawDeg = Math.cos(timeSec * 4.2) * 2.1;
        } else if (animationMode === 'run') {
          forwardMotionPitch = 30.0;
          flutterPitch = Math.sin(timeSec * 14.0) * 7.5 + Math.cos(timeSec * 7.0) * 2.4;
          rollDeg = Math.sin(timeSec * 7.0) * 2.6;
          yawDeg = Math.cos(timeSec * 7.0) * 3.0;
        }
      } else {
        if (animationMode === 'walk') forwardMotionPitch = 9.0;
        if (animationMode === 'run') forwardMotionPitch = 18.0;
      }
    }
  } else {
    const preset = getPosePreset(poseId as Parameters<typeof getPosePreset>[0]);
    const ub: Vec3 = preset.upperBody;
    const rl: Vec3 = preset.rightLeg;
    const ll: Vec3 = preset.leftLeg;
    upperBodyRx = ub[0];
    rightLegRx = rl[0];
    leftLegRx = ll[0];
    if (capeAnimated) {
      // Gentle resting breeze while preserving static pose alignment
      flutterPitch = Math.sin(timeSec * 1.8) * 1.8;
      rollDeg = Math.sin(timeSec * 1.1) * 0.8;
    }
  }

  const minClearance = computeCapeClearancePitchDeg(
    upperBodyRx,
    rightLegRx,
    leftLegRx,
    showOuterLayer,
  );
  const rawPitch = minClearance + forwardMotionPitch + flutterPitch;
  const pitchDeg = Math.max(minClearance, Math.min(72, rawPitch));

  return {
    pitchDeg,
    rollDeg,
    yawDeg,
  };
}
