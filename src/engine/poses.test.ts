import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  DEFAULT_POSE_ID,
  POSE_CATEGORIES,
  POSE_PRESETS,
  computeGroundedOffsetPx,
  eulerDegToRad,
  getArmMeshOffsetYPx,
  getArmPivotYPx,
  getPosePreset,
  getPosesByCategory,
  projectPosePreviewQuads,
  rotateYXZ,
} from './poses';
import { DEFAULT_VIEWPORT_SETTINGS } from './defaults';
import type { CharacterPose } from '../types/skin';

test('pose catalog defines all 14 unique presets with exact category counts', () => {
  assert.equal(POSE_PRESETS.length, 14);
  const ids = new Set(POSE_PRESETS.map((p) => p.id));
  assert.equal(ids.size, 14);

  assert.equal(POSE_CATEGORIES.length, 3);
  assert.equal(getPosesByCategory('masculine').length, 5);
  assert.equal(getPosesByCategory('feminine').length, 5);
  assert.equal(getPosesByCategory('neutral').length, 4);

  assert.deepEqual(
    getPosesByCategory('masculine').map((p) => p.id),
    ['hero', 'confident_m', 'strong', 'casual', 'action'],
  );
  assert.deepEqual(
    getPosesByCategory('feminine').map((p) => p.id),
    ['elegant', 'cute', 'playful', 'confident_f', 'dynamic'],
  );
  assert.deepEqual(
    getPosesByCategory('neutral').map((p) => p.id),
    ['default', 'relaxed', 'tpose', 'apose'],
  );
});

test('default pose is standard neutral standing with zero transform and viewport default', () => {
  assert.equal(DEFAULT_POSE_ID, 'default');
  assert.equal(DEFAULT_VIEWPORT_SETTINGS.pose, 'default');

  const def = getPosePreset('default');
  assert.deepEqual(def.upperBody, [0, 0, 0]);
  assert.deepEqual(def.head, [0, 0, 0]);
  assert.deepEqual(def.rightArm, [0, 0, 0]);
  assert.deepEqual(def.leftArm, [0, 0, 0]);
  assert.deepEqual(def.rightLeg, [0, 0, 0]);
  assert.deepEqual(def.leftLeg, [0, 0, 0]);
  assert.equal(computeGroundedOffsetPx(def.rightLeg, def.leftLeg), 0);
});

test('getPosePreset safely falls back to default on unknown pose IDs', () => {
  const fallback = getPosePreset('nonexistent_pose' as CharacterPose);
  assert.equal(fallback.id, 'default');
});

test('rotateYXZ matches Three.js Euler YXZ rotation exactly', () => {
  const samples: Array<[[number, number, number], [number, number, number]]> = [
    [
      [0, -12, 0],
      [-68, 38, 12],
    ],
    [
      [2, -6, 3],
      [-126, -14, -16],
    ],
    [
      [-2, -12, 2],
      [34, -22, 10],
    ],
    [
      [4, 8, -4],
      [-22, 10, -124],
    ],
  ];

  for (const [vec, deg] of samples) {
    const rad = eulerDegToRad(deg);
    const ours = rotateYXZ(vec, rad);
    const threeVec = new THREE.Vector3(vec[0], vec[1], vec[2]).applyEuler(
      new THREE.Euler(rad[0], rad[1], rad[2], 'YXZ'),
    );
    assert.ok(Math.abs(ours[0] - threeVec.x) < 1e-6, `x mismatch for ${deg}`);
    assert.ok(Math.abs(ours[1] - threeVec.y) < 1e-6, `y mismatch for ${deg}`);
    assert.ok(Math.abs(ours[2] - threeVec.z) < 1e-6, `z mismatch for ${deg}`);
  }
});

test('computeGroundedOffsetPx keeps lowest leg corner flush at y = 0 for every pose', () => {
  const corners: Array<[number, number, number]> = [
    [-2, -12, -2],
    [2, -12, -2],
    [-2, -12, 2],
    [2, -12, 2],
  ];

  for (const pose of POSE_PRESETS) {
    const offset = computeGroundedOffsetPx(pose.rightLeg, pose.leftLeg);
    assert.ok(Number.isFinite(offset), `offset finite for ${pose.id}`);

    const rRad = eulerDegToRad(pose.rightLeg);
    const lRad = eulerDegToRad(pose.leftLeg);
    let minWorldY = Infinity;
    for (const c of corners) {
      const yr = 12 + offset + rotateYXZ(c, rRad)[1];
      const yl = 12 + offset + rotateYXZ(c, lRad)[1];
      minWorldY = Math.min(minWorldY, yr, yl);
    }
    assert.ok(
      Math.abs(minWorldY) < 1e-6,
      `lowest foot corner for ${pose.id} should be 0, got ${minWorldY}`,
    );
  }
});

test('projectPosePreviewQuads produces valid depth-sorted SVG quads for classic and slim models', () => {
  const models: Array<'classic' | 'slim'> = ['classic', 'slim'];
  for (const pose of POSE_PRESETS) {
    for (const model of models) {
      const quads = projectPosePreviewQuads(pose.id, model);
      assert.ok(quads.length >= 6, `expected at least 6 visible quads for ${pose.id}/${model}`);
      const parts = new Set(quads.map((q) => q.part));
      assert.equal(parts.size, 6, `expected all 6 body parts visible for ${pose.id}/${model}`);

      for (let i = 0; i < quads.length; i++) {
        const q = quads[i];
        assert.ok(Number.isFinite(q.depth));
        const pairs = q.points.trim().split(' ');
        assert.equal(pairs.length, 4);
        for (const pair of pairs) {
          const [x, y] = pair.split(',').map(Number);
          assert.ok(Number.isFinite(x) && Number.isFinite(y));
        }
        if (i > 0) {
          assert.ok(quads[i - 1].depth <= q.depth, `quads should be sorted back-to-front`);
        }
      }
    }
  }
});

test('shoulder pivots keep Classic and Slim arms flush with torso in Default and T-Pose', () => {
  for (const model of ['classic', 'slim'] as const) {
    const armW = model === 'slim' ? 3 : 4;
    const armPivotX = 4 + armW / 2;
    const armPivotY = getArmPivotYPx(model);
    const armCenterY = getArmMeshOffsetYPx(model);

    // Default pose: arm spans x ∈ [4, 4+armW], y ∈ [0, 12]
    const topYDefault = armPivotY + armCenterY + 6;
    const bottomYDefault = armPivotY + armCenterY - 6;
    assert.equal(topYDefault, 12, `rest top Y must be 12 for ${model}`);
    assert.equal(bottomYDefault, 0, `rest bottom Y must be 0 for ${model}`);

    // T-Pose: right arm rotates -90° around Z, left arm rotates +90° around Z
    const rOuterTop = rotateYXZ([-armW / 2, armCenterY + 6, 0], eulerDegToRad([0, 0, -90]));
    const rInnerTop = rotateYXZ([armW / 2, armCenterY + 6, 0], eulerDegToRad([0, 0, -90]));
    assert.ok(Math.abs(-armPivotX + rOuterTop[0] - -4) < 1e-6);
    assert.ok(Math.abs(armPivotY + rOuterTop[1] - 12) < 1e-6);
    assert.ok(Math.abs(-armPivotX + rInnerTop[0] - -4) < 1e-6);
    assert.ok(Math.abs(armPivotY + rInnerTop[1] - (12 - armW)) < 1e-6);

    const lOuterTop = rotateYXZ([armW / 2, armCenterY + 6, 0], eulerDegToRad([0, 0, 90]));
    const lInnerTop = rotateYXZ([-armW / 2, armCenterY + 6, 0], eulerDegToRad([0, 0, 90]));
    assert.ok(Math.abs(armPivotX + lOuterTop[0] - 4) < 1e-6);
    assert.ok(Math.abs(armPivotY + lOuterTop[1] - 12) < 1e-6);
    assert.ok(Math.abs(armPivotX + lInnerTop[0] - 4) < 1e-6);
    assert.ok(Math.abs(armPivotY + lInnerTop[1] - (12 - armW)) < 1e-6);
  }
});
