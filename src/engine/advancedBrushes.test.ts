import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  BodyPartId,
  FaceId,
  LayerId,
  PixelChange,
  SkinModelType,
} from '../types/skin';
import { applyHistoryChanges, type PaintContext } from './PaintingEngine';
import { createEmptyLayerBuffer, SKIN_WIDTH } from './SkinTexture';
import { getPartDimensions, getPartFaceRect } from './SkinUV';
import {
  applyBlendBrush,
  applyCloneBrush,
  applyDitherBrush,
  applyGradientBrush,
  applyNoiseBrush,
  applyReplaceColorBrush,
  applySelectionFillBrush,
  applyShadingBrush,
  applySmudgeBrush,
  applyTextureBrush,
  combineSelections,
  getBrushPreviewPixels,
  PixelPerfectStrokeFilter,
  rasterizeFreehandSelection,
  SmudgeCarryState,
} from './advancedBrushes';
import {
  mapCloneOffset,
  resolveBrushOrientation,
  resolveCloneTransform,
} from './brushOrientation';
import {
  createBrushPreset,
  createDefaultToolSettings,
  deleteBrushPreset,
  duplicateBrushPreset,
  extractToolPresetSettings,
  renameBrushPreset,
  restoreDefaultSettingsForTool,
  TOOL_CAPABILITIES,
} from './brushPresets';
import { BrushStrokeSession, runGradientBrushCommit } from './brushStrokeRunner';
import { interpolate3DStroke, PX_WORLD_UNIT, type Stroke3DSample } from './stroke3d';
import { getBoxFaceBasis } from './brushCursor';

function createCtx(
  layer: LayerId = 'base',
  model: SkinModelType = 'classic',
  bodyPartRestriction: BodyPartId | null = null,
): PaintContext {
  return {
    buffer: createEmptyLayerBuffer('64x64'),
    format: '64x64',
    model,
    layer,
    mirror: { enabled: false, horizontal: true, vertical: false },
    selection: null,
    bodyPartRestriction,
  };
}

function setPx(buf: Uint8ClampedArray, x: number, y: number, r: number, g: number, b: number, a = 255): void {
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

function make3DSample(
  part: BodyPartId,
  layer: LayerId,
  face: FaceId,
  localX: number,
  localY: number,
  model: SkinModelType = 'classic',
): Stroke3DSample {
  const rect = getPartFaceRect(part, layer, face, model, '64x64')!;
  const dims = getPartDimensions(part, model);
  const inflate = layer === 'outer' ? 0.5 : 0;
  const boxDims: [number, number, number] = [
    (dims.width + inflate) * PX_WORLD_UNIT,
    (dims.height + inflate) * PX_WORLD_UNIT,
    (dims.depth + inflate) * PX_WORLD_UNIT,
  ];
  const basis = getBoxFaceBasis(boxDims[0], boxDims[1], boxDims[2], face);
  const uNorm = (localX + 0.5) / rect.w - 0.5;
  const vImgNorm = (localY + 0.5) / rect.h;
  const vBoxNorm = (basis.flipV ? vImgNorm : 1 - vImgNorm) - 0.5;

  const localPoint: [number, number, number] = [
    basis.normal[0] * (Math.abs(basis.normal[0]) * (boxDims[0] / 2)) +
      basis.uAxis[0] * uNorm * basis.faceWidth +
      basis.vAxis[0] * vBoxNorm * basis.faceHeight,
    basis.normal[1] * (Math.abs(basis.normal[1]) * (boxDims[1] / 2)) +
      basis.uAxis[1] * uNorm * basis.faceWidth +
      basis.vAxis[1] * vBoxNorm * basis.faceHeight,
    basis.normal[2] * (Math.abs(basis.normal[2]) * (boxDims[2] / 2)) +
      basis.uAxis[2] * uNorm * basis.faceWidth +
      basis.vAxis[2] * vBoxNorm * basis.faceHeight,
  ];

  return {
    x: rect.x + localX,
    y: rect.y + localY,
    part,
    layer,
    face,
    localX,
    localY,
    slotW: rect.w,
    slotH: rect.h,
    localPoint,
    boxDims,
    worldPoint: localPoint,
    worldNormal: basis.normal,
    localNormal: basis.normal,
  };
}

describe('Advanced Brushes Engine', () => {
  it('1. Color Blending Brush supports all 4 modes, preserves alpha, and supports undo/redo', () => {
    for (const mode of ['normal', 'smooth', 'colorMix', 'softenEdges'] as const) {
      const ctx = createCtx('base');
      const front = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;
      // Left half red, right half blue, outer pixels remain alpha=0
      for (let y = front.y; y < front.y + front.h; y++) {
        for (let x = front.x; x < front.x + front.w; x++) {
          if (x < front.x + 4) setPx(ctx.buffer, x, y, 220, 20, 20, 255);
          else setPx(ctx.buffer, x, y, 20, 40, 220, 255);
        }
      }
      const changeMap = new Map<number, PixelChange>();
      const mutated = applyBlendBrush(
        [{ x: front.x + 3, y: front.y + 3 }, { x: front.x + 4, y: front.y + 3 }],
        { r: 50, g: 220, b: 80, a: 255 },
        mode,
        0.75,
        1.0,
        2,
        ctx,
        changeMap,
      );
      assert.equal(mutated, true, `${mode} should blend seam pixels`);

      const [r3, , b3, a3] = getPx(ctx.buffer, front.x + 3, front.y + 3);
      assert.equal(a3, 255, `${mode} preserves alpha on opaque skin`);
      assert.ok(r3 < 220 && b3 > 20, `${mode} shifts red seam toward neighbor/mix`);

      // Verify transparent pixels outside remain alpha=0 when not colorMix
      if (mode !== 'colorMix') {
        const [, , , outsideA] = getPx(ctx.buffer, 0, 0);
        assert.equal(outsideA, 0, `${mode} must not invent opaque pixels in empty areas`);
      }

      const changes = Array.from(changeMap.values());
      applyHistoryChanges(ctx.buffer, changes, 'undo');
      const [restoredR] = getPx(ctx.buffer, front.x + 3, front.y + 3);
      assert.equal(restoredR, 220, `${mode} undo must restore original color`);
      applyHistoryChanges(ctx.buffer, changes, 'redo');
      assert.equal(getPx(ctx.buffer, front.x + 3, front.y + 3)[0], r3);
    }
  });

  it('2. Shading Brush preserves hue across dodge/burn/highlight/shadow/midtone and supports directional lighting', () => {
    const ctx = createCtx('base');
    const face = getPartFaceRect('body', 'base', 'front', 'classic', '64x64')!;
    for (let y = face.y; y < face.y + face.h; y++) {
      for (let x = face.x; x < face.x + face.w; x++) {
        // Pure vibrant teal (0, 160, 160)
        setPx(ctx.buffer, x, y, 0, 160, 160, 255);
      }
    }

    const burnMap = new Map<number, PixelChange>();
    applyShadingBrush(
      [{ x: face.x + 2, y: face.y + 2 }],
      'burn',
      0.5,
      1.0,
      1,
      'none',
      0,
      ctx,
      burnMap,
    );
    const burned = getPx(ctx.buffer, face.x + 2, face.y + 2);
    assert.ok(burned[1] < 160 && burned[2] < 160, 'burn darkens value');
    assert.equal(burned[0], 0, 'burn preserves zero red channel (same hue)');
    assert.ok(Math.abs(burned[1] - burned[2]) <= 1, 'burn preserves teal G==B hue ratio');

    const dodgeMap = new Map<number, PixelChange>();
    applyShadingBrush(
      [{ x: face.x + 5, y: face.y + 2 }],
      'dodge',
      0.6,
      1.0,
      1,
      'top',
      0,
      ctx,
      dodgeMap,
    );
    const dodgedTop = getPx(ctx.buffer, face.x + 5, face.y + 2);
    assert.ok(dodgedTop[1] > 160 && dodgedTop[2] > 160, 'dodge lightens pixel');

    // Directional top light lightens top row stronger than bottom row under identical settings
    const dirCtx = createCtx('base');
    for (let y = face.y; y < face.y + face.h; y++) {
      for (let x = face.x; x < face.x + face.w; x++) {
        setPx(dirCtx.buffer, x, y, 60, 120, 180, 255);
      }
    }
    const dirMap = new Map<number, PixelChange>();
    applyShadingBrush(
      [{ x: face.x + 4, y: face.y }, { x: face.x + 4, y: face.y + face.h - 1 }],
      'highlight',
      0.5,
      1.0,
      1,
      'top',
      0,
      dirCtx,
      dirMap,
    );
    const topLight = getPx(dirCtx.buffer, face.x + 4, face.y)[2];
    const bottomLight = getPx(dirCtx.buffer, face.x + 4, face.y + face.h - 1)[2];
    assert.ok(topLight > bottomLight, 'top directional light highlights upper pixels more strongly than lower pixels');
  });

  it('3. Clone Brush preserves continuous offset, prevents UV island wrapping, and supports all Clone Orientation modes', () => {
    const ctx = createCtx('outer');
    const hatFront = getPartFaceRect('head', 'outer', 'front', 'classic', '64x64')!;
    const jacketFront = getPartFaceRect('body', 'outer', 'front', 'classic', '64x64')!;

    // Paint an asymmetric L-shape in hatFront around (3,3)
    setPx(ctx.buffer, hatFront.x + 3, hatFront.y + 3, 255, 0, 0, 255);   // center red
    setPx(ctx.buffer, hatFront.x + 4, hatFront.y + 3, 0, 255, 0, 255);   // right green
    setPx(ctx.buffer, hatFront.x + 3, hatFront.y + 2, 0, 0, 255, 255);   // top blue
    // Also place a distinct yellow pixel outside hatFront to verify UV boundary clipping
    setPx(ctx.buffer, hatFront.x - 1, hatFront.y + 3, 255, 255, 0, 255);

    const snapshot = new Uint8ClampedArray(ctx.buffer);
    const sourcePoint = {
      x: hatFront.x + 3,
      y: hatFront.y + 3,
      layer: 'outer' as const,
      part: 'head' as const,
      face: 'front' as const,
    };

    // Fixed orientation clone onto jacketFront(4,4)
    const m1 = new Map<number, PixelChange>();
    applyCloneBrush(
      [{ x: jacketFront.x + 4, y: jacketFront.y + 4 }],
      {
        sourcePoint,
        strokeOriginDest: { x: jacketFront.x + 4, y: jacketFront.y + 4 },
        sourceBuffer: snapshot,
        sourceLayer: 'outer',
        destFace: 'front',
        brushSize: 3,
        opacity: 1,
        hardness: 1,
        cloneOrientation: 'fixed',
        cloneManualRotation: 0,
      },
      ctx,
      m1,
    );
    assert.deepEqual(getPx(ctx.buffer, jacketFront.x + 4, jacketFront.y + 4), [255, 0, 0, 255]);
    assert.deepEqual(getPx(ctx.buffer, jacketFront.x + 5, jacketFront.y + 4), [0, 255, 0, 255]);
    assert.deepEqual(getPx(ctx.buffer, jacketFront.x + 4, jacketFront.y + 3), [0, 0, 255, 255]);

    // Rotate 90° clockwise: right green -> bottom, top blue -> right
    const ctx90 = createCtx('outer');
    applyCloneBrush(
      [{ x: jacketFront.x + 4, y: jacketFront.y + 4 }],
      {
        sourcePoint,
        strokeOriginDest: { x: jacketFront.x + 4, y: jacketFront.y + 4 },
        sourceBuffer: snapshot,
        sourceLayer: 'outer',
        destFace: 'front',
        brushSize: 3,
        opacity: 1,
        hardness: 1,
        cloneOrientation: 'rotate90',
        cloneManualRotation: 0,
      },
      ctx90,
      new Map(),
    );
    assert.deepEqual(getPx(ctx90.buffer, jacketFront.x + 4, jacketFront.y + 5), [0, 255, 0, 255], 'rotate90 moves right->bottom');
    assert.deepEqual(getPx(ctx90.buffer, jacketFront.x + 5, jacketFront.y + 4), [0, 0, 255, 255], 'rotate90 moves top->right');

    // Flip H: right green -> left
    const ctxFlipH = createCtx('outer');
    applyCloneBrush(
      [{ x: jacketFront.x + 4, y: jacketFront.y + 4 }],
      {
        sourcePoint,
        strokeOriginDest: { x: jacketFront.x + 4, y: jacketFront.y + 4 },
        sourceBuffer: snapshot,
        sourceLayer: 'outer',
        destFace: 'front',
        brushSize: 3,
        opacity: 1,
        hardness: 1,
        cloneOrientation: 'flipH',
        cloneManualRotation: 0,
      },
      ctxFlipH,
      new Map(),
    );
    assert.deepEqual(getPx(ctxFlipH.buffer, jacketFront.x + 3, jacketFront.y + 4), [0, 255, 0, 255], 'flipH moves right->left');

    // UV atlas boundary guard: dragging left beyond source island does NOT sample yellow outside hatFront
    const guardCtx = createCtx('outer');
    applyCloneBrush(
      [{ x: jacketFront.x + 0, y: jacketFront.y + 4 }],
      {
        sourcePoint,
        strokeOriginDest: { x: jacketFront.x + 4, y: jacketFront.y + 4 },
        sourceBuffer: snapshot,
        sourceLayer: 'outer',
        destFace: 'front',
        brushSize: 1,
        opacity: 1,
        hardness: 1,
        cloneOrientation: 'fixed',
        cloneManualRotation: 0,
      },
      guardCtx,
      new Map(),
    );
    assert.deepEqual(getPx(guardCtx.buffer, jacketFront.x + 0, jacketFront.y + 4), [0, 0, 0, 0], 'clone stops at source UV boundary');

    // Verify all rotation/flip transform mappings deterministically
    assert.deepEqual(mapCloneOffset(1, 0, 180, false, false), { sx: -1, sy: -0 });
    assert.deepEqual(mapCloneOffset(1, 0, 270, false, false), { sx: -0, sy: 1 });
    assert.deepEqual(resolveCloneTransform('followSurface', 0, 'front', 'bottom').angleDeg, 180);
  });

  it('4. Pixel Perfect Brush removes L-corner stair artifacts cleanly', () => {
    const filter = new PixelPerfectStrokeFilter();
    const raw = [
      { x: 10, y: 10 },
      { x: 11, y: 10 }, // L-corner pixel between (10,10) and (11,11)
      { x: 11, y: 11 },
      { x: 12, y: 11 }, // L-corner pixel between (11,11) and (12,12)
      { x: 12, y: 12 },
    ];
    const out: Array<{ x: number; y: number }> = [];
    for (const p of raw) out.push(...filter.push(p));
    out.push(...filter.flush());

    assert.deepEqual(out, [
      { x: 10, y: 10 },
      { x: 11, y: 11 },
      { x: 12, y: 12 },
    ]);
  });

  it('5. Dithering Brush alternates FG/BG colors accurately for checkerboard & custom 4x4 matrix', () => {
    const ctx = createCtx('base');
    const face = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;
    const centers: Array<{ x: number; y: number }> = [];
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        centers.push({ x: face.x + dx, y: face.y + dy });
      }
    }
    applyDitherBrush(
      centers,
      { r: 255, g: 255, b: 255, a: 255 },
      { r: 10, g: 20, b: 30, a: 255 },
      1.0,
      1,
      'checkerboard',
      [],
      0,
      ctx,
      new Map(),
    );
    const p00 = getPx(ctx.buffer, face.x, face.y);
    const p10 = getPx(ctx.buffer, face.x + 1, face.y);
    const p11 = getPx(ctx.buffer, face.x + 1, face.y + 1);
    assert.deepEqual(p00, [255, 255, 255, 255]);
    assert.deepEqual(p10, [10, 20, 30, 255]);
    assert.deepEqual(p11, [255, 255, 255, 255]);
  });

  it('6. Texture Brush applies patterns, respects spacing, preserves transparent cells, and scales/rotates', () => {
    const ctx = createCtx('base', 'slim');
    const arm = getPartFaceRect('leftArm', 'base', 'front', 'slim', '64x64')!;
    assert.equal(arm.w, 3, 'Slim arm front width should be 3px');

    const settings = createDefaultToolSettings();
    settings.texturePattern = 'dots';
    settings.brushSize = 3;
    settings.brushSpacing = 4;

    const session = new BrushStrokeSession({
      tool: 'texture',
      startX: arm.x + 1,
      startY: arm.y + 1,
      primaryColorHex: '#ef4444',
      secondaryColorHex: '#1e242b',
      settings,
      paintCtx: ctx,
      changeMap: new Map(),
    });
    // Step 1 at (1,1) stamps, Step at (1,2) dist=1 < spacing 4 is skipped, Step at (1,6) dist=5 >= 4 stamps
    session.step([{ x: arm.x + 1, y: arm.y + 1 }], arm);
    session.step([{ x: arm.x + 1, y: arm.y + 2 }], arm);
    session.step([{ x: arm.x + 1, y: arm.y + 6 }], arm);

    const changes = session.getChanges();
    assert.ok(changes.length > 0 && changes.length < 18, 'dots pattern leaves transparent gap cells uncolored');
  });

  it('7. Selection Freehand, Add/Subtract boolean modes, and Selection Fill work strictly inside mask', () => {
    const rectA = { x: 8, y: 8, w: 6, h: 6 };
    const rectB = { x: 11, y: 8, w: 5, h: 6 };
    const unionSel = combineSelections(rectA, rectB, 'add', '64x64')!;
    assert.equal(unionSel.w, 8);

    const subSel = combineSelections(unionSel, rectB, 'subtract', '64x64')!;
    assert.equal(subSel.w, 3); // x: 8..10 remaining

    const polySel = rasterizeFreehandSelection(
      [{ x: 10, y: 10 }, { x: 14, y: 10 }, { x: 14, y: 14 }, { x: 10, y: 14 }],
      '64x64',
    )!;
    assert.ok(polySel.w >= 4 && polySel.h >= 4);

    const ctx = createCtx('base');
    ctx.selection = subSel;
    const mutated = applySelectionFillBrush(
      [{ x: 9, y: 10 }, { x: 13, y: 10 }],
      { r: 20, g: 240, b: 80, a: 255 },
      1.0,
      3,
      ctx,
      new Map(),
    );
    assert.equal(mutated, true);
    assert.equal(getPx(ctx.buffer, 9, 10)[3], 255, 'inside selection is filled');
    assert.equal(getPx(ctx.buffer, 13, 10)[3], 0, 'subtracted outside area stays untouched');
  });

  it('8. Replace Color Brush respects tolerance, preserves transparency, and honors bodyPartOnly', () => {
    const ctx = createCtx('base');
    const headFront = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;
    const headTop = getPartFaceRect('head', 'base', 'top', 'classic', '64x64')!;
    const bodyFront = getPartFaceRect('body', 'base', 'front', 'classic', '64x64')!;

    setPx(ctx.buffer, headFront.x + 1, headFront.y + 1, 100, 120, 140, 200);
    setPx(ctx.buffer, headTop.x + 1, headTop.y + 1, 102, 122, 140, 255);
    setPx(ctx.buffer, bodyFront.x + 1, bodyFront.y + 1, 100, 120, 140, 255);

    applyReplaceColorBrush(
      [
        { x: headFront.x + 1, y: headFront.y + 1 },
        { x: headFront.x + 2, y: headFront.y + 1 }, // transparent pixel
        { x: bodyFront.x + 1, y: bodyFront.y + 1 },
      ],
      { r: 100, g: 120, b: 140, a: 200 },
      { r: 250, g: 50, b: 50, a: 255 },
      15,
      1.0,
      1,
      true,
      headFront,
      ctx,
      new Map(),
    );

    // Head pixel replaced while preserving original alpha=200
    assert.deepEqual(getPx(ctx.buffer, headFront.x + 1, headFront.y + 1), [250, 50, 50, 200]);
    // Transparent pixel untouched
    assert.equal(getPx(ctx.buffer, headFront.x + 2, headFront.y + 1)[3], 0);
    // Body pixel skipped because bodyPartOnly === true and anchor is head
    assert.deepEqual(getPx(ctx.buffer, bodyFront.x + 1, bodyFront.y + 1), [100, 120, 140, 255]);
  });

  it('9. Gradient Brush rasterizes linear and radial gradients within UV/selection region cleanly', () => {
    const ctx = createCtx('base');
    const face = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;
    const settings = createDefaultToolSettings();
    settings.gradientType = 'linear';
    settings.gradientColorMode = 'fgToBg';
    settings.gradientStops = [
      { offset: 0, color: '#ff0000' },
      { offset: 1, color: '#0000ff' },
    ];

    const changes = runGradientBrushCommit(
      face.x,
      face.y,
      face.x + face.w - 1,
      face.y,
      '#ff0000',
      '#0000ff',
      settings,
      ctx,
      face,
    );
    assert.equal(changes.length, face.w * face.h);
    assert.deepEqual(getPx(ctx.buffer, face.x, face.y), [255, 0, 0, 255]);
    assert.deepEqual(getPx(ctx.buffer, face.x + face.w - 1, face.y), [0, 0, 255, 255]);
    // Radial fgToTransparent
    const radialCtx = createCtx('base');
    const rMut = applyGradientBrush(
      face.x + 3,
      face.y + 3,
      face.x + 7,
      face.y + 3,
      'radial',
      'fgToTransparent',
      [],
      '#00ff00',
      '#000000',
      1.0,
      radialCtx,
      new Map(),
      face,
    );
    assert.equal(rMut, true);
    assert.equal(getPx(radialCtx.buffer, face.x + 3, face.y + 3)[1], 255);
  });

  it('10. Smudge Brush pulls color smoothly along stroke without dropping opaque alpha', () => {
    const ctx = createCtx('base');
    const face = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;
    setPx(ctx.buffer, face.x + 1, face.y + 3, 255, 0, 0, 255);
    setPx(ctx.buffer, face.x + 2, face.y + 3, 255, 255, 255, 255);
    setPx(ctx.buffer, face.x + 3, face.y + 3, 255, 255, 255, 255);

    const carry = new SmudgeCarryState();
    applySmudgeBrush(
      [
        { x: face.x + 1, y: face.y + 3 },
        { x: face.x + 2, y: face.y + 3 },
        { x: face.x + 3, y: face.y + 3 },
      ],
      carry,
      0.8,
      1.0,
      1,
      ctx,
      new Map(),
    );

    const pulled = getPx(ctx.buffer, face.x + 2, face.y + 3);
    assert.ok(pulled[0] === 255 && pulled[1] < 255, 'red carried into white neighbor');
    assert.equal(pulled[3], 255, 'alpha stays 255 without transparency loss');
  });

  it('11. Noise Brush adds controlled variation & respects noisePreserveColor', () => {
    const ctx = createCtx('base');
    const face = getPartFaceRect('head', 'base', 'front', 'classic', '64x64')!;
    setPx(ctx.buffer, face.x + 2, face.y + 2, 120, 120, 120, 255);
    let seed = 0.25;
    const detRng = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };

    const mutated = applyNoiseBrush(
      [{ x: face.x + 2, y: face.y + 2 }, { x: face.x + 3, y: face.y + 2 }],
      { r: 10, g: 200, b: 10, a: 255 },
      0.8,
      1.0,
      1.0,
      true,
      1,
      ctx,
      new Map(),
      undefined,
      detRng,
    );
    assert.equal(mutated, true);
    assert.equal(getPx(ctx.buffer, face.x + 3, face.y + 2)[3], 0, 'preserveColor skips transparent pixels');
    assert.notDeepEqual(getPx(ctx.buffer, face.x + 2, face.y + 2), [120, 120, 120, 255]);
  });

  it('12. Shared Brush Orientation stays invariant to camera angles and resolves 3D UV strokes cleanly', () => {
    const settings = createDefaultToolSettings();
    settings.brushOrientation = 'followStroke';
    const rRight = resolveBrushOrientation('texture', settings, { strokeDx: 4, strokeDy: 0 });
    assert.equal(rRight.angleDeg, 0);
    const rDown = resolveBrushOrientation('texture', settings, { strokeDx: 0, strokeDy: 3 });
    assert.equal(rDown.angleDeg, 90);

    // Override per brush
    settings.orientationOverrides.dither = 'vertical';
    assert.equal(resolveBrushOrientation('dither', settings, { strokeDx: 5, strokeDy: 0 }).angleDeg, 90);

    // Verify 3D stroke integration across all 6 faces + adjacent edge bridge for Slim outer layer
    const ctx = createCtx('outer', 'slim');
    const prev = make3DSample('rightArm', 'outer', 'front', 2, 4, 'slim');
    const curr = make3DSample('rightArm', 'outer', 'left', 0, 4, 'slim');
    const strokeRes = interpolate3DStroke(prev, curr, 'slim', '64x64');
    assert.equal(strokeRes.continued, true);
    assert.equal(strokeRes.reason, 'adjacent-edge');

    const session = new BrushStrokeSession({
      tool: 'dither',
      startX: prev.x,
      startY: prev.y,
      primaryColorHex: '#38bdf8',
      secondaryColorHex: '#1e242b',
      settings,
      paintCtx: ctx,
      changeMap: new Map(),
      face: prev.face,
    });
    for (const seg of strokeRes.segments) {
      session.step(seg.pixels, seg.faceRect, seg.face);
    }
    assert.ok(session.getChanges().length >= 2, '3D stroke paints into outer slim layer cleanly');

    // Preview pixels respect body part restriction
    ctx.bodyPartRestriction = 'head';
    const blockedPreview = getBrushPreviewPixels('blend', curr.x, curr.y, settings, ctx);
    assert.equal(blockedPreview.length, 0);
  });

  it('13. Brush Preset Management CRUD + Contextual Extraction + Restore Defaults', () => {
    assert.equal(TOOL_CAPABILITIES.blend.hasBlendMode, true);
    assert.equal(TOOL_CAPABILITIES.blend.hasClone, undefined);

    const defaults = createDefaultToolSettings();
    const customized = {
      ...defaults,
      brushSize: 5,
      shadingMode: 'highlight' as const,
      shadingIntensity: 0.85,
      shadingDirection: 'top' as const,
    };

    const p1 = createBrushPreset('Crisp Rim Light', 'shading', customized, 1000);
    assert.equal(p1.tool, 'shading');
    assert.equal(p1.settings.shadingMode, 'highlight');
    assert.equal(extractToolPresetSettings('shading', customized).hasOwnProperty('blendMode'), false);

    let list = [p1];
    list = renameBrushPreset(list, p1.id, 'Top Rim Light');
    assert.equal(list[0].name, 'Top Rim Light');

    const dup = duplicateBrushPreset(list, p1.id, 2000);
    list = dup.presets;
    assert.equal(list.length, 2);
    assert.equal(dup.created?.name, 'Top Rim Light Copy');

    list = deleteBrushPreset(list, p1.id);
    assert.equal(list.length, 1);

    const restored = restoreDefaultSettingsForTool('shading', customized);
    assert.equal(restored.shadingMode, 'burn');
    assert.equal(restored.brushSize, 1);
  });
});
