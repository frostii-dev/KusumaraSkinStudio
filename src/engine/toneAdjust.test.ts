import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TONE_PARAMS,
  applyTonePixelWithContext,
  clampToneParams,
  isIdentityTone,
  prepareToneContext,
  type ToneParams,
} from './toneAdjust';
import { applyAdjustmentLayerToBuffer, createFullWhiteMask, createFullBlackMask } from './adjustmentCompositor';
import { createEmptyLayerBuffer } from './SkinTexture';
import { cloneSkinLayerMeta } from './layerCompositor';
import { loadProjectFromBytes, serializeKsspProject } from './projectFormat';
import type { SkinLayer } from '../types/skin';

function tone(patch: Partial<ToneParams>): ToneParams {
  return { ...DEFAULT_TONE_PARAMS, ...patch };
}

function px(params: ToneParams, r: number, g: number, b: number): [number, number, number] {
  return applyTonePixelWithContext(r, g, b, prepareToneContext(params));
}

test('default tone parameters are identity', () => {
  assert.equal(isIdentityTone(DEFAULT_TONE_PARAMS), true);
  assert.deepEqual(px(DEFAULT_TONE_PARAMS, 10, 128, 250), [10, 128, 250]);
});

test('exposure +1 stop roughly doubles mid values and clamps at white', () => {
  assert.deepEqual(px(tone({ exposure: 1 }), 64, 64, 64), [128, 128, 128]);
  assert.deepEqual(px(tone({ exposure: 1 }), 200, 200, 200), [255, 255, 255]);
});

test('invert and grayscale operate per pixel', () => {
  assert.deepEqual(px(tone({ invert: true }), 0, 100, 255), [255, 155, 0]);
  const [r, g, b] = px(tone({ grayscale: true }), 255, 0, 0);
  assert.equal(r, g);
  assert.equal(g, b);
  assert.ok(r > 0 && r < 255);
});

test('posterize quantizes to the requested level count', () => {
  const out = px(tone({ posterize: 2 }), 100, 200, 30);
  for (const v of out) assert.ok(v === 0 || v === 255, `got ${v}`);
});

test('temperature warms red and cools blue', () => {
  const [r, , b] = px(tone({ temperature: 80 }), 128, 128, 128);
  assert.ok(r > 128 && b < 128);
});

test('clampToneParams sanitizes out-of-range and non-finite values', () => {
  const c = clampToneParams({
    exposure: 99,
    brightness: Number.NaN,
    contrast: -500,
    gamma: 0,
    temperature: 0,
    tint: 0,
    grayscale: false,
    posterize: 1,
    invert: false,
  });
  assert.equal(c.exposure, 3);
  assert.equal(c.brightness, 0);
  assert.equal(c.contrast, -100);
  assert.equal(c.gamma, 0.1);
  assert.equal(c.posterize, 0);
});

function solidBuffer(r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const buf = createEmptyLayerBuffer('64x64');
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = a;
  }
  return buf;
}

function toneLayer(patch: Partial<SkinLayer>): SkinLayer {
  return {
    id: 'adj',
    name: 'Tone',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    type: 'adjustment',
    adjustmentType: 'tone',
    tone: tone({ invert: true }),
    ...patch,
  };
}

test('adjustment pass leaves transparent pixels alone and respects opacity', () => {
  const buf = solidBuffer(0, 0, 0, 255);
  buf[3] = 0; // first pixel transparent
  const layer = toneLayer({ opacity: 0.5 });
  applyAdjustmentLayerToBuffer(buf, layer as never, createFullWhiteMask('64x64'), '64x64');
  assert.equal(buf[3], 0);
  assert.equal(buf[4], 128); // half-strength invert of black (0 -> 255 at full)
});

test('black mask blocks the tone adjustment entirely', () => {
  const buf = solidBuffer(10, 20, 30);
  applyAdjustmentLayerToBuffer(buf, toneLayer({}) as never, createFullBlackMask('64x64'), '64x64');
  assert.deepEqual([buf[0], buf[1], buf[2]], [10, 20, 30]);
});

test('identity tone layer does not change pixels', () => {
  const buf = solidBuffer(10, 20, 30);
  applyAdjustmentLayerToBuffer(
    buf,
    toneLayer({ tone: { ...DEFAULT_TONE_PARAMS } }) as never,
    createFullWhiteMask('64x64'),
    '64x64',
  );
  assert.deepEqual([buf[0], buf[1], buf[2]], [10, 20, 30]);
});

test('tone layer metadata survives clone and a project save/load round trip', () => {
  const base: SkinLayer = {
    id: 'layer-base',
    name: 'Base',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    isBase: true,
  };
  const adj = toneLayer({ tone: tone({ exposure: 0.5, grayscale: true, posterize: 4 }) });
  assert.deepEqual(cloneSkinLayerMeta(adj).tone, adj.tone);

  const layers = [base, adj];
  const buffers = new Map<string, Uint8ClampedArray>([
    [base.id, solidBuffer(50, 60, 70)],
    [adj.id, createEmptyLayerBuffer('64x64')],
  ]);
  const bytes = serializeKsspProject({
    skinName: 'Tone Test',
    model: 'classic',
    skinFormat: '64x64',
    selectedLayerId: adj.id,
    activeUvRegion: 'layer-base',
    layers,
    buffers,
    masks: new Map(),
  } as never);
  const loaded = loadProjectFromBytes(bytes);
  const restored = loaded.layers.find((l) => l.id === adj.id);
  assert.ok(restored);
  assert.deepEqual(restored.tone, adj.tone);
});
