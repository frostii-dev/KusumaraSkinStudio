import test from 'node:test';
import assert from 'node:assert/strict';
import { useViewportAppearanceStore } from './viewportAppearanceStore';
import { DEFAULT_APPEARANCE_2D, DEFAULT_GRID_3D } from '../engine/viewportAppearance';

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
