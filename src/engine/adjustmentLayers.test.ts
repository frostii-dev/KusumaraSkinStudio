import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCurvesLUT, getDefaultCurvesPoints, isIdentityCurve } from './curves';
import { applyHsvToColor } from './hsvAdjust';
import { applyRecolorToColor } from './recolor';
import {
  applyAdjustmentLayerToBuffer,
  buildMaskVisualizationBuffer,
  createFullBlackMask,
  createFullWhiteMask,
  hasCustomMask,
  sampleMaskValue,
} from './adjustmentCompositor';
import { compositeLayerStack, cloneSkinLayerMeta } from './layerCompositor';
import { loadProjectFromBytes, serializeKsspProject } from './projectFormat';
import { colorPreviewBus } from './colorPreviewBus';
import { createEmptyLayerBuffer } from './SkinTexture';
import type { AdjustmentLayerMeta, SkinLayer } from '../types/skin';

function makeSolidBuffer(r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const buf = createEmptyLayerBuffer('64x64');
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = a;
  }
  return buf;
}

test('buildCurvesLUT produces identity, monotonic S-curve, and flat-extended endpoints', () => {
  const idPts = getDefaultCurvesPoints();
  assert.equal(isIdentityCurve(idPts), true);
  const idLut = buildCurvesLUT(idPts);
  for (let i = 0; i < 256; i++) {
    assert.equal(idLut[i], i);
  }

  const sPts = [
    { x: 0, y: 0 },
    { x: 64, y: 36 },
    { x: 192, y: 224 },
    { x: 255, y: 255 },
  ];
  assert.equal(isIdentityCurve(sPts), false);
  const sLut = buildCurvesLUT(sPts);
  assert.equal(sLut[0], 0);
  assert.equal(sLut[64], 36);
  assert.equal(sLut[192], 224);
  assert.equal(sLut[255], 255);
  for (let i = 1; i < 256; i++) {
    assert.ok(sLut[i] >= sLut[i - 1], `LUT dipped at ${i}: ${sLut[i - 1]} -> ${sLut[i]}`);
  }

  const clipped = buildCurvesLUT([
    { x: 40, y: 60 },
    { x: 200, y: 210 },
  ]);
  assert.equal(clipped[0], 60);
  assert.equal(clipped[255], 210);
});

test('applyAdjustmentLayerToBuffer composes per-channel and master RGB curves', () => {
  const buf = makeSolidBuffer(100, 128, 150, 255);
  const adj: AdjustmentLayerMeta = {
    id: 'adj-curves',
    name: 'Curves',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    type: 'adjustment',
    adjustmentType: 'curves',
    curves: {
      channel: 'rgb',
      pointsRgb: [
        { x: 0, y: 0 },
        { x: 128, y: 180 },
        { x: 255, y: 255 },
      ],
      pointsR: [
        { x: 0, y: 0 },
        { x: 100, y: 128 },
        { x: 255, y: 255 },
      ],
      pointsG: getDefaultCurvesPoints(),
      pointsB: getDefaultCurvesPoints(),
    },
  };

  applyAdjustmentLayerToBuffer(buf, adj, createFullWhiteMask('64x64'), '64x64');
  assert.equal(buf[0], 180);
  assert.equal(buf[1], 180);
  assert.equal(buf[3], 255);
});

test('applyHsvToColor handles hue shift, vibrance, colorize, lightness, and alpha', () => {
  const transp = applyHsvToColor(
    { r: 200, g: 50, b: 50, a: 0 },
    { hue: 120, saturation: 50, vibrance: 50, lightness: 40, colorize: false, colorizeColor: '#0000ff', strength: 1 },
  );
  assert.deepEqual(transp, { r: 200, g: 50, b: 50, a: 0 });

  const shifted = applyHsvToColor(
    { r: 255, g: 0, b: 0, a: 200 },
    { hue: 120, saturation: 0, vibrance: 0, lightness: 0, colorize: false, colorizeColor: '#0000ff', strength: 1 },
  );
  assert.equal(shifted.g, 255);
  assert.equal(shifted.r, 0);
  assert.equal(shifted.a, 200);

  const mutedIn = { r: 140, g: 120, b: 120, a: 255 };
  const vividIn = { r: 255, g: 20, b: 20, a: 255 };
  const vibParams = { hue: 0, saturation: 0, vibrance: 80, lightness: 0, colorize: false, colorizeColor: '#ff0000', strength: 1 };
  const mutedOut = applyHsvToColor(mutedIn, vibParams);
  const vividOut = applyHsvToColor(vividIn, vibParams);
  const mutedDelta = Math.abs(mutedOut.r - mutedIn.r) + Math.abs(mutedOut.g - mutedIn.g);
  const vividDelta = Math.abs(vividOut.r - vividIn.r) + Math.abs(vividOut.g - vividIn.g);
  assert.ok(mutedDelta > vividDelta, `Expected mutedDelta (${mutedDelta}) > vividDelta (${vividDelta})`);

  const colBase = applyHsvToColor(
    { r: 128, g: 128, b: 128, a: 255 },
    { hue: 0, saturation: 0, vibrance: 0, lightness: 0, colorize: true, colorizeColor: '#0000ff', strength: 1 },
  );
  const colLight = applyHsvToColor(
    { r: 128, g: 128, b: 128, a: 255 },
    { hue: 0, saturation: 0, vibrance: 0, lightness: 50, colorize: true, colorizeColor: '#0000ff', strength: 1 },
  );
  assert.ok(colBase.b > colBase.r);
  assert.ok(colLight.r + colLight.g + colLight.b > colBase.r + colBase.g + colBase.b);
});

test('applyRecolorToColor matches within tolerance, preserves shading, and supports grayscale', () => {
  const params = {
    sourceColor: '#84cc16',
    targetColor: '#3b82f6',
    hueShift: 0,
    saturation: 0,
    lightness: 0,
    tolerance: 25,
    preserveLuminance: true,
    strength: 1,
  };

  const match = applyRecolorToColor({ r: 132, g: 204, b: 22, a: 255 }, params);
  assert.ok(match.b > match.g && match.b > match.r);
  assert.equal(match.a, 255);

  const darkMatch = applyRecolorToColor({ r: 66, g: 102, b: 11, a: 255 }, params);
  const darkSum = darkMatch.r + darkMatch.g + darkMatch.b;
  const midSum = match.r + match.g + match.b;
  assert.ok(darkSum < midSum, `Expected shaded recolor (${darkSum}) < mid (${midSum})`);

  const unrelated = applyRecolorToColor({ r: 220, g: 20, b: 20, a: 255 }, params);
  assert.deepEqual(unrelated, { r: 220, g: 20, b: 20, a: 255 });

  const grayRecolor = applyRecolorToColor(
    { r: 120, g: 120, b: 120, a: 255 },
    { ...params, sourceColor: '#808080', targetColor: '#ef4444', tolerance: 25 },
  );
  assert.ok(grayRecolor.r > grayRecolor.b);

  const defaultBlueRecolor = {
    sourceColor: '#3b82f6',
    targetColor: '#ef4444',
    hueShift: 0,
    saturation: 0,
    lightness: 0,
    tolerance: 35,
    preserveLuminance: true,
    strength: 1,
    selective: true,
  };
  assert.deepEqual(
    applyRecolorToColor({ r: 224, g: 224, b: 224, a: 255 }, defaultBlueRecolor),
    { r: 224, g: 224, b: 224, a: 255 },
  );
  assert.deepEqual(
    applyRecolorToColor({ r: 190, g: 196, b: 204, a: 255 }, defaultBlueRecolor),
    { r: 190, g: 196, b: 204, a: 255 },
  );
  const blueShadowOut = applyRecolorToColor({ r: 15, g: 36, b: 89, a: 255 }, defaultBlueRecolor);
  assert.ok(blueShadowOut.r > blueShadowOut.b, 'Chromatic dark blue shadow should still match');
});

test('sampleMaskValue uses stride-4 RGBA luminance × alpha and supports inversion/visualization', () => {
  const totalPixels = 64 * 64;
  const white = createFullWhiteMask('64x64');
  const black = createFullBlackMask('64x64');
  assert.equal(hasCustomMask(white, '64x64'), false);
  assert.equal(hasCustomMask(black, '64x64'), true);

  assert.equal(sampleMaskValue(white, 0, totalPixels), 255);
  assert.equal(sampleMaskValue(white, 1500, totalPixels), 255);
  assert.equal(sampleMaskValue(black, 1500, totalPixels), 0);

  const custom = createFullWhiteMask('64x64');
  custom[100 * 4] = 128;
  custom[100 * 4 + 1] = 128;
  custom[100 * 4 + 2] = 128;
  custom[100 * 4 + 3] = 255;
  custom[101 * 4 + 3] = 0;

  assert.equal(sampleMaskValue(custom, 100, totalPixels), 128);
  assert.equal(sampleMaskValue(custom, 101, totalPixels), 0);
  assert.equal(sampleMaskValue(custom, 25, totalPixels), 255);

  const vis = buildMaskVisualizationBuffer(custom, '64x64', true);
  assert.equal(vis[101 * 4], 255);
  assert.equal(vis[100 * 4], 127);
  assert.equal(vis[0], 0);
});

test('compositeLayerStack applies adjustment layers non-destructively with masks & isolation', () => {
  const baseLayer: SkinLayer = {
    id: 'base',
    name: 'Base Skin',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    isBase: true,
  };
  const adjLayer: AdjustmentLayerMeta = {
    id: 'adj',
    name: 'Shift Hue',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    type: 'adjustment',
    adjustmentType: 'hsv',
    hsv: {
      hue: 120,
      saturation: 0,
      vibrance: 0,
      lightness: 0,
      colorize: false,
      colorizeColor: '#84cc16',
      strength: 1,
    },
  };

  const baseBuf = makeSolidBuffer(255, 0, 0, 255);
  const originalBaseCopy = new Uint8ClampedArray(baseBuf);

  const mask = createFullWhiteMask('64x64');
  mask[0] = 0;
  mask[1] = 0;
  mask[2] = 0;
  mask[3] = 255;

  const layers = [baseLayer, adjLayer];
  const buffers = new Map([['base', baseBuf]]);
  const masks = new Map([['adj', mask]]);

  const comp = compositeLayerStack(layers, buffers, masks, '64x64', null);
  assert.equal(comp[0], 255);
  assert.equal(comp[1], 0);
  assert.equal(comp[4], 0);
  assert.equal(comp[5], 255);

  assert.deepEqual(baseBuf, originalBaseCopy);

  const hiddenAdj = { ...adjLayer, visible: false };
  const isoComp = compositeLayerStack([baseLayer, hiddenAdj], buffers, masks, '64x64', 'adj');
  assert.equal(isoComp[0], 255);
  assert.equal(isoComp[5], 255);
});

test('.kssp archive round-trips adjustment layer metadata and mask PNG losslessly', () => {
  const baseLayer: SkinLayer = {
    id: 'layer-base',
    name: 'Base Skin',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    isBase: true,
    isModified: true,
  };
  const adjLayer: AdjustmentLayerMeta = {
    id: 'layer-adj-1',
    name: 'Recolor Armor',
    visible: true,
    opacity: 0.75,
    blendMode: 'normal',
    locked: false,
    type: 'adjustment',
    adjustmentType: 'recolor',
    maskInverted: true,
    maskVisible: false,
    recolor: {
      sourceColor: '#84cc16',
      targetColor: '#3b82f6',
      hueShift: 15,
      saturation: 10,
      lightness: -5,
      tolerance: 30,
      preserveLuminance: true,
      strength: 0.9,
    },
  };

  const baseBuf = makeSolidBuffer(132, 204, 22, 255);
  const maskBuf = createFullWhiteMask('64x64');
  maskBuf[5 * 4] = 0;
  maskBuf[5 * 4 + 1] = 0;
  maskBuf[5 * 4 + 2] = 0;
  maskBuf[5 * 4 + 3] = 255;

  const bytes = serializeKsspProject({
    skinName: 'Adjustment Test',
    model: 'classic',
    skinFormat: '64x64',
    selectedLayerId: adjLayer.id,
    activeUvRegion: 'base',
    layers: [baseLayer, adjLayer],
    buffers: new Map([['layer-base', baseBuf]]),
    masks: new Map([['layer-adj-1', maskBuf]]),
  });

  const loaded = loadProjectFromBytes(bytes);
  assert.equal(loaded.layers.length, 2);
  const restoredAdj = loaded.layers[1] as AdjustmentLayerMeta;
  assert.equal(restoredAdj.type, 'adjustment');
  assert.equal(restoredAdj.adjustmentType, 'recolor');
  assert.equal(restoredAdj.maskInverted, true);
  assert.equal(restoredAdj.opacity, 0.75);
  assert.deepEqual(restoredAdj.recolor, adjLayer.recolor);

  const restoredMask = loaded.masks?.get('layer-adj-1');
  assert.ok(restoredMask, 'Expected mask PNG to be restored from .kssp');
  assert.equal(sampleMaskValue(restoredMask, 5, 64 * 64), 0);
  assert.equal(sampleMaskValue(restoredMask, 6, 64 * 64), 255);

  const cloned = cloneSkinLayerMeta(restoredAdj);
  cloned.recolor!.tolerance = 99;
  assert.equal(restoredAdj.recolor!.tolerance, 30);
});

test('Affinity-style recolor preserves dark blue -> red shadows, midtones, and highlights', () => {
  const relLuma = (c: { r: number; g: number; b: number }) =>
    (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;

  const shadowBlue = { r: 15, g: 36, b: 89, a: 255 };
  const midBlue = { r: 29, g: 78, b: 216, a: 255 };
  const highlightBlue = { r: 96, g: 165, b: 250, a: 255 };
  const transpBlue = { r: 29, g: 78, b: 216, a: 0 };

  const params = {
    sourceColor: '#1d4ed8',
    targetColor: '#ef4444',
    hueShift: 0,
    saturation: 0,
    lightness: 0,
    tolerance: 40,
    preserveLuminance: true,
    strength: 1,
    selective: false,
  };

  const shadowRed = applyRecolorToColor(shadowBlue, params);
  const midRed = applyRecolorToColor(midBlue, params);
  const highlightRed = applyRecolorToColor(highlightBlue, params);
  const transpOut = applyRecolorToColor(transpBlue, params);

  assert.deepEqual(transpOut, transpBlue);
  assert.ok(shadowRed.r > shadowRed.b && shadowRed.r > shadowRed.g, 'Shadow must shift red');
  assert.ok(midRed.r > midRed.b && midRed.r > midRed.g, 'Midtone must shift red');
  assert.ok(highlightRed.r > highlightRed.b, 'Highlight must shift red');

  const yShadow = relLuma(shadowRed);
  const yMid = relLuma(midRed);
  const yHighlight = relLuma(highlightRed);
  assert.ok(yShadow < yMid && yMid < yHighlight, `Expected monotonic shading: ${yShadow} < ${yMid} < ${yHighlight}`);
  assert.ok(Math.abs(yShadow - relLuma(shadowBlue)) < 0.03, 'Shadow perceptual luminance preserved');
  assert.ok(Math.abs(yMid - relLuma(midBlue)) < 0.03, 'Midtone perceptual luminance preserved');
  assert.ok(Math.abs(yHighlight - relLuma(highlightBlue)) < 0.05, 'Highlight perceptual luminance preserved');
});

test('maskEnabled=false bypasses mask without losing mask buffer and round-trips in .kssp', () => {
  const baseLayer: SkinLayer = {
    id: 'base',
    name: 'Base Skin',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    isBase: true,
    isModified: true,
  };
  const adjLayer: AdjustmentLayerMeta = {
    id: 'adj-recolor',
    name: 'Jacket Recolor',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    type: 'adjustment',
    adjustmentType: 'recolor',
    maskEnabled: false,
    recolor: {
      sourceColor: '#1d4ed8',
      targetColor: '#ef4444',
      hueShift: 0,
      saturation: 0,
      lightness: 0,
      tolerance: 35,
      preserveLuminance: true,
      strength: 1,
      selective: false,
    },
  };

  const baseBuf = makeSolidBuffer(29, 78, 216, 255);
  const blackMask = createFullBlackMask('64x64');
  const layers = [baseLayer, adjLayer];
  const buffers = new Map([['base', baseBuf]]);
  const masks = new Map([['adj-recolor', blackMask]]);

  // With maskEnabled=false, black mask is bypassed -> pixel recolors to red
  const bypassed = compositeLayerStack(layers, buffers, masks, '64x64', null);
  assert.ok(bypassed[0] > bypassed[2], 'Expected red when mask is disabled');

  // With maskEnabled=true, black mask hides the recolor -> stays blue
  const enabledLayers = [baseLayer, { ...adjLayer, maskEnabled: true }];
  const masked = compositeLayerStack(enabledLayers, buffers, masks, '64x64', null);
  assert.equal(masked[0], 29);
  assert.equal(masked[2], 216);

  // Round-trip maskEnabled=false and selective=false in .kssp
  const bytes = serializeKsspProject({
    skinName: 'Mask Enable Test',
    model: 'classic',
    skinFormat: '64x64',
    selectedLayerId: adjLayer.id,
    activeUvRegion: 'base',
    layers,
    buffers,
    masks,
  });
  const loaded = loadProjectFromBytes(bytes);
  const restored = loaded.layers[1] as AdjustmentLayerMeta;
  assert.equal(restored.maskEnabled, false);
  assert.equal(restored.recolor?.selective, false);
  assert.equal(sampleMaskValue(loaded.masks?.get('adj-recolor'), 0, 64 * 64), 0);

  const cloned = cloneSkinLayerMeta(restored);
  assert.equal(cloned.maskEnabled, false);
});

test('colorPreviewBus emits deduplicated transient hex values and clears cleanly', () => {
  const seen: Array<string | null> = [];
  const unsub = colorPreviewBus.subscribe((hex) => seen.push(hex));
  colorPreviewBus.emit('#FF0000');
  colorPreviewBus.emit('#ff0000');
  colorPreviewBus.emit('#00ff00');
  assert.equal(colorPreviewBus.getCurrent(), '#00ff00');
  colorPreviewBus.clear();
  colorPreviewBus.clear();
  unsub();
  colorPreviewBus.emit('#0000ff');
  colorPreviewBus.clear();
  assert.deepEqual(seen, ['#ff0000', '#00ff00', null]);
});

