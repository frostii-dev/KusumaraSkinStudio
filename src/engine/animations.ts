export type AnimationMode = 'none' | 'idle' | 'walk' | 'run';

export interface RigEulerDeg {
  rx: number;
  ry: number;
  rz: number;
}

export interface AnimationRigSample {
  upperBody: RigEulerDeg;
  head: RigEulerDeg;
  rightArm: RigEulerDeg;
  leftArm: RigEulerDeg;
  rightLeg: RigEulerDeg;
  leftLeg: RigEulerDeg;
  /** Vertical displacement in Minecraft pixel units (1 px = 1/16 block) */
  bodyBobY: number;
}

export interface AnimationPresetMeta {
  id: AnimationMode;
  label: string;
  description: string;
}

export const ANIMATION_PRESETS: ReadonlyArray<AnimationPresetMeta> = [
  {
    id: 'none',
    label: 'Static',
    description: 'Use the selected static pose preset',
  },
  {
    id: 'idle',
    label: 'Idle',
    description: 'Subtle breathing and relaxed arm sway',
  },
  {
    id: 'walk',
    label: 'Walk',
    description: 'Smooth classic Minecraft walk cycle',
  },
  {
    id: 'run',
    label: 'Run',
    description: 'Energetic forward-leaning sprint cycle',
  },
];

export const ANIMATION_SPEEDS: ReadonlyArray<number> = [0.5, 1, 1.5, 2];

/** Default turntable rotation speed in radians per second. */
export const TURNTABLE_RAD_PER_SEC = 0.6;

/**
 * Deterministic rig solver matching Kusumara Skin Studio's character hierarchy:
 * - Order 'YXZ', angles in degrees.
 * - Hanging limbs along -Y: rx < 0 swings forward (+Z), rx > 0 swings backward (-Z).
 * - rightArm / rightLeg at -X: rz < 0 abducts outward.
 * - leftArm / leftLeg at +X: rz > 0 abducts outward.
 * - upperBody waist pivot: rx > 0 leans forward, ry > 0 twists left.
 * - head neck pivot: rx < 0 looks up, rx > 0 looks down, ry > 0 looks left.
 *
 * Returns null for 'none' so the active static pose preset remains untouched.
 */
export function sampleAnimationRig(
  mode: AnimationMode,
  timeSec: number,
): AnimationRigSample | null {
  const t = Number.isFinite(timeSec) ? timeSec : 0;

  if (mode === 'none') {
    return null;
  }

  if (mode === 'idle') {
    const breath = Math.sin(t * 2.1);
    const sway = Math.sin(t * 1.05);
    const armFloat = Math.sin(t * 2.1 + 0.6);

    return {
      upperBody: {
        rx: breath * 0.8,
        ry: sway * 1.4,
        rz: sway * 0.4,
      },
      head: {
        rx: -breath * 1.4,
        ry: Math.sin(t * 0.72) * 5.5,
        rz: sway * 0.9,
      },
      rightArm: {
        rx: armFloat * 2.2,
        ry: 0,
        rz: -4.5 - breath * 1.8,
      },
      leftArm: {
        rx: -armFloat * 2.2,
        ry: 0,
        rz: 4.5 + breath * 1.8,
      },
      rightLeg: { rx: 0, ry: 0, rz: 0 },
      leftLeg: { rx: 0, ry: 0, rz: 0 },
      bodyBobY: 0,
    };
  }

  if (mode === 'walk') {
    // 1 full stride cycle ~ 1.15s at 1x speed
    const phase = t * Math.PI * 2 * 0.88;
    const stride = Math.sin(phase);
    const bob = Math.abs(Math.cos(phase)) * 0.32 - 0.16;

    return {
      upperBody: {
        rx: 2.5,
        ry: stride * 4.5,
        rz: stride * 0.9,
      },
      head: {
        rx: -1.8 + Math.sin(phase * 2) * 1.2,
        ry: -stride * 2.8,
        rz: 0,
      },
      // Opposite arms & legs swing naturally
      rightArm: {
        rx: stride * 34,
        ry: 0,
        rz: -3.5 - Math.max(0, stride) * 1.5,
      },
      leftArm: {
        rx: -stride * 34,
        ry: 0,
        rz: 3.5 + Math.max(0, -stride) * 1.5,
      },
      rightLeg: {
        rx: -stride * 30,
        ry: 0,
        rz: 0,
      },
      leftLeg: {
        rx: stride * 30,
        ry: 0,
        rz: 0,
      },
      bodyBobY: bob,
    };
  }

  // 'run': faster cadence, stronger swing, forward torso lean, pronounced bob
  const phase = t * Math.PI * 2 * 1.55;
  const stride = Math.sin(phase);
  const bob = Math.abs(Math.cos(phase)) * 0.82 - 0.35;

  return {
    upperBody: {
      rx: 13 + Math.sin(phase * 2) * 2.2,
      ry: stride * 9,
      rz: stride * 2.2,
    },
    head: {
      rx: -11 - Math.sin(phase * 2) * 1.8,
      ry: -stride * 4.8,
      rz: -stride * 1.2,
    },
    rightArm: {
      rx: stride * 60 - 8,
      ry: 0,
      rz: -8 - Math.abs(stride) * 4,
    },
    leftArm: {
      rx: -stride * 60 - 8,
      ry: 0,
      rz: 8 + Math.abs(stride) * 4,
    },
    rightLeg: {
      rx: -stride * 52,
      ry: 0,
      rz: 0,
    },
    leftLeg: {
      rx: stride * 52,
      ry: 0,
      rz: 0,
    },
    bodyBobY: bob,
  };
}

export const ANIMATION_TRANSITION_DURATION_SEC = 0.22;

/**
 * Computes a smooth C1-continuous [0, 1] blend weight for transitioning into an
 * animation cycle from any static pose or previous animation state without snapping.
 */
export function computeTransitionBlendAlpha(
  elapsedSec: number,
  durationSec = ANIMATION_TRANSITION_DURATION_SEC,
): number {
  if (!Number.isFinite(elapsedSec) || elapsedSec <= 0) return 0;
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 1;
  const t = Math.min(1, elapsedSec / durationSec);
  return t * t * (3 - 2 * t);
}

export interface PoseAnimationSyncState<TPose extends string = string> {
  pose: TPose;
  animationMode: AnimationMode;
  animationPlaying: boolean;
}

/**
 * Synchronizes preview pose and animation mode on discrete state transitions:
 * - Enabling animation automatically switches the character pose to `defaultPose`
 *   so static pose presets never conflict with active animation playback.
 * - Disabling animation (`'none'`) keeps the pose workflow cleanly unlocked.
 */
export function resolveAnimationModeTransition<TPose extends string>(
  current: PoseAnimationSyncState<TPose>,
  nextMode: AnimationMode,
  defaultPose: TPose,
): PoseAnimationSyncState<TPose> {
  if (nextMode === 'none') {
    return {
      pose: current.pose,
      animationMode: 'none',
      animationPlaying: current.animationPlaying,
    };
  }
  return {
    pose: defaultPose,
    animationMode: nextMode,
    animationPlaying: true,
  };
}

/**
 * Resolves selecting an explicit static pose preset.
 * When applied (e.g., loading a project preset or user pose selection in static mode),
 * animation is disabled so static poses and animations remain mutually exclusive.
 */
export function resolveStaticPoseTransition<TPose extends string>(
  nextPose: TPose,
): PoseAnimationSyncState<TPose> {
  return {
    pose: nextPose,
    animationMode: 'none',
    animationPlaying: true,
  };
}

