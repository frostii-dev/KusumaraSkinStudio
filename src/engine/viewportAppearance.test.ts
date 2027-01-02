import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_APPEARANCE_2D,
  DEFAULT_GRID_3D,
  applyCheckerContrast,
  checkerTilePixels,
  grid2dRenderStyle,
  withAlpha,
  normalizeAppearance2d,
  normalizeGrid3d,
} from './viewportAppearance';

test('defaults reproduce the previous checkerboard and grid look', () => {
  // Previous checker colours and automatic tile size (max(4, floor(zoom/2)))
  assert.equal(DEFAULT_APPEARANCE_2D.checker.light, '#232830');
  assert.equal(DEFAULT_APPEARANCE_2D.checker.dark, '#1b1f26');
  assert.equal(checkerTilePixels(DEFAULT_APPEARANCE_2D.checker, 7, 1), 4);
  assert.equal(checkerTilePixels(DEFAULT_APPEARANCE_2D.checker, 20, 1), 10);
  // Previous grid: white at 6.5% opacity, 1 px, shown from 4x
  assert.equal(DEFAULT_APPEARANCE_2D.grid.opacity, 0.065);
  assert.equal(DEFAULT_APPEARANCE_2D.grid.color, '#ffffff');
  assert.equal(DEFAULT_GRID_3D.color, null, '3D grid stays adaptive by default');
});

test('contrast 1 keeps colours, contrast 0 flattens to mid grey', () => {
  assert.equal(applyCheckerContrast('#232830', 1), '#232830');
  assert.equal(applyCheckerContrast('#232830', 0), '#808080');
  const half = applyCheckerContrast('#000000', 0.5);
  assert.equal(half, '#404040');
});

test('checker size: automatic follows zoom, fixed size is scaled by dpr and clamped', () => {
  const fixed = { ...DEFAULT_APPEARANCE_2D.checker, size: 8 };
  assert.equal(checkerTilePixels(fixed, 30, 2), 16);
  assert.equal(checkerTilePixels({ ...fixed, size: 0 }, 30, 1), 15);
});

test('2D grid is hidden below 2x, auto-zoom hides below 4x and ramps opacity', () => {
  const auto = DEFAULT_APPEARANCE_2D.grid;
  assert.equal(grid2dRenderStyle(1, auto).visible, false);
  assert.equal(grid2dRenderStyle(3, auto).visible, false);
  assert.equal(grid2dRenderStyle(4, auto).visible, true);
  assert.equal(grid2dRenderStyle(4, auto).alphaScale, 1, 'default look: full strength from 4x');
  assert.equal(grid2dRenderStyle(12, auto).alphaScale, 1);
  // Without auto zoom: visible from 2x at full strength
  const manual = { ...auto, autoZoom: false };
  assert.equal(grid2dRenderStyle(2, manual).visible, true);
  assert.equal(grid2dRenderStyle(2, manual).alphaScale, 1);
  assert.equal(grid2dRenderStyle(1.5, manual).visible, false);
});

test('normalization clamps and rejects malformed values without throwing', () => {
  const n = normalizeAppearance2d({
    background: 'not-a-colour',
    checker: { size: 999, contrast: 7, light: '#ABCDEF' },
    grid: { opacity: -3, thickness: 9, color: 'red' },
    backgroundGrid: 'yes',
  });
  assert.equal(n.background, DEFAULT_APPEARANCE_2D.background);
  assert.equal(n.checker.size, 32);
  assert.equal(n.checker.contrast, 1);
  assert.equal(n.checker.light, '#abcdef');
  assert.equal(n.grid.opacity, 0);
  assert.equal(n.grid.thickness, 3);
  assert.equal(n.grid.color, DEFAULT_APPEARANCE_2D.grid.color);
  assert.equal(n.backgroundGrid, false);
  assert.deepEqual(normalizeAppearance2d(null), DEFAULT_APPEARANCE_2D);
  assert.equal(normalizeAppearance2d({ checker: { size: 0 } }).checker.size, 0);
  assert.equal(normalizeGrid3d({ color: 'oops', thickness: 50 }).thickness, 3);
  assert.equal(normalizeGrid3d({ color: 'oops' }).color, null);
  assert.equal(normalizeGrid3d({ color: '#112233' }).color, '#112233');
});

test('withAlpha formats alpha for canvas use', () => {
  assert.equal(withAlpha('#ffffff', 0.065), 'rgba(255, 255, 255, 0.0650)');
});
