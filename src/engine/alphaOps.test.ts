import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countMakeOpaqueCandidates,
  makeTranslucentPixelsOpaque,
} from './alphaOps';
import { makeOpaqueAlpha } from './alphaRule';
import { applyAdjustmentLayerToBuffer, createFullBlackMask, createFullWhiteMask } from './adjustmentCompositor';
import { createEmptyLayerBuffer, SKIN_WIDTH } from './SkinTexture';
import type { SelectionRect, SkinLayer } from '../types/skin';

function setPixel(buf: Uint8ClampedArray, x: number, y: number, r: number, g: number, b: number, a: number) {
  const i = (y * SKIN_WIDTH + x) * 4;
  buf[i] = r;
  buf[i + 1] = g;
  buf[i + 2] = b;
  buf[i + 3] = a;
}

function px(buf: Uint8ClampedArray, x: number, y: number) {
  const i = (y * SKIN_WIDTH + x) * 4;
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
}

test('makeOpaqueAlpha converts 1..254 to 255 and leaves 0 and 255 alone', () => {
  assert.equal(makeOpaqueAlpha(0), 0);
  assert.equal(makeOpaqueAlpha(1), 255);
  assert.equal(makeOpaqueAlpha(128), 255);
  assert.equal(makeOpaqueAlpha(254), 255);
  assert.equal(makeOpaqueAlpha(255), 255);
});

test('mask weight scales the alpha change and weight 0 keeps alpha', () => {
  assert.equal(makeOpaqueAlpha(100, 0), 100);
  assert.equal(makeOpaqueAlpha(100, 0.5), 178);
  assert.equal(makeOpaqueAlpha(100, 1), 255);
});

test('translucent pixels become opaque, RGB is preserved, transparent pixels stay transparent', () => {
  const buf = createEmptyLayerBuffer('64x64');
  setPixel(buf, 8, 8, 10, 20, 30, 128);
  setPixel(buf, 9, 8, 40, 50, 60, 0);
  setPixel(buf, 10, 8, 70, 80, 90, 255);
  const changes = makeTranslucentPixelsOpaque(buf, { format: '64x64' });
  assert.deepEqual(px(buf, 8, 8), [10, 20, 30, 255]);
  assert.deepEqual(px(buf, 9, 8), [40, 50, 60, 0], 'alpha 0 keeps its stored RGB and alpha');
  assert.deepEqual(px(buf, 10, 8), [70, 80, 90, 255]);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].oldA, 128);
  assert.equal(changes[0].newA, 255);
});

test('countMakeOpaqueCandidates matches applied changes and does not mutate', () => {
  const buf = createEmptyLayerBuffer('64x64');
  setPixel(buf, 1, 1, 1, 2, 3, 1);
  setPixel(buf, 2, 1, 1, 2, 3, 254);
  setPixel(buf, 3, 1, 1, 2, 3, 0);
  const snapshot = new Uint8ClampedArray(buf);
  const count = countMakeOpaqueCandidates(buf, { format: '64x64' });
  assert.equal(count, 2);
  assert.deepEqual(buf, snapshot);
  assert.equal(makeTranslucentPixelsOpaque(buf, { format: '64x64' }).length, 2);
});

test('selection scope only changes pixels inside the selection', () => {
  const buf = createEmptyLayerBuffer('64x64');
  setPixel(buf, 4, 4, 9, 9, 9, 100);
  setPixel(buf, 20, 20, 9, 9, 9, 100);
  const selection: SelectionRect = { x: 0, y: 0, w: 10, h: 10 };
  makeTranslucentPixelsOpaque(buf, { format: '64x64', selection });
  assert.equal(px(buf, 4, 4)[3], 255);
  assert.equal(px(buf, 20, 20)[3], 100);
});

test('masked-out pixels keep their alpha (layer mask weight 0)', () => {
  const buf = createEmptyLayerBuffer('64x64');
  setPixel(buf, 5, 5, 1, 1, 1, 90);
  const mask = createFullBlackMask('64x64');
  makeTranslucentPixelsOpaque(buf, { format: '64x64', layerMask: mask });
  assert.equal(px(buf, 5, 5)[3], 90);
});

test('changes reverse cleanly for undo', () => {
  const buf = createEmptyLayerBuffer('64x64');
  setPixel(buf, 7, 7, 200, 100, 50, 30);
  const before = new Uint8ClampedArray(buf);
  const changes = makeTranslucentPixelsOpaque(buf, { format: '64x64' });
  for (const c of changes) {
    const i = c.index * 4;
    buf[i] = c.oldR;
    buf[i + 1] = c.oldG;
    buf[i + 2] = c.oldB;
    buf[i + 3] = c.oldA;
  }
  assert.deepEqual(buf, before);
});

test('non-destructive Alpha adjustment layer matches the raster rule and respects its mask', () => {
  const layer: SkinLayer = {
    id: 'adj',
    name: 'Make Opaque',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    type: 'adjustment',
    adjustmentType: 'alpha',
  };
  const buf = createEmptyLayerBuffer('64x64');
  setPixel(buf, 2, 2, 12, 34, 56, 64);
  setPixel(buf, 3, 2, 12, 34, 56, 0);
  applyAdjustmentLayerToBuffer(buf, layer as never, createFullWhiteMask('64x64'), '64x64');
  assert.deepEqual(px(buf, 2, 2), [12, 34, 56, 255]);
  assert.deepEqual(px(buf, 3, 2), [12, 34, 56, 0]);

  const masked = createEmptyLayerBuffer('64x64');
  setPixel(masked, 2, 2, 12, 34, 56, 64);
  applyAdjustmentLayerToBuffer(masked, layer as never, createFullBlackMask('64x64'), '64x64');
  assert.equal(px(masked, 2, 2)[3], 64);
});
