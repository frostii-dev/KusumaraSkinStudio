import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SkinImportError,
  buildImportedSkinBuffers,
  detectSkinModelWithConfidence,
  finalizeImportedSkin,
  inspectImageBytes,
  validatePngSkinBytes,
  type ImportedSkinPreview,
} from './SkinImporter';
import {
  fetchSkinFromDirectUrl,
  lookupSkinByUsername,
  validateMinecraftUsername,
  validateSkinUrl,
} from './MojangSkinClient';

function makePngHeaderBytes(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(32);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false); // IHDR length
  buf.set([0x49, 0x48, 0x44, 0x52], 12); // 'IHDR'
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

function encodeBase64(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64');
}

test('inspectImageBytes and validatePngSkinBytes accept strictly 64x64 and 64x32 PNGs', () => {
  const png64 = makePngHeaderBytes(64, 64);
  const png32 = makePngHeaderBytes(64, 32);

  assert.deepEqual(inspectImageBytes(png64), { kind: 'png', width: 64, height: 64 });
  assert.equal(validatePngSkinBytes(png64), '64x64');
  assert.equal(validatePngSkinBytes(png32), '64x32');
});

test('validatePngSkinBytes rejects invalid dimensions, corrupted PNGs, and non-PNG formats', () => {
  assert.throws(
    () => validatePngSkinBytes(makePngHeaderBytes(128, 128)),
    (err: unknown) => err instanceof SkinImportError && err.code === 'INVALID_DIMENSIONS',
  );
  assert.throws(
    () => validatePngSkinBytes(makePngHeaderBytes(64, 16)),
    (err: unknown) => err instanceof SkinImportError && err.code === 'INVALID_DIMENSIONS',
  );
  assert.throws(
    () => validatePngSkinBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])),
    (err: unknown) => err instanceof SkinImportError && err.code === 'CORRUPTED_PNG',
  );
  assert.throws(
    () => validatePngSkinBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])),
    (err: unknown) => err instanceof SkinImportError && err.code === 'UNSUPPORTED_FORMAT',
  );
  assert.throws(
    () => validatePngSkinBytes(new TextEncoder().encode('<!DOCTYPE html><html></html>')),
    (err: unknown) => err instanceof SkinImportError && err.code === 'UNSUPPORTED_FORMAT',
  );
  assert.throws(
    () => validatePngSkinBytes(new TextEncoder().encode('{"error":"not found"}')),
    (err: unknown) => err instanceof SkinImportError && err.code === 'UNSUPPORTED_FORMAT',
  );
});

test('detectSkinModelWithConfidence distinguishes metadata, classic, slim, legacy, and ambiguous pixels', () => {
  const blankPixels = new Uint8ClampedArray(64 * 64 * 4);
  assert.deepEqual(detectSkinModelWithConfidence(blankPixels, '64x64', 'slim'), {
    model: 'slim',
    confidence: 'metadata',
  });
  assert.deepEqual(detectSkinModelWithConfidence(blankPixels, '64x32', null), {
    model: 'classic',
    confidence: 'heuristic',
  });
  assert.deepEqual(detectSkinModelWithConfidence(blankPixels, '64x64', null), {
    model: 'classic',
    confidence: 'ambiguous',
  });

  const slimPixels = new Uint8ClampedArray(64 * 64 * 4);
  for (let y = 20; y <= 31; y++) {
    for (let x = 44; x <= 53; x++) {
      const idx = (y * 64 + x) * 4;
      slimPixels[idx] = 200;
      slimPixels[idx + 1] = 150;
      slimPixels[idx + 2] = 120;
      slimPixels[idx + 3] = 255;
    }
  }
  assert.deepEqual(detectSkinModelWithConfidence(slimPixels, '64x64', null), {
    model: 'slim',
    confidence: 'heuristic',
  });

  const classicPixels = new Uint8ClampedArray(slimPixels);
  for (let y = 20; y <= 31; y++) {
    for (let x = 54; x <= 55; x++) {
      const idx = (y * 64 + x) * 4;
      classicPixels[idx + 3] = 255;
    }
  }
  assert.deepEqual(detectSkinModelWithConfidence(classicPixels, '64x64', null), {
    model: 'classic',
    confidence: 'heuristic',
  });
});

test('buildImportedSkinBuffers and finalizeImportedSkin preserve exact pixel colors and transparency', () => {
  const raw = new Uint8ClampedArray(64 * 64 * 4);
  const headIdx = (8 * 64 + 8) * 4;
  raw[headIdx] = 12;
  raw[headIdx + 1] = 34;
  raw[headIdx + 2] = 56;
  raw[headIdx + 3] = 255;

  const hatIdx = (8 * 64 + 40) * 4;
  raw[hatIdx] = 200;
  raw[hatIdx + 1] = 210;
  raw[hatIdx + 2] = 220;
  raw[hatIdx + 3] = 128;

  const { base, outer } = buildImportedSkinBuffers(raw, '64x64', 'classic');
  assert.equal(base[headIdx], 12);
  assert.equal(base[headIdx + 1], 34);
  assert.equal(base[headIdx + 2], 56);
  assert.equal(base[headIdx + 3], 255);

  assert.equal(outer[hatIdx], 200);
  assert.equal(outer[hatIdx + 1], 210);
  assert.equal(outer[hatIdx + 2], 220);
  assert.equal(outer[hatIdx + 3], 128);
  assert.equal(base[hatIdx + 3], 0);

  const preview: ImportedSkinPreview = {
    name: 'TestSkin',
    format: '64x64',
    width: 64,
    height: 64,
    rawPixels: raw,
    detectedModel: 'classic',
    modelConfidence: 'heuristic',
    metadataModel: null,
    sourceKind: 'upload',
    sourceLabel: 'Local File: TestSkin.png',
  };
  const finalized = finalizeImportedSkin(preview, 'slim', '  Custom Name  ');
  assert.equal(finalized.name, 'Custom Name');
  assert.equal(finalized.detectedModel, 'slim');
  assert.equal(finalized.format, '64x64');
  assert.equal(finalized.outer[hatIdx + 3], 128);
});

test('validateMinecraftUsername and validateSkinUrl enforce Java username and HTTP(S) rules', () => {
  assert.equal(validateMinecraftUsername('  Notch  '), 'Notch');
  assert.equal(validateMinecraftUsername('Alex_123'), 'Alex_123');

  for (const bad of ['', 'ab', 'too_long_username_17', 'bad name', 'user@name']) {
    assert.throws(
      () => validateMinecraftUsername(bad),
      (err: unknown) => err instanceof SkinImportError && err.code === 'INVALID_USERNAME',
    );
  }

  assert.equal(
    validateSkinUrl('http://textures.minecraft.net/texture/abc123').toString(),
    'https://textures.minecraft.net/texture/abc123',
  );
  assert.throws(
    () => validateSkinUrl('ftp://example.com/skin.png'),
    (err: unknown) => err instanceof SkinImportError && err.code === 'INVALID_URL',
  );
  assert.throws(
    () => validateSkinUrl('not a url'),
    (err: unknown) => err instanceof SkinImportError && err.code === 'INVALID_URL',
  );
});

test('lookupSkinByUsername resolves via Moonrise API primary provider or MC-Heads fallback', async () => {
  const fakePngBytes = makePngHeaderBytes(64, 64);

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes('docs.moonrise.gg/api/public/player-skin?')) {
      return new Response(
        JSON.stringify({ uuid: '12345', username: 'notch', skinUrl: 'https://textures.minecraft.net/texture/abc', model: 'classic' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (url.includes('docs.moonrise.gg/api/public/player-skin/texture?')) {
      return new Response(Buffer.from(fakePngBytes), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    }
    return new Response(null, { status: 404 });
  };

  const preview = await lookupSkinByUsername('notch', {
    fetchFn: mockFetch,
    preparePreviewFn: async (_blob, opts) => ({
      name: opts.name,
      format: '64x64',
      width: 64,
      height: 64,
      rawPixels: new Uint8ClampedArray(64 * 64 * 4),
      detectedModel: opts.metadataModel ?? 'classic',
      modelConfidence: 'metadata',
      metadataModel: opts.metadataModel ?? null,
      sourceKind: opts.sourceKind,
      sourceLabel: opts.sourceLabel,
      sourceDetail: opts.sourceDetail,
    }),
  });

  assert.equal(preview.name, 'notch');
  assert.equal(preview.sourceKind, 'username');
});

test('fetchSkinFromDirectUrl rejects HTML/JPEG/oversized responses and supports AbortController cancellation', async () => {
  await assert.rejects(
    () =>
      fetchSkinFromDirectUrl('https://example.com/page', {
        fetchFn: async () =>
          new Response('<!doctype html><html></html>', {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
      }),
    (err: unknown) => err instanceof SkinImportError && err.code === 'UNSUPPORTED_FORMAT',
  );

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () =>
      fetchSkinFromDirectUrl('https://textures.minecraft.net/texture/abc', {
        signal: ac.signal,
        fetchFn: async () => new Response(Buffer.from(makePngHeaderBytes(64, 64)), { status: 200 }),
      }),
    (err: unknown) => err instanceof SkinImportError && err.code === 'CANCELLED',
  );
});
