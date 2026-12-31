import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import type { BodyPartId, FaceId, LayerId, SkinModelType } from '../types/skin';
import {
  ALL_BODY_PARTS,
  ALL_FACES,
  atlasUvToSkinPixel,
  buildLayerAtlasLayout,
} from './atlasBuilder';
import { computeBrushFaceOverlay } from './brushCursor';
import {
  createEmptyLayerBuffer,
  getPixel,
  setPixel,
  upgradeLegacyToModern,
} from './SkinTexture';
import {
  getBoxFaceUvCorners,
  getPartDimensions,
  getPartFaceRect,
  getSkinUVRects,
  isFaceVFlipped,
} from './SkinUV';

const MODELS: SkinModelType[] = ['classic', 'slim'];
const LAYERS: LayerId[] = ['base', 'outer'];

// Expected Minecraft Java Edition ModelPart.Cube corner -> texture corner (lx=0|w-1, ly=0|h-1)
// in Three.js Y-up, +Z=front, -Z=back, +X=character's left, -X=character's right space.
function expectedTexCorner(
  face: FaceId,
  sx: -1 | 1,
  sy: -1 | 1,
  sz: -1 | 1,
): [0 | 1, 0 | 1] {
  switch (face) {
    case 'left': // +X: front(+Z)->lx=0, back(-Z)->lx=1, top(+Y)->ly=0, bottom(-Y)->ly=1
      return [sz > 0 ? 0 : 1, sy > 0 ? 0 : 1];
    case 'right': // -X: back(-Z)->lx=0, front(+Z)->lx=1, top(+Y)->ly=0, bottom(-Y)->ly=1
      return [sz < 0 ? 0 : 1, sy > 0 ? 0 : 1];
    case 'top': // +Y: right(-X)->lx=0, left(+X)->lx=1, back(-Z)->ly=0, front(+Z)->ly=1
      return [sx < 0 ? 0 : 1, sz < 0 ? 0 : 1];
    case 'bottom': // -Y: right(-X)->lx=0, left(+X)->lx=1, back(-Z)->ly=0, front(+Z)->ly=1 (matches top in world XZ)
      return [sx < 0 ? 0 : 1, sz < 0 ? 0 : 1];
    case 'front': // +Z: right(-X)->lx=0, left(+X)->lx=1, top(+Y)->ly=0, bottom(-Y)->ly=1
      return [sx < 0 ? 0 : 1, sy > 0 ? 0 : 1];
    case 'back': // -Z: left(+X)->lx=0, right(-X)->lx=1, top(+Y)->ly=0, bottom(-Y)->ly=1
      return [sx > 0 ? 0 : 1, sy > 0 ? 0 : 1];
  }
}

test('All 72 UV regions (base + outer) for Classic and Slim are strictly non-overlapping and in-bounds', () => {
  for (const model of MODELS) {
    const rects = getSkinUVRects(model, '64x64');
    assert.equal(rects.length, 72);
    const occupied = new Uint8Array(64 * 64);

    for (const r of rects) {
      assert.ok(r.x >= 0 && r.x + r.w <= 64, `X bounds fail for ${model} ${r.layer} ${r.part}:${r.face}`);
      assert.ok(r.y >= 0 && r.y + r.h <= 64, `Y bounds fail for ${model} ${r.layer} ${r.part}:${r.face}`);
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          const idx = y * 64 + x;
          assert.equal(occupied[idx], 0, `Overlap at (${x},${y}) in ${model} ${r.layer} ${r.part}:${r.face}`);
          occupied[idx] = 1;
        }
      }
    }
  }
});

test('Official 64x64 limb dimensions and anchors distinguish Classic (4px) and Slim (3px) arms', () => {
  assert.deepEqual(getPartDimensions('head', 'classic'), { width: 8, height: 8, depth: 8 });
  assert.deepEqual(getPartDimensions('body', 'classic'), { width: 8, height: 12, depth: 4 });
  assert.deepEqual(getPartDimensions('rightArm', 'classic'), { width: 4, height: 12, depth: 4 });
  assert.deepEqual(getPartDimensions('leftArm', 'classic'), { width: 4, height: 12, depth: 4 });
  assert.deepEqual(getPartDimensions('rightArm', 'slim'), { width: 3, height: 12, depth: 4 });
  assert.deepEqual(getPartDimensions('leftArm', 'slim'), { width: 3, height: 12, depth: 4 });

  // Verify left & right limb front faces use distinct UV regions on 64x64
  for (const model of MODELS) {
    for (const layer of LAYERS) {
      const ra = getPartFaceRect('rightArm', layer, 'front', model, '64x64')!;
      const la = getPartFaceRect('leftArm', layer, 'front', model, '64x64')!;
      assert.notDeepEqual({ x: ra.x, y: ra.y }, { x: la.x, y: la.y });

      const rl = getPartFaceRect('rightLeg', layer, 'front', model, '64x64')!;
      const ll = getPartFaceRect('leftLeg', layer, 'front', model, '64x64')!;
      assert.notDeepEqual({ x: rl.x, y: rl.y }, { x: ll.x, y: ll.y });
    }
  }
});

test('All 144 face-corner UVs match official Minecraft ModelPart.Cube orientation on Three.js BoxGeometry', () => {
  for (const model of MODELS) {
    for (const layer of LAYERS) {
      const layout = buildLayerAtlasLayout(layer, model);

      for (const part of ALL_BODY_PARTS) {
        const dims = getPartDimensions(part, model);
        const geom = new THREE.BoxGeometry(dims.width, dims.height, dims.depth);
        const pos = geom.attributes.position as THREE.BufferAttribute;
        const nrm = geom.attributes.normal as THREE.BufferAttribute;

        for (let faceIdx = 0; faceIdx < 6; faceIdx++) {
          const face = ALL_FACES[faceIdx];
          const slot = layout.byKey.get(`${part}:${face}`)!;
          const rect = getPartFaceRect(part, layer, face, model, '64x64')!;
          const corners = getBoxFaceUvCorners(face);
          const [u0, v0, u1, v1] = slot.uv;

          for (let v = 0; v < 4; v++) {
            const k = faceIdx * 4 + v;
            const px = pos.getX(k);
            const py = pos.getY(k);
            const pz = pos.getZ(k);
            const sx = (px >= 0 ? 1 : -1) as -1 | 1;
            const sy = (py >= 0 ? 1 : -1) as -1 | 1;
            const sz = (pz >= 0 ? 1 : -1) as -1 | 1;

            // Verify outward unit normal
            const expectedNormal =
              face === 'left'
                ? [1, 0, 0]
                : face === 'right'
                  ? [-1, 0, 0]
                  : face === 'top'
                    ? [0, 1, 0]
                    : face === 'bottom'
                      ? [0, -1, 0]
                      : face === 'front'
                        ? [0, 0, 1]
                        : [0, 0, -1];
            assert.deepEqual(
              [nrm.getX(k), nrm.getY(k), nrm.getZ(k)],
              expectedNormal,
              `Normal mismatch for ${model} ${layer} ${part}:${face}`,
            );

            // Verify exact UV corner -> texture pixel round-trip
            const [uNorm, vNorm] = corners[v];
            const u = uNorm ? u1 : u0;
            const vt = vNorm ? v1 : v0;
            const hit = atlasUvToSkinPixel(layout, part, face, u, vt);
            assert.ok(hit, `Missing hit for ${model} ${layer} ${part}:${face}`);

            const [ex, ey] = expectedTexCorner(face, sx, sy, sz);
            assert.deepEqual(
              hit,
              {
                x: rect.x + (ex ? rect.w - 1 : 0),
                y: rect.y + (ey ? rect.h - 1 : 0),
              },
              `Orientation mismatch for ${model} ${layer} ${part}:${face} v${v} (${px},${py},${pz})`,
            );
          }
        }
        geom.dispose();
      }
    }
  }

  assert.equal(isFaceVFlipped('bottom'), true);
  assert.equal(isFaceVFlipped('top'), false);
  assert.equal(isFaceVFlipped('front'), false);
  assert.equal(isFaceVFlipped('back'), false);
  assert.equal(isFaceVFlipped('left'), false);
  assert.equal(isFaceVFlipped('right'), false);
});

test('Brush cursor aligns with exact rendered texel corners across all 6 faces (including V-flipped bottom)', () => {
  const px = 1 / 16;
  const parts: BodyPartId[] = ['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg'];

  for (const model of MODELS) {
    for (const part of parts) {
      const dims = getPartDimensions(part, model);
      const boxW = dims.width * px;
      const boxH = dims.height * px;
      const boxD = dims.depth * px;

      for (const face of ALL_FACES) {
        const rect = getPartFaceRect(part, 'base', face, model, '64x64')!;
        const testCorners: Array<[number, number]> = [
          [0, 0],
          [rect.w - 1, 0],
          [0, rect.h - 1],
          [rect.w - 1, rect.h - 1],
        ];

        for (const [lx, ly] of testCorners) {
          const overlay = computeBrushFaceOverlay(
            boxW,
            boxH,
            boxD,
            face,
            rect.w,
            rect.h,
            lx,
            ly,
            1,
            0,
          );
          const [cx, cy, cz] = overlay.center;
          const sx = (cx >= 0 ? 1 : -1) as -1 | 1;
          const sy = (cy >= 0 ? 1 : -1) as -1 | 1;
          const sz = (cz >= 0 ? 1 : -1) as -1 | 1;
          const [ex, ey] = expectedTexCorner(face, sx, sy, sz);
          assert.deepEqual(
            [lx === 0 ? 0 : 1, ly === 0 ? 0 : 1],
            [ex, ey],
            `Brush cursor mismatch on ${model} ${part}:${face} at (${lx},${ly}) -> (${cx},${cy},${cz})`,
          );
        }
      }
    }
  }
});

test('Legacy 64x32 to 64x64 upgrade mirrors limbs horizontally while preserving top/bottom back-to-front orientation', () => {
  for (const model of MODELS) {
    const base32 = createEmptyLayerBuffer('64x32');
    const outer32 = createEmptyLayerBuffer('64x32');

    // Mark rightArm:bottom top-left (right, back) = red, bottom-right (left, front) = blue
    const raBot = getPartFaceRect('rightArm', 'base', 'bottom', model, '64x32')!;
    setPixel(base32, '64x32', raBot.x, raBot.y, { r: 255, g: 0, b: 0, a: 255 });
    setPixel(base32, '64x32', raBot.x + raBot.w - 1, raBot.y + raBot.h - 1, {
      r: 0,
      g: 0,
      b: 255,
      a: 255,
    });

    // Mark rightArm:right top-left (back, top) = green
    const raRight = getPartFaceRect('rightArm', 'base', 'right', model, '64x32')!;
    setPixel(base32, '64x32', raRight.x, raRight.y, { r: 0, g: 255, b: 0, a: 255 });

    const upgraded = upgradeLegacyToModern(base32, outer32, model);

    // leftArm:bottom mirrors horizontally (lx flipped) while preserving ly (back vs front)
    const laBot = getPartFaceRect('leftArm', 'base', 'bottom', model, '64x64')!;
    assert.deepEqual(getPixel(upgraded.base, '64x64', laBot.x + laBot.w - 1, laBot.y), {
      r: 255,
      g: 0,
      b: 0,
      a: 255,
    });
    assert.deepEqual(getPixel(upgraded.base, '64x64', laBot.x, laBot.y + laBot.h - 1), {
      r: 0,
      g: 0,
      b: 255,
      a: 255,
    });

    // rightArm:right maps onto leftArm:left mirrored horizontally
    const laLeft = getPartFaceRect('leftArm', 'base', 'left', model, '64x64')!;
    assert.deepEqual(getPixel(upgraded.base, '64x64', laLeft.x + laLeft.w - 1, laLeft.y), {
      r: 0,
      g: 255,
      b: 0,
      a: 255,
    });
  }
});
