/**
 * Checkerboard pattern presets for the Pattern Stamp brush.
 *
 * Each preset is an N×N texel tile made of N/2-pixel cells, so:
 *   - Checker 2×2: 1-pixel checks (tile [1,0 / 0,1])
 *   - Checker 4×4: 2-pixel cells
 *   - Checker 8×8: 4-pixel cells
 *
 * The phase is anchored to ABSOLUTE texel coordinates of the skin atlas, not to the brush
 * centre. A stroke therefore keeps one continuous checkerboard across pointer moves, across
 * separate strokes, and across 2D and 3D input, and the pattern never restarts at the cursor.
 *
 * Flips and quarter-turn rotations transform the tile (about the atlas origin). Fractional
 * rotations are rounded to 90° steps so output stays pixel-perfect. Surface orientation in 3D is
 * ignored for these presets (see brushStrokeRunner), because it would change the phase mid-stroke.
 *
 * Transparent cells (tile value 0) are skipped, so they never overwrite existing pixels.
 */

export type CheckerPatternId = 'checker-2' | 'checker-4' | 'checker-8';

export interface CheckerPreset {
  id: CheckerPatternId;
  label: string;
  /** Tile edge length in texels (2, 4 or 8). */
  size: number;
  /** Tile weights, row-major, 1 = painted, 0 = skipped. Length size*size. */
  tile: Uint8Array;
}

export const CHECKER_PRESET_IDS: CheckerPatternId[] = ['checker-2', 'checker-4', 'checker-8'];

function buildChecker(size: number): Uint8Array {
  const cell = size / 2;
  const tile = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      tile[y * size + x] = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0 ? 1 : 0;
    }
  }
  return tile;
}

// Built once at module load. Pointer moves only read these tiles; nothing is rebuilt per stroke.
export const CHECKER_PRESETS: Record<CheckerPatternId, CheckerPreset> = {
  'checker-2': { id: 'checker-2', label: 'Checker 2×2', size: 2, tile: buildChecker(2) },
  'checker-4': { id: 'checker-4', label: 'Checker 4×4', size: 4, tile: buildChecker(4) },
  'checker-8': { id: 'checker-8', label: 'Checker 8×8', size: 8, tile: buildChecker(8) },
};

export function isCheckerPattern(id: string): id is CheckerPatternId {
  return (CHECKER_PRESET_IDS as string[]).includes(id);
}

/**
 * Snaps an arbitrary brush rotation to a quarter-turn count (0..3). Pixel-perfect output only
 * supports 90° steps, so 45° rounds down and 46° rounds up.
 */
export function quarterTurnsFromDegrees(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const steps = Math.round(deg / 90);
  return ((steps % 4) + 4) % 4;
}

const mod = (n: number, m: number): number => ((n % m) + m) % m;

/**
 * Returns 1 when texel (x, y) of the atlas belongs to the painted part of the preset, else 0.
 * Pure integer arithmetic: no floats, no allocation.
 */
export function sampleCheckerWeight(
  x: number,
  y: number,
  preset: CheckerPreset,
  flipH: boolean,
  flipV: boolean,
  quarterTurns: number,
): number {
  const n = preset.size;
  let tx = mod(x, n);
  let ty = mod(y, n);
  if (flipH) tx = n - 1 - tx;
  if (flipV) ty = n - 1 - ty;
  // Rotate the tile clockwise by quarterTurns × 90° (square tiles map onto themselves).
  for (let r = 0; r < quarterTurns; r++) {
    const nx = n - 1 - ty;
    const ny = tx;
    tx = nx;
    ty = ny;
  }
  return preset.tile[ty * n + tx];
}
