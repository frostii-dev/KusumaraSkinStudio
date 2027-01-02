import test from 'node:test';
import assert from 'node:assert/strict';
import { clearDrawConstraintCache, getDrawConstraintMask } from './drawConstraint';
import { applyPixelsToBuffer, expandWithSymmetry, type PaintContext } from './PaintingEngine';
import { createEmptyLayerBuffer, SKIN_WIDTH } from './SkinTexture';
import type { PixelChange, RGBA } from '../types/skin';

const RED: RGBA = { r: 255, g: 0, b: 0, a: 255 };

function ctx(buffer: Uint8ClampedArray, drawMask: Uint8Array | null, model: 'classic' | 'slim' = 'classic'): PaintContext {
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

function undo(buffer: Uint8ClampedArray, changes: PixelChange[]) {
  for (const c of changes) {
    const i = c.index * 4;
    buffer[i] = c.oldR;
    buffer[i + 1] = c.oldG;
    buffer[i + 2] = c.oldB;
    buffer[i + 3] = c.oldA;
  }
}

test('large partial-opacity stroke across a UV boundary never writes blocked pixels', () => {
  clearDrawConstraintCache();
  const mask = getDrawConstraintMask('skin-regions', 'classic', '64x64', 'base', null)!;
  const buffer = createEmptyLayerBuffer('64x64');
  buffer.fill(128);
  // Stroke centered on the top edge of the head (y=8), radius covers the unused gap above
  const changes = new Map<number, PixelChange>();
  const c = ctx(buffer, mask);
  for (const p of [{ x: 12, y: 8 }, { x: 14, y: 7 }]) {
    applyPixelsToBuffer(expandWithSymmetry(p.x, p.y, 9, c), RED, 0.5, false, c, changes);
  }
  assert.ok(changes.size > 0, 'some pixels were drawable and changed');
  for (const c of changes.values()) {
    assert.equal(mask[c.index], 1, `pixel ${c.index} is inside a UV region`);
  }
  // Blocked gap row stays untouched
  assert.equal(buffer[(0 * SKIN_WIDTH + 12) * 4 + 3], 128);
});

test('switching from Skin Regions to Unrestricted changes which pixels are allowed', () => {
  clearDrawConstraintCache();
  const restricted = getDrawConstraintMask('skin-regions', 'classic', '64x64', 'base', null)!;
  const unrestricted = getDrawConstraintMask('unrestricted', 'classic', '64x64', 'base', null);
  const buf1 = createEmptyLayerBuffer('64x64');
  const buf2 = createEmptyLayerBuffer('64x64');
  const pts = [{ x: 0, y: 0 }];
  applyPixelsToBuffer(pts, RED, 1, false, ctx(buf1, restricted), new Map());
  applyPixelsToBuffer(pts, RED, 1, false, ctx(buf2, unrestricted), new Map());
  assert.equal(buf1[3], 0, 'blocked in Skin Regions');
  assert.equal(buf2[3], 255, 'allowed in Off');
});

test('undo restores the exact pre-stroke buffer, including around masked edges (slim)', () => {
  clearDrawConstraintCache();
  const mask = getDrawConstraintMask('skin-regions', 'slim', '64x64', 'base', null)!;
  const buffer = createEmptyLayerBuffer('64x64');
  buffer.fill(90);
  const before = new Uint8ClampedArray(buffer);
  const changes = new Map<number, PixelChange>();
  const c = ctx(buffer, mask, 'slim');
  for (const p of [{ x: 46, y: 20 }, { x: 47, y: 21 }]) {
    applyPixelsToBuffer(expandWithSymmetry(p.x, p.y, 7, c), RED, 0.5, false, c, changes);
  }
  const list = Array.from(changes.values());
  assert.ok(list.length > 0);
  undo(buffer, list);
  assert.deepEqual(buffer, before);
});

test('erasing with the mask on changes only allowed alpha', () => {
  clearDrawConstraintCache();
  const mask = getDrawConstraintMask('skin-regions', 'classic', '64x64', 'base', null)!;
  const buffer = createEmptyLayerBuffer('64x64');
  buffer.fill(255);
  const changes = new Map<number, PixelChange>();
  applyPixelsToBuffer([{ x: 8, y: 8 }, { x: 0, y: 0 }], { r: 0, g: 0, b: 0, a: 0 }, 1, true, ctx(buffer, mask), changes);
  assert.equal(buffer[(8 * SKIN_WIDTH + 8) * 4 + 3], 0);
  assert.equal(buffer[3], 255, 'blocked gap pixel keeps alpha');
});
