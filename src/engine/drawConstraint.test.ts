import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearDrawConstraintCache,
  getDrawConstraintMask,
} from './drawConstraint';
import {
  applyPixelsToBuffer,
  expandWithSymmetry,
  floodFillBuffer,
  type PaintContext,
} from './PaintingEngine';
import { getSkinUVRects } from './SkinUV';
import { SKIN_WIDTH, getSkinHeight, createEmptyLayerBuffer } from './SkinTexture';
import type { RGBA } from '../types/skin';

const RED: RGBA = { r: 255, g: 0, b: 0, a: 255 };

function ctxFor(
  buffer: Uint8ClampedArray,
  drawMask: Uint8Array | null,
  model: 'classic' | 'slim' = 'classic',
): PaintContext {
  return {
    buffer,
    format: '64x64',
    model,
    layer: 'base',
    mirror: { enabled: false, horizontal: false, vertical: false },
    selection: null,
    bodyPartRestriction: null,
    drawMask,
  };
}

test('skin-regions mask is the union of base UV rects (classic 64x64)', () => {
  clearDrawConstraintCache();
  const mask = getDrawConstraintMask('skin-regions', 'classic', '64x64', 'base', null)!;
  assert.equal(mask.length, SKIN_WIDTH * 64);
  // Head front face (base) is drawable, the unused gap at (0,0) is not
  assert.equal(mask[10 * SKIN_WIDTH + 10], 1);
  assert.equal(mask[0], 0);
  // Every covered pixel belongs to a UV rect and every rect pixel is covered
  let covered = 0;
  for (const r of getSkinUVRects('classic', '64x64', 'base')) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        assert.equal(mask[y * SKIN_WIDTH + x], 1, `rect pixel ${x},${y}`);
      }
    }
    covered += r.w * r.h;
  }
  assert.equal(mask.reduce((a, b) => a + b, 0), covered);
});

test('classic and slim arms produce different drawable regions', () => {
  clearDrawConstraintCache();
  const classic = getDrawConstraintMask('skin-regions', 'classic', '64x64', 'base', null)!;
  const slim = getDrawConstraintMask('skin-regions', 'slim', '64x64', 'base', null)!;
  const count = (m: Uint8Array) => m.reduce((a, b) => a + b, 0);
  // Slim arms are 3px wide instead of 4px, so the arm regions cover fewer texels
  assert.ok(count(classic) > count(slim));
  // The slim mask is exactly the union of slim UV rects (no classic-width leftovers)
  const slimRects = getSkinUVRects('slim', '64x64', 'base');
  const slimCovered = new Uint8Array(classic.length);
  for (const r of slimRects) {
    for (let y = r.y; y < r.y + r.h; y++) slimCovered.fill(1, y * SKIN_WIDTH + r.x, y * SKIN_WIDTH + r.x + r.w);
  }
  assert.deepEqual(slim, slimCovered);
});

test('outer layer mask only includes outer rects', () => {
  clearDrawConstraintCache();
  const outer = getDrawConstraintMask('skin-regions', 'classic', '64x64', 'outer', null)!;
  // Base head front (8..15, 8..15) is not an outer region
  assert.equal(outer[10 * SKIN_WIDTH + 10], 0);
  // Outer head front (40..47, 8..15) is
  assert.equal(outer[10 * SKIN_WIDTH + 42], 1);
});

test('uv-region mask is limited to the chosen body part', () => {
  clearDrawConstraintCache();
  const head = getDrawConstraintMask('uv-region', 'classic', '64x64', 'base', 'head')!;
  assert.equal(head[10 * SKIN_WIDTH + 10], 1); // head front
  assert.equal(head[20 * SKIN_WIDTH + 20], 0); // body front
});

test('64x32 skins keep every drawable region inside the 32px texture height', () => {
  clearDrawConstraintCache();
  const mask = getDrawConstraintMask('skin-regions', 'classic', '64x32', 'base', null)!;
  assert.equal(mask.length, SKIN_WIDTH * getSkinHeight('64x32'));
  for (const r of getSkinUVRects('classic', '64x32', 'base')) {
    assert.ok(r.y + r.h <= getSkinHeight('64x32'), `${r.label} fits in 32px`);
  }
});

test('unrestricted mode returns no mask', () => {
  assert.equal(getDrawConstraintMask('unrestricted', 'classic', '64x64', 'base', null), null);
});

test('large brush stamps never write outside the constraint mask', () => {
  clearDrawConstraintCache();
  const mask = getDrawConstraintMask('skin-regions', 'classic', '64x64', 'base', null)!;
  const buffer = createEmptyLayerBuffer('64x64');
  const ctx = ctxFor(buffer, mask);
  // Brush centered on the head top boundary with size 8 covers pixels outside the regions
  const pts = expandWithSymmetry(8, 0, 8, ctx);
  assert.ok(pts.length > 0);
  for (const p of pts) assert.equal(mask[p.y * SKIN_WIDTH + p.x], 1);

  const changes = new Map();
  applyPixelsToBuffer(pts.concat([{ x: 0, y: 0 }]), RED, 1, false, ctx, changes);
  assert.equal(buffer[0 * 4 + 3], 0, 'blocked pixel at (0,0) stays transparent');
  for (const change of changes.values()) {
    assert.equal(mask[change.index], 1);
  }
});

test('erasing near a UV boundary leaves blocked pixels untouched', () => {
  clearDrawConstraintCache();
  const mask = getDrawConstraintMask('skin-regions', 'classic', '64x64', 'base', null)!;
  const buffer = createEmptyLayerBuffer('64x64');
  // Opaque everywhere, then erase across the boundary at x=0 (blocked gap)
  buffer.fill(200);
  const ctx = ctxFor(buffer, mask);
  const blockedIdx = 0;
  const before = buffer[blockedIdx * 4 + 3];
  applyPixelsToBuffer([{ x: 0, y: 0 }, { x: 8, y: 8 }], { r: 0, g: 0, b: 0, a: 0 }, 1, true, ctx, new Map());
  assert.equal(buffer[blockedIdx * 4 + 3], before);
  assert.equal(buffer[(8 * SKIN_WIDTH + 8) * 4 + 3], 0);
});

test('bucket fill does not leak through blocked pixels', () => {
  clearDrawConstraintCache();
  const mask = getDrawConstraintMask('skin-regions', 'classic', '64x64', 'base', null)!;
  const buffer = createEmptyLayerBuffer('64x64');
  // All pixels identical transparent: flood from the head front would spread across the whole
  // texture without the mask. With the mask it must stay inside drawable regions.
  const changes = floodFillBuffer(10, 10, RED, 1, 0, ctxFor(buffer, mask));
  assert.ok(changes.length > 0);
  for (const c of changes) assert.equal(mask[c.index], 1);
  // Gap pixel (0,0) is untouched
  assert.equal(buffer[3], 0);
});

test('no mask means unrestricted writes (existing behavior)', () => {
  const buffer = createEmptyLayerBuffer('64x64');
  const changes = new Map();
  applyPixelsToBuffer([{ x: 0, y: 0 }], RED, 1, false, ctxFor(buffer, null), changes);
  assert.equal(buffer[3], 255);
});
