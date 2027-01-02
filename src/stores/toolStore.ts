import { create } from 'zustand';
import type { DrawConstraintMode } from '../engine/drawConstraint';
import type {
  BlendBrushMode,
  BrushOrientationMode,
  BrushPreset,
  CloneOrientationMode,
  CloneSourcePoint,
  ClusterShapeId,
  DitherPatternId,
  EdgeHighlightDirection,
  EdgeHighlightMode,
  GradientColorMode,
  GradientStop,
  GradientType,
  MirrorSettings,
  OutlinePlacement,
  PaletteRemapRule,
  SelectionCombineMode,
  SelectionRect,
  SelectionShapeMode,
  ShadingDirection,
  ShadingMode,
  TextureCustomStamp,
  TexturePatternId,
  ToolId,
  ToolSettings,
  WorkspacePaneId,
} from '../types/skin';
import {
  createBrushPreset,
  deleteBrushPreset as removePresetFromList,
  duplicateBrushPreset as clonePresetInList,
  extractToolPresetSettings,
  loadSavedBrushPresets,
  renameBrushPreset as renamePresetInList,
  restoreDefaultSettingsForTool,
  saveBrushPresets,
} from '../engine/brushPresets';
import { DEFAULT_MIRROR_SETTINGS } from '../engine/defaults';
import {
  createSettingsByToolMap,
  isToolSupportedIn2D,
  isToolSupportedIn3D,
} from '../engine/workspaceTools';
import type {
  SelectionClipboard,
  SelectionTransformSession,
} from '../engine/selectionTransform';

const PALETTE_STORAGE_KEY = 'mc-skin-studio-palette-v1';

const DEFAULT_PALETTE: string[] = [
  '#84cc16',
  '#4d7c0f',
  '#284031',
  '#1d2d23',
  '#e6b89c',
  '#c68c65',
  '#4f3527',
  '#3a261c',
  '#323944',
  '#1e242b',
  '#6b4226',
  '#d4a64a',
  '#38bdf8',
  '#3b4f91',
  '#ef4444',
  '#f8fafc',
];

function loadSavedPalette(): string[] {
  try {
    const raw = window.localStorage.getItem(PALETTE_STORAGE_KEY);
    if (!raw) return DEFAULT_PALETTE;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((c) => typeof c === 'string').slice(0, 32);
    }
    return DEFAULT_PALETTE;
  } catch {
    return DEFAULT_PALETTE;
  }
}

function savePalette(palette: string[]): void {
  try {
    window.localStorage.setItem(PALETTE_STORAGE_KEY, JSON.stringify(palette));
  } catch {
    // ignore storage errors
  }
}

function patchToolInMap(
  map: Record<ToolId, ToolSettings>,
  tool: ToolId,
  patch: Partial<ToolSettings>,
): Record<ToolId, ToolSettings> {
  return {
    ...map,
    [tool]: {
      ...map[tool],
      ...patch,
    },
  };
}

function syncMirrorInMap(
  map: Record<ToolId, ToolSettings>,
  mirror: MirrorSettings,
): Record<ToolId, ToolSettings> {
  const next = { ...map };
  for (const key of Object.keys(next) as ToolId[]) {
    next[key] = { ...next[key], mirror };
  }
  return next;
}

export interface ToolStoreState {
  activeTool2d: ToolId;
  activeTool3d: ToolId;
  primaryColor: string;
  secondaryColor: string;
  recentColors: string[];
  customPalette: string[];
  mirror: MirrorSettings;
  settingsByTool: Record<ToolId, ToolSettings>;
  selection: SelectionRect | null;
  /** Drawing constraint: restricts pixel writes to skin UV regions (see drawConstraint.ts). */
  drawConstraint: DrawConstraintMode;
  setDrawConstraint: (mode: DrawConstraintMode) => void;
  transformSession: SelectionTransformSession | null;
  clipboard: SelectionClipboard | null;
  cloneSource: CloneSourcePoint | null;
  clonePickingPane: WorkspacePaneId | null;
  brushPresets: BrushPreset[];
  activePresetIdByPane: Record<WorkspacePaneId, string | null>;

  setTool2d: (tool: ToolId) => void;
  setTool3d: (tool: ToolId) => void;
  setToolForPane: (pane: WorkspacePaneId, tool: ToolId) => void;

  setPrimaryColor: (hex: string, recordRecent?: boolean) => void;
  setSecondaryColor: (hex: string) => void;
  swapColors: () => void;
  addRecentColor: (hex: string) => void;
  addPaletteColor: (hex: string) => void;
  removePaletteColor: (hex: string) => void;

  setBrushSize: (tool: ToolId, size: number) => void;
  setBrushOpacity: (tool: ToolId, opacity: number) => void;
  setBrushHardness: (tool: ToolId, hardness: number) => void;
  setBrushStrength: (tool: ToolId, strength: number) => void;
  setBrushSpacing: (tool: ToolId, spacing: number) => void;
  setBrushRotation: (tool: ToolId, rotation: number) => void;
  setBucketTolerance: (tolerance: number) => void;
  setRectFilled: (filled: boolean) => void;
  toggleMirror: () => void;
  setMirrorHorizontal: (horizontal: boolean) => void;
  setMirrorVertical: (vertical: boolean) => void;

  setBrushOrientation: (tool: ToolId, mode: BrushOrientationMode) => void;
  setOrientationOverride: (tool: ToolId, mode: BrushOrientationMode | null) => void;

  setBlendMode: (mode: BlendBrushMode) => void;

  setShadingMode: (mode: ShadingMode) => void;
  setShadingIntensity: (intensity: number) => void;
  setShadingDirection: (dir: ShadingDirection) => void;
  setShadingAngle: (angle: number) => void;

  setCloneSource: (source: CloneSourcePoint | null) => void;
  setClonePickingPane: (pane: WorkspacePaneId | null) => void;
  setCloneOrientation: (mode: CloneOrientationMode) => void;
  setCloneManualRotation: (deg: 0 | 90 | 180 | 270) => void;

  setDitherPattern: (pattern: DitherPatternId) => void;
  toggleDitherMatrixCell: (index: number) => void;

  setTexturePattern: (pattern: TexturePatternId) => void;
  setTextureScale: (scale: number) => void;
  setTextureFlipH: (flipH: boolean) => void;
  setTextureFlipV: (flipV: boolean) => void;
  toggleTextureMatrixCell: (index: number) => void;
  setTextureCustomStamp: (stamp: TextureCustomStamp | null) => void;

  setOutlineUseFg: (useFg: boolean) => void;
  setOutlineColor: (color: string) => void;
  setOutlineThickness: (thickness: number) => void;
  setOutlinePlacement: (placement: OutlinePlacement) => void;
  setOutlineAlphaThreshold: (threshold: number) => void;

  setClusterShape: (shape: ClusterShapeId) => void;
  setClusterSize: (size: number) => void;
  toggleClusterMatrixCell: (index: number) => void;

  setEdgeHighlightMode: (mode: EdgeHighlightMode) => void;
  setEdgeHighlightDirection: (direction: EdgeHighlightDirection) => void;
  setEdgeHighlightIntensity: (intensity: number) => void;
  setEdgeHighlightThreshold: (threshold: number) => void;

  setScatterDensity: (density: number) => void;
  setScatterSpacing: (spacing: number) => void;
  setScatterFragmentSize: (size: 1 | 2 | 3) => void;
  setScatterRandomness: (randomness: number) => void;
  setScatterColorVariation: (variation: number) => void;
  randomizeScatterSeed: () => void;

  addPaletteRemapRule: (source?: string, target?: string) => void;
  updatePaletteRemapRule: (id: string, patch: Partial<PaletteRemapRule>) => void;
  removePaletteRemapRule: (id: string) => void;
  setPaletteRemapTolerance: (tolerance: number) => void;
  setPaletteRemapPreserveLuminance: (preserve: boolean) => void;

  setSelection: (rect: SelectionRect | null) => void;
  setTransformSession: (session: SelectionTransformSession | null) => void;
  setClipboard: (clipboard: SelectionClipboard | null) => void;
  setSelectionShape: (shape: SelectionShapeMode) => void;
  setSelectionCombine: (combine: SelectionCombineMode) => void;
  setWandTolerance: (tolerance: number) => void;
  setWandContiguous: (contiguous: boolean) => void;

  setReplaceTolerance: (tolerance: number) => void;
  setReplaceBodyPartOnly: (only: boolean) => void;

  setGradientType: (type: GradientType) => void;
  setGradientColorMode: (mode: GradientColorMode) => void;
  setGradientStops: (stops: GradientStop[]) => void;

  setNoiseIntensity: (intensity: number) => void;
  setNoiseDensity: (density: number) => void;
  setNoisePreserveColor: (preserve: boolean) => void;

  saveBrushPreset: (name: string, tool: ToolId, pane: WorkspacePaneId) => BrushPreset;
  applyBrushPreset: (id: string, pane: WorkspacePaneId) => void;
  renameBrushPreset: (id: string, name: string) => void;
  duplicateBrushPreset: (id: string, pane: WorkspacePaneId) => BrushPreset | null;
  deleteBrushPreset: (id: string) => void;
  restoreDefaultToolSettings: (tool: ToolId, pane: WorkspacePaneId) => void;
}

export const useToolStore = create<ToolStoreState>((set, get) => ({
  activeTool2d: 'pencil',
  activeTool3d: 'pencil',
  primaryColor: '#84cc16',
  secondaryColor: '#1e242b',
  recentColors: ['#84cc16', '#284031', '#e6b89c', '#4f3527', '#d4a64a', '#38bdf8', '#f8fafc', '#1e242b'],
  customPalette: typeof window !== 'undefined' ? loadSavedPalette() : DEFAULT_PALETTE,
  mirror: { ...DEFAULT_MIRROR_SETTINGS },
  settingsByTool: createSettingsByToolMap(),
  selection: null,
  drawConstraint: 'unrestricted',
  setDrawConstraint: (drawConstraint) => set({ drawConstraint }),
  transformSession: null,
  clipboard: null,
  cloneSource: null,
  clonePickingPane: null,
  brushPresets: typeof window !== 'undefined' ? loadSavedBrushPresets() : [],
  activePresetIdByPane: { '2d': null, '3d': null },

  setTool2d: (tool) => {
    if (!isToolSupportedIn2D(tool)) return;
    set((s) => {
      const currentPreset = s.activePresetIdByPane['2d'];
      const keepPreset =
        currentPreset && s.brushPresets.find((p) => p.id === currentPreset)?.tool === tool
          ? currentPreset
          : null;
      return {
        activeTool2d: tool,
        clonePickingPane: tool !== 'clone' && s.clonePickingPane === '2d' ? null : s.clonePickingPane,
        activePresetIdByPane: { ...s.activePresetIdByPane, '2d': keepPreset },
      };
    });
  },

  setTool3d: (tool) => {
    if (!isToolSupportedIn3D(tool)) return;
    set((s) => {
      const currentPreset = s.activePresetIdByPane['3d'];
      const keepPreset =
        currentPreset && s.brushPresets.find((p) => p.id === currentPreset)?.tool === tool
          ? currentPreset
          : null;
      return {
        activeTool3d: tool,
        clonePickingPane: tool !== 'clone' && s.clonePickingPane === '3d' ? null : s.clonePickingPane,
        activePresetIdByPane: { ...s.activePresetIdByPane, '3d': keepPreset },
      };
    });
  },

  setToolForPane: (pane, tool) => {
    if (pane === '3d') {
      get().setTool3d(tool);
    } else {
      get().setTool2d(tool);
    }
  },

  setPrimaryColor: (hex, recordRecent = false) => {
    const normalized = hex.toLowerCase();
    set((s) => {
      if (!recordRecent) return { primaryColor: normalized };
      const filtered = s.recentColors.filter((c) => c.toLowerCase() !== normalized);
      return {
        primaryColor: normalized,
        recentColors: [normalized, ...filtered].slice(0, 12),
      };
    });
  },

  setSecondaryColor: (hex) => set({ secondaryColor: hex.toLowerCase() }),

  swapColors: () =>
    set((s) => ({
      primaryColor: s.secondaryColor,
      secondaryColor: s.primaryColor,
    })),

  addRecentColor: (hex) => {
    const normalized = hex.toLowerCase();
    set((s) => {
      if (s.recentColors[0]?.toLowerCase() === normalized) return s;
      const filtered = s.recentColors.filter((c) => c.toLowerCase() !== normalized);
      return { recentColors: [normalized, ...filtered].slice(0, 12) };
    });
  },

  addPaletteColor: (hex) => {
    const normalized = hex.toLowerCase();
    const current = get().customPalette;
    if (current.some((c) => c.toLowerCase() === normalized)) return;
    const next = [...current, normalized].slice(0, 32);
    savePalette(next);
    set({ customPalette: next });
  },

  removePaletteColor: (hex) => {
    const normalized = hex.toLowerCase();
    const next = get().customPalette.filter((c) => c.toLowerCase() !== normalized);
    savePalette(next);
    set({ customPalette: next });
  },

  setBrushSize: (tool, size) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, tool, {
        brushSize: Math.max(1, Math.min(8, Math.round(size))),
      }),
    })),

  setBrushOpacity: (tool, opacity) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, tool, {
        brushOpacity: Math.max(0.05, Math.min(1, opacity)),
      }),
    })),

  setBrushHardness: (tool, hardness) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, tool, {
        brushHardness: Math.max(0.1, Math.min(1, hardness)),
      }),
    })),

  setBrushStrength: (tool, strength) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, tool, {
        brushStrength: Math.max(0.05, Math.min(1, strength)),
      }),
    })),

  setBrushSpacing: (tool, spacing) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, tool, {
        brushSpacing: Math.max(1, Math.min(8, Math.round(spacing))),
      }),
    })),

  setBrushRotation: (tool, rotation) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, tool, {
        brushRotation: ((rotation % 360) + 360) % 360,
      }),
    })),

  setBucketTolerance: (tolerance) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'bucket', {
        bucketTolerance: Math.max(0, Math.min(100, Math.round(tolerance))),
      }),
    })),

  setRectFilled: (rectFilled) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'rectangle', { rectFilled }),
    })),

  toggleMirror: () =>
    set((s) => {
      const nextMirror = { ...s.mirror, enabled: !s.mirror.enabled };
      return {
        mirror: nextMirror,
        settingsByTool: syncMirrorInMap(s.settingsByTool, nextMirror),
      };
    }),

  setMirrorHorizontal: (horizontal) =>
    set((s) => {
      const nextMirror = { ...s.mirror, horizontal };
      return {
        mirror: nextMirror,
        settingsByTool: syncMirrorInMap(s.settingsByTool, nextMirror),
      };
    }),

  setMirrorVertical: (vertical) =>
    set((s) => {
      const nextMirror = { ...s.mirror, vertical };
      return {
        mirror: nextMirror,
        settingsByTool: syncMirrorInMap(s.settingsByTool, nextMirror),
      };
    }),

  setBrushOrientation: (tool, brushOrientation) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, tool, { brushOrientation }),
    })),

  setOrientationOverride: (tool, mode) =>
    set((s) => {
      const prev = s.settingsByTool[tool];
      const nextOverrides = { ...prev.orientationOverrides };
      if (!mode) {
        delete nextOverrides[tool];
      } else {
        nextOverrides[tool] = mode;
      }
      return {
        settingsByTool: patchToolInMap(s.settingsByTool, tool, {
          orientationOverrides: nextOverrides,
        }),
      };
    }),

  setBlendMode: (blendMode) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'blend', { blendMode }),
    })),

  setShadingMode: (shadingMode) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'shading', { shadingMode }),
    })),

  setShadingIntensity: (intensity) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'shading', {
        shadingIntensity: Math.max(0.05, Math.min(1, intensity)),
      }),
    })),

  setShadingDirection: (shadingDirection) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'shading', { shadingDirection }),
    })),

  setShadingAngle: (angle) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'shading', {
        shadingAngle: ((angle % 360) + 360) % 360,
      }),
    })),

  setCloneSource: (cloneSource) => set({ cloneSource }),
  setClonePickingPane: (clonePickingPane) => set({ clonePickingPane }),

  setCloneOrientation: (cloneOrientation) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'clone', { cloneOrientation }),
    })),

  setCloneManualRotation: (cloneManualRotation) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'clone', { cloneManualRotation }),
    })),

  setDitherPattern: (ditherPattern) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'dither', { ditherPattern }),
    })),

  toggleDitherMatrixCell: (index) =>
    set((s) => {
      const next = [...s.settingsByTool.dither.ditherCustomMatrix];
      if (index >= 0 && index < 16) {
        next[index] = next[index] ? 0 : 1;
      }
      return {
        settingsByTool: patchToolInMap(s.settingsByTool, 'dither', {
          ditherPattern: 'custom',
          ditherCustomMatrix: next,
        }),
      };
    }),

  setTexturePattern: (texturePattern) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'texture', { texturePattern }),
    })),

  setTextureScale: (scale) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'texture', {
        textureScale: Math.max(1, Math.min(3, Math.round(scale))),
      }),
    })),

  setTextureFlipH: (textureFlipH) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'texture', { textureFlipH }),
    })),

  setTextureFlipV: (textureFlipV) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'texture', { textureFlipV }),
    })),

  toggleTextureMatrixCell: (index) =>
    set((s) => {
      const next = [...s.settingsByTool.texture.textureCustomMatrix];
      if (index >= 0 && index < 25) {
        next[index] = next[index] ? 0 : 1;
      }
      return {
        settingsByTool: patchToolInMap(s.settingsByTool, 'texture', {
          texturePattern: 'custom',
          textureCustomMatrix: next,
          textureCustomStamp: null,
        }),
      };
    }),

  setTextureCustomStamp: (textureCustomStamp) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'texture', {
        textureCustomStamp,
        ...(textureCustomStamp ? { texturePattern: 'custom' as const } : {}),
      }),
    })),

  setOutlineUseFg: (outlineUseFg) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'outline', { outlineUseFg }),
    })),

  setOutlineColor: (outlineColor) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'outline', {
        outlineColor: outlineColor.toLowerCase(),
      }),
    })),

  setOutlineThickness: (thickness) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'outline', {
        outlineThickness: Math.max(1, Math.min(3, Math.round(thickness))),
      }),
    })),

  setOutlinePlacement: (outlinePlacement) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'outline', { outlinePlacement }),
    })),

  setOutlineAlphaThreshold: (threshold) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'outline', {
        outlineAlphaThreshold: Math.max(1, Math.min(255, Math.round(threshold))),
      }),
    })),

  setClusterShape: (clusterShape) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'cluster', { clusterShape }),
    })),

  setClusterSize: (size) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'cluster', {
        clusterSize: Math.max(2, Math.min(7, Math.round(size))),
      }),
    })),

  toggleClusterMatrixCell: (index) =>
    set((s) => {
      const next = [...s.settingsByTool.cluster.clusterCustomMatrix];
      if (index >= 0 && index < 25) {
        next[index] = next[index] ? 0 : 1;
      }
      return {
        settingsByTool: patchToolInMap(s.settingsByTool, 'cluster', {
          clusterShape: 'custom',
          clusterCustomMatrix: next,
        }),
      };
    }),

  setEdgeHighlightMode: (edgeHighlightMode) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'edgeHighlight', { edgeHighlightMode }),
    })),

  setEdgeHighlightDirection: (edgeHighlightDirection) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'edgeHighlight', { edgeHighlightDirection }),
    })),

  setEdgeHighlightIntensity: (intensity) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'edgeHighlight', {
        edgeHighlightIntensity: Math.max(0.05, Math.min(1, intensity)),
      }),
    })),

  setEdgeHighlightThreshold: (threshold) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'edgeHighlight', {
        edgeHighlightThreshold: Math.max(10, Math.min(200, Math.round(threshold))),
      }),
    })),

  setScatterDensity: (density) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'scatter', {
        scatterDensity: Math.max(0.1, Math.min(1, density)),
      }),
    })),

  setScatterSpacing: (spacing) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'scatter', {
        scatterSpacing: Math.max(1, Math.min(6, Math.round(spacing))),
      }),
    })),

  setScatterFragmentSize: (scatterFragmentSize) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'scatter', { scatterFragmentSize }),
    })),

  setScatterRandomness: (randomness) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'scatter', {
        scatterRandomness: Math.max(0, Math.min(1, randomness)),
      }),
    })),

  setScatterColorVariation: (variation) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'scatter', {
        scatterColorVariation: Math.max(0, Math.min(1, variation)),
      }),
    })),

  randomizeScatterSeed: () =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'scatter', {
        scatterSeed: (s.settingsByTool.scatter.scatterSeed * 1664525 + 1013904223) >>> 0,
      }),
    })),

  addPaletteRemapRule: (source = '#3b4f91', target = '#84cc16') =>
    set((s) => {
      const prev = s.settingsByTool.paletteRemap.paletteRemapRules;
      if (prev.length >= 8) return s;
      const next: PaletteRemapRule = {
        id: `remap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source: source.toLowerCase(),
        target: target.toLowerCase(),
        enabled: true,
      };
      return {
        settingsByTool: patchToolInMap(s.settingsByTool, 'paletteRemap', {
          paletteRemapRules: [...prev, next],
        }),
      };
    }),

  updatePaletteRemapRule: (id, patch) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'paletteRemap', {
        paletteRemapRules: s.settingsByTool.paletteRemap.paletteRemapRules.map((r) =>
          r.id === id
            ? {
                ...r,
                ...patch,
                ...(patch.source ? { source: patch.source.toLowerCase() } : {}),
                ...(patch.target ? { target: patch.target.toLowerCase() } : {}),
              }
            : r,
        ),
      }),
    })),

  removePaletteRemapRule: (id) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'paletteRemap', {
        paletteRemapRules: s.settingsByTool.paletteRemap.paletteRemapRules.filter(
          (r) => r.id !== id,
        ),
      }),
    })),

  setPaletteRemapTolerance: (tolerance) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'paletteRemap', {
        paletteRemapTolerance: Math.max(0, Math.min(100, Math.round(tolerance))),
      }),
    })),

  setPaletteRemapPreserveLuminance: (paletteRemapPreserveLuminance) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'paletteRemap', {
        paletteRemapPreserveLuminance,
      }),
    })),

  setSelection: (selection) => set({ selection }),

  setTransformSession: (transformSession) => set({ transformSession }),

  setClipboard: (clipboard) => set({ clipboard }),

  setSelectionShape: (selectionShape) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'select', { selectionShape }),
    })),

  setSelectionCombine: (selectionCombine) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'select', { selectionCombine }),
    })),

  setWandTolerance: (tolerance) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'select', {
        wandTolerance: Math.max(0, Math.min(100, Math.round(tolerance))),
      }),
    })),

  setWandContiguous: (wandContiguous) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'select', { wandContiguous }),
    })),

  setReplaceTolerance: (tolerance) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'replaceColor', {
        replaceTolerance: Math.max(0, Math.min(100, Math.round(tolerance))),
      }),
    })),

  setReplaceBodyPartOnly: (replaceBodyPartOnly) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'replaceColor', { replaceBodyPartOnly }),
    })),

  setGradientType: (gradientType) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'gradient', { gradientType }),
    })),

  setGradientColorMode: (gradientColorMode) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'gradient', { gradientColorMode }),
    })),

  setGradientStops: (gradientStops) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'gradient', { gradientStops }),
    })),

  setNoiseIntensity: (intensity) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'noise', {
        noiseIntensity: Math.max(0.05, Math.min(1, intensity)),
      }),
    })),

  setNoiseDensity: (density) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'noise', {
        noiseDensity: Math.max(0.1, Math.min(1, density)),
      }),
    })),

  setNoisePreserveColor: (noisePreserveColor) =>
    set((s) => ({
      settingsByTool: patchToolInMap(s.settingsByTool, 'noise', { noisePreserveColor }),
    })),

  saveBrushPreset: (name, tool, pane) => {
    const state = get();
    const created = createBrushPreset(name, tool, state.settingsByTool[tool]);
    const next = [...state.brushPresets, created];
    saveBrushPresets(next);
    set({
      brushPresets: next,
      activePresetIdByPane: { ...state.activePresetIdByPane, [pane]: created.id },
    });
    return created;
  },

  applyBrushPreset: (id, pane) => {
    const state = get();
    const preset = state.brushPresets.find((p) => p.id === id);
    if (!preset) return;
    if (pane === '3d' && !isToolSupportedIn3D(preset.tool)) return;
    const prevSettings = state.settingsByTool[preset.tool];
    const nextOverrides = { ...prevSettings.orientationOverrides };
    if (preset.settings.orientationOverrides) {
      Object.assign(nextOverrides, preset.settings.orientationOverrides);
    }
    const merged: ToolSettings = {
      ...prevSettings,
      ...extractToolPresetSettings(preset.tool, {
        ...prevSettings,
        ...preset.settings,
      }),
      mirror: state.mirror,
      orientationOverrides: nextOverrides,
    };
    set({
      ...(pane === '3d' ? { activeTool3d: preset.tool } : { activeTool2d: preset.tool }),
      settingsByTool: {
        ...state.settingsByTool,
        [preset.tool]: merged,
      },
      activePresetIdByPane: { ...state.activePresetIdByPane, [pane]: preset.id },
    });
  },

  renameBrushPreset: (id, name) => {
    const next = renamePresetInList(get().brushPresets, id, name);
    saveBrushPresets(next);
    set({ brushPresets: next });
  },

  duplicateBrushPreset: (id, pane) => {
    const { presets, created } = clonePresetInList(get().brushPresets, id);
    if (!created) return null;
    saveBrushPresets(presets);
    set((s) => ({
      brushPresets: presets,
      activePresetIdByPane: { ...s.activePresetIdByPane, [pane]: created.id },
    }));
    return created;
  },

  deleteBrushPreset: (id) => {
    const next = removePresetFromList(get().brushPresets, id);
    saveBrushPresets(next);
    set((s) => ({
      brushPresets: next,
      activePresetIdByPane: {
        '2d': s.activePresetIdByPane['2d'] === id ? null : s.activePresetIdByPane['2d'],
        '3d': s.activePresetIdByPane['3d'] === id ? null : s.activePresetIdByPane['3d'],
      },
    }));
  },

  restoreDefaultToolSettings: (tool, pane) =>
    set((s) => {
      const restored = restoreDefaultSettingsForTool(tool, s.settingsByTool[tool]);
      restored.mirror = s.mirror;
      return {
        settingsByTool: {
          ...s.settingsByTool,
          [tool]: restored,
        },
        activePresetIdByPane: { ...s.activePresetIdByPane, [pane]: null },
      };
    }),
}));
