import type { CharacterPose, PoseCategory, SkinModelType } from '../types/skin';

export type Vec3 = [number, number, number];

export interface PosePreset {
  id: CharacterPose;
  label: string;
  category: PoseCategory;
  description: string;
  /** Waist pivot (x=0, y=12px, z=0) — carries torso, head, and both arms together */
  upperBody: Vec3;
  /** Neck pivot (local 0, 12px, 0 inside upperBody) */
  head: Vec3;
  /** Right shoulder pivot (local -armOffsetX, 12px, 0 inside upperBody) */
  rightArm: Vec3;
  /** Left shoulder pivot (local +armOffsetX, 12px, 0 inside upperBody) */
  leftArm: Vec3;
  /** Right hip pivot (-2px, 12px, 0) */
  rightLeg: Vec3;
  /** Left hip pivot (+2px, 12px, 0) */
  leftLeg: Vec3;
  /** Optional subtle joint position nudge (in Minecraft px units) to keep crossed/hip-hand poses flush */
  rightArmOffset?: Vec3;
  leftArmOffset?: Vec3;
}

export const DEFAULT_POSE_ID: CharacterPose = 'default';

/**
 * Shoulder joint pivot Y inside upperBody (Minecraft px units).
 * Placing the pivot at 12 - armWidth/2 guarantees that in T-Pose (±90° Z rotation)
 * the inner top corner of the arm meets the torso side at x = ±4 and top at y = 12
 * with zero gap and zero protrusion for both Classic (4px) and Slim (3px) models.
 */
export function getArmPivotYPx(model: SkinModelType): number {
  const armW = model === 'slim' ? 3 : 4;
  return 12 - armW / 2;
}

/** Local Y offset of the arm box center relative to its shoulder pivot (Minecraft px units). */
export function getArmMeshOffsetYPx(model: SkinModelType): number {
  const armW = model === 'slim' ? 3 : 4;
  return armW / 2 - 6;
}

export const POSE_CATEGORIES: Array<{
  id: PoseCategory;
  label: string;
}> = [
  { id: 'masculine', label: 'Masculine' },
  { id: 'feminine', label: 'Feminine' },
  { id: 'neutral', label: 'Neutral' },
];

/**
 * All 14 reusable Minecraft presentation poses.
 * Rotations are stored as [rx, ry, rz] degrees using 'YXZ' Euler order:
 * - On limbs hanging along -Y: rx < 0 swings forward (+Z), rx > 0 swings backward (-Z).
 * - rightArm/rightLeg (at -X): rz < 0 abducts outward (-X), rz > 0 adducts inward (+X).
 * - leftArm/leftLeg (at +X):   rz > 0 abducts outward (+X), rz < 0 adducts inward (-X).
 * - head (at +Y):              rx < 0 looks up, rx > 0 looks down, ry > 0 looks left (+X),
 *                              rz > 0 tilts crown toward right (-X).
 * - upperBody (waist pivot):   rx > 0 leans forward, ry > 0 twists toward left (+X).
 */
export const POSE_PRESETS: readonly PosePreset[] = [
  // Masculine-inspired (5)
  {
    id: 'hero',
    label: 'Hero',
    category: 'masculine',
    description: 'Upright stance, hands resting near hips',
    upperBody: [-3, 0, 0],
    head: [-4, 0, 0],
    rightArm: [-10, 14, -18],
    leftArm: [-10, -14, 18],
    rightLeg: [-4, 0, -5],
    leftLeg: [4, 0, 5],
  },
  {
    id: 'confident_m',
    label: 'Confident',
    category: 'masculine',
    description: 'Wider stance with relaxed arms',
    upperBody: [-2, -6, 0],
    head: [-2, 7, 0],
    rightArm: [6, 4, -14],
    leftArm: [-8, -6, 15],
    rightLeg: [-5, 0, -8],
    leftLeg: [5, 0, 8],
  },
  {
    id: 'strong',
    label: 'Strong',
    category: 'masculine',
    description: 'Arms crossed in front of the chest',
    upperBody: [-2, 0, 0],
    head: [4, 0, 0],
    rightArm: [-68, 38, 12],
    leftArm: [-62, -36, -12],
    rightLeg: [0, 0, -5],
    leftLeg: [0, 0, 5],
    rightArmOffset: [0.35, 0.2, 0.2],
    leftArmOffset: [-0.35, -0.35, 0.25],
  },
  {
    id: 'casual',
    label: 'Casual',
    category: 'masculine',
    description: 'One arm slightly angled, relaxed posture',
    upperBody: [2, 6, -3],
    head: [0, -6, 4],
    rightArm: [-24, 12, -10],
    leftArm: [6, 0, 8],
    rightLeg: [5, 0, -2],
    leftLeg: [-7, 0, 4],
  },
  {
    id: 'action',
    label: 'Action',
    category: 'masculine',
    description: 'One arm raised ready to swing a tool',
    upperBody: [6, -16, 0],
    head: [-6, 17, 0],
    rightArm: [-126, -14, -16],
    leftArm: [28, 8, 16],
    rightLeg: [18, 0, -4],
    leftLeg: [-20, 0, 4],
  },

  // Feminine-inspired (5)
  {
    id: 'elegant',
    label: 'Elegant',
    category: 'feminine',
    description: 'Slightly angled stance with one arm relaxed',
    upperBody: [-2, 13, 3],
    head: [2, -12, -5],
    rightArm: [-12, 8, -16],
    leftArm: [12, -8, 10],
    rightLeg: [7, 0, -2],
    leftLeg: [-6, 0, 2],
  },
  {
    id: 'cute',
    label: 'Cute',
    category: 'feminine',
    description: 'One arm raised in a small greeting gesture',
    upperBody: [0, -4, 2],
    head: [-4, -6, 9],
    rightArm: [-22, 10, -124],
    leftArm: [6, -4, 13],
    rightLeg: [-4, 0, -2],
    leftLeg: [6, 0, 4],
  },
  {
    id: 'playful',
    label: 'Playful',
    category: 'feminine',
    description: 'Slightly tilted head with one arm behind back',
    upperBody: [4, -10, -4],
    head: [4, 10, -11],
    rightArm: [-14, 6, -16],
    leftArm: [34, -22, 10],
    rightLeg: [-11, 0, -2],
    leftLeg: [13, 0, 4],
  },
  {
    id: 'confident_f',
    label: 'Confident',
    category: 'feminine',
    description: 'One hand positioned near the hip',
    upperBody: [-2, -12, 3],
    head: [0, 12, -4],
    rightArm: [-20, 18, -28],
    leftArm: [5, -4, 9],
    rightLeg: [-6, 0, -4],
    leftLeg: [5, 0, 2],
  },
  {
    id: 'dynamic',
    label: 'Dynamic',
    category: 'feminine',
    description: 'Asymmetrical stance with a gentle arm pose',
    upperBody: [5, 16, -4],
    head: [-4, -14, 6],
    rightArm: [-40, 14, -18],
    leftArm: [24, -12, 22],
    rightLeg: [-17, 0, -3],
    leftLeg: [16, 0, 5],
  },

  // Neutral (4)
  {
    id: 'default',
    label: 'Default',
    category: 'neutral',
    description: 'Standard Minecraft standing pose',
    upperBody: [0, 0, 0],
    head: [0, 0, 0],
    rightArm: [0, 0, 0],
    leftArm: [0, 0, 0],
    rightLeg: [0, 0, 0],
    leftLeg: [0, 0, 0],
  },
  {
    id: 'relaxed',
    label: 'Relaxed',
    category: 'neutral',
    description: 'Arms slightly separated from the torso',
    upperBody: [0, 0, 0],
    head: [0, 3, 0],
    rightArm: [-3, 0, -8],
    leftArm: [3, 0, 8],
    rightLeg: [0, 0, -2],
    leftLeg: [0, 0, 2],
  },
  {
    id: 'tpose',
    label: 'T-Pose',
    category: 'neutral',
    description: 'Arms extended horizontally',
    upperBody: [0, 0, 0],
    head: [0, 0, 0],
    rightArm: [0, 0, -90],
    leftArm: [0, 0, 90],
    rightLeg: [0, 0, 0],
    leftLeg: [0, 0, 0],
  },
  {
    id: 'apose',
    label: 'A-Pose',
    category: 'neutral',
    description: 'Arms angled slightly downward',
    upperBody: [0, 0, 0],
    head: [0, 0, 0],
    rightArm: [0, 0, -28],
    leftArm: [0, 0, 28],
    rightLeg: [0, 0, 0],
    leftLeg: [0, 0, 0],
  },
];

const POSE_MAP = new Map<CharacterPose, PosePreset>(POSE_PRESETS.map((p) => [p.id, p]));

export function getPosePreset(id: CharacterPose): PosePreset {
  return POSE_MAP.get(id) ?? POSE_MAP.get(DEFAULT_POSE_ID)!;
}

export function getPosesByCategory(category: PoseCategory): PosePreset[] {
  return POSE_PRESETS.filter((p) => p.category === category);
}

export const DEG2RAD = Math.PI / 180;

export function eulerDegToRad(v: Vec3): Vec3 {
  return [v[0] * DEG2RAD, v[1] * DEG2RAD, v[2] * DEG2RAD];
}

/** Rotate vector v by Euler angles [rx, ry, rz] (radians) in YXZ order: R = Ry * Rx * Rz */
export function rotateYXZ(v: Vec3, rotRad: Vec3): Vec3 {
  const [rx, ry, rz] = rotRad;
  // Rz
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const x1 = v[0] * cz - v[1] * sz;
  const y1 = v[0] * sz + v[1] * cz;
  const z1 = v[2];
  // Rx
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const x2 = x1;
  const y2 = y1 * cx - z1 * sx;
  const z2 = y1 * sx + z1 * cx;
  // Ry
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  return [
    x2 * cy + z2 * sy,
    y2,
    -x2 * sy + z2 * cy,
  ];
}

/**
 * Computes the Y translation (in Minecraft pixel units) needed so the lowest bottom corner
 * of either leg rests flush at y = 0 without sinking through or floating above the floor grid.
 */
export function computeGroundedOffsetPx(rightLegDeg: Vec3, leftLegDeg: Vec3): number {
  const corners: Vec3[] = [
    [-2, -12, -2],
    [2, -12, -2],
    [-2, -12, 2],
    [2, -12, 2],
  ];
  const rRad = eulerDegToRad(rightLegDeg);
  const lRad = eulerDegToRad(leftLegDeg);

  let minY = Infinity;
  for (const c of corners) {
    const yr = 12 + rotateYXZ(c, rRad)[1];
    const yl = 12 + rotateYXZ(c, lRad)[1];
    if (yr < minY) minY = yr;
    if (yl < minY) minY = yl;
  }
  return -minY || 0;
}

export interface ProjectedPartQuad {
  part: 'head' | 'body' | 'rightArm' | 'leftArm' | 'rightLeg' | 'leftLeg';
  points: string;
  depth: number;
  tone: 'front' | 'side' | 'top';
}

interface BoxSpec {
  part: ProjectedPartQuad['part'];
  w: number;
  h: number;
  d: number;
  localCenter: Vec3;
  jointPos: Vec3;
  jointRot: Vec3;
  parentPos?: Vec3;
  parentRot?: Vec3;
}

/**
 * Projects a rigid-body Minecraft character pose onto front-facing 2D SVG quads
 * using exact hierarchical YXZ kinematics, so Pose Selector thumbnails match the 3D viewport.
 */
export function projectPosePreviewQuads(
  poseId: CharacterPose,
  model: SkinModelType = 'classic',
): ProjectedPartQuad[] {
  const pose = getPosePreset(poseId);
  const armW = model === 'slim' ? 3 : 4;
  const armX = 4 + armW / 2;
  const armPivotY = getArmPivotYPx(model);
  const armCenterY = getArmMeshOffsetYPx(model);
  const upperRot = eulerDegToRad(pose.upperBody);
  const waistPos: Vec3 = [0, 12, 0];
  const groundY = computeGroundedOffsetPx(pose.rightLeg, pose.leftLeg);
  const raOff = pose.rightArmOffset ?? [0, 0, 0];
  const laOff = pose.leftArmOffset ?? [0, 0, 0];

  const boxes: BoxSpec[] = [
    {
      part: 'rightLeg',
      w: 4,
      h: 12,
      d: 4,
      localCenter: [0, -6, 0],
      jointPos: [-2, 12 + groundY, 0],
      jointRot: eulerDegToRad(pose.rightLeg),
    },
    {
      part: 'leftLeg',
      w: 4,
      h: 12,
      d: 4,
      localCenter: [0, -6, 0],
      jointPos: [2, 12 + groundY, 0],
      jointRot: eulerDegToRad(pose.leftLeg),
    },
    {
      part: 'body',
      w: 8,
      h: 12,
      d: 4,
      localCenter: [0, 0, 0],
      jointPos: [0, 6, 0],
      jointRot: [0, 0, 0],
      parentPos: [waistPos[0], waistPos[1] + groundY, waistPos[2]],
      parentRot: upperRot,
    },
    {
      part: 'rightArm',
      w: armW,
      h: 12,
      d: 4,
      localCenter: [0, armCenterY, 0],
      jointPos: [-armX + raOff[0], armPivotY + raOff[1], raOff[2]],
      jointRot: eulerDegToRad(pose.rightArm),
      parentPos: [waistPos[0], waistPos[1] + groundY, waistPos[2]],
      parentRot: upperRot,
    },
    {
      part: 'leftArm',
      w: armW,
      h: 12,
      d: 4,
      localCenter: [0, armCenterY, 0],
      jointPos: [armX + laOff[0], armPivotY + laOff[1], laOff[2]],
      jointRot: eulerDegToRad(pose.leftArm),
      parentPos: [waistPos[0], waistPos[1] + groundY, waistPos[2]],
      parentRot: upperRot,
    },
    {
      part: 'head',
      w: 8,
      h: 8,
      d: 8,
      localCenter: [0, 4, 0],
      jointPos: [0, 12, 0],
      jointRot: eulerDegToRad(pose.head),
      parentPos: [waistPos[0], waistPos[1] + groundY, waistPos[2]],
      parentRot: upperRot,
    },
  ];

  // Slight 3/4 preview camera yaw so crossed/forward/back arms read clearly
  const camYaw = -0.22;
  const camPitch = 0.08;
  const camRot: Vec3 = [camPitch, camYaw, 0];

  const quads: ProjectedPartQuad[] = [];
  const scale = 1.18;
  const cx = 24;
  const baseY = 44;

  const toWorld = (pt: Vec3, b: BoxSpec): Vec3 => {
    const local: Vec3 = [
      pt[0] + b.localCenter[0],
      pt[1] + b.localCenter[1],
      pt[2] + b.localCenter[2],
    ];
    const rJoint = rotateYXZ(local, b.jointRot);
    let p: Vec3 = [
      rJoint[0] + b.jointPos[0],
      rJoint[1] + b.jointPos[1],
      rJoint[2] + b.jointPos[2],
    ];
    if (b.parentPos && b.parentRot) {
      const rp = rotateYXZ(p, b.parentRot);
      p = [rp[0] + b.parentPos[0], rp[1] + b.parentPos[1], rp[2] + b.parentPos[2]];
    }
    return rotateYXZ(p, camRot);
  };

  for (const b of boxes) {
    const hx = b.w / 2;
    const hy = b.h / 2;
    const hz = b.d / 2;
    const faces: Array<{ verts: Vec3[]; normal: Vec3; tone: ProjectedPartQuad['tone'] }> = [
      {
        verts: [
          [-hx, hy, hz],
          [hx, hy, hz],
          [hx, -hy, hz],
          [-hx, -hy, hz],
        ],
        normal: [0, 0, 1],
        tone: 'front',
      },
      {
        verts: [
          [hx, hy, -hz],
          [-hx, hy, -hz],
          [-hx, -hy, -hz],
          [hx, -hy, -hz],
        ],
        normal: [0, 0, -1],
        tone: 'front',
      },
      {
        verts: [
          [hx, hy, hz],
          [hx, hy, -hz],
          [hx, -hy, -hz],
          [hx, -hy, hz],
        ],
        normal: [1, 0, 0],
        tone: 'side',
      },
      {
        verts: [
          [-hx, hy, -hz],
          [-hx, hy, hz],
          [-hx, -hy, hz],
          [-hx, -hy, -hz],
        ],
        normal: [-1, 0, 0],
        tone: 'side',
      },
      {
        verts: [
          [-hx, hy, -hz],
          [hx, hy, -hz],
          [hx, hy, hz],
          [-hx, hy, hz],
        ],
        normal: [0, 1, 0],
        tone: 'top',
      },
      {
        verts: [
          [-hx, -hy, hz],
          [hx, -hy, hz],
          [hx, -hy, -hz],
          [-hx, -hy, -hz],
        ],
        normal: [0, -1, 0],
        tone: 'top',
      },
    ];

    for (const f of faces) {
      let n = rotateYXZ(f.normal, b.jointRot);
      if (b.parentRot) n = rotateYXZ(n, b.parentRot);
      n = rotateYXZ(n, camRot);
      if (n[2] <= 0) continue; // Back-face cull

      const worldVerts = f.verts.map((v) => toWorld(v, b));
      const depth = worldVerts.reduce((sum, p) => sum + p[2], 0) / 4;
      const pts = worldVerts
        .map((p) => `${(cx + p[0] * scale).toFixed(1)},${(baseY - p[1] * scale).toFixed(1)}`)
        .join(' ');
      quads.push({ part: b.part, points: pts, depth, tone: f.tone });
    }
  }

  quads.sort((a, b) => a.depth - b.depth);
  return quads;
}
