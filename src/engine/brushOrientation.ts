import type {
  BrushOrientationMode,
  CloneOrientationMode,
  FaceId,
  ToolId,
  ToolSettings,
} from '../types/skin';

export interface ResolvedOrientation {
  mode: BrushOrientationMode;
  angleDeg: number;
  flipH: boolean;
  flipV: boolean;
}

/**
 * Intrinsic UV orientation angle (degrees) for each Minecraft face so `followSurface`
 * keeps brush orientation consistent with the UV face's vertical/horizontal axis
 * regardless of the 3D camera angle.
 */
const SURFACE_FACE_ANGLE_DEG: Record<FaceId, number> = {
  front: 0,
  back: 0,
  right: 0,
  left: 0,
  top: 0,
  bottom: 180, // Minecraft bottom face UV has V flipped vertically relative to front
};

export function normalizeAngleDeg(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

export function getEffectiveOrientationMode(
  tool: ToolId,
  settings: Pick<ToolSettings, 'brushOrientation' | 'orientationOverrides'>,
): BrushOrientationMode {
  return settings.orientationOverrides[tool] ?? settings.brushOrientation;
}

/**
 * Resolves the brush's active orientation transform strictly in texture/UV space
 * (completely independent of the 3D camera view matrix so orbiting never rotates the brush).
 */
export function resolveBrushOrientation(
  tool: ToolId,
  settings: Pick<ToolSettings, 'brushOrientation' | 'orientationOverrides' | 'brushRotation'>,
  context?: {
    strokeDx?: number;
    strokeDy?: number;
    face?: FaceId;
  },
): ResolvedOrientation {
  const mode = getEffectiveOrientationMode(tool, settings);
  const dx = context?.strokeDx ?? 0;
  const dy = context?.strokeDy ?? 0;

  switch (mode) {
    case 'fixed':
      return { mode, angleDeg: 0, flipH: false, flipV: false };
    case 'horizontal':
      return { mode, angleDeg: 0, flipH: false, flipV: false };
    case 'vertical':
      return { mode, angleDeg: 90, flipH: false, flipV: false };
    case 'followStroke': {
      if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
        return { mode, angleDeg: 0, flipH: false, flipV: false };
      }
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      return { mode, angleDeg: normalizeAngleDeg(angle), flipH: false, flipV: false };
    }
    case 'followSurface': {
      const faceAngle = context?.face ? SURFACE_FACE_ANGLE_DEG[context.face] : 0;
      return { mode, angleDeg: faceAngle, flipH: false, flipV: false };
    }
    case 'manual':
      return {
        mode,
        angleDeg: normalizeAngleDeg(settings.brushRotation),
        flipH: false,
        flipV: false,
      };
  }
}

/**
 * Resolves the Clone Brush's pixel offset mapping from destination local offset `(ox, oy)`
 * back into source local offset `(sox, soy)`, keeping orientation locked to UV face space.
 */
export function resolveCloneTransform(
  cloneMode: CloneOrientationMode,
  manualRotation: 0 | 90 | 180 | 270,
  srcFace?: FaceId,
  dstFace?: FaceId,
  globalOrientation?: ResolvedOrientation,
): { angleDeg: 0 | 90 | 180 | 270; flipH: boolean; flipV: boolean } {
  switch (cloneMode) {
    case 'fixed': {
      if (globalOrientation && globalOrientation.mode !== 'fixed') {
        const snapped = (Math.round(globalOrientation.angleDeg / 90) * 90) % 360;
        const angleDeg = (snapped === 90 || snapped === 180 || snapped === 270 ? snapped : 0) as
          | 0
          | 90
          | 180
          | 270;
        return { angleDeg, flipH: globalOrientation.flipH, flipV: globalOrientation.flipV };
      }
      return { angleDeg: 0, flipH: false, flipV: false };
    }
    case 'rotate90':
      return { angleDeg: 90, flipH: false, flipV: false };
    case 'rotate180':
      return { angleDeg: 180, flipH: false, flipV: false };
    case 'rotate270':
      return { angleDeg: 270, flipH: false, flipV: false };
    case 'flipH':
      return { angleDeg: 0, flipH: true, flipV: false };
    case 'flipV':
      return { angleDeg: 0, flipH: false, flipV: true };
    case 'manual':
      return { angleDeg: manualRotation, flipH: false, flipV: false };
    case 'followSurface': {
      if (!srcFace || !dstFace || srcFace === dstFace) {
        return { angleDeg: 0, flipH: false, flipV: false };
      }
      // Adapt V-flipped bottom faces relative to vertical upright faces
      const srcFlipV = srcFace === 'bottom';
      const dstFlipV = dstFace === 'bottom';
      if (srcFlipV !== dstFlipV) {
        return { angleDeg: 180, flipH: false, flipV: false };
      }
      const srcAng = SURFACE_FACE_ANGLE_DEG[srcFace];
      const dstAng = SURFACE_FACE_ANGLE_DEG[dstFace];
      const delta = ((dstAng - srcAng + 360) % 360);
      const snapped = (Math.round(delta / 90) * 90) % 360;
      const angleDeg = (snapped === 90 || snapped === 180 || snapped === 270 ? snapped : 0) as
        | 0
        | 90
        | 180
        | 270;
      return { angleDeg, flipH: false, flipV: false };
    }
  }
}

/**
 * Maps a destination local offset `(dx, dy)` into source sampling offset `(sx, sy)`
 * using inverse rotation & mirror flags for crisp pixel-exact nearest-neighbor cloning.
 */
export function mapCloneOffset(
  dx: number,
  dy: number,
  angleDeg: 0 | 90 | 180 | 270,
  flipH: boolean,
  flipV: boolean,
): { sx: number; sy: number } {
  let sx = dx;
  let sy = dy;

  // Apply inverse rotation in screen/UV space (y-down):
  // Forward +90° CW: (x, y) -> (-y, x), so inverse is (y, -x)
  switch (angleDeg) {
    case 90: {
      const nx = sy;
      const ny = -sx;
      sx = nx;
      sy = ny;
      break;
    }
    case 180:
      sx = -sx;
      sy = -sy;
      break;
    case 270: {
      const nx = -sy;
      const ny = sx;
      sx = nx;
      sy = ny;
      break;
    }
    case 0:
    default:
      break;
  }

  if (flipH) sx = -sx;
  if (flipV) sy = -sy;

  return { sx: Math.round(sx), sy: Math.round(sy) };
}

/**
 * Rotates a continuous 2D point `(dx, dy)` inversely by `angleDeg` (for texture/dither pattern lookup).
 */
export function inverseRotatePoint(
  dx: number,
  dy: number,
  angleDeg: number,
): { rx: number; ry: number } {
  const rad = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    rx: dx * cos - dy * sin,
    ry: dx * sin + dy * cos,
  };
}
