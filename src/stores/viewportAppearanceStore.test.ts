import test from 'node:test';
import assert from 'node:assert/strict';
import { useViewportAppearanceStore } from './viewportAppearanceStore';
import { BACKGROUND_PRESETS_2D, DEFAULT_APPEARANCE_2D, DEFAULT_GRID_3D } from '../engine/viewportAppearance';

function resetStore(): void {
  useViewportAppearanceStore.setState({
    appearance2d: structuredClone(DEFAULT_APPEARANCE_2D),
    grid3d: { ...DEFAULT_GRID_3D },
  });
}

test('2D changes never modify 3D grid state', () => {
  resetStore();
  const before = useViewportAppearanceStore.getState().grid3d;
  const s = useViewportAppearanceStore.getState();
  s.setBackground2d('#000000');
  s.setChecker2d({ size: 16 });
  s.setGrid2d({ color: '#ff0000', thickness: 2 });
  s.setBackgroundGrid2d(true);
  assert.equal(useViewportAppearanceStore.getState().grid3d, before);
});

test('3D changes never modify 2D appearance state', () => {
  resetStore();
  const before = useViewportAppearanceStore.getState().appearance2d;
  const s = useViewportAppearanceStore.getState();
  s.setGrid3d({ color: '#00ff00', thickness: 2.5, autoFade: true });
  assert.equal(useViewportAppearanceStore.getState().appearance2d, before);
});

test('resetting one viewport keeps the other', () => {
  resetStore();
  const s = useViewportAppearanceStore.getState();
  s.setBackground2d('#000000');
  s.setGrid3d({ thickness: 3 });
  s.resetAppearance2d();
  assert.equal(useViewportAppearanceStore.getState().appearance2d.background, DEFAULT_APPEARANCE_2D.background);
  assert.equal(useViewportAppearanceStore.getState().grid3d.thickness, 3);
  s.setBackground2d('#000000');
  s.resetGrid3d();
  assert.equal(useViewportAppearanceStore.getState().grid3d.thickness, DEFAULT_GRID_3D.thickness);
  assert.equal(useViewportAppearanceStore.getState().appearance2d.background, '#000000');
});

test('background presets change the visible transparency backdrop, with checkerboard on', () => {
  resetStore();
  const s = useViewportAppearanceStore.getState();
  const paper = BACKGROUND_PRESETS_2D.find((p) => p.id === 'paper')!;
  s.setBackground2d(paper.hex, paper.light);
  const a = useViewportAppearanceStore.getState().appearance2d;
  assert.equal(a.checker.enabled, true);
  assert.equal(a.checker.dark, paper.hex);
  assert.equal(a.checker.light, paper.light);
  assert.equal(a.background, paper.hex);
});

test('default background preset reproduces the default checkerboard exactly', () => {
  resetStore();
  const d = BACKGROUND_PRESETS_2D.find((p) => p.id === 'default')!;
  assert.equal(d.hex, DEFAULT_APPEARANCE_2D.checker.dark);
  assert.equal(d.light, DEFAULT_APPEARANCE_2D.checker.light);
});
