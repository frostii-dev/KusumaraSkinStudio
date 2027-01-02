import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { PixelChange, SkinFormat } from '../types/skin';
import type { PaintContext } from './PaintingEngine';
import { applyHistoryChanges } from './PaintingEngine';
import { createEmptyLayerBuffer, SKIN_WIDTH } from './SkinTexture';
import { applyTextureBrush, sampleTexturePatternWeight } from './advancedBrushes';
import { CHECKER_PRESETS, sampleCheckerWeight, type CheckerPatternId } from './checkerPatterns';

const RED = { r: 255, g: 0, b: 0, a: 255 };

function ctxFor(format: SkinFormat = '64x64', selection: PaintContext['selection'] = null, restriction: PaintContext['bodyPartRestriction'] = null): PaintContext {
  return {
    buffer: createEmptyLayerBuffer(format),
    format,
    model: 'classic',
    layer: 'base',
    mirror: { enabled: false, horizontal: true, vertical: false },
    selection,
    bodyPartRestriction: restriction,
  };
}

function paint(
  ctx: PaintContext,
  centers: Array<{ x: number; y: number }>,
  pattern: CheckerPatternId,
  opts: { size?: number; flipH?: boolean; flipV?: boolean; rot?: number; opacity?: number } = {},
): Map<number, PixelChange> {
  const changeMap = new Map<number, PixelChange>();
  applyTextureBrush(
    centers,
    RED,
    opts.opacity ?? 1,
    opts.size ?? 1,
    pattern,
    [],
    1,
    opts.rot ?? 0,
    ctx,
    changeMap,
    undefined,
    opts.flipH ?? false,
    opts.flipV ?? false,
    null,
  );
  return changeMap;
}

const alphaAt = (ctx: PaintContext, x: number, y: number) => ctx.buffer[(y * SKIN_WIDTH + x) * 4 + 3];

describe('checkerboard presets: painted output matches the tile', () => {
  for (const id of ['checker-2', 'checker-4', 'checker-8'] as CheckerPatternId[]) {
    const size = CHECKER_PRESETS[id].size;
    it(`${id} paints exactly the tile's painted texels, nothing else`, () => {
      const ctx = ctxFor();
      // Brush size 1 paints one texel per centre, so stamping every texel in a 16x16 area
      // shows the full tile.
      const centers: Array<{ x: number; y: number }> = [];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) centers.push({ x, y });
      applyTextureBrush(centers, RED, 1, 1, id, [], 1, 0, ctx, new Map(), undefined, false, false, null);
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const want = sampleCheckerWeight(x, y, CHECKER_PRESETS[id], false, false, 0);
          const got = alphaAt(ctx, x, y);
          assert.equal(got, want ? 255 : 0, `${id} at ${x},${y}`);
          if (want) {
            assert.deepEqual([...ctx.buffer.slice((y * SKIN_WIDTH + x) * 4, (y * SKIN_WIDTH + x) * 4 + 3)], [255, 0, 0], 'exact colour');
          }
        }
      }
      assert.ok(size >= 2);
    });
  }

  it('transparent cells are never written (existing pixels survive)', () => {
    // checker-2 tile is [1,0 / 0,1], so texel (1,0) is a zero cell that must keep its blue
    const ctx = ctxFor();
    const idx = (0 * SKIN_WIDTH + 1) * 4;
    ctx.buffer[idx] = 0; ctx.buffer[idx + 1] = 0; ctx.buffer[idx + 2] = 255; ctx.buffer[idx + 3] = 255;
    assert.equal(sampleCheckerWeight(1, 0, CHECKER_PRESETS['checker-2'], false, false, 0), 0);
    applyTextureBrush([{ x: 1, y: 0 }], RED, 1, 1, 'checker-2', [], 1, 0, ctx, new Map(), undefined, false, false, null);
    assert.deepEqual([...ctx.buffer.slice(idx, idx + 4)], [0, 0, 255, 255]);
  });
});

describe('checkerboard stroke behaviour', () => {
  it('phase is continuous across separate pointer samples and separate strokes', () => {
    const whole = ctxFor();
    applyTextureBrush([{ x: 20, y: 20 }, { x: 21, y: 20 }, { x: 22, y: 20 }], RED, 1, 1, 'checker-4', [], 1, 0, whole, new Map(), undefined, false, false, null);
    const split = ctxFor();
    applyTextureBrush([{ x: 20, y: 20 }], RED, 1, 1, 'checker-4', [], 1, 0, split, new Map(), undefined, false, false, null);
    applyTextureBrush([{ x: 21, y: 20 }, { x: 22, y: 20 }], RED, 1, 1, 'checker-4', [], 1, 0, split, new Map(), undefined, false, false, null);
    assert.deepEqual(split.buffer, whole.buffer);
  });

  it('brush footprint keeps the same absolute phase (no shift at the cursor)', () => {
    const ctx = ctxFor();
    paint(ctx, [{ x: 10, y: 10 }], 'checker-8', { size: 4 });
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const a = alphaAt(ctx, x, y);
        if (a === 255) {
          assert.equal(sampleCheckerWeight(x, y, CHECKER_PRESETS['checker-8'], false, false, 0), 1);
        }
      }
    }
  });

  it('flipH inverts the 2x2 checker phase, and 90° rotation matches the sampler', () => {
    const base = ctxFor();
    const flipped = ctxFor();
    const rot = ctxFor();
    paint(base, [{ x: 4, y: 4 }], 'checker-2', { size: 3 });
    paint(flipped, [{ x: 4, y: 4 }], 'checker-2', { size: 3, flipH: true });
    paint(rot, [{ x: 4, y: 4 }], 'checker-2', { size: 3, rot: 90 });
    assert.notDeepEqual(base.buffer, flipped.buffer);
    assert.notDeepEqual(base.buffer, rot.buffer);
    // Rotation is deterministic: same as sampling the rotated tile
    for (let y = 2; y <= 6; y++) for (let x = 2; x <= 6; x++) {
      const want = sampleCheckerWeight(x, y, CHECKER_PRESETS['checker-2'], false, false, 1);
      const inDisc = Math.hypot(x - 4, y - 4) <= 1.5;
      if (inDisc) assert.equal(alphaAt(rot, x, y), want ? 255 : 0, `rot at ${x},${y}`);
    }
  });

  it('non-90° rotation is snapped so output stays on the texel grid', () => {
    const a = ctxFor();
    const b = ctxFor();
    paint(a, [{ x: 12, y: 12 }], 'checker-4', { size: 3, rot: 7 });
    paint(b, [{ x: 12, y: 12 }], 'checker-4', { size: 3, rot: 0 });
    assert.deepEqual(a.buffer, b.buffer);
  });

  it('clips at texture boundaries for 64x64 and 64x32 without writing outside the atlas', () => {
    for (const format of ['64x64', '64x32'] as SkinFormat[]) {
      const ctx = ctxFor(format);
      const changes = paint(ctx, [{ x: 63, y: 31 }, { x: 0, y: 0 }], 'checker-2', { size: 5 });
      const h = format === '64x32' ? 32 : 64;
      for (const key of changes.keys()) {
        const x = key % SKIN_WIDTH;
        const y = Math.floor(key / SKIN_WIDTH);
        assert.ok(x >= 0 && x < SKIN_WIDTH && y >= 0 && y < h, `${format} write at ${x},${y}`);
      }
      assert.equal(ctx.buffer.length, SKIN_WIDTH * h * 4);
    }
  });

  it('respects the active selection (pixels outside stay untouched)', () => {
    const ctx = ctxFor('64x64', { x: 10, y: 10, w: 4, h: 4 });
    paint(ctx, [{ x: 12, y: 12 }], 'checker-2', { size: 9 });
    for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) {
      const inside = x >= 10 && x < 14 && y >= 10 && y < 14;
      if (!inside) assert.equal(alphaAt(ctx, x, y), 0, `outside ${x},${y}`);
    }
  });

  it('respects body-part restriction so strokes do not jump into other UV islands', () => {
    const ctx = ctxFor('64x64', null, 'head');
    // Centre on the body front (20..27, 20..31), outside the head island
    paint(ctx, [{ x: 24, y: 24 }], 'checker-4', { size: 3 });
    assert.equal(
      Array.from(ctx.buffer).some((v, i) => i % 4 === 3 && v !== 0),
      false,
      'no texel outside the restricted part is written',
    );
  });

  it('writes are undoable through history changes', () => {
    const ctx = ctxFor();
    const changes = paint(ctx, [{ x: 8, y: 8 }], 'checker-8', { size: 6 });
    assert.ok(changes.size > 0);
    const before = createEmptyLayerBuffer('64x64');
    applyHistoryChanges(ctx.buffer, Array.from(changes.values()), 'undo');
    assert.deepEqual(ctx.buffer, before, 'undo restores the pre-stroke pixels');
    applyHistoryChanges(ctx.buffer, Array.from(changes.values()), 'redo');
    assert.ok(Array.from(changes.values()).every((c) => {
      const i = c.index * 4;
      return ctx.buffer[i] === c.newR && ctx.buffer[i + 3] === c.newA;
    }), 'redo restores the stroke');
  });

  it('legacy relative sampler routes checker ids to the absolute sampler', () => {
    assert.equal(
      sampleTexturePatternWeight(3, 5, 'checker-4', [], 1, 0),
      sampleCheckerWeight(3, 5, CHECKER_PRESETS['checker-4'], false, false, 0),
    );
  });
});
