import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyLayerBuffer, setPixel, SKIN_WIDTH } from './SkinTexture';
import {
  ellipseSelectionFromRect,
  growOrShrinkSelection,
  invertSelection,
  magicWandSelection,
} from './selectionOps';
import { countSelectedPixels } from './selectionTransform';

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

test('Elliptical selection covers the inscribed ellipse, not the full rectangle', () => {
  const sel = ellipseSelectionFromRect(rect(0, 0, 8, 8), '64x64');
  assert.ok(sel);
  const count = countSelectedPixels(sel, '64x64');
  // Circle area ≈ π·4² ≈ 50; the bounding square has 64 texels
  assert.ok(count < 64 && count > 40, `expected ~50 texels, got ${count}`);
  // Corners must be excluded, centre included
  assert.equal(sel.mask![0], 0);
  assert.equal(sel.mask![4 * SKIN_WIDTH + 4], 1);
});

test('Elliptical selection of a single texel selects that texel', () => {
  const sel = ellipseSelectionFromRect(rect(10, 10, 1, 1), '64x64');
  assert.ok(sel);
  assert.equal(countSelectedPixels(sel, '64x64'), 1);
});

test('Invert selection is an involution and covers the rest of the texture', () => {
  const sel = { x: 2, y: 2, w: 3, h: 3 };
  const inv = invertSelection(sel, '64x64');
  assert.ok(inv);
  assert.equal(countSelectedPixels(inv, '64x64'), 64 * 64 - 9);
  const back = invertSelection(inv, '64x64');
  assert.ok(back);
  assert.equal(countSelectedPixels(back, '64x64'), 9);
  assert.equal(back.x, 2);
  assert.equal(back.y, 2);
});

test('Inverting no selection selects the whole texture', () => {
  assert.equal(countSelectedPixels(invertSelection(null, '64x32'), '64x32'), 64 * 32);
});

test('Grow and shrink use a square element and stay within bounds', () => {
  const sel = rect(10, 10, 2, 2);
  const grown = growOrShrinkSelection(sel, '64x64', 1);
  assert.ok(grown);
  assert.equal(countSelectedPixels(grown, '64x64'), 16);
  assert.equal(grown.x, 9);
  assert.equal(grown.y, 9);

  const shrunk = growOrShrinkSelection(grown, '64x64', -1);
  assert.ok(shrunk);
  assert.equal(countSelectedPixels(shrunk, '64x64'), 4);
  assert.equal(shrunk.x, 10);
});

test('Shrinking a selection that is too thin to survive returns null', () => {
  assert.equal(growOrShrinkSelection(rect(10, 10, 2, 2), '64x64', -1), null);
  assert.equal(growOrShrinkSelection(null, '64x64', 3), null);
});

test('Growing clamps at the texture edge and shrinking erodes from the edge', () => {
  const corner = growOrShrinkSelection(rect(0, 0, 1, 1), '64x64', 2);
  assert.ok(corner);
  assert.equal(countSelectedPixels(corner, '64x64'), 9, 'grow stops at the canvas edge');

  // A 3x3 block in the corner loses the edge rows/columns that touch outside the canvas
  const edge = growOrShrinkSelection(rect(0, 0, 3, 3), '64x64', -1);
  assert.ok(edge);
  assert.equal(countSelectedPixels(edge, '64x64'), 1);
  assert.equal(edge.x, 1);
});

test('Magic Wand contiguous mode floods only connected matching texels', () => {
  const buf = createEmptyLayerBuffer('64x64');
  // Two separate red patches of the same color; only one is connected to the seed
  for (let x = 0; x < 4; x++) setPixel(buf, '64x64', x, 0, { r: 255, g: 0, b: 0, a: 255 });
  for (let x = 10; x < 14; x++) setPixel(buf, '64x64', x, 0, { r: 255, g: 0, b: 0, a: 255 });
  const sel = magicWandSelection(buf, '64x64', 0, 0, 0, true);
  assert.ok(sel);
  assert.equal(countSelectedPixels(sel, '64x64'), 4);
});

test('Magic Wand global mode selects every matching texel, including separate regions', () => {
  const buf = createEmptyLayerBuffer('64x64');
  for (let x = 0; x < 4; x++) setPixel(buf, '64x64', x, 0, { r: 255, g: 0, b: 0, a: 255 });
  for (let x = 10; x < 14; x++) setPixel(buf, '64x64', x, 0, { r: 255, g: 0, b: 0, a: 255 });
  const sel = magicWandSelection(buf, '64x64', 0, 0, 0, false);
  assert.ok(sel);
  assert.equal(countSelectedPixels(sel, '64x64'), 8);
});

test('Magic Wand tolerance widens the matched colour range', () => {
  const buf = createEmptyLayerBuffer('64x64');
  setPixel(buf, '64x64', 0, 0, { r: 100, g: 100, b: 100, a: 255 });
  setPixel(buf, '64x64', 1, 0, { r: 110, g: 100, b: 100, a: 255 }); // diff 10
  setPixel(buf, '64x64', 2, 0, { r: 160, g: 100, b: 100, a: 255 }); // diff 60
  assert.equal(countSelectedPixels(magicWandSelection(buf, '64x64', 0, 0, 0, true), '64x64'), 1);
  assert.equal(countSelectedPixels(magicWandSelection(buf, '64x64', 0, 0, 5, true), '64x64'), 2);
  assert.equal(countSelectedPixels(magicWandSelection(buf, '64x64', 0, 0, 30, true), '64x64'), 3);
});

test('Magic Wand on transparent areas and out-of-range seeds', () => {
  const buf = createEmptyLayerBuffer('64x32');
  // Entire empty texture is one transparent region
  assert.equal(countSelectedPixels(magicWandSelection(buf, '64x32', 5, 5, 0, true), '64x32'), 64 * 32);
  assert.equal(magicWandSelection(buf, '64x32', 64, 0, 0, true), null);
  assert.equal(magicWandSelection(buf, '64x32', 0, 32, 0, true), null);
});
