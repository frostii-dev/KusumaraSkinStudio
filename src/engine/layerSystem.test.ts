import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  blendPixelInto,
  compositeLayerStack,
  computeLayerPixelDiff,
  LayerCompositeCache,
  mergeTwoLayers,
} from './layerCompositor.ts';
import {
  decodeBase64ToBytes,
  encodeBytesToBase64,
  parseKsspProject,
  serializeKsspProject,
} from './projectFormat.ts';
import { HistoryManager } from './HistoryManager.ts';
import { createEmptyLayerBuffer } from './SkinTexture.ts';
import { getSkinUVRects } from './SkinUV.ts';
import type { LayerBlendMode, SkinLayer } from '../types/skin.ts';

function makeLayer(
  id: string,
  name: string,
  overrides: Partial<SkinLayer> = {},
): SkinLayer {
  return {
    id,
    name,
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    ...overrides,
  };
}

function solidBuffer(r: number, g: number, b: number, a: number, format: '64x64' | '64x32' = '64x64'): Uint8ClampedArray {
  const buf = createEmptyLayerBuffer(format);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = a;
  }
  return buf;
}

describe('layerCompositor — real RGBA blend modes', () => {
  it('composites all 7 blend modes accurately for opaque pixels', () => {
    const cases: Array<{ mode: LayerBlendMode; expected: [number, number, number] }> = [
      { mode: 'normal', expected: [200, 100, 50] },
      { mode: 'multiply', expected: [100, 100, 10] }, // (128/255 * 200/255)*255 ~= 100
      { mode: 'screen', expected: [228, 255, 90] },
      { mode: 'overlay', expected: [200, 255, 20] },
      { mode: 'darken', expected: [128, 100, 50] },
      { mode: 'lighten', expected: [200, 255, 50] },
      { mode: 'additive', expected: [255, 255, 100] },
    ];

    for (const tc of cases) {
      const dst = new Uint8ClampedArray([128, 255, 50, 255]);
      const src = new Uint8ClampedArray([200, 100, 50, 255]);
      blendPixelInto(dst, src, 0, 1, tc.mode);
      assert.equal(dst[3], 255, `${tc.mode} alpha`);
      assert.ok(
        Math.abs(dst[0] - tc.expected[0]) <= 1 &&
          Math.abs(dst[1] - tc.expected[1]) <= 1 &&
          Math.abs(dst[2] - tc.expected[2]) <= 1,
        `${tc.mode}: got [${dst[0]},${dst[1]},${dst[2]}], expected ~[${tc.expected.join(',')}]`,
      );
    }
  });

  it('preserves full transparency and handles semi-transparent alpha without dark halos', () => {
    const dst = new Uint8ClampedArray([0, 0, 0, 0]);
    const src = new Uint8ClampedArray([255, 0, 0, 128]);
    blendPixelInto(dst, src, 0, 0.5, 'multiply');
    assert.equal(dst[0], 255);
    assert.equal(dst[1], 0);
    assert.equal(dst[2], 0);
    assert.equal(dst[3], 64);

    // Zero alpha source leaves backdrop untouched
    const backdrop = new Uint8ClampedArray([40, 80, 120, 255]);
    const transparent = new Uint8ClampedArray([255, 255, 255, 0]);
    blendPixelInto(backdrop, transparent, 0, 1, 'additive');
    assert.deepEqual(Array.from(backdrop), [40, 80, 120, 255]);
  });

  it('respects bottom-to-top order, visibility, opacity, and isolated mode', () => {
    const base = makeLayer('base', 'Base Skin', { isBase: true });
    const mid = makeLayer('mid', 'Jacket', { opacity: 0.5, blendMode: 'normal' });
    const top = makeLayer('top', 'Hat', { visible: false });

    const buffers = new Map([
      ['base', solidBuffer(100, 100, 100, 255)],
      ['mid', solidBuffer(200, 0, 0, 255)],
      ['top', solidBuffer(0, 255, 0, 255)],
    ]);

    const comp = compositeLayerStack([base, mid, top], buffers, '64x64', null);
    assert.equal(comp[0], 150);
    assert.equal(comp[1], 50);
    assert.equal(comp[2], 50);
    assert.equal(comp[3], 255);

    // Isolated mode renders hidden layer verbatim without altering stored visibility flags
    const isolated = compositeLayerStack([base, mid, top], buffers, '64x64', 'top');
    assert.deepEqual(Array.from(isolated.slice(0, 4)), [0, 255, 0, 255]);
    assert.equal(top.visible, false);
    assert.equal(base.visible, true);
  });

  it('merges two layers identically to compositing them and keeps sources untouched', () => {
    const bottom = makeLayer('b', 'Bottom');
    const top = makeLayer('t', 'Top', { blendMode: 'multiply', opacity: 0.5 });
    const bBuf = solidBuffer(200, 100, 50, 255);
    const tBuf = solidBuffer(100, 200, 255, 255);
    const bCopy = new Uint8ClampedArray(bBuf);

    const merged = mergeTwoLayers(bottom, bBuf, top, tBuf, '64x64');
    const comp = compositeLayerStack(
      [bottom, top],
      new Map([
        ['b', bBuf],
        ['t', tBuf],
      ]),
      '64x64',
    );
    assert.deepEqual(merged, comp);
    assert.deepEqual(bBuf, bCopy);
  });

  it('caches composite & 3D split buffers and invalidates only on revision change', () => {
    const cache = new LayerCompositeCache();
    const base = makeLayer('base', 'Base Skin', { isBase: true });
    const buffers = new Map([['base', solidBuffer(120, 140, 160, 255)]]);
    const uvRects = getSkinUVRects('classic', '64x64');

    const c1 = cache.getComposite(1, [base], buffers, '64x64', null);
    const c2 = cache.getComposite(1, [base], buffers, '64x64', null);
    assert.equal(c1, c2);
    assert.equal(cache.compositeMisses, 1);
    assert.equal(cache.compositeHits, 1);

    const s1 = cache.getSplitFor3D(1, [base], buffers, '64x64', 'classic', null, uvRects);
    const s2 = cache.getSplitFor3D(1, [base], buffers, '64x64', 'classic', null, uvRects);
    assert.equal(s1.base, s2.base);
    assert.equal(s1.outer, s2.outer);

    const c3 = cache.getComposite(2, [base], buffers, '64x64', null);
    assert.equal(c3, c1); // reused allocated buffer without extra allocation
    assert.equal(cache.compositeMisses, 2);
  });

  it('computes sparse pixel diffs accurately', () => {
    const before = createEmptyLayerBuffer('64x64');
    const after = new Uint8ClampedArray(before);
    after[0] = 10;
    after[1] = 20;
    after[2] = 30;
    after[3] = 255;
    after[40] = 255;
    after[43] = 128;

    const diff = computeLayerPixelDiff(before, after);
    assert.equal(diff.length, 2);
    assert.equal(diff[0].index, 0);
    assert.equal(diff[1].index, 10);
    assert.equal(diff[1].newA, 128);
  });
});

describe('HistoryManager — layer stack commands & coalescing', () => {
  it('supports pixel edits, add, delete, reorder, stack ops, and coalesced opacity drags', () => {
    const hm = new HistoryManager(50);

    hm.push('Paint Base', 'base', [
      { index: 0, oldR: 0, oldG: 0, oldB: 0, oldA: 0, newR: 255, newG: 0, newB: 0, newA: 255 },
    ]);

    hm.pushMetaCoalesced('Opacity Layer', 'base', { opacity: 1 }, { opacity: 0.8 });
    hm.pushMetaCoalesced('Opacity Layer', 'base', { opacity: 0.8 }, { opacity: 0.5 });
    hm.pushMetaCoalesced('Opacity Layer', 'base', { opacity: 0.5 }, { opacity: 0.25 });

    // Coalesced into 1 opacity entry + 1 paint entry
    assert.equal(hm.getCounts().undoCount, 2);

    const undoneMeta = hm.undo();
    assert.equal(undoneMeta?.kind, 'layer-meta');
    if (undoneMeta?.kind === 'layer-meta') {
      assert.equal(undoneMeta.before.opacity, 1);
      assert.equal(undoneMeta.after.opacity, 0.25);
    }

    hm.pushEntry({
      kind: 'layer-reorder',
      label: 'Reorder Hat',
      beforeOrder: ['base', 'hat'],
      afterOrder: ['hat', 'base'],
    });
    assert.equal(hm.getCounts().redoCount, 0);

    const undoneReorder = hm.undo();
    assert.equal(undoneReorder?.kind, 'layer-reorder');
    const redoneReorder = hm.redo();
    assert.equal(redoneReorder?.kind, 'layer-reorder');
  });
});

describe('projectFormat — lossless .kssp serialization', () => {
  it('round-trips Base64 bytes identically', () => {
    const raw = new Uint8ClampedArray(256);
    for (let i = 0; i < raw.length; i++) raw[i] = i;
    const encoded = encodeBytesToBase64(raw);
    const decoded = decodeBase64ToBytes(encoded);
    assert.deepEqual(decoded, raw);
  });

  it('serializes and restores a full multi-layer .kssp project losslessly', () => {
    const base = makeLayer('layer-base', 'Base Skin', { isBase: true });
    const jacket = makeLayer('layer-jacket', 'Jacket', {
      opacity: 0.75,
      blendMode: 'multiply',
      locked: true,
    });
    const baseBuf = solidBuffer(12, 34, 56, 255);
    const jacketBuf = solidBuffer(200, 150, 90, 180);
    jacketBuf[4] = 99;
    jacketBuf[7] = 255;

    const archive = serializeKsspProject({
      skinName: 'Forest Ranger',
      model: 'slim',
      skinFormat: '64x64',
      selectedLayerId: 'layer-jacket',
      activeUvRegion: 'outer',
      layers: [base, jacket],
      buffers: new Map([
        ['layer-base', baseBuf],
        ['layer-jacket', jacketBuf],
      ]),
    });

    const loaded = parseKsspProject(archive);
    assert.equal(loaded.skinName, 'Forest Ranger');
    assert.equal(loaded.model, 'slim');
    assert.equal(loaded.skinFormat, '64x64');
    assert.equal(loaded.baseLayerId, 'layer-base');
    assert.equal(loaded.selectedLayerId, 'layer-jacket');
    assert.equal(loaded.activeUvRegion, 'outer');
    assert.equal(loaded.migratedFromLegacy, false);
    assert.equal(loaded.layers.length, 2);
    assert.equal(loaded.layers[1].blendMode, 'multiply');
    assert.equal(loaded.layers[1].opacity, 0.75);
    assert.equal(loaded.layers[1].locked, true);
    assert.deepEqual(loaded.buffers.get('layer-base'), baseBuf);
    assert.deepEqual(loaded.buffers.get('layer-jacket'), jacketBuf);
  });

  it('rejects empty or corrupted .kssp archives', () => {
    assert.throws(() => parseKsspProject(new Uint8Array(0)), /empty or truncated/i);
    assert.throws(() => parseKsspProject(new Uint8Array([1, 2, 3, 4, 5])), /unable to read ZIP/i);
  });
});
