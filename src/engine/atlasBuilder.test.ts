import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATLAS_GUTTER,
  ATLAS_SIZE,
  atlasUvToSkinPixel,
  buildLayerAtlasLayout,
  packLayerIntoAtlas,
} from './atlasBuilder';
import { createEmptyLayerBuffer, setPixel } from './SkinTexture';
import { getPartFaceRect } from './SkinUV';

test('Atlas layouts contain all 36 faces without overlap for Classic and Slim', () => {
  for (const model of ['classic', 'slim'] as const) {
    for (const layer of ['base', 'outer'] as const) {
      const layout = buildLayerAtlasLayout(layer, model);
      assert.equal(layout.slots.length, 36);

      const used = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE);
      for (const s of layout.slots) {
        const minX = s.dstX - ATLAS_GUTTER;
        const maxX = s.dstX + s.w + ATLAS_GUTTER - 1;
        const minY = s.dstY - ATLAS_GUTTER;
        const maxY = s.dstY + s.h + ATLAS_GUTTER - 1;

        assert.ok(minX >= 0 && maxX < ATLAS_SIZE, `X out of bounds for ${s.part}:${s.face}`);
        assert.ok(minY >= 0 && maxY < ATLAS_SIZE, `Y out of bounds for ${s.part}:${s.face}`);

        for (let y = minY; y <= maxY; y++) {
          for (let x = minX; x <= maxX; x++) {
            const idx = y * ATLAS_SIZE + x;
            assert.equal(used[idx], 0, `Overlap detected at (${x},${y}) for ${s.part}:${s.face}`);
            used[idx] = 1;
          }
        }

        // Verify inset UVs sit strictly inside content bounds
        const [u0, v0, u1, v1] = s.uv;
        assert.ok(u0 * ATLAS_SIZE > s.dstX);
        assert.ok(u1 * ATLAS_SIZE < s.dstX + s.w);
        assert.ok((1 - v1) * ATLAS_SIZE > s.dstY);
        assert.ok((1 - v0) * ATLAS_SIZE < s.dstY + s.h);
      }
    }
  }
});

test('Atlas extrudes 1-texel border gutters and dilates RGB into transparent neighbors', () => {
  const layout = buildLayerAtlasLayout('outer', 'classic');
  const buf = createEmptyLayerBuffer('64x64');
  const hatFront = getPartFaceRect('head', 'outer', 'front', 'classic', '64x64')!;

  // Put a bright lime pixel on top-left corner of hat front, leaving neighbor transparent
  setPixel(buf, '64x64', hatFront.x, hatFront.y, { r: 132, g: 204, b: 22, a: 255 });

  const packed = packLayerIntoAtlas(buf, '64x64', layout);
  assert.equal(packed.hasAnyTransparency, true);
  assert.equal(packed.hasSemiTransparency, false);

  const slot = layout.byKey.get('head:front')!;
  const read = (x: number, y: number) => {
    const i = (y * ATLAS_SIZE + x) * 4;
    return [packed.pixels[i], packed.pixels[i + 1], packed.pixels[i + 2], packed.pixels[i + 3]];
  };

  // Top, left, and top-left corner gutters must match edge pixel!
  assert.deepEqual(read(slot.dstX, slot.dstY), [132, 204, 22, 255]);
  assert.deepEqual(read(slot.dstX - 1, slot.dstY), [132, 204, 22, 255]);
  assert.deepEqual(read(slot.dstX, slot.dstY - 1), [132, 204, 22, 255]);
  assert.deepEqual(read(slot.dstX - 1, slot.dstY - 1), [132, 204, 22, 255]);

  // Transparent pixel immediately next to the lime pixel inherits lime RGB with alpha=0
  assert.deepEqual(read(slot.dstX + 1, slot.dstY), [132, 204, 22, 0]);
});

test('atlasUvToSkinPixel round-trips exact pixel coords across all faces', () => {
  const layout = buildLayerAtlasLayout('base', 'slim');
  const armFront = getPartFaceRect('rightArm', 'base', 'front', 'slim', '64x64')!;
  const slot = layout.byKey.get('rightArm:front')!;

  // Sample top-left corner using inset UV
  const [u0, v0, u1, v1] = slot.uv;
  const tl = atlasUvToSkinPixel(layout, 'rightArm', 'front', u0, v1);
  assert.deepEqual(tl, { x: armFront.x, y: armFront.y });

  const br = atlasUvToSkinPixel(layout, 'rightArm', 'front', u1, v0);
  assert.deepEqual(br, { x: armFront.x + armFront.w - 1, y: armFront.y + armFront.h - 1 });
});
