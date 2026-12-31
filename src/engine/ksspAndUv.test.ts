import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { decodePngToRgba, encodeRgbaToPng } from './pngCodec.ts';
import {
  LEGACY_PROJECT_FORMAT_MAGIC,
  LEGACY_PROJECT_SCHEMA_VERSION,
  PROJECT_FORMAT_MAGIC,
  PROJECT_SCHEMA_VERSION,
  encodeBytesToBase64,
  formatKsspFileName,
  isSafeArchivePath,
  loadProjectFromBytes,
  parseKsspProject,
  serializeKsspProject,
} from './projectFormat.ts';
import {
  buildDeduplicatedUVBoundarySegments,
  projectUVSegmentToScreenBar,
} from './uvOverlay.ts';
import {
  createBaseLayerMeta,
  findBaseLayer,
  findBaseLayerIndex,
  hasBaseLayer,
  normalizeSingleBaseLayer,
} from './baseLayer.ts';
import { createEmptyLayerBuffer } from './SkinTexture.ts';
import type { BodyPartId, SkinLayer, UVRect } from '../types/skin.ts';

function fillRgba(
  w: number,
  h: number,
  fn: (x: number, y: number) => [number, number, number, number],
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = fn(x, y);
      const i = (y * w + x) * 4;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = a;
    }
  }
  return buf;
}

describe('pngCodec — lossless straight RGBA PNG encoding & validation', () => {
  it('round-trips arbitrary RGBA pixels including full and partial transparency', () => {
    const pixels = fillRgba(64, 64, (x, y) => [
      (x * 4) & 0xff,
      (y * 4) & 0xff,
      ((x + y) * 3) & 0xff,
      x === 0 ? 0 : y === 0 ? 128 : 255,
    ]);
    const png = encodeRgbaToPng(pixels, 64, 64);
    const decoded = decodePngToRgba(png);
    assert.equal(decoded.width, 64);
    assert.equal(decoded.height, 64);
    assert.deepEqual(decoded.pixels, pixels);
  });

  it('rejects invalid signature and corrupted CRC', () => {
    const pixels = createEmptyLayerBuffer('64x64');
    const png = encodeRgbaToPng(pixels, 64, 64);

    const badSig = png.slice();
    badSig[0] = 0;
    assert.throws(() => decodePngToRgba(badSig), /signature/i);

    const badCrc = png.slice();
    badCrc[badCrc.length - 1] ^= 0xff;
    assert.throws(() => decodePngToRgba(badCrc), /CRC mismatch/i);
  });
});

describe('projectFormat — .kssp ZIP archive structure, validation & legacy migration', () => {
  it('writes manifest.json, per-layer PNGs, preview PNG, editor settings, and preserves base metadata', () => {
    const base: SkinLayer = createBaseLayerMeta('layer-base', 'Hero Base', true);
    const hat: SkinLayer = {
      id: 'layer-hat',
      name: 'Crown',
      visible: false,
      opacity: 0.6,
      blendMode: 'overlay',
      locked: true,
    };
    const baseBuf = fillRgba(64, 64, (x, y) => [x * 3, y * 2, 120, 255]);
    const hatBuf = fillRgba(64, 64, (x, y) => (x < 8 && y < 8 ? [255, 215, 0, 200] : [0, 0, 0, 0]));

    const archiveBytes = serializeKsspProject({
      skinName: 'Emerald Knight',
      model: 'slim',
      skinFormat: '64x64',
      selectedLayerId: 'layer-hat',
      activeUvRegion: 'outer',
      layers: [base, hat],
      buffers: new Map([
        ['layer-base', baseBuf],
        ['layer-hat', hatBuf],
      ]),
      editorSettings: {
        showPixelGrid2d: true,
        showRegionOutlines2d: true,
        showRegionLabels2d: false,
        showPixelGrid3d: false,
        showGrid3d: true,
        lightingPreset: 'directional',
        pose: 'hero',
      },
    });

    const entries = unzipSync(archiveBytes);
    assert.ok(entries['manifest.json']);
    assert.ok(entries['layers/layer_001.png']);
    assert.ok(entries['layers/layer_002.png']);
    assert.ok(entries['previews/thumbnail.png']);

    const manifest = JSON.parse(strFromU8(entries['manifest.json']));
    assert.equal(manifest.format, PROJECT_FORMAT_MAGIC);
    assert.equal(manifest.schemaVersion, PROJECT_SCHEMA_VERSION);
    assert.equal(manifest.baseLayerId, 'layer-base');
    assert.equal(manifest.layers[0].isBase, true);
    assert.equal(manifest.layers[0].isModified, true);
    assert.equal(manifest.layers[1].visible, false);

    // Verify preview PNG is valid and decodable
    const preview = decodePngToRgba(entries['previews/thumbnail.png']);
    assert.equal(preview.width, 64);
    assert.equal(preview.height, 64);

    // Verify full round-trip via loadProjectFromBytes
    const loaded = loadProjectFromBytes(archiveBytes);
    assert.equal(loaded.migratedFromLegacy, false);
    assert.equal(loaded.skinName, 'Emerald Knight');
    assert.equal(loaded.model, 'slim');
    assert.equal(loaded.baseLayerId, 'layer-base');
    assert.equal(loaded.selectedLayerId, 'layer-hat');
    assert.equal(loaded.activeUvRegion, 'outer');
    assert.equal(loaded.layers[0].isBase, true);
    assert.equal(loaded.layers[0].isModified, true);
    assert.equal(loaded.editorSettings?.lightingPreset, 'directional');
    assert.equal(loaded.editorSettings?.pose, 'hero');
    assert.deepEqual(loaded.buffers.get('layer-base'), baseBuf);
    assert.deepEqual(loaded.buffers.get('layer-hat'), hatBuf);
  });

  it('preserves base-less projects with baseLayerId = null', () => {
    const overlay: SkinLayer = {
      id: 'layer-overlay',
      name: 'Base Skin', // Intentionally named "Base Skin" without isBase flag
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      locked: false,
    };
    const buf = createEmptyLayerBuffer('64x32');
    const archiveBytes = serializeKsspProject({
      skinName: 'No Base Skin',
      model: 'classic',
      skinFormat: '64x32',
      selectedLayerId: 'layer-overlay',
      activeUvRegion: 'base',
      layers: [overlay],
      buffers: new Map([['layer-overlay', buf]]),
    });

    const loaded = parseKsspProject(archiveBytes);
    assert.equal(loaded.baseLayerId, null);
    assert.equal(hasBaseLayer(loaded.layers), false);
    assert.equal(loaded.skinFormat, '64x32');
  });

  it('migrates legacy .kusumara v1 JSON projects with migratedFromLegacy = true', () => {
    const baseBuf = fillRgba(64, 64, () => [10, 20, 30, 255]);
    const legacyJson = JSON.stringify({
      format: LEGACY_PROJECT_FORMAT_MAGIC,
      schemaVersion: LEGACY_PROJECT_SCHEMA_VERSION,
      app: 'Kusumara Skin Studio',
      savedAt: '2026-01-01T00:00:00.000Z',
      skinName: 'Legacy Hero',
      model: 'classic',
      skinFormat: '64x64',
      selectedLayerId: 'layer-base',
      activeUvRegion: 'base',
      layers: [
        {
          id: 'layer-base',
          name: 'Base Skin',
          visible: true,
          opacity: 1,
          blendMode: 'normal',
          locked: false,
          isBase: true,
          pixelsBase64: encodeBytesToBase64(baseBuf),
        },
      ],
    });

    const loaded = loadProjectFromBytes(strToU8(legacyJson));
    assert.equal(loaded.migratedFromLegacy, true);
    assert.equal(loaded.skinName, 'Legacy Hero');
    assert.equal(loaded.baseLayerId, 'layer-base');
    assert.deepEqual(loaded.buffers.get('layer-base'), baseBuf);
  });

  it('rejects path traversal, missing manifest/PNG, bad dimensions, duplicate IDs, and wrong schema', () => {
    assert.equal(isSafeArchivePath('layers/layer_001.png', 'layer'), true);
    assert.equal(isSafeArchivePath('../evil.png', 'layer'), false);
    assert.equal(isSafeArchivePath('/abs.png', 'layer'), false);
    assert.equal(isSafeArchivePath('layers\\bad.png', 'layer'), false);
    assert.equal(isSafeArchivePath('layers/nested/a.png', 'layer'), false);

    // Missing manifest
    assert.throws(() => parseKsspProject(zipSync({ 'readme.txt': strToU8('hi') })), /missing manifest/i);

    // Wrong schema version
    const wrongSchema = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: PROJECT_FORMAT_MAGIC,
          schemaVersion: 99,
          model: 'classic',
          skinFormat: '64x64',
          layers: [],
        }),
      ),
    });
    assert.throws(() => parseKsspProject(wrongSchema), /Unsupported \.kssp schema version/i);

    // Path traversal inside archive
    const traversal = zipSync({
      'manifest.json': strToU8('{}'),
      '../escape.png': new Uint8Array([1, 2, 3]),
    });
    assert.throws(() => parseKsspProject(traversal), /Unsafe path/i);

    // Missing layer PNG
    const missingPng = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: PROJECT_FORMAT_MAGIC,
          schemaVersion: PROJECT_SCHEMA_VERSION,
          model: 'classic',
          skinFormat: '64x64',
          layers: [{ id: 'a', name: 'Missing', file: 'layers/layer_001.png' }],
        }),
      ),
    });
    assert.throws(() => parseKsspProject(missingPng), /Missing image data/i);

    // Mismatched PNG dimensions
    const wrongDimPng = encodeRgbaToPng(new Uint8ClampedArray(16 * 16 * 4), 16, 16);
    const wrongDim = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: PROJECT_FORMAT_MAGIC,
          schemaVersion: PROJECT_SCHEMA_VERSION,
          model: 'classic',
          skinFormat: '64x64',
          layers: [{ id: 'a', name: 'BadDim', file: 'layers/layer_001.png' }],
        }),
      ),
      'layers/layer_001.png': wrongDimPng,
    });
    assert.throws(() => parseKsspProject(wrongDim), /dimensions/i);

    // Duplicate layer IDs
    const validPng = encodeRgbaToPng(createEmptyLayerBuffer('64x64'), 64, 64);
    const dupIds = zipSync({
      'manifest.json': strToU8(
        JSON.stringify({
          format: PROJECT_FORMAT_MAGIC,
          schemaVersion: PROJECT_SCHEMA_VERSION,
          model: 'classic',
          skinFormat: '64x64',
          layers: [
            { id: 'dup', name: 'One', file: 'layers/layer_001.png' },
            { id: 'dup', name: 'Two', file: 'layers/layer_002.png' },
          ],
        }),
      ),
      'layers/layer_001.png': validPng,
      'layers/layer_002.png': validPng,
    });
    assert.throws(() => parseKsspProject(dupIds), /duplicate layer ID/i);
  });

  it('formats filenames cleanly with .kssp extension and strips legacy .kusumara', () => {
    assert.equal(formatKsspFileName('My Hero.kusumara'), 'My-Hero.kssp');
    assert.equal(formatKsspFileName('Knight.kssp'), 'Knight.kssp');
    assert.equal(formatKsspFileName('  Ranger  '), 'Ranger.kssp');
  });
});

describe('uvOverlay — deduplicated 1 CSS pixel screen-space boundaries', () => {
  const partColors: Record<BodyPartId, string> = {
    head: '#ef4444',
    body: '#22c55e',
    rightArm: '#3b82f6',
    leftArm: '#eab308',
    rightLeg: '#a855f7',
    leftLeg: '#f97316',
  };

  it('deduplicates shared seams and promotes highlighted edges on top', () => {
    const rects: UVRect[] = [
      { part: 'head', face: 'front', layer: 'base', x: 8, y: 8, w: 8, h: 8, label: 'H' },
      { part: 'body', face: 'front', layer: 'base', x: 16, y: 8, w: 8, h: 8, label: 'T' },
    ];
    const segs = buildDeduplicatedUVBoundarySegments(rects, partColors, 'body');
    const sharedSeam = segs.filter((s) => s.orientation === 'v' && s.coord === 16);
    assert.equal(sharedSeam.length, 1);
    assert.equal(sharedSeam[0].highlighted, true);
    assert.equal(sharedSeam[0].color, '#a3e635');
    // Highlighted segments sort last so they paint on top
    assert.equal(segs[segs.length - 1].highlighted, true);
  });

  it('maintains exact 1 CSS pixel thickness and clamps outer edges across zooms and DPRs', () => {
    const rects: UVRect[] = [
      { part: 'head', face: 'front', layer: 'base', x: 0, y: 0, w: 64, h: 64, label: 'Full' },
    ];
    const segs = buildDeduplicatedUVBoundarySegments(rects, partColors, null);

    for (const dpr of [1, 1.25, 1.5, 2, 3]) {
      const expectedThickness = Math.max(1, Math.round(dpr));
      for (const zoom of [1, 2, 4, 7, 20]) {
        const cssW = 64 * zoom;
        const cssH = 64 * zoom;
        const backingW = Math.round(cssW * dpr);
        const backingH = Math.round(cssH * dpr);

        for (const seg of segs) {
          const bar = projectUVSegmentToScreenBar(seg, zoom, dpr, cssW, cssH);
          if (seg.orientation === 'h') {
            assert.equal(bar.h, expectedThickness, `h thickness at zoom=${zoom}, dpr=${dpr}`);
            assert.ok(bar.y >= 0 && bar.y + bar.h <= backingH, `h clamped inside bounds`);
          } else {
            assert.equal(bar.w, expectedThickness, `w thickness at zoom=${zoom}, dpr=${dpr}`);
            assert.ok(bar.x >= 0 && bar.x + bar.w <= backingW, `w clamped inside bounds`);
          }
        }
      }
    }
  });
});

describe('baseLayer — metadata-only Base Skin identity', () => {
  it('never misclassifies an ordinary layer named "Base Skin" and tracks renamed base layers', () => {
    const fakeBase: SkinLayer = {
      id: 'layer-1',
      name: 'Base Skin',
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      locked: false,
    };
    const realBase = createBaseLayerMeta('layer-2', 'Primary Body', true);

    assert.equal(findBaseLayer([fakeBase]), null);
    assert.equal(hasBaseLayer([fakeBase]), false);
    assert.equal(findBaseLayer([fakeBase, realBase])?.id, 'layer-2');
    assert.equal(findBaseLayerIndex([fakeBase, realBase]), 1);
  });

  it('normalizes duplicate isBase flags down to a single designated Base Skin', () => {
    const a = createBaseLayerMeta('a', 'First');
    const b = createBaseLayerMeta('b', 'Second');
    const normalized = normalizeSingleBaseLayer([a, b], 'b');
    assert.equal(normalized[0].isBase, undefined);
    assert.equal(normalized[1].isBase, true);
  });
});
