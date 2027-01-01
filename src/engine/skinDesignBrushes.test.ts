import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { LayerId, PixelChange, SkinFormat, SkinModelType } from '../types/skin';
import { applyHistoryChanges, type PaintContext } from './PaintingEngine';
import { createEmptyLayerBuffer, SKIN_WIDTH } from './SkinTexture';
import { getPartFaceRect } from './SkinUV';
import {
  BUILTIN_TEXTURE_PATTERNS,
  applyTextureBrush,
  getBrushPreviewPixels,
} from './advancedBrushes';
import {
  applyClusterBrush,
  applyEdgeHighlightBrush,
  applyOutlineBrush,
  applyPaletteRemapBrush,
  applyScatterBrush,
  captureSelectionAsTextureStamp,
  getClusterOffsets,
} from './skinDesignBrushes';
import {
  createBrushPreset,
  createDefaultToolSettings,
  extractToolPresetSettings,
  restoreDefaultSettingsForTool,
} from './brushPresets';
import { BrushStrokeSession } from './brushStrokeRunner';

function createCtx(
  layer: LayerId = 'base',
  model: SkinModelType = 'classic',
  format: SkinFormat = '64x64',
): PaintContext {
  return {
    buffer: createEmptyLayerBuffer(format),
    format,
    model,
    layer,
    mirror: { enabled: false, horizontal: true, vertical: false },
    selection: null,
    bodyPartRestriction: null,
  };
}

function setPx(
  buf: Uint8ClampedArray,
  x: number,
  y: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): void {
  const i = (y * SKIN_WIDTH + x) * 4;
  buf[i] = r;
  buf[i + 1] = g;
  buf[i + 2] = b;
  buf[i + 3] = a;
}

function getPx(buf: Uint8ClampedArray, x: number, y: number): [number, number, number, number] {
  const i = (y * SKIN_WIDTH + x) * 4;
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
}

describe('Specialized Skin-Design Brushes', () => {
  it('1. Outline Brush draws gap-free inside, outside, and centered outlines around shapes and selections', () => {
    const face = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;

    // Test 1A: Outside 1px outline around a 3x3 opaque square
    const ctxOut = createCtx('base');
    for (let dy = 2; dy <= 4; dy++) {
      for (let dx = 2; dx <= 4; dx++) {
        setPx(ctxOut.buffer, face.x + dx, face.y + dy, 220, 40, 40, 255);
      }
    }
    const snapOut = new Uint8ClampedArray(ctxOut.buffer);
    const changesOut = new Map<number, PixelChange>();
    const mutOut = applyOutlineBrush(
      [{ x: face.x + 3, y: face.y + 3 }],
      snapOut,
      {
        color: { r: 10, g: 20, b: 30, a: 255 },
        thickness: 1,
        placement: 'outside',
        alphaThreshold: 16,
        opacity: 1,
        brushSize: 5,
      },
      ctxOut,
      changesOut,
      face,
    );
    assert.equal(mutOut, true);
    // Entire 5x5 perimeter ring (16 pixels, including corners) must be outlined, interior untouched
    assert.equal(changesOut.size, 16, '1px outside outline around 3x3 has all 16 continuous perimeter pixels');
    assert.deepEqual(getPx(ctxOut.buffer, face.x + 1, face.y + 1), [10, 20, 30, 255], 'top-left corner included without gap');
    assert.deepEqual(getPx(ctxOut.buffer, face.x + 3, face.y + 3), [220, 40, 40, 255], 'interior stays original color');

    // Undo / redo round-trip
    const undoList = Array.from(changesOut.values());
    applyHistoryChanges(ctxOut.buffer, undoList, 'undo');
    assert.equal(getPx(ctxOut.buffer, face.x + 1, face.y + 1)[3], 0);
    applyHistoryChanges(ctxOut.buffer, undoList, 'redo');
    assert.deepEqual(getPx(ctxOut.buffer, face.x + 1, face.y + 1), [10, 20, 30, 255]);

    // Test 1B: Inside 1px outline around same 3x3 square recolors 8 border pixels leaving center untouched
    const ctxIn = createCtx('base');
    for (let dy = 2; dy <= 4; dy++) {
      for (let dx = 2; dx <= 4; dx++) {
        setPx(ctxIn.buffer, face.x + dx, face.y + dy, 220, 40, 40, 255);
      }
    }
    const changesIn = new Map<number, PixelChange>();
    applyOutlineBrush(
      [{ x: face.x + 3, y: face.y + 3 }],
      new Uint8ClampedArray(ctxIn.buffer),
      {
        color: { r: 255, g: 255, b: 0, a: 255 },
        thickness: 1,
        placement: 'inside',
        alphaThreshold: 16,
        opacity: 1,
        brushSize: 5,
      },
      ctxIn,
      changesIn,
      face,
    );
    assert.equal(changesIn.size, 8);
    assert.deepEqual(getPx(ctxIn.buffer, face.x + 3, face.y + 3), [220, 40, 40, 255], 'inside outline preserves center pixel');
    assert.deepEqual(getPx(ctxIn.buffer, face.x + 2, face.y + 2), [255, 255, 0, 255]);

    // Test 1C: Centered outline straddles both inside and outside boundaries
    const ctxMid = createCtx('base');
    for (let dy = 2; dy <= 4; dy++) {
      for (let dx = 2; dx <= 4; dx++) {
        setPx(ctxMid.buffer, face.x + dx, face.y + dy, 220, 40, 40, 255);
      }
    }
    const changesMid = new Map<number, PixelChange>();
    applyOutlineBrush(
      [{ x: face.x + 3, y: face.y + 3 }],
      new Uint8ClampedArray(ctxMid.buffer),
      {
        color: { r: 255, g: 255, b: 255, a: 255 },
        thickness: 2,
        placement: 'centered',
        alphaThreshold: 16,
        opacity: 1,
        brushSize: 5,
      },
      ctxMid,
      changesMid,
      face,
    );
    assert.equal(changesMid.size, 24, '2px centered outline paints 1px inside (8) + 1px outside (16)');

    // Test 1D: Outlining an active rectangular selection on an empty legacy 64x32 layer
    const ctxSel = createCtx('base', 'classic', '64x32');
    const legFace = getPartFaceRect('rightLeg', 'base', 'front', 'classic', '64x32')!;
    ctxSel.selection = { x: legFace.x + 1, y: legFace.y + 2, w: 2, h: 3 };
    const selSession = new BrushStrokeSession({
      tool: 'outline',
      startX: legFace.x + 2,
      startY: legFace.y + 3,
      primaryColorHex: '#84cc16',
      secondaryColorHex: '#000000',
      settings: {
        ...createDefaultToolSettings(),
        brushSize: 5,
        outlinePlacement: 'outside',
        outlineThickness: 1,
      },
      paintCtx: ctxSel,
      changeMap: new Map(),
    });
    selSession.step([{ x: legFace.x + 2, y: legFace.y + 3 }], legFace);
    assert.ok(selSession.getChanges().length >= 10, 'outside selection outline wraps active selection bounds cleanly');
    assert.equal(getPx(ctxSel.buffer, legFace.x + 1, legFace.y + 2)[3], 0, 'interior of selection untouched in outside mode');
  });

  it('2. Pattern Stamp supports stripes/checkerboard/crosses/diamond, flipH/flipV, and RGBA selection capture', () => {
    for (const motif of ['stripes', 'checkerboard', 'dots', 'crosses', 'diamond'] as const) {
      assert.ok(BUILTIN_TEXTURE_PATTERNS[motif].weights.length >= 16);
    }

    const ctx = createCtx('base');
    const face = getPartFaceRect('body', 'base', 'front', 'classic', '64x64')!;
    // Draw a 3x3 asymmetric L-motif inside selection (preserving transparent corners)
    setPx(ctx.buffer, face.x + 1, face.y + 1, 255, 10, 10, 255); // top-left red
    setPx(ctx.buffer, face.x + 1, face.y + 2, 10, 255, 10, 255); // mid-left green
    setPx(ctx.buffer, face.x + 2, face.y + 2, 10, 10, 255, 255); // mid-right blue

    const stamp = captureSelectionAsTextureStamp(
      ctx.buffer,
      { x: face.x + 1, y: face.y + 1, w: 3, h: 3 },
      '64x64',
    )!;
    assert.ok(stamp);
    assert.equal(stamp.width, 3);
    assert.equal(stamp.height, 3);
    assert.equal(stamp.pixels[(0 * 3 + 1) * 4 + 3], 0, 'transparent pixels inside captured stamp stay alpha=0');

    // Stamp onto empty target with flipH = true
    const dstCtx = createCtx('outer');
    const dstFace = getPartFaceRect('head', 'outer', 'front', 'classic', '64x64')!;
    applyTextureBrush(
      [{ x: dstFace.x + 4, y: dstFace.y + 4 }],
      { r: 255, g: 255, b: 255, a: 255 },
      1.0,
      3,
      'custom',
      [],
      1,
      0,
      dstCtx,
      new Map(),
      dstFace,
      true,
      false,
      stamp,
    );
    // Original stamp had top-left at (-1,-1); flipH moves it to (+1,-1) = (dstFace.x + 5, dstFace.y + 3)
    assert.deepEqual(getPx(dstCtx.buffer, dstFace.x + 5, dstFace.y + 3), [255, 10, 10, 255]);
    assert.equal(getPx(dstCtx.buffer, dstFace.x + 3, dstFace.y + 3)[3], 0, 'flipped empty cell remains transparent');

    // Cursor preview reflects exact opaque stamp pixels
    const settings = createDefaultToolSettings();
    settings.texturePattern = 'custom';
    settings.textureCustomStamp = stamp;
    settings.textureFlipH = true;
    const preview = getBrushPreviewPixels('texture', dstFace.x + 4, dstFace.y + 4, settings, dstCtx, dstFace);
    assert.equal(preview.length, 3, 'preview only highlights opaque pixels from captured stamp');
  });

  it('3. Cluster Brush creates cohesive pixel-art silhouettes, respects rotation and mirror symmetry', () => {
    const diag = getClusterOffsets('diagonal', 4, [], 0);
    assert.ok(diag.length >= 4);
    const diamond = getClusterOffsets('diamond', 3, [], 0);
    assert.equal(diamond.length, 5, '3px diamond forms crisp 5-pixel plus/diamond');

    const ctx = createCtx('base', 'slim');
    ctx.mirror.enabled = true;
    const rightArm = getPartFaceRect('rightArm', 'base', 'front', 'slim', '64x64')!;
    const leftArm = getPartFaceRect('leftArm', 'base', 'front', 'slim', '64x64')!;

    applyClusterBrush(
      [{ x: rightArm.x + 1, y: rightArm.y + 4 }],
      { r: 163, g: 230, b: 53, a: 255 },
      1.0,
      'stepped',
      3,
      [],
      90,
      ctx,
      new Map(),
    );

    // Check pixels were painted on rightArm AND mirrored onto leftArm
    let rCount = 0;
    let lCount = 0;
    for (let y = rightArm.y; y < rightArm.y + rightArm.h; y++) {
      for (let x = rightArm.x; x < rightArm.x + rightArm.w; x++) {
        if (getPx(ctx.buffer, x, y)[3] > 0) rCount++;
      }
    }
    for (let y = leftArm.y; y < leftArm.y + leftArm.h; y++) {
      for (let x = leftArm.x; x < leftArm.x + leftArm.w; x++) {
        if (getPx(ctx.buffer, x, y)[3] > 0) lCount++;
      }
    }
    assert.ok(rCount >= 4 && lCount >= 4, 'cluster mirrors across left/right slim limbs');

    const settings = createDefaultToolSettings();
    settings.clusterShape = 'diamond';
    settings.clusterSize = 3;
    const preview = getBrushPreviewPixels('cluster', rightArm.x + 1, rightArm.y + 4, settings, ctx);
    assert.equal(preview.length, 10, 'cluster preview reflects 5px diamond on both mirrored arms');
  });

  it('4. Edge Highlight Brush detects transparency and color boundaries with directional filtering', () => {
    const ctx = createCtx('base');
    const face = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;
    // Create a 4x4 dark blue square (x+2..x+5, y+2..y+5)
    for (let dy = 2; dy <= 5; dy++) {
      for (let dx = 2; dx <= 5; dx++) {
        setPx(ctx.buffer, face.x + dx, face.y + dy, 30, 60, 120, 255);
      }
    }
    const snap = new Uint8ClampedArray(ctx.buffer);
    const changes = new Map<number, PixelChange>();
    applyEdgeHighlightBrush(
      [{ x: face.x + 3, y: face.y + 3 }],
      snap,
      { r: 255, g: 255, b: 255, a: 255 },
      'inner',
      'top',
      0.8,
      50,
      1.0,
      6,
      ctx,
      changes,
      face,
    );

    // Top row of square (y+2) must brighten; bottom/interior row (y+4) stays untouched!
    assert.ok(getPx(ctx.buffer, face.x + 3, face.y + 2)[2] > 120, 'top edge pixel highlighted');
    assert.deepEqual(getPx(ctx.buffer, face.x + 3, face.y + 4), [30, 60, 120, 255], 'interior pixel unchanged');
    assert.deepEqual(getPx(ctx.buffer, face.x + 3, face.y + 5), [30, 60, 120, 255], 'bottom edge untouched when direction=top');

    // Outer mode paints rim pixel immediately above top edge (y+1)
    const outerCtx = createCtx('base');
    for (let dy = 2; dy <= 4; dy++) {
      for (let dx = 2; dx <= 4; dx++) {
        setPx(outerCtx.buffer, face.x + dx, face.y + dy, 40, 80, 140, 255);
      }
    }
    applyEdgeHighlightBrush(
      [{ x: face.x + 3, y: face.y + 2 }],
      new Uint8ClampedArray(outerCtx.buffer),
      { r: 250, g: 220, b: 80, a: 255 },
      'outer',
      'top',
      0.7,
      50,
      1.0,
      5,
      outerCtx,
      new Map(),
      face,
    );
    assert.equal(getPx(outerCtx.buffer, face.x + 3, face.y + 1)[3], 255, 'outer rim deposits opaque highlight above top edge');
    assert.equal(getPx(outerCtx.buffer, face.x + 3, face.y + 5)[3], 0, 'outer bottom rim stays transparent when direction=top');
  });

  it('5. Pixel Scatter Brush uses deterministic seeded PRNG, fragment sizes, and color variation', () => {
    const face = getPartFaceRect('body', 'base', 'front', 'classic', '64x64')!;
    const runWithSeed = (seed: number) => {
      const ctx = createCtx('base');
      applyScatterBrush(
        [{ x: face.x + 4, y: face.y + 5 }],
        {
          fgColor: { r: 132, g: 204, b: 22, a: 255 },
          opacity: 1.0,
          brushSize: 4,
          density: 0.65,
          fragmentSize: 2,
          randomness: 0.75,
          colorVariation: 0.35,
          seed,
          stepIndex: 0,
        },
        ctx,
        new Map(),
        face,
      );
      return Array.from(ctx.buffer);
    };

    const runA = runWithSeed(1337);
    const runB = runWithSeed(1337);
    const runC = runWithSeed(9001);
    assert.deepEqual(runA, runB, 'identical scatter seed produces deterministic output');
    assert.notDeepEqual(runA, runC, 'different scatter seed produces distinct scatter layout');

    const paintedCount = runA.filter((_, idx) => idx % 4 === 3 && runA[idx] > 0).length;
    assert.ok(paintedCount >= 2 && paintedCount < face.w * face.h, 'scatters controlled clusters rather than solid fill');
  });

  it('6. Palette Remap Brush remaps multiple color pairs simultaneously while preserving shading and transparency', () => {
    const ctx = createCtx('base');
    const face = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;

    // Shirt blue light & shadow variants + belt red + untouched skin + transparent corner
    setPx(ctx.buffer, face.x + 1, face.y + 1, 70, 95, 175, 255);  // lighter variant of #3b4f91 (59,79,145)
    setPx(ctx.buffer, face.x + 2, face.y + 1, 40, 55, 105, 255);  // darker variant of #3b4f91
    setPx(ctx.buffer, face.x + 3, face.y + 1, 239, 68, 68, 255);  // #ef4444
    setPx(ctx.buffer, face.x + 4, face.y + 1, 230, 184, 156, 255); // unmapped skin tone
    // (face.x + 5, face.y + 1) stays transparent

    const snap = new Uint8ClampedArray(ctx.buffer);
    const rules = [
      { id: 'r1', source: '#3b4f91', target: '#84cc16', enabled: true },
      { id: 'r2', source: '#ef4444', target: '#38bdf8', enabled: true },
      { id: 'r3', source: '#e6b89c', target: '#000000', enabled: false }, // disabled rule must not apply
    ];

    const mut = applyPaletteRemapBrush(
      [{ x: face.x + 3, y: face.y + 1 }],
      snap,
      rules,
      30,
      true,
      1.0,
      6,
      ctx,
      new Map(),
      face,
    );
    assert.equal(mut, true);

    const lightMapped = getPx(ctx.buffer, face.x + 1, face.y + 1);
    const darkMapped = getPx(ctx.buffer, face.x + 2, face.y + 1);
    // Relative shading preserved: lighter variant remains brighter than darker variant!
    assert.ok(lightMapped[1] > darkMapped[1], 'preserveLuminance maintains highlight vs shadow contrast');
    // Rule 2 remapped red -> cyan (#38bdf8 = 56, 189, 248)
    const beltMapped = getPx(ctx.buffer, face.x + 3, face.y + 1);
    assert.ok(beltMapped[2] > beltMapped[0], 'second rule remaps red belt to cyan simultaneously');
    // Disabled rule & unmapped skin left untouched
    assert.deepEqual(getPx(ctx.buffer, face.x + 4, face.y + 1), [230, 184, 156, 255]);
    // Transparent pixel left untouched
    assert.equal(getPx(ctx.buffer, face.x + 5, face.y + 1)[3], 0);
  });

  it('7. Preset extraction & default restoration support all new specialized tools cleanly', () => {
    const defaults = createDefaultToolSettings();
    const custom = {
      ...defaults,
      outlinePlacement: 'inside' as const,
      outlineThickness: 2,
      clusterShape: 'cross' as const,
      clusterSize: 5,
      edgeHighlightMode: 'outer' as const,
      scatterFragmentSize: 3 as const,
      paletteRemapTolerance: 40,
    };

    const pOutline = createBrushPreset('Pixel Contour', 'outline', custom, 100);
    assert.equal(pOutline.settings.outlinePlacement, 'inside');
    assert.equal(pOutline.settings.clusterShape, undefined, 'extracts only relevant tool slice');

    const remapSlice = extractToolPresetSettings('paletteRemap', custom);
    assert.equal(remapSlice.paletteRemapTolerance, 40);
    assert.equal(remapSlice.outlineThickness, undefined);

    const restoredCluster = restoreDefaultSettingsForTool('cluster', custom);
    assert.equal(restoredCluster.clusterShape, 'diagonal');
    assert.equal(restoredCluster.clusterSize, 3);
  });
});
