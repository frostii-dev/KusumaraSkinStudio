import test from 'node:test';
import assert from 'node:assert/strict';
import type { BodyPartId, FaceId, LayerId, SkinModelType } from '../types/skin';
import { getBoxFaceBasis, type Vec3Tuple } from './brushCursor';
import { expandWithSymmetry } from './PaintingEngine';
import { getPartDimensions, getPartFaceRect } from './SkinUV';
import {
  interpolate3DStroke,
  projectLocalPointToFacePixel,
  PX_WORLD_UNIT,
  type Stroke3DSample,
} from './stroke3d';

const ALL_PARTS: BodyPartId[] = ['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg'];
const ALL_FACES: FaceId[] = ['left', 'right', 'top', 'bottom', 'front', 'back'];

function isInsideRect(
  x: number,
  y: number,
  rect: { x: number; y: number; w: number; h: number },
): boolean {
  return x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
}

/** Builds a realistic raycast sample at normalized face coordinates (uNorm, vFromTopNorm) in [0..1]. */
function makeSample(
  part: BodyPartId,
  layer: LayerId,
  face: FaceId,
  uNorm: number,
  vFromTopNorm: number,
  model: SkinModelType = 'classic',
  inflatePx = 0,
): Stroke3DSample {
  const dims = getPartDimensions(part, model);
  const rect = getPartFaceRect(part, layer, face, model, '64x64');
  assert.ok(rect, `missing UV rect for ${part}/${layer}/${face}/${model}`);

  const boxDims: Vec3Tuple = [
    (dims.width + inflatePx * 2) * PX_WORLD_UNIT,
    (dims.height + inflatePx * 2) * PX_WORLD_UNIT,
    (dims.depth + inflatePx * 2) * PX_WORLD_UNIT,
  ];
  const basis = getBoxFaceBasis(boxDims[0], boxDims[1], boxDims[2], face);
  const vNorm = 1 - vFromTopNorm;
  const uOff = (uNorm - 0.5) * basis.faceWidth;
  const vOff = (basis.flipV ? -(vNorm - 0.5) : vNorm - 0.5) * basis.faceHeight;
  const nOff = basis.depthHalf;

  const localPoint: Vec3Tuple = [
    basis.normal[0] * nOff + basis.uAxis[0] * uOff + basis.vAxis[0] * vOff,
    basis.normal[1] * nOff + basis.uAxis[1] * uOff + basis.vAxis[1] * vOff,
    basis.normal[2] * nOff + basis.uAxis[2] * uOff + basis.vAxis[2] * vOff,
  ];

  const projected = projectLocalPointToFacePixel(face, localPoint, boxDims, rect.w, rect.h);
  return {
    x: rect.x + projected.localX,
    y: rect.y + projected.localY,
    part,
    layer,
    face,
    localX: projected.localX,
    localY: projected.localY,
    slotW: rect.w,
    slotH: rect.h,
    localPoint,
    boxDims,
    worldPoint: [...localPoint],
    worldNormal: [...basis.normal],
    localNormal: [...basis.normal],
  };
}

test('flat face slow and fast strokes interpolate smoothly without leaving the face UV rect', () => {
  for (const model of ['classic', 'slim'] as const) {
    const start = makeSample('rightArm', 'base', 'front', 0.1, 0.1, model);
    const end = makeSample('rightArm', 'base', 'front', 0.9, 0.9, model);
    const rect = getPartFaceRect('rightArm', 'base', 'front', model, '64x64')!;

    const res = interpolate3DStroke(start, end, model, '64x64');
    assert.equal(res.continued, true);
    assert.equal(res.reason, 'same-face');
    assert.ok(res.pixels.length >= rect.h - 2, 'fast drag must fill intermediate pixels');

    // Every step must be 8-connected (Chebyshev distance <= 1) — zero gaps!
    for (let i = 1; i < res.pixels.length; i++) {
      const dx = Math.abs(res.pixels[i].x - res.pixels[i - 1].x);
      const dy = Math.abs(res.pixels[i].y - res.pixels[i - 1].y);
      assert.ok(dx <= 1 && dy <= 1, 'interpolation must produce gap-free adjacent steps');
    }

    for (const p of res.pixels) {
      assert.ok(isInsideRect(p.x, p.y, rect), `pixel (${p.x},${p.y}) escaped face rect`);
    }
  }
});

test('raycast miss (prev === null) starts a clean fresh stroke with zero connecting line', () => {
  const afterMiss = makeSample('leftLeg', 'base', 'front', 0.5, 0.5);
  const res = interpolate3DStroke(null, afterMiss, 'classic', '64x64');
  assert.equal(res.continued, false);
  assert.equal(res.reason, 'start');
  assert.deepEqual(res.pixels, [{ x: afterMiss.x, y: afterMiss.y }]);
});

test('disconnected body parts never connect with a stroke line', () => {
  for (const model of ['classic', 'slim'] as const) {
    const pairs: Array<[BodyPartId, BodyPartId]> = [
      ['head', 'body'],
      ['head', 'rightArm'],
      ['body', 'leftArm'],
      ['rightArm', 'leftArm'],
      ['rightLeg', 'leftLeg'],
      ['body', 'rightLeg'],
    ];

    for (const [a, b] of pairs) {
      const prev = makeSample(a, 'base', 'front', 0.5, 0.5, model);
      const curr = makeSample(b, 'base', 'front', 0.5, 0.5, model);
      const res = interpolate3DStroke(prev, curr, model, '64x64');
      assert.equal(res.continued, false, `${a} -> ${b} must break stroke`);
      assert.equal(res.reason, 'different-part');
      assert.deepEqual(res.pixels, [{ x: curr.x, y: curr.y }]);
    }
  }
});

test('layer transitions (Inner <-> Outer) never connect with a stroke line', () => {
  const inner = makeSample('head', 'base', 'front', 0.4, 0.4, 'classic', 0);
  const outer = makeSample('head', 'outer', 'front', 0.5, 0.5, 'classic', 0.5);
  const res = interpolate3DStroke(inner, outer, 'classic', '64x64');
  assert.equal(res.continued, false);
  assert.equal(res.reason, 'different-layer');
  assert.deepEqual(res.pixels, [{ x: outer.x, y: outer.y }]);
});

test('opposite-face jumps never draw diagonal slashes across the atlas', () => {
  const opposites: Array<[FaceId, FaceId]> = [
    ['front', 'back'],
    ['back', 'front'],
    ['left', 'right'],
    ['right', 'left'],
    ['top', 'bottom'],
    ['bottom', 'top'],
  ];
  for (const [fA, fB] of opposites) {
    const prev = makeSample('head', 'base', fA, 0.5, 0.5);
    const curr = makeSample('head', 'base', fB, 0.5, 0.5);
    const res = interpolate3DStroke(prev, curr, 'classic', '64x64');
    assert.equal(res.continued, false, `${fA} -> ${fB} must break`);
    assert.equal(res.reason, 'opposite-face');
    assert.deepEqual(res.pixels, [{ x: curr.x, y: curr.y }]);
  }
});

test('all 24 ordered 90-degree adjacent face crossings stay strictly inside the two faces (Classic & Slim, Inner & Outer)', () => {
  for (const model of ['classic', 'slim'] as const) {
    for (const layer of ['base', 'outer'] as const) {
      for (const part of ALL_PARTS) {
        const inflate = layer === 'outer' ? (part === 'head' ? 0.5 : 0.25) : 0;
        for (const fA of ALL_FACES) {
          const basisA = getBoxFaceBasis(1, 1, 1, fA);
          for (const fB of ALL_FACES) {
            if (fA === fB) continue;
            const basisB = getBoxFaceBasis(1, 1, 1, fB);
            const dot =
              basisA.normal[0] * basisB.normal[0] +
              basisA.normal[1] * basisB.normal[1] +
              basisA.normal[2] * basisB.normal[2];
            if (Math.abs(dot) > 0.1) continue; // Only orthogonal 90° adjacent pairs

            // Build points close to the shared edge on both faces
            const dims = getPartDimensions(part, model);
            const boxDims: Vec3Tuple = [
              (dims.width + inflate * 2) * PX_WORLD_UNIT,
              (dims.height + inflate * 2) * PX_WORLD_UNIT,
              (dims.depth + inflate * 2) * PX_WORLD_UNIT,
            ];
            const bA = getBoxFaceBasis(boxDims[0], boxDims[1], boxDims[2], fA);
            const bB = getBoxFaceBasis(boxDims[0], boxDims[1], boxDims[2], fB);
            const rectA = getPartFaceRect(part, layer, fA, model, '64x64')!;
            const rectB = getPartFaceRect(part, layer, fB, model, '64x64')!;

            const pA: Vec3Tuple = [
              bA.normal[0] * bA.depthHalf + bB.normal[0] * (bB.depthHalf - 1.2 * PX_WORLD_UNIT),
              bA.normal[1] * bA.depthHalf + bB.normal[1] * (bB.depthHalf - 1.2 * PX_WORLD_UNIT),
              bA.normal[2] * bA.depthHalf + bB.normal[2] * (bB.depthHalf - 1.2 * PX_WORLD_UNIT),
            ];
            const pB: Vec3Tuple = [
              bB.normal[0] * bB.depthHalf + bA.normal[0] * (bA.depthHalf - 1.2 * PX_WORLD_UNIT),
              bB.normal[1] * bB.depthHalf + bA.normal[1] * (bA.depthHalf - 1.2 * PX_WORLD_UNIT),
              bB.normal[2] * bB.depthHalf + bA.normal[2] * (bA.depthHalf - 1.2 * PX_WORLD_UNIT),
            ];

            const lA = projectLocalPointToFacePixel(fA, pA, boxDims, rectA.w, rectA.h);
            const lB = projectLocalPointToFacePixel(fB, pB, boxDims, rectB.w, rectB.h);

            const sampleA: Stroke3DSample = {
              x: rectA.x + lA.localX,
              y: rectA.y + lA.localY,
              part,
              layer,
              face: fA,
              localX: lA.localX,
              localY: lA.localY,
              slotW: rectA.w,
              slotH: rectA.h,
              localPoint: pA,
              boxDims,
              worldPoint: pA,
              worldNormal: bA.normal,
              localNormal: bA.normal,
            };
            const sampleB: Stroke3DSample = {
              x: rectB.x + lB.localX,
              y: rectB.y + lB.localY,
              part,
              layer,
              face: fB,
              localX: lB.localX,
              localY: lB.localY,
              slotW: rectB.w,
              slotH: rectB.h,
              localPoint: pB,
              boxDims,
              worldPoint: pB,
              worldNormal: bB.normal,
              localNormal: bB.normal,
            };

            const res = interpolate3DStroke(sampleA, sampleB, model, '64x64');
            assert.equal(res.continued, true, `expected bridge for ${model}/${layer}/${part} ${fA}->${fB}`);
            assert.equal(res.reason, 'adjacent-edge');
            assert.equal(res.segments.length, 2);

            for (const p of res.segments[0].pixels) {
              assert.ok(isInsideRect(p.x, p.y, rectA), `segment 0 escaped ${fA} on ${part}/${model}`);
            }
            for (const p of res.segments[1].pixels) {
              assert.ok(isInsideRect(p.x, p.y, rectB), `segment 1 escaped ${fB} on ${part}/${model}`);
            }
          }
        }
      }
    }
  }
});

test('front -> bottom crossing on Head aligns strictly to the V-flipped front edge of the bottom UV island', () => {
  // Bottom of front face (y = -hy, z = +hz) must meet bottom face's FRONT edge (localY = 7, srcY + d - 1)
  const prev = makeSample('head', 'base', 'front', 0.5, 0.9, 'classic');
  const curr = makeSample('head', 'base', 'bottom', 0.5, 0.9, 'classic');
  const frontRect = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;
  const bottomRect = getPartFaceRect('head', 'base', 'bottom', 'classic', '64x64')!;

  const res = interpolate3DStroke(prev, curr, 'classic', '64x64');
  assert.equal(res.continued, true);
  assert.equal(res.reason, 'adjacent-edge');
  // Exit pixel on front must hit bottom row of front rect (srcY + 7 = 15)
  const frontLast = res.segments[0].pixels[res.segments[0].pixels.length - 1];
  assert.equal(frontLast.y, frontRect.y + frontRect.h - 1);
  // Entry pixel on bottom must hit bottom row of bottom rect (V-flipped front edge = srcY + 7 = 7)
  const bottomFirst = res.segments[1].pixels[0];
  assert.equal(bottomFirst.y, bottomRect.y + bottomRect.h - 1);
  // ZERO stray pixels in between!
  for (const p of res.pixels) {
    assert.ok(isInsideRect(p.x, p.y, frontRect) || isInsideRect(p.x, p.y, bottomRect));
  }
});

test('distant jump between far sides of adjacent faces breaks stroke cleanly', () => {
  // Far top edge of head front (y≈+4px) -> far back edge of head top (z≈-4px)
  const prev = makeSample('head', 'base', 'front', 0.5, 0.99);
  const curr = makeSample('head', 'base', 'top', 0.5, 0.01);
  const res = interpolate3DStroke(prev, curr, 'classic', '64x64');
  assert.equal(res.continued, false);
  assert.equal(res.reason, 'distance-jump');
  assert.deepEqual(res.pixels, [{ x: curr.x, y: curr.y }]);
});

test('multi-pixel 3D brush with clipRect stays inside the active face while mirroring cleanly', () => {
  const rightArmFront = getPartFaceRect('rightArm', 'base', 'front', 'classic', '64x64')!;
  const leftArmFront = getPartFaceRect('leftArm', 'base', 'front', 'classic', '64x64')!;

  const stamped = expandWithSymmetry(
    rightArmFront.x,
    rightArmFront.y,
    3,
    {
      format: '64x64',
      model: 'classic',
      layer: 'base',
      mirror: { enabled: true, horizontal: true, vertical: false },
      selection: null,
    },
    rightArmFront,
  );

  assert.ok(stamped.length > 0);
  for (const p of stamped) {
    assert.ok(
      isInsideRect(p.x, p.y, rightArmFront) || isInsideRect(p.x, p.y, leftArmFront),
      `multi-pixel stamp (${p.x},${p.y}) bled outside arm face rects`,
    );
  }
});

test('interior backface hit never bridges across an exterior 90-degree edge', () => {
  const prev = makeSample('head', 'base', 'front', 0.9, 0.5);
  const curr = makeSample('head', 'base', 'left', 0.1, 0.5);
  // Flip curr normal to represent hitting the interior side of a DoubleSide face
  curr.localNormal = [-curr.localNormal[0], -curr.localNormal[1], -curr.localNormal[2]];
  curr.worldNormal = [...curr.localNormal];

  const res = interpolate3DStroke(prev, curr, 'classic', '64x64');
  assert.equal(res.continued, false);
  assert.equal(res.reason, 'opposite-face');
  assert.deepEqual(res.pixels, [{ x: curr.x, y: curr.y }]);
});
