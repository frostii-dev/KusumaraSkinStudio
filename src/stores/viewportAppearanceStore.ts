import { create } from 'zustand';
import {
  DEFAULT_APPEARANCE_2D,
  DEFAULT_GRID_3D,
  normalizeAppearance2d,
  normalizeGrid3d,
  type Appearance2d,
  type CheckerAppearance,
  type Grid2dAppearance,
  type Grid3dAppearance,
} from '../engine/viewportAppearance';
import { VIEWPORT_APPEARANCE_KEY, readPreference, writePreference } from '../engine/preferenceStorage';

/**
 * Viewport appearance state. Independent for 2D and 3D: changing a 2D setting never touches the
 * 3D grid, and the reverse. Nothing here reads or writes skin pixels, so exports are unaffected.
 *
 * 2D grid visibility (`showPixelGrid2d`) and 3D grid visibility/opacity, and the 3D background,
 * stay in editorStore.viewport, and are remembered by viewportPreferences.ts.
 */
interface ViewportAppearanceState {
  appearance2d: Appearance2d;
  grid3d: Grid3dAppearance;

  /** Sets the backdrop. With `light`, also sets the checker light tile (presets). Dark tile follows the backdrop. */
  setBackground2d: (hex: string, light?: string) => void;
  setChecker2d: (patch: Partial<CheckerAppearance>) => void;
  setGrid2d: (patch: Partial<Grid2dAppearance>) => void;
  setBackgroundGrid2d: (on: boolean) => void;
  resetAppearance2d: () => void;

  setGrid3d: (patch: Partial<Grid3dAppearance>) => void;
  resetGrid3d: () => void;
}

const storedAppearance = readPreference(VIEWPORT_APPEARANCE_KEY) as
  | { appearance2d?: unknown; grid3d?: unknown }
  | undefined;

const initial = {
  appearance2d: normalizeAppearance2d(storedAppearance?.appearance2d),
  grid3d: normalizeGrid3d(storedAppearance?.grid3d),
};

export const useViewportAppearanceStore = create<ViewportAppearanceState>((set) => ({
  ...initial,

  setBackground2d: (hex, light) =>
    set((s) => ({
      appearance2d: {
        ...s.appearance2d,
        background: hex,
        checker: {
          ...s.appearance2d.checker,
          dark: hex,
          ...(light ? { light } : {}),
        },
      },
    })),

  setChecker2d: (patch) =>
    set((s) => ({
      appearance2d: { ...s.appearance2d, checker: { ...s.appearance2d.checker, ...patch } },
    })),

  setGrid2d: (patch) =>
    set((s) => ({
      appearance2d: { ...s.appearance2d, grid: { ...s.appearance2d.grid, ...patch } },
    })),

  setBackgroundGrid2d: (on) =>
    set((s) => ({ appearance2d: { ...s.appearance2d, backgroundGrid: on } })),

  resetAppearance2d: () => set({ appearance2d: structuredClone(DEFAULT_APPEARANCE_2D) }),

  setGrid3d: (patch) => set((s) => ({ grid3d: { ...s.grid3d, ...patch } })),

  resetGrid3d: () => set({ grid3d: { ...DEFAULT_GRID_3D } }),
}));

// Persist only when an appearance object changes.
useViewportAppearanceStore.subscribe((state, prev) => {
  if (state.appearance2d === prev.appearance2d && state.grid3d === prev.grid3d) return;
  writePreference(VIEWPORT_APPEARANCE_KEY, {
    appearance2d: state.appearance2d,
    grid3d: state.grid3d,
  });
});
