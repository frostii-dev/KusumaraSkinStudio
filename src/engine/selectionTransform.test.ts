import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyLayerBuffer, getPixel, setPixel, SKIN_WIDTH } from './SkinTexture';
import {
  clearSelectionPixels,
  computeResizedTransform,
  computeRotatedTransformAngle,
  copySelectionToClipboard,
  createPasteTransformSession,
  createSelectionTransformSession,
  cutSelectionToClipboard,
  extractSelectionBoundarySegments,
  getTransformHandlePositions,
  hitTestTransformHandle,
  renderSelectionTransform,
} from './selectionTransform';
import type { SelectionRect } from '../types/skin';

test('Selection transform performs pixel-exact 90°, 180°, and 270° rotations without blurring or color drift', () => {
  const buf = createEmptyLayerBuffer('64x64');
  // Create an asymmetric 3x2 L-marker at (10, 10)
  // (10,10)=Red, (11,10)=Green, (12,10)=Blue
  // (10,11)=Yellow, (11,11)=transparent, (12,11)=transparent
  setPixel(buf, '64x64', 10, 10, { r: 255, g: 0, b: 0, a: 255 });
  setPixel(buf, '64x64', 11, 10, { r: 0, g: 255, b: 0, a: 255 });
  setPixel(buf, '64x64', 12, 10, { r: 0, g: 0, b: 255, a: 255 });
  setPixel(buf, '64x64', 10, 11, { r: 255, g: 255, b: 0, a: 255 });

  const sel: SelectionRect = { x: 10, y: 10, w: 3, h: 2 };
  const session = createSelectionTransformSession('layer-1', '64x64', buf, sel);
  assert.ok(session);

  // 90° CW => becomes 2x3 box centered around (11.5, 11) -> outX = round(11.5 - 1) = 11, outY = round(11 - 1.5) = 10
  // Original top row (R, G, B) rotates to right column top->bottom!
  // Original bottom-left (Yellow) rotates to top-left!
  const res90 = renderSelectionTransform(session, { ...session.transform, angleDeg: 90 });
  assert.deepEqual(res90.transformedSelection, { x: 11, y: 10, w: 2, h: 3 });
  assert.deepEqual(getPixel(res90.previewBuffer, '64x64', 12, 10), { r: 255, g: 0, b: 0, a: 255 });
  assert.deepEqual(getPixel(res90.previewBuffer, '64x64', 12, 11), { r: 0, g: 255, b: 0, a: 255 });
  assert.deepEqual(getPixel(res90.previewBuffer, '64x64', 12, 12), { r: 0, g: 0, b: 255, a: 255 });
  assert.deepEqual(getPixel(res90.previewBuffer, '64x64', 11, 10), { r: 255, g: 255, b: 0, a: 255 });
  // Original (10,10) was lifted out
  assert.equal(getPixel(res90.previewBuffer, '64x64', 10, 10).a, 0);

  // 180° => 3x2 box at (10, 10) reversed in both X and Y
  const res180 = renderSelectionTransform(session, { ...session.transform, angleDeg: 180 });
  assert.deepEqual(res180.transformedSelection, { x: 10, y: 10, w: 3, h: 2 });
  assert.deepEqual(getPixel(res180.previewBuffer, '64x64', 12, 11), { r: 255, g: 0, b: 0, a: 255 });
  assert.deepEqual(getPixel(res180.previewBuffer, '64x64', 10, 11), { r: 0, g: 0, b: 255, a: 255 });
  assert.deepEqual(getPixel(res180.previewBuffer, '64x64', 12, 10), { r: 255, g: 255, b: 0, a: 255 });

  // 270° CW (90° CCW) => 2x3 box; original top row (R,G,B) becomes left column bottom->top
  const res270 = renderSelectionTransform(session, { ...session.transform, angleDeg: 270 });
  assert.deepEqual(res270.transformedSelection, { x: 11, y: 10, w: 2, h: 3 });
  assert.deepEqual(getPixel(res270.previewBuffer, '64x64', 11, 12), { r: 255, g: 0, b: 0, a: 255 });
  assert.deepEqual(getPixel(res270.previewBuffer, '64x64', 11, 11), { r: 0, g: 255, b: 0, a: 255 });
  assert.deepEqual(getPixel(res270.previewBuffer, '64x64', 11, 10), { r: 0, g: 0, b: 255, a: 255 });
  assert.deepEqual(getPixel(res270.previewBuffer, '64x64', 12, 12), { r: 255, g: 255, b: 0, a: 255 });
});

test('Nearest-neighbor integer scaling, Flip H/V, and custom arbitrary angle preserve exact source colors', () => {
  const buf = createEmptyLayerBuffer('64x64');
  setPixel(buf, '64x64', 20, 20, { r: 10, g: 20, b: 30, a: 255 });
  setPixel(buf, '64x64', 21, 20, { r: 200, g: 210, b: 220, a: 255 });
  setPixel(buf, '64x64', 20, 21, { r: 100, g: 150, b: 200, a: 128 });
  setPixel(buf, '64x64', 21, 21, { r: 250, g: 50, b: 80, a: 255 });

  const session = createSelectionTransformSession('layer-1', '64x64', buf, {
    x: 20,
    y: 20,
    w: 2,
    h: 2,
  })!;

  // 2x scale -> 4x4 block with exact 2x2 pixel blocks and zero color mixing
  const scaled = renderSelectionTransform(session, {
    ...session.transform,
    width: 4,
    height: 4,
  });
  assert.deepEqual(scaled.transformedSelection, { x: 19, y: 19, w: 4, h: 4 });
  assert.deepEqual(getPixel(scaled.previewBuffer, '64x64', 19, 19), { r: 10, g: 20, b: 30, a: 255 });
  assert.deepEqual(getPixel(scaled.previewBuffer, '64x64', 20, 20), { r: 10, g: 20, b: 30, a: 255 });
  assert.deepEqual(getPixel(scaled.previewBuffer, '64x64', 21, 19), { r: 200, g: 210, b: 220, a: 255 });
  assert.deepEqual(getPixel(scaled.previewBuffer, '64x64', 22, 22), { r: 250, g: 50, b: 80, a: 255 });

  // Flip H + Flip V
  const flipped = renderSelectionTransform(session, {
    ...session.transform,
    flipH: true,
    flipV: true,
  });
  assert.deepEqual(getPixel(flipped.previewBuffer, '64x64', 20, 20), { r: 250, g: 50, b: 80, a: 255 });
  assert.deepEqual(getPixel(flipped.previewBuffer, '64x64', 21, 21), { r: 10, g: 20, b: 30, a: 255 });

  // Custom 33° rotation: every non-transparent pixel matches one of the 4 exact palette colors (no anti-aliasing!)
  const customAngle = renderSelectionTransform(session, {
    ...session.transform,
    width: 4,
    height: 4,
    angleDeg: 33,
  });
  const allowedR = new Set([10, 200, 100, 250]);
  for (let y = 16; y <= 26; y++) {
    for (let x = 16; x <= 26; x++) {
      const px = getPixel(customAngle.previewBuffer, '64x64', x, y);
      if (px.a > 0) {
        assert.ok(allowedR.has(px.r), `nearest-neighbor color ${px.r} must not be anti-aliased`);
      }
    }
  }
});

test('Irregular masks, transparent selections, and texture boundary clipping work in 64x64 and 64x32', () => {
  const buf = createEmptyLayerBuffer('64x32');
  // Put an excluded neighbor inside bounding box at (62, 30) and selected pixels at (61, 30), (61, 31)
  setPixel(buf, '64x32', 62, 30, { r: 12, g: 34, b: 56, a: 255 });
  setPixel(buf, '64x32', 61, 30, { r: 255, g: 0, b: 0, a: 255 });
  // (61, 31) stays transparent (alpha = 0) inside the irregular selection!

  const mask = new Uint8Array(SKIN_WIDTH * 32);
  mask[30 * SKIN_WIDTH + 61] = 1;
  mask[31 * SKIN_WIDTH + 61] = 1;
  mask[31 * SKIN_WIDTH + 62] = 1;
  const irregularSel: SelectionRect = { x: 61, y: 30, w: 2, h: 2, mask };

  const session = createSelectionTransformSession('layer-1', '64x32', buf, irregularSel)!;
  // Unmasked (62, 30) must remain intact in underlay!
  assert.deepEqual(getPixel(session.underlayBuffer, '64x32', 62, 30), { r: 12, g: 34, b: 56, a: 255 });

  // Move across right edge (x = 63+) and bottom edge (y = 32+) -> must clip cleanly without wrapping to x=0
  const clipped = renderSelectionTransform(session, {
    ...session.transform,
    centerX: session.transform.centerX + 2, // x = 61..62 -> x = 63..64 (64 clips!)
    centerY: session.transform.centerY,
  });

  // (63, 30) gets the moved red pixel; row 31 x=0 MUST stay empty (zero wrap-around!)
  assert.deepEqual(getPixel(clipped.previewBuffer, '64x32', 63, 30), { r: 255, g: 0, b: 0, a: 255 });
  assert.equal(getPixel(clipped.previewBuffer, '64x32', 0, 31).a, 0);
  // Excluded neighbor (62, 30) untouched!
  assert.deepEqual(getPixel(clipped.previewBuffer, '64x32', 62, 30), { r: 12, g: 34, b: 56, a: 255 });
  // Transparent pixels inside moved selection STILL remain selected in transformedSelection!
  assert.ok(clipped.transformedSelection);
  assert.equal(clipped.transformedSelection.mask?.[31 * SKIN_WIDTH + 63], 1);

  // Purely transparent selection boundary segments remain visible
  const transMask = new Uint8Array(SKIN_WIDTH * 32);
  transMask[5 * SKIN_WIDTH + 5] = 1;
  transMask[5 * SKIN_WIDTH + 6] = 1;
  const segments = extractSelectionBoundarySegments(
    { x: 5, y: 5, w: 2, h: 1, mask: transMask },
    '64x32',
  );
  assert.equal(segments.length, 4, 'transparent 2x1 selection produces complete perimeter segments');
});

test('Resize handles keep opposite anchor fixed and rotation handle hit-testing stays accurate across zooms', () => {
  const start = {
    centerX: 12,
    centerY: 12,
    width: 4,
    height: 4,
    angleDeg: 0,
    flipH: false,
    flipV: false,
  };
  // Original box spans [10..14] x [10..14]. Drag SE corner to (18, 16) -> NW (10, 10) stays pinned!
  const resized = computeResizedTransform(start, 'se', 18, 16, false);
  assert.equal(resized.width, 8);
  assert.equal(resized.height, 6);
  assert.equal(resized.centerX - resized.width / 2, 10);
  assert.equal(resized.centerY - resized.height / 2, 10);

  // Drag N edge only to y=8 -> S edge at y=14 stays pinned, width stays 4, height becomes 6!
  const resizedNorth = computeResizedTransform(start, 'n', 12, 8, false);
  assert.equal(resizedNorth.width, 4);
  assert.equal(resizedNorth.height, 6);
  assert.equal(resizedNorth.centerY + resizedNorth.height / 2, 14);

  // Hit-testing handles at zoom = 8x
  const zoom = 8;
  const pos = getTransformHandlePositions(start, zoom);
  assert.equal(
    hitTestTransformHandle(pos.handles.rotate.x, pos.handles.rotate.y, start, zoom),
    'rotate',
  );
  assert.equal(hitTestTransformHandle(pos.handles.nw.x, pos.handles.nw.y, start, zoom), 'nw');
  assert.equal(hitTestTransformHandle(12 * zoom, 12 * zoom, start, zoom), 'inside');
  assert.equal(hitTestTransformHandle(2 * zoom, 2 * zoom, start, zoom), null);

  // Rotation angle calculation + 15° snap
  const angle = computeRotatedTransformAngle(12, 12, 12, 8, 16, 12, 0, true);
  assert.equal(angle, 90);
});

test('Copy, Cut, Paste, and Clear selection pixels preserve underlay and single-step diffs', () => {
  const buf = createEmptyLayerBuffer('64x64');
  setPixel(buf, '64x64', 8, 8, { r: 100, g: 150, b: 200, a: 255 });
  setPixel(buf, '64x64', 9, 8, { r: 220, g: 110, b: 50, a: 255 });
  // Destination pixel already present on layer at (12, 12)
  setPixel(buf, '64x64', 12, 12, { r: 10, g: 10, b: 10, a: 255 });

  const sel: SelectionRect = { x: 8, y: 8, w: 2, h: 2 };
  const clip = copySelectionToClipboard('64x64', buf, sel)!;
  assert.equal(clip.width, 2);
  assert.equal(clip.height, 2);

  // Pasting as transform session does NOT overwrite (8,8) or erase (12,12) underlay around transparent paste cells
  const pasteSession = createPasteTransformSession('layer-1', '64x64', buf, clip);
  const movedPaste = renderSelectionTransform(pasteSession, {
    ...pasteSession.transform,
    centerX: 12, // lands on (11..12, 11..12), where (12, 12) corresponds to transparent paste cell (1,1)!
    centerY: 12,
  });
  // (12, 12) remains untouched because pasted cell (1,1) was transparent!
  assert.deepEqual(getPixel(movedPaste.previewBuffer, '64x64', 12, 12), { r: 10, g: 10, b: 10, a: 255 });
  // (11, 11) gets pasted pixel (0,0)
  assert.deepEqual(getPixel(movedPaste.previewBuffer, '64x64', 11, 11), { r: 100, g: 150, b: 200, a: 255 });

  // Cut clears source and produces undoable PixelChanges
  const cutRes = cutSelectionToClipboard('64x64', buf, sel)!;
  assert.equal(cutRes.changes.length, 2);
  assert.equal(getPixel(buf, '64x64', 8, 8).a, 0);

  // Clear selection pixels
  setPixel(buf, '64x64', 8, 8, { r: 55, g: 66, b: 77, a: 255 });
  const cleared = clearSelectionPixels('64x64', buf, sel);
  assert.equal(cleared.length, 1);
  assert.equal(getPixel(buf, '64x64', 8, 8).a, 0);
});
