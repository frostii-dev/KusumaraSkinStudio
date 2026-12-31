import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findUVRectAt,
  getMirroredPixels,
  getPartDimensions,
  getPartFaceRect,
  getSkinUVRects,
} from './SkinUV';
import {
  clearBuffer,
  compositeLayers,
  createEmptyLayerBuffer,
  getPixel,
  setPixel,
  upgradeLegacyToModern,
} from './SkinTexture';
import {
  applyHistoryChanges,
  applyPixelsToBuffer,
  floodFillBuffer,
  getLinePixels,
  getRectPixels,
  translateRegion,
} from './PaintingEngine';
import { HistoryManager } from './HistoryManager';
import { blendSourceOver, hexToRgba, hsvToRgb, rgbToHex, rgbToHsv } from './colorUtils';
import type { PixelChange } from '../types/skin';

test('Classic vs Slim arm dimensions match Minecraft Java Edition spec', () => {
  assert.deepEqual(getPartDimensions('rightArm', 'classic'), { width: 4, height: 12, depth: 4 });
  assert.deepEqual(getPartDimensions('rightArm', 'slim'), { width: 3, height: 12, depth: 4 });
  assert.deepEqual(getPartDimensions('leftArm', 'slim'), { width: 3, height: 12, depth: 4 });
  assert.deepEqual(getPartDimensions('head', 'classic'), { width: 8, height: 8, depth: 8 });
  assert.deepEqual(getPartDimensions('body', 'classic'), { width: 8, height: 12, depth: 4 });
});

test('64x64 UV layout includes all 12 boxes (6 base + 6 outer) with non-overlapping bounds', () => {
  const rects = getSkinUVRects('classic', '64x64');
  assert.equal(rects.length, 72); // 12 parts * 6 faces

  const slimFront = getPartFaceRect('rightArm', 'base', 'front', 'slim', '64x64');
  assert.deepEqual(
    { x: slimFront?.x, y: slimFront?.y, w: slimFront?.w, h: slimFront?.h },
    { x: 44, y: 20, w: 3, h: 12 },
  );

  const headFront = findUVRectAt(10, 10, 'classic', '64x64', 'base');
  assert.equal(headFront?.part, 'head');
  assert.equal(headFront?.face, 'front');
  assert.equal(headFront?.layer, 'base');

  const hatFront = findUVRectAt(42, 10, 'classic', '64x64', 'outer');
  assert.equal(hatFront?.part, 'head');
  assert.equal(hatFront?.face, 'front');
  assert.equal(hatFront?.layer, 'outer');
});

test('64x32 legacy UV layout omits left limb and outer body/limb regions', () => {
  const rects = getSkinUVRects('classic', '64x32');
  assert.equal(rects.length, 30); // 5 boxes * 6 faces
  assert.equal(getPartFaceRect('leftArm', 'base', 'front', 'classic', '64x32'), null);
  assert.equal(getPartFaceRect('body', 'outer', 'front', 'classic', '64x32'), null);
  assert.ok(getPartFaceRect('head', 'outer', 'front', 'classic', '64x32'));
});

test('Mirror symmetry maps Head self-symmetry and RightArm <-> LeftArm cross-symmetry', () => {
  // Head front left edge (8, 8) mirrors to (15, 8)
  const headMirror = getMirroredPixels(8, 8, 'classic', '64x64', 'base', true, false);
  assert.deepEqual(headMirror, [
    { x: 8, y: 8 },
    { x: 15, y: 8 },
  ]);

  // Right arm front (44, 20) mirrors to Left arm front (39, 52)
  const armMirror = getMirroredPixels(44, 20, 'classic', '64x64', 'base', true, false);
  assert.equal(armMirror.length, 2);
  assert.deepEqual(armMirror[1], { x: 39, y: 52 });

  // Right arm outer side (40, 20) mirrors to Left arm inner-opposite left face (43, 52)
  const sideMirror = getMirroredPixels(40, 20, 'classic', '64x64', 'base', true, false);
  assert.deepEqual(sideMirror[1], { x: 43, y: 52 });
});

test('Bresenham line and rectangle algorithms produce exact pixel coordinates', () => {
  const line = getLinePixels(0, 0, 3, 3);
  assert.deepEqual(line, [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 2 },
    { x: 3, y: 3 },
  ]);

  const outline = getRectPixels(1, 1, 3, 3, false);
  assert.equal(outline.length, 8);
  assert.equal(outline.some((p) => p.x === 2 && p.y === 2), false);

  const filled = getRectPixels(1, 1, 3, 3, true);
  assert.equal(filled.length, 9);
});

test('Flood fill respects tolerance and selection boundaries', () => {
  const buffer = createEmptyLayerBuffer('64x64');
  // Paint a 4x4 block of slightly varying colors inside head front
  for (let y = 8; y < 12; y++) {
    for (let x = 8; x < 12; x++) {
      setPixel(buffer, '64x64', x, y, { r: 100 + (x - 8), g: 120, b: 130, a: 255 });
    }
  }

  const changes = floodFillBuffer(
    8,
    8,
    { r: 132, g: 204, b: 22, a: 255 },
    1,
    10,
    {
      buffer,
      format: '64x64',
      model: 'classic',
      layer: 'base',
      mirror: { enabled: false, horizontal: true, vertical: false },
      selection: { x: 8, y: 8, w: 2, h: 4 },
    },
  );

  // Selection width=2, height=4 -> strictly 8 pixels changed
  assert.equal(changes.length, 8);
  assert.deepEqual(getPixel(buffer, '64x64', 8, 8), { r: 132, g: 204, b: 22, a: 255 });
  assert.equal(getPixel(buffer, '64x64', 10, 8).r, 102);
});

test('Layer compositing blends outer layer opacity properly over base', () => {
  const base = createEmptyLayerBuffer('64x64');
  const outer = createEmptyLayerBuffer('64x64');
  setPixel(base, '64x64', 0, 0, { r: 0, g: 0, b: 0, a: 255 });
  setPixel(outer, '64x64', 0, 0, { r: 200, g: 100, b: 50, a: 255 });

  const comp = compositeLayers(base, outer, '64x64', {
    baseVisible: true,
    baseOpacity: 1,
    outerVisible: true,
    outerOpacity: 0.5,
  });

  const px = getPixel(comp, '64x64', 0, 0);
  assert.equal(px.r, 100);
  assert.equal(px.g, 50);
  assert.equal(px.b, 25);
  assert.equal(px.a, 255);

  const hiddenOuter = compositeLayers(base, outer, '64x64', {
    baseVisible: true,
    baseOpacity: 1,
    outerVisible: false,
    outerOpacity: 1,
  });
  assert.deepEqual(getPixel(hiddenOuter, '64x64', 0, 0), { r: 0, g: 0, b: 0, a: 255 });
});

test('HistoryManager handles undo, redo, branch truncation, and buffer restoration', () => {
  const buffer = createEmptyLayerBuffer('64x64');
  const history = new HistoryManager(5);
  const ctx = {
    buffer,
    format: '64x64' as const,
    model: 'classic' as const,
    layer: 'base' as const,
    mirror: { enabled: false, horizontal: true, vertical: false },
    selection: null,
  };

  // Stroke 1: paint red at (8,8)
  const map1 = new Map<number, PixelChange>();
  applyPixelsToBuffer([{ x: 8, y: 8 }], { r: 255, g: 0, b: 0, a: 255 }, 1, false, ctx, map1);
  history.push('Stroke 1', 'base', Array.from(map1.values()));

  // Stroke 2: paint lime at (8,8)
  const map2 = new Map<number, PixelChange>();
  applyPixelsToBuffer([{ x: 8, y: 8 }], { r: 132, g: 204, b: 22, a: 255 }, 1, false, ctx, map2);
  history.push('Stroke 2', 'base', Array.from(map2.values()));

  assert.equal(history.getCounts().undoCount, 2);
  assert.equal(getPixel(buffer, '64x64', 8, 8).g, 204);

  // Undo Stroke 2
  const u1 = history.undo();
  assert.ok(u1 && u1.kind === 'pixels');
  applyHistoryChanges(buffer, u1.changes, 'undo');
  assert.equal(getPixel(buffer, '64x64', 8, 8).r, 255);
  assert.equal(history.getCounts().redoCount, 1);

  // Redo Stroke 2
  const r1 = history.redo();
  assert.ok(r1 && r1.kind === 'pixels');
  applyHistoryChanges(buffer, r1.changes, 'redo');
  assert.equal(getPixel(buffer, '64x64', 8, 8).g, 204);

  // Undo then push a new branch -> redo count clears to 0
  history.undo();
  const map3 = new Map<number, PixelChange>();
  applyPixelsToBuffer([{ x: 9, y: 9 }], { r: 0, g: 0, b: 255, a: 255 }, 1, false, ctx, map3);
  history.push('Stroke 3', 'base', Array.from(map3.values()));
  assert.equal(history.getCounts().redoCount, 0);
});

test('Color utilities round-trip cleanly', () => {
  const rgba = hexToRgba('#84cc16');
  assert.equal(rgbToHex(rgba.r, rgba.g, rgba.b), '#84cc16');
  const hsv = rgbToHsv(rgba.r, rgba.g, rgba.b);
  const back = hsvToRgb(hsv.h, hsv.s, hsv.v);
  assert.ok(Math.abs(back.r - rgba.r) <= 1);
  assert.ok(Math.abs(back.g - rgba.g) <= 1);
  assert.ok(Math.abs(back.b - rgba.b) <= 1);
  const blended = blendSourceOver({ r: 0, g: 0, b: 0, a: 0 }, { r: 255, g: 0, b: 0, a: 255 }, 0.5);
  assert.equal(blended.r, 255);
  assert.ok(blended.a >= 127 && blended.a <= 128);
});

test('Translate region moves pixels accurately and upgradeLegacyToModern populates left limbs', () => {
  const src = createEmptyLayerBuffer('64x32');
  const outer = createEmptyLayerBuffer('64x32');
  setPixel(src, '64x32', 44, 20, { r: 255, g: 100, b: 50, a: 255 });
  const upgraded = upgradeLegacyToModern(src, outer, 'classic');
  assert.deepEqual(getPixel(upgraded.base, '64x64', 39, 52), { r: 255, g: 100, b: 50, a: 255 });

  const target = createEmptyLayerBuffer('64x64');
  const snap = createEmptyLayerBuffer('64x64');
  setPixel(snap, '64x64', 10, 10, { r: 20, g: 200, b: 80, a: 255 });
  const changes = translateRegion(snap, target, '64x64', { x: 10, y: 10, w: 1, h: 1 }, 2, 1);
  assert.equal(changes.length, 2);
  assert.equal(getPixel(target, '64x64', 10, 10).a, 0);
  assert.deepEqual(getPixel(target, '64x64', 12, 11), { r: 20, g: 200, b: 80, a: 255 });

  clearBuffer(target);
  assert.equal(getPixel(target, '64x64', 12, 11).a, 0);
});
