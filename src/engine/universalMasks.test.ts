import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFullBlackMask,
  createFullWhiteMask,
  createMaskFromSelection,
  sampleMaskValue,
} from './adjustmentCompositor';
import { compositeLayerStack } from './layerCompositor';
import {
  parseKsspProject,
  serializeKsspProject,
  type KsspManifest,
} from './projectFormat';
import { SKIN_WIDTH, createEmptyLayerBuffer, getSkinHeight } from './SkinTexture';
import type { SelectionRect, SkinLayer } from '../types/skin';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import { encodeRgbaToPng } from './pngCodec';

function fillSolid(buf: Uint8ClampedArray, r: number, g: number, b: number, a = 255): void {
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = a;
  }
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
  const o = (y * SKIN_WIDTH + x) * 4;
  buf[o] = r;
  buf[o + 1] = g;
  buf[o + 2] = b;
  buf[o + 3] = a;
}

function getPx(buf: Uint8ClampedArray, x: number, y: number): [number, number, number, number] {
  const o = (y * SKIN_WIDTH + x) * 4;
  return [buf[o], buf[o + 1], buf[o + 2], buf[o + 3]];
}

test('createMaskFromSelection creates exact-dimension mask from rectangular selection without mutating selection', () => {
  const selection: SelectionRect = { x: 4, y: 6, w: 3, h: 2 };
  const snapshot = { ...selection };
  const mask = createMaskFromSelection(selection, '64x64');

  assert.equal(mask.length, SKIN_WIDTH * 64 * 4);
  assert.deepEqual(selection, snapshot);
  // Inside selection -> white (255,255,255,255)
  assert.deepEqual(getPx(mask, 4, 6), [255, 255, 255, 255]);
  assert.deepEqual(getPx(mask, 6, 7), [255, 255, 255, 255]);
  // Outside selection -> black (0,0,0,255)
  assert.deepEqual(getPx(mask, 3, 6), [0, 0, 0, 255]);
  assert.deepEqual(getPx(mask, 7, 7), [0, 0, 0, 255]);
  assert.deepEqual(getPx(mask, 0, 0), [0, 0, 0, 255]);
});

test('createMaskFromSelection handles irregular binary 0/1 masks and preserves exact pixels', () => {
  const selMask = new Uint8Array(SKIN_WIDTH * 64);
  selMask[2 * SKIN_WIDTH + 3] = 1;
  selMask[5 * SKIN_WIDTH + 9] = 1;
  const copy = new Uint8Array(selMask);

  const selection: SelectionRect = { x: 3, y: 2, w: 7, h: 4, mask: selMask };
  const mask = createMaskFromSelection(selection, '64x64');

  assert.deepEqual(selMask, copy);
  assert.deepEqual(getPx(mask, 3, 2), [255, 255, 255, 255]);
  assert.deepEqual(getPx(mask, 9, 5), [255, 255, 255, 255]);
  // Inside bounding box but unselected -> black
  assert.deepEqual(getPx(mask, 4, 2), [0, 0, 0, 255]);
});

test('createMaskFromSelection preserves partial grayscale 0..255 feathered coverage', () => {
  const selMask = new Uint8Array(SKIN_WIDTH * 64);
  selMask[1 * SKIN_WIDTH + 1] = 255;
  selMask[1 * SKIN_WIDTH + 2] = 128;
  selMask[1 * SKIN_WIDTH + 3] = 64;

  const selection: SelectionRect = { x: 1, y: 1, w: 3, h: 1, mask: selMask };
  const mask = createMaskFromSelection(selection, '64x64');

  assert.deepEqual(getPx(mask, 1, 1), [255, 255, 255, 255]);
  assert.deepEqual(getPx(mask, 2, 1), [128, 128, 128, 255]);
  assert.deepEqual(getPx(mask, 3, 1), [64, 64, 64, 255]);
  assert.deepEqual(getPx(mask, 4, 1), [0, 0, 0, 255]);
});

test('createMaskFromSelection clips cleanly to 64x32 legacy dimensions', () => {
  const selection: SelectionRect = { x: 60, y: 30, w: 10, h: 10 };
  const mask = createMaskFromSelection(selection, '64x32');
  assert.equal(mask.length, SKIN_WIDTH * getSkinHeight('64x32') * 4);
  assert.deepEqual(getPx(mask, 63, 31), [255, 255, 255, 255]);
  assert.deepEqual(getPx(mask, 59, 31), [0, 0, 0, 255]);
});

test('compositeLayerStack applies universal masks to ordinary pixel layers and Base Skin', () => {
  const baseLayer: SkinLayer = {
    id: 'base',
    name: 'Base Skin',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    isBase: true,
    maskEnabled: true,
    maskInverted: false,
  };
  const overlayLayer: SkinLayer = {
    id: 'overlay',
    name: 'Overlay',
    visible: true,
    opacity: 0.5,
    blendMode: 'normal',
    locked: false,
    maskEnabled: true,
    maskInverted: false,
  };

  const baseBuf = createEmptyLayerBuffer('64x64');
  fillSolid(baseBuf, 20, 40, 200, 255);
  const overlayBuf = createEmptyLayerBuffer('64x64');
  fillSolid(overlayBuf, 220, 40, 20, 255);

  const baseMask = createFullWhiteMask('64x64');
  setPx(baseMask, 0, 0, 0, 0, 0, 255); // hide base at (0,0)

  const overlayMask = createFullBlackMask('64x64');
  setPx(overlayMask, 1, 0, 255, 255, 255, 255); // reveal overlay at (1,0)
  setPx(overlayMask, 2, 0, 128, 128, 128, 255); // 50% mask × 50% opacity = 25% overlay at (2,0)

  const buffers = new Map([
    ['base', baseBuf],
    ['overlay', overlayBuf],
  ]);
  const masks = new Map([
    ['base', baseMask],
    ['overlay', overlayMask],
  ]);

  const out = compositeLayerStack([baseLayer, overlayLayer], buffers, masks, '64x64', null);

  // (0,0): both masked out -> transparent
  assert.deepEqual(getPx(out, 0, 0), [0, 0, 0, 0]);
  // (1,0): overlay at 50% over blue base
  const p1 = getPx(out, 1, 0);
  assert.equal(p1[0], 120);
  assert.equal(p1[1], 40);
  assert.equal(p1[2], 110);
  assert.equal(p1[3], 255);
  // (2,0): overlay at ~25% over blue base
  const p2 = getPx(out, 2, 0);
  assert.ok(Math.abs(p2[0] - 70) <= 2, `expected R ~70 got ${p2[0]}`);
  assert.ok(Math.abs(p2[2] - 155) <= 2, `expected B ~155 got ${p2[2]}`);
  // (3,0): overlay masked out -> pure base
  assert.deepEqual(getPx(out, 3, 0), [20, 40, 200, 255]);

  // Disabled mask ignores mask completely without discarding data
  const disabledOverlay: SkinLayer = { ...overlayLayer, maskEnabled: false };
  const outDisabled = compositeLayerStack(
    [baseLayer, disabledOverlay],
    buffers,
    masks,
    '64x64',
    null,
  );
  assert.deepEqual(getPx(outDisabled, 3, 0), [120, 40, 110, 255]);

  // Inverted mask flips black/white regions
  const invertedOverlay: SkinLayer = { ...overlayLayer, maskInverted: true };
  const outInverted = compositeLayerStack(
    [baseLayer, invertedOverlay],
    buffers,
    masks,
    '64x64',
    null,
  );
  assert.deepEqual(getPx(outInverted, 1, 0), [20, 40, 200, 255]);
  assert.deepEqual(getPx(outInverted, 3, 0), [120, 40, 110, 255]);

  // Isolated pixel layer respects its own mask
  const outIso = compositeLayerStack(
    [baseLayer, overlayLayer],
    buffers,
    masks,
    '64x64',
    'overlay',
  );
  assert.deepEqual(getPx(outIso, 0, 0), [0, 0, 0, 0]);
  assert.equal(getPx(outIso, 1, 0)[3], 128);
  assert.ok(Math.abs(getPx(outIso, 2, 0)[3] - 64) <= 2);
});

test('compositeLayerStack leaves unmasked layers on exact fast path', () => {
  const baseLayer: SkinLayer = {
    id: 'base',
    name: 'Base',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    isBase: true,
  };
  const buf = createEmptyLayerBuffer('64x64');
  setPx(buf, 5, 5, 11, 22, 33, 200);
  const out = compositeLayerStack([baseLayer], new Map([['base', buf]]), new Map(), '64x64', null);
  assert.deepEqual(getPx(out, 5, 5), [11, 22, 33, 200]);
  assert.deepEqual(getPx(out, 0, 0), [0, 0, 0, 0]);
});

test('.kssp round-trip persists optional universal masks, keeps mask-free layers clean, and preserves activeMaskLayerId', () => {
  const baseLayer: SkinLayer = {
    id: 'base',
    name: 'Base Skin',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    isBase: true,
    maskEnabled: true,
    maskVisible: true,
    maskInverted: false,
  };
  const paintMasked: SkinLayer = {
    id: 'paint-1',
    name: 'Armor',
    visible: true,
    opacity: 0.9,
    blendMode: 'normal',
    locked: false,
    maskEnabled: false,
    maskVisible: false,
    maskInverted: true,
  };
  const paintUnmasked: SkinLayer = {
    id: 'paint-2',
    name: 'Plain Overlay',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
  };
  const adjUnmasked: SkinLayer = {
    id: 'adj-1',
    name: 'Recolor',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    type: 'adjustment',
    adjustmentType: 'recolor',
    recolor: {
      sourceColor: '#3b82f6',
      targetColor: '#22c55e',
      hueShift: 0,
      saturation: 0,
      lightness: 0,
      tolerance: 40,
      strength: 1,
      preserveLuminance: true,
      selective: false,
    },
  };

  const baseBuf = createEmptyLayerBuffer('64x64');
  setPx(baseBuf, 0, 0, 100, 150, 200, 255);
  const paint1Buf = createEmptyLayerBuffer('64x64');
  setPx(paint1Buf, 1, 1, 255, 0, 0, 255);
  const paint2Buf = createEmptyLayerBuffer('64x64');
  setPx(paint2Buf, 2, 2, 0, 255, 0, 255);

  const baseMask = createFullWhiteMask('64x64');
  setPx(baseMask, 0, 0, 120, 120, 120, 255);
  const paint1Mask = createFullBlackMask('64x64');
  setPx(paint1Mask, 1, 1, 255, 255, 255, 255);

  const bytes = serializeKsspProject({
    skinName: 'Universal Masks',
    model: 'classic',
    skinFormat: '64x64',
    selectedLayerId: 'paint-1',
    activeMaskLayerId: 'paint-1',
    activeUvRegion: 'base',
    layers: [baseLayer, paintMasked, paintUnmasked, adjUnmasked],
    buffers: new Map([
      ['base', baseBuf],
      ['paint-1', paint1Buf],
      ['paint-2', paint2Buf],
    ]),
    masks: new Map([
      ['base', baseMask],
      ['paint-1', paint1Mask],
    ]),
  });

  // Verify raw manifest leaves mask-free layers without maskFile or mask flags
  const rawEntries = unzipSync(bytes);
  const rawManifest = JSON.parse(new TextDecoder().decode(rawEntries['manifest.json'])) as KsspManifest;
  assert.equal(rawManifest.activeMaskLayerId, 'paint-1');
  const mBase = rawManifest.layers.find((l) => l.id === 'base')!;
  const mPaint1 = rawManifest.layers.find((l) => l.id === 'paint-1')!;
  const mPaint2 = rawManifest.layers.find((l) => l.id === 'paint-2')!;
  const mAdj1 = rawManifest.layers.find((l) => l.id === 'adj-1')!;
  assert.ok(mBase.maskFile);
  assert.ok(mPaint1.maskFile);
  assert.equal(mPaint2.maskFile, undefined);
  assert.equal(mPaint2.maskEnabled, undefined);
  assert.equal(mAdj1.maskFile, undefined);
  assert.equal(mAdj1.maskEnabled, undefined);

  // Round-trip parse
  const parsed = parseKsspProject(bytes);
  assert.equal(parsed.activeMaskLayerId, 'paint-1');
  assert.ok(parsed.masks);
  assert.equal(parsed.masks.size, 2);
  assert.equal(parsed.masks.has('base'), true);
  assert.equal(parsed.masks.has('paint-1'), true);
  assert.equal(parsed.masks.has('paint-2'), false);
  assert.equal(parsed.masks.has('adj-1'), false);
  assert.equal(sampleMaskValue(parsed.masks.get('base'), 0, SKIN_WIDTH * 64), 120);
  assert.equal(sampleMaskValue(parsed.masks.get('paint-1'), 1 * SKIN_WIDTH + 1, SKIN_WIDTH * 64), 255);

  const loadedPaint1 = parsed.layers.find((l) => l.id === 'paint-1')!;
  assert.equal(loadedPaint1.maskEnabled, false);
  assert.equal(loadedPaint1.maskInverted, true);
  assert.equal(loadedPaint1.maskVisible, false);

  const loadedBase = parsed.layers.find((l) => l.id === 'base')!;
  assert.equal(loadedBase.maskVisible, true);
});

test('legacy .kssp without maskFile loads cleanly with no auto-generated masks', () => {
  const buf = createEmptyLayerBuffer('64x64');
  setPx(buf, 0, 0, 80, 90, 100, 255);
  const manifest: KsspManifest = {
    format: 'kusumara-skin-studio-project',
    schemaVersion: 2,
    app: 'Kusumara Skin Studio',
    savedAt: '2026-01-01T00:00:00.000Z',
    skinName: 'Legacy',
    model: 'classic',
    skinFormat: '64x64',
    baseLayerId: 'base',
    selectedLayerId: 'base',
    activeUvRegion: 'base',
    layers: [
      {
        id: 'base',
        name: 'Base Skin',
        visible: true,
        opacity: 1,
        blendMode: 'normal',
        locked: false,
        isBase: true,
        file: 'layers/layer_001.png',
      },
      {
        id: 'adj',
        name: 'Curves',
        visible: true,
        opacity: 1,
        blendMode: 'normal',
        locked: false,
        type: 'adjustment',
        adjustmentType: 'curves',
        curves: {
          channel: 'rgb',
          pointsRgb: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          pointsR: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          pointsG: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
          pointsB: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
        },
      },
    ],
  };

  const zipped = zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'layers/layer_001.png': encodeRgbaToPng(buf, SKIN_WIDTH, 64),
  });
  const loaded = parseKsspProject(zipped);
  assert.ok(loaded.masks);
  assert.equal(loaded.masks.size, 0);
  assert.equal(loaded.activeMaskLayerId, null);
  assert.equal(loaded.layers.length, 2);
});

test('multi-layer compositing with 10 masked pixel layers stays fast and accurate', () => {
  const layers: SkinLayer[] = [];
  const buffers = new Map<string, Uint8ClampedArray>();
  const masks = new Map<string, Uint8ClampedArray>();
  for (let i = 0; i < 10; i++) {
    const id = `l-${i}`;
    layers.push({
      id,
      name: `Layer ${i}`,
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      locked: false,
      maskEnabled: true,
    });
    const b = createEmptyLayerBuffer('64x64');
    setPx(b, i, 0, i * 25, 100, 200, 255);
    buffers.set(id, b);
    const m = createFullBlackMask('64x64');
    setPx(m, i, 0, 255, 255, 255, 255);
    masks.set(id, m);
  }

  const start = performance.now();
  const out = compositeLayerStack(layers, buffers, masks, '64x64', null);
  const elapsedMs = performance.now() - start;

  for (let i = 0; i < 10; i++) {
    assert.deepEqual(getPx(out, i, 0), [i * 25, 100, 200, 255]);
  }
  assert.deepEqual(getPx(out, 20, 0), [0, 0, 0, 0]);
  assert.ok(elapsedMs < 200, `compositing 10 masked layers took ${elapsedMs.toFixed(1)}ms`);
});
