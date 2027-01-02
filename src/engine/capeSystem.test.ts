import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CAPE_CATEGORY_LABELS,
  OFFICIAL_CAPES,
  filterOfficialCapes,
  getOfficialCapeById,
  type CustomCapeAsset,
} from './capeCatalog';
import {
  CapeImportError,
  extractCapeFrontFacePixels,
  validateCapePngBytes,
} from './capeValidation';
import {
  CAPE_UV_RECTS,
  computeCapeClearancePitchDeg,
  computeCapePivotZPx,
  getCapeBoxFaceUvCorners,
  getCapeThreeFaceUVCoords,
  sampleCapeKinematics,
} from './capeGeometry';
import { CapeTextureCache } from './capeTextureCache';
import { buildViewport3dContextMenu } from './contextMenuBuilders';
import { createDefaultPartVisibility } from './partVisibility';
import { POSE_PRESETS } from './poses';
import { useEditorStore } from '../stores/editorStore';
import { getCompositeBuffer, useSkinStore } from '../stores/skinStore';

function buildMinimalPngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  // PNG signature
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length = 13
  bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
  // "IHDR"
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

test('official cape catalog has 60 verified entries with valid 64x32 PNG files on disk', () => {
  assert.equal(OFFICIAL_CAPES.length, 60);
  const seenIds = new Set<string>();
  const publicDir = path.resolve(process.cwd(), 'public');

  for (const cape of OFFICIAL_CAPES) {
    assert.ok(cape.id.length > 0);
    assert.ok(!seenIds.has(cape.id), `Duplicate cape id: ${cape.id}`);
    seenIds.add(cape.id);

    assert.ok(cape.name.length > 2);
    assert.ok(cape.category in CAPE_CATEGORY_LABELS);
    assert.ok(cape.year >= 2010 && cape.year <= 2027);
    assert.ok(cape.releaseDate.length >= 4);
    assert.ok(cape.description.length > 10);
    assert.ok(cape.sourceUrl.startsWith('https://'));
    assert.ok(cape.wikiUrl.startsWith('https://minecraft.wiki/w/'));
    assert.equal(cape.width, 64);
    assert.equal(cape.height, 32);
    assert.equal(cape.textureUrl, `./capes/${cape.id}.png`);

    const diskPath = path.join(publicDir, 'capes', `${cape.id}.png`);
    assert.ok(fs.existsSync(diskPath), `Missing cape texture on disk: ${diskPath}`);
    const bytes = new Uint8Array(fs.readFileSync(diskPath));
    const dims = validateCapePngBytes(bytes);
    assert.equal(dims.width, 64);
    assert.equal(dims.height, 32);
    assert.equal(dims.isHd, false);
  }

  assert.ok(getOfficialCapeById('minecon-2011'));
  assert.equal(getOfficialCapeById('nonexistent-cape-id'), null);
});

test('filterOfficialCapes filters accurately by search query and category', () => {
  assert.equal(filterOfficialCapes(OFFICIAL_CAPES, '', 'all').length, OFFICIAL_CAPES.length);

  const minecon = filterOfficialCapes(OFFICIAL_CAPES, 'minecon', 'all');
  assert.ok(minecon.length >= 5);
  assert.ok(minecon.some((c) => c.id === 'minecon-2011'));
  assert.ok(minecon.every((c) => c.category === 'event'));

  const staffMojang = filterOfficialCapes(OFFICIAL_CAPES, 'mojang', 'staff');
  assert.ok(staffMojang.length >= 3);
  assert.ok(staffMojang.every((c) => c.category === 'staff'));

  const year2024 = filterOfficialCapes(OFFICIAL_CAPES, '2024', 'all');
  assert.ok(year2024.length >= 4);

  assert.equal(filterOfficialCapes(OFFICIAL_CAPES, 'zzzz-unlikely-match', 'all').length, 0);
});

test('validateCapePngBytes accepts standard/HD 2:1 PNGs and rejects skins and invalid files', () => {
  assert.deepEqual(validateCapePngBytes(buildMinimalPngHeader(64, 32)), {
    width: 64,
    height: 32,
    isHd: false,
    scale: 1,
  });

  assert.deepEqual(validateCapePngBytes(buildMinimalPngHeader(128, 64)), {
    width: 128,
    height: 64,
    isHd: true,
    scale: 2,
  });

  assert.deepEqual(validateCapePngBytes(buildMinimalPngHeader(512, 256)), {
    width: 512,
    height: 256,
    isHd: true,
    scale: 8,
  });

  assert.throws(
    () => validateCapePngBytes(buildMinimalPngHeader(64, 64)),
    (err: unknown) => err instanceof CapeImportError && err.code === 'SKIN_DIMENSIONS',
  );

  assert.throws(
    () => validateCapePngBytes(buildMinimalPngHeader(64, 48)),
    (err: unknown) => err instanceof CapeImportError && err.code === 'INVALID_CAPE_DIMENSIONS',
  );

  assert.throws(
    () => validateCapePngBytes(buildMinimalPngHeader(2048, 1024)),
    (err: unknown) => err instanceof CapeImportError && err.code === 'INVALID_CAPE_DIMENSIONS',
  );

  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.throws(
    () => validateCapePngBytes(jpeg),
    (err: unknown) => err instanceof CapeImportError && err.code === 'UNSUPPORTED_FORMAT',
  );

  const html = new TextEncoder().encode('<!doctype html><html></html>');
  assert.throws(
    () => validateCapePngBytes(html),
    (err: unknown) => err instanceof CapeImportError && err.code === 'UNSUPPORTED_FORMAT',
  );
});

test('extractCapeFrontFacePixels extracts exact front artwork for 1x and 2x HD capes', () => {
  const tex1x = new Uint8ClampedArray(64 * 32 * 4);
  // Paint pixel (1, 1) red and pixel (10, 16) transparent green edge inside front rect (1,1,10,16)
  const p0 = (1 * 64 + 1) * 4;
  tex1x[p0] = 220;
  tex1x[p0 + 1] = 30;
  tex1x[p0 + 2] = 40;
  tex1x[p0 + 3] = 255;

  const pEnd = (16 * 64 + 10) * 4;
  tex1x[pEnd] = 15;
  tex1x[pEnd + 1] = 240;
  tex1x[pEnd + 2] = 90;
  tex1x[pEnd + 3] = 128;

  const face1x = extractCapeFrontFacePixels(tex1x, 64, 32);
  assert.equal(face1x.width, 10);
  assert.equal(face1x.height, 16);
  assert.deepEqual(Array.from(face1x.pixels.slice(0, 4)), [220, 30, 40, 255]);
  const lastIdx = (15 * 10 + 9) * 4;
  assert.deepEqual(Array.from(face1x.pixels.slice(lastIdx, lastIdx + 4)), [15, 240, 90, 128]);

  // 2x HD cape (128x64 -> 20x32 front face)
  const tex2x = new Uint8ClampedArray(128 * 64 * 4);
  const hdStart = (2 * 128 + 2) * 4;
  tex2x[hdStart] = 99;
  tex2x[hdStart + 1] = 180;
  tex2x[hdStart + 2] = 250;
  tex2x[hdStart + 3] = 255;

  const face2x = extractCapeFrontFacePixels(tex2x, 128, 64);
  assert.equal(face2x.width, 20);
  assert.equal(face2x.height, 32);
  assert.deepEqual(Array.from(face2x.pixels.slice(0, 4)), [99, 180, 250, 255]);
});

test('capeGeometry UV mapping, torso clearance, and pose/animation kinematics stay valid', () => {
  // UV bounds cover official 64x32 cape atlas regions
  assert.deepEqual(CAPE_UV_RECTS.back, { x: 1, y: 1, w: 10, h: 16 });
  assert.deepEqual(CAPE_UV_RECTS.front, { x: 12, y: 1, w: 10, h: 16 });
  const uvs = getCapeThreeFaceUVCoords(0);
  assert.ok(Math.abs(uvs.back[0] - 1 / 64) < 1e-6);
  assert.ok(Math.abs(uvs.back[2] - 11 / 64) < 1e-6);
  assert.ok(Math.abs(uvs.back[3] - (1 - 1 / 32)) < 1e-6);
  assert.ok(Math.abs(uvs.back[1] - (1 - 17 / 32)) < 1e-6);

  // Top & bottom edge corners reverse U relative to default to align horizontally with outer -Z face
  assert.deepEqual(getCapeBoxFaceUvCorners('back')[0], [0, 1]);
  assert.deepEqual(getCapeBoxFaceUvCorners('top')[0], [1, 1]);
  assert.deepEqual(getCapeBoxFaceUvCorners('bottom')[0], [1, 0]);

  // Pivot Z clears torso and thickens when outer jacket is enabled/inflated
  const zInner = computeCapePivotZPx(false, 0);
  const zOuter = computeCapePivotZPx(true, 1);
  const zOuterMore = computeCapePivotZPx(true, 2);
  assert.ok(zInner < -2.0);
  assert.ok(zOuter < zInner);
  assert.ok(zOuterMore < zOuter);

  // All 14 static poses and all animation cycles keep safe positive clearance pitch
  for (const pose of POSE_PRESETS) {
    const k = sampleCapeKinematics({
      poseId: pose.id,
      animationMode: 'none',
      timeSec: 0,
      capeAnimated: false,
      showOuterLayer: true,
    });
    assert.ok(k.pitchDeg >= 7.5 && k.pitchDeg <= 72, `Unexpected pitch on pose ${pose.id}: ${k.pitchDeg}`);
  }

  const backwardLegClearance = computeCapeClearancePitchDeg(0, 35, -10, true);
  assert.ok(backwardLegClearance > 30);

  const walkStatic = sampleCapeKinematics({
    poseId: 'default',
    animationMode: 'walk',
    timeSec: 0.4,
    capeAnimated: false,
    showOuterLayer: true,
  });
  const walkAnimA = sampleCapeKinematics({
    poseId: 'default',
    animationMode: 'walk',
    timeSec: 0.15,
    capeAnimated: true,
    showOuterLayer: true,
  });
  const walkAnimB = sampleCapeKinematics({
    poseId: 'default',
    animationMode: 'walk',
    timeSec: 0.45,
    capeAnimated: true,
    showOuterLayer: true,
  });
  assert.ok(walkStatic.pitchDeg >= 7.5);
  assert.notEqual(walkAnimA.pitchDeg, walkAnimB.pitchDeg);
});

test('CapeTextureCache updates in-place, evicts LRU past maxEntries, and disposes cleanly', () => {
  const cache = new CapeTextureCache(4);
  const pixels = new Uint8ClampedArray(64 * 32 * 4).fill(255);

  const first = cache.setFromPixels('a', pixels, 64, 32);
  const second = cache.setFromPixels('a', pixels, 64, 32);
  assert.equal(first.texture, second.texture, 'Same key & size should reuse DataTexture in-place');

  cache.setFromPixels('b', pixels, 64, 32);
  cache.setFromPixels('c', pixels, 64, 32);
  cache.setFromPixels('d', pixels, 64, 32);
  // Touch 'a' so 'b' becomes LRU oldest
  assert.ok(cache.getCached('a'));
  cache.setFromPixels('e', pixels, 64, 32);

  assert.equal(cache.size, 4);
  assert.equal(cache.has('b'), false);
  assert.equal(cache.has('a'), true);

  cache.delete('a');
  assert.equal(cache.has('a'), false);

  cache.dispose();
  assert.equal(cache.size, 0);
});

test('equipping official or custom capes leaves skin layers, pixels, and export composite untouched', () => {
  const skinBefore = useSkinStore.getState();
  const initialTexVersion = skinBefore.textureVersion;
  const initialLayerCount = skinBefore.layers.length;
  const initialDirty = skinBefore.hasUnsavedChanges;
  const compositeBefore = new Uint8ClampedArray(getCompositeBuffer());

  const ed = useEditorStore.getState();
  ed.equipOfficialCape('minecon-2011');
  assert.equal(useEditorStore.getState().equippedCapeId, 'minecon-2011');

  const customAsset: CustomCapeAsset = {
    id: 'custom',
    name: 'test-cape.png',
    width: 64,
    height: 32,
    pixels: new Uint8ClampedArray(64 * 32 * 4).fill(200),
    frontThumbnailUrl: 'data:image/png;base64,',
    sheetThumbnailUrl: 'data:image/png;base64,',
    isHd: false,
    fileSizeBytes: 128,
  };
  ed.equipCustomCape(customAsset);
  assert.equal(useEditorStore.getState().equippedCapeId, 'custom');

  ed.setCapeAnimated(false);
  assert.equal(useEditorStore.getState().capeAnimated, false);

  ed.removeCustomCape();
  assert.equal(useEditorStore.getState().customCape, null);
  assert.equal(useEditorStore.getState().equippedCapeId, null);
  ed.setCapeAnimated(true);

  const skinAfter = useSkinStore.getState();
  assert.equal(skinAfter.textureVersion, initialTexVersion);
  assert.equal(skinAfter.layers.length, initialLayerCount);
  assert.equal(skinAfter.hasUnsavedChanges, initialDirty);
  assert.deepEqual(getCompositeBuffer(), compositeBefore);
});

test('3D viewport context menu exposes Cape Preview actions cleanly when provided', () => {
  const noop = () => {};
  const menu = buildViewport3dContextMenu({
    model: 'classic',
    activeUvRegion: 'base',
    showPixelGrid3d: false,
    showGroundGrid: true,
    lightingPreset: 'soft',
    backgroundPreset: 'graphite',
    turntable: false,
    animationMode: 'none',
    animationPlaying: true,
    partVisibility: createDefaultPartVisibility(),
    sampleHex: null,
    equippedCapeName: 'Migrator Cape',
    capeAnimated: true,
    onResetCamera: noop,
    onFitCharacter: noop,
    onResetViewAll: noop,
    onCameraPreset: noop,
    onTogglePixelGrid3d: noop,
    onToggleGroundGrid: noop,
    onSetLightingPreset: noop,
    onSetBackgroundPreset: noop,
    onSetModel: noop,
    onSetUvRegion: noop,
    onToggleTurntable: noop,
    onSetAnimationMode: noop,
    onToggleAnimationPlaying: noop,
    onTogglePartVisibility: noop,
    onShowAllParts: noop,
    onHideAllParts: noop,
    onSampleColor: noop,
    onOpenCapeGallery: noop,
    onToggleCapeAnimated: noop,
    onUnequipCape: noop,
  });

  const serialized = JSON.stringify(menu);
  assert.ok(serialized.includes('Cape: Migrator Cape'));
  assert.ok(serialized.includes('Cape Gallery…'));
  assert.ok(serialized.includes('Animated Cape Motion'));
  assert.ok(serialized.includes('Unequip Cape'));
});
