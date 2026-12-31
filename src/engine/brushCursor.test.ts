import assert from 'node:assert/strict';
import test from 'node:test';
import { computeBrushFaceOverlay, getBoxFaceBasis } from './brushCursor';
import type { FaceId } from '../types/skin';

const ALL_FACES: FaceId[] = ['left', 'right', 'top', 'bottom', 'front', 'back'];

function cross(a: [number, number, number], b: [number, number, number]): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1] || 0,
    a[2] * b[0] - a[0] * b[2] || 0,
    a[0] * b[1] - a[1] * b[0] || 0,
  ];
}

test('getBoxFaceBasis produces right-handed orthonormal frames matching BoxGeometry normals', () => {
  for (const face of ALL_FACES) {
    const b = getBoxFaceBasis(0.5, 0.5, 0.5, face);
    const c = cross(b.uAxis, b.vAxis);
    assert.deepEqual(c, b.normal, `u x v must equal normal for face ${face}`);
  }
});

test('1-pixel brush overlay matches exact single texel dimensions on Classic and Slim faces', () => {
  const px = 1 / 16;
  // Head front: 8x8 pixels
  const headHit = computeBrushFaceOverlay(8 * px, 8 * px, 8 * px, 'front', 8, 8, 0, 0, 1, 0.0025);
  assert.equal(headHit.cols, 1);
  assert.equal(headHit.rows, 1);
  assert.ok(Math.abs(headHit.width - px) < 1e-9);
  assert.ok(Math.abs(headHit.height - px) < 1e-9);
  // Top-left pixel (0, 0) on front (+Z) sits at (-3.5px, +3.5px, +4px + offset)
  assert.ok(Math.abs(headHit.center[0] - -3.5 * px) < 1e-9);
  assert.ok(Math.abs(headHit.center[1] - 3.5 * px) < 1e-9);
  assert.ok(Math.abs(headHit.center[2] - (4 * px + 0.0025)) < 1e-9);

  // Slim arm front: 3x12 pixels
  const slimHit = computeBrushFaceOverlay(3 * px, 12 * px, 4 * px, 'front', 3, 12, 2, 11, 1, 0.0025);
  assert.equal(slimHit.cols, 1);
  assert.equal(slimHit.rows, 1);
  assert.ok(Math.abs(slimHit.width - px) < 1e-9);
  assert.ok(Math.abs(slimHit.height - px) < 1e-9);
  // Bottom-right pixel (2, 11) sits at (+1px, -5.5px, +2px + offset)
  assert.ok(Math.abs(slimHit.center[0] - 1 * px) < 1e-9);
  assert.ok(Math.abs(slimHit.center[1] - -5.5 * px) < 1e-9);
  assert.ok(Math.abs(slimHit.center[2] - (2 * px + 0.0025)) < 1e-9);
});

test('Multi-pixel brush overlay scales to exact texel count and clamps strictly inside face bounds', () => {
  const px = 1 / 16;
  // 3x3 centered inside head front
  const mid = computeBrushFaceOverlay(8 * px, 8 * px, 8 * px, 'front', 8, 8, 4, 4, 3, 0.002);
  assert.equal(mid.cols, 3);
  assert.equal(mid.rows, 3);
  assert.ok(Math.abs(mid.width - 3 * px) < 1e-9);
  assert.ok(Math.abs(mid.height - 3 * px) < 1e-9);

  // 3x3 at corner (0, 0) clips cleanly to 2x2 so it never overflows the face
  const corner = computeBrushFaceOverlay(8 * px, 8 * px, 8 * px, 'front', 8, 8, 0, 0, 3, 0.002);
  assert.equal(corner.cols, 2);
  assert.equal(corner.rows, 2);
  assert.equal(corner.minLx, 0);
  assert.equal(corner.maxLx, 1);
  assert.equal(corner.minLy, 0);
  assert.equal(corner.maxLy, 1);

  // Outer layer inflated box scales pixel size proportionally to the outer box face
  const inflate = 0.5 * px;
  const outerW = 8 * px + inflate * 2;
  const outerHit = computeBrushFaceOverlay(outerW, outerW, outerW, 'back', 8, 8, 3, 2, 1, 0.002);
  assert.ok(Math.abs(outerHit.width - outerW / 8) < 1e-9);
  assert.ok(Math.abs(outerHit.center[2] - -(outerW / 2 + 0.002)) < 1e-9);
});
