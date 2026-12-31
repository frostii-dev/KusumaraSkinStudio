import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LIGHTING_SETTINGS,
  DEFAULT_MIRROR_SETTINGS,
  DEFAULT_VIEWPORT_SETTINGS,
} from './defaults';
import { createBlankSkinBuffers, getPixel } from './SkinTexture';
import { getPartFaceRect } from './SkinUV';

test('fresh session defaults satisfy mirror OFF, flat lighting, and 3D pixel grid OFF', () => {
  assert.equal(DEFAULT_MIRROR_SETTINGS.enabled, false);
  assert.equal(DEFAULT_LIGHTING_SETTINGS.preset, 'flat');
  assert.equal(DEFAULT_VIEWPORT_SETTINGS.showPixelGrid3d, false);
  assert.ok(
    DEFAULT_VIEWPORT_SETTINGS.pixelGridOpacity3d > 0 &&
      DEFAULT_VIEWPORT_SETTINGS.pixelGridOpacity3d <= 1,
  );
});

test('createBlankSkinBuffers transparent leaves both layers completely empty', () => {
  const { base, outer } = createBlankSkinBuffers('classic', '64x64', 'transparent');
  assert.equal(base.length, 64 * 64 * 4);
  assert.equal(outer.length, 64 * 64 * 4);
  assert.equal(base.some((v) => v !== 0), false);
  assert.equal(outer.some((v) => v !== 0), false);
});

test('createBlankSkinBuffers mannequin fills all base faces and keeps outer transparent for Classic & Slim', () => {
  for (const model of ['classic', 'slim'] as const) {
    const { base, outer } = createBlankSkinBuffers(model, '64x64', 'mannequin');
    assert.equal(outer.some((v) => v !== 0), false);

    const headFront = getPartFaceRect('head', 'base', 'front', model, '64x64')!;
    const armFront = getPartFaceRect('leftArm', 'base', 'front', model, '64x64')!;
    assert.equal(armFront.w, model === 'slim' ? 3 : 4);

    const headPx = getPixel(base, '64x64', headFront.x, headFront.y);
    const armPx = getPixel(base, '64x64', armFront.x + armFront.w - 1, armFront.y + armFront.h - 1);
    assert.equal(headPx.a, 255);
    assert.deepEqual(headPx, armPx);
  }
});

test('createBlankSkinBuffers 64x32 respects legacy buffer size', () => {
  const { base, outer } = createBlankSkinBuffers('classic', '64x32', 'mannequin');
  assert.equal(base.length, 64 * 32 * 4);
  assert.equal(outer.length, 64 * 32 * 4);
  assert.equal(outer.some((v) => v !== 0), false);
});
