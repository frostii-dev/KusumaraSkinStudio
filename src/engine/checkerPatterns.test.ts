import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHECKER_PRESETS,
  quarterTurnsFromDegrees,
  sampleCheckerWeight,
} from './checkerPatterns';

const c2 = CHECKER_PRESETS['checker-2'];
const c4 = CHECKER_PRESETS['checker-4'];
const c8 = CHECKER_PRESETS['checker-8'];

test('tile arrangements: 1px checks for 2x2, 2px cells for 4x4, 4px cells for 8x8', () => {
  assert.deepEqual(Array.from(c2.tile), [1, 0, 0, 1]);
  assert.deepEqual(
    Array.from(c4.tile),
    [1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1],
  );
  // 8x8: top-left 4x4 cell is painted, top-right is empty
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const expected = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? 1 : 0;
      assert.equal(c8.tile[y * 8 + x], expected);
    }
  }
});

test('phase is anchored to absolute texels, so a pattern never restarts at the cursor', () => {
  // Same texel gives the same answer regardless of which stroke asks for it
  for (let x = 0; x < 64; x++) {
    for (let y = 0; y < 64; y++) {
      assert.equal(
        sampleCheckerWeight(x, y, c4, false, false, 0),
        sampleCheckerWeight(x + 8, y + 8, c4, false, false, 0),
      );
    }
  }
});

test('flipping inverts the 2x2 checker phase (not a visual no-op)', () => {
  let differs = 0;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      if (
        sampleCheckerWeight(x, y, c2, false, false, 0) !==
        sampleCheckerWeight(x, y, c2, true, false, 0)
      ) {
        differs++;
      }
    }
  }
  assert.equal(differs, 16);
});

test('quarter turns keep square tiles pixel-perfect and match flip for 180°', () => {
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const a = sampleCheckerWeight(x, y, c8, false, false, 2);
      const b = sampleCheckerWeight(x, y, c8, true, true, 0);
      assert.equal(a, b, `180° rotation equals double flip at ${x},${y}`);
    }
  }
  // Four quarter turns return to the original
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      assert.equal(
        sampleCheckerWeight(x, y, c4, false, false, 4),
        sampleCheckerWeight(x, y, c4, false, false, 0),
      );
    }
  }
});

test('brush rotation snaps to quarter turns', () => {
  assert.equal(quarterTurnsFromDegrees(0), 0);
  assert.equal(quarterTurnsFromDegrees(44), 0);
  assert.equal(quarterTurnsFromDegrees(46), 1);
  assert.equal(quarterTurnsFromDegrees(-90), 3);
  assert.equal(quarterTurnsFromDegrees(360), 0);
  assert.equal(quarterTurnsFromDegrees(Number.NaN), 0);
});
