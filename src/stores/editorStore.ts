import { create } from 'zustand';
import { DOCKED_LAYERS_QUERY, matchesQuery } from '../lib/responsive';
import {
  loadViewportPreferences,
  saveViewportPreferences,
  type StoredViewportPrefs,
} from '../engine/viewportPreferences';
import type {
  AnimationMode,
  BackgroundPreset,
  BodyPartId,
  BodyPartLayerVisibility,
  BodyPartVisibility,
  CameraViewPreset,
  CharacterPose,
  LightingPreset,
  LightingSettings,
  Viewport2dMode,
  ViewportInteractionMode,
  ViewportSettings,
  WorkspaceLayout,
  WorkspacePaneId,
} from '../types/skin';
import {
  createAllPartsVisibility,
  createDefaultPartLayerVisibility,
  getAnyLayerVisibility,
  setLayerKindForAllParts,
  setPartLayerVisibility,
  type BodyPartLayerKind,
} from '../engine/partVisibility';
import {
  DEFAULT_LIGHTING_SETTINGS,
  DEFAULT_VIEWPORT_SETTINGS,
} from '../engine/defaults';
import { DEFAULT_POSE_ID } from '../engine/poses';
import { resolveAnimationModeTransition } from '../engine/animations';
import type { CustomCapeAsset } from '../engine/capeCatalog';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'neutral' | 'success' | 'error';
}

interface EditorStoreState {
  layout: WorkspaceLayout;
  activePane: WorkspacePaneId;

  // 2D Texture Pane View State
  zoom2d: number;
  mode2d: Viewport2dMode;
  fit2dSeq: number;
  showPixelGrid2d: boolean;
  showRegionOutlines2d: boolean;
  showRegionLabels2d: boolean;
  activeBodyPart: BodyPartId | null;

  // 3D Character Pane View State
  lighting: LightingSettings;
  viewport: ViewportSettings;
  /** Per-part visibility for the inner (base) and outer (overlay) layers. 3D preview only. */
  partLayerVisibility: BodyPartLayerVisibility;
  cameraRequest: { preset: CameraViewPreset; seq: number };
  zoom3dRequest: { factor: number; seq: number };

  // 3D Animation & Turntable State
  animationMode: AnimationMode;
  animationPlaying: boolean;
  animationSpeed: number;
  turntable: boolean;

  // Preview-Only 3D Cape State (completely isolated from skin layers/exports)
  equippedCapeId: string | null;
  customCape: CustomCapeAsset | null;
  capeAnimated: boolean;
  showCapeGallery: boolean;

  // Global Modals & Docked Panels
  showLayerPanel: boolean;
  showNewSkinDialog: boolean;
  showImportDialog: boolean;
  showExportDialog: boolean;
  showRecentProjectsDialog: boolean;
  showColorAdjustDialog: boolean;
  showAlphaOperationsDialog: boolean;
  toast: ToastMessage | null;

  setLayout: (layout: WorkspaceLayout) => void;
  setActivePane: (pane: WorkspacePaneId) => void;

  setZoom2d: (zoom: number) => void;
  stepZoom2d: (delta: number) => void;
  setMode2d: (mode: Viewport2dMode) => void;
  requestFit2d: () => void;
  togglePixelGrid2d: () => void;
  toggleRegionOutlines2d: () => void;
  toggleRegionLabels2d: () => void;
  setActiveBodyPart: (part: BodyPartId | null) => void;

  setLightingPreset: (preset: LightingPreset) => void;
  updateLighting: (partial: Partial<LightingSettings>) => void;

  updateViewport: (partial: Partial<ViewportSettings>) => void;
  setBackgroundPreset: (preset: BackgroundPreset) => void;
  setInteractionMode: (mode: ViewportInteractionMode) => void;
  setPose: (pose: CharacterPose) => void;
  /** Whole-part toggle (both layers). Used by the 3D context menu. */
  togglePartVisibility: (part: BodyPartId) => void;
  showAllParts: () => void;
  hideAllParts: () => void;
  togglePartLayerVisibility: (kind: BodyPartLayerKind, part: BodyPartId) => void;
  /** Sets every part of one layer kind; the other kind is not affected. */
  setLayerKindVisibility: (kind: BodyPartLayerKind, visible: boolean) => void;
  resetPartLayerVisibility: () => void;
  setPartLayerVisibilityState: (visibility: BodyPartLayerVisibility) => void;

  setAnimationMode: (mode: AnimationMode) => void;
  setAnimationPlaying: (playing: boolean) => void;
  toggleAnimationPlaying: () => void;
  setAnimationSpeed: (speed: number) => void;
  setTurntable: (enabled: boolean) => void;
  toggleTurntable: () => void;

  equipOfficialCape: (capeId: string) => void;
  equipCustomCape: (asset: CustomCapeAsset) => void;
  removeCustomCape: () => void;
  unequipCape: () => void;
  setCapeAnimated: (animated: boolean) => void;
  toggleCapeAnimated: () => void;
  setShowCapeGallery: (open: boolean) => void;

  requestCameraView: (preset: CameraViewPreset) => void;
  requestZoom3d: (factor: number) => void;

  setShowLayerPanel: (open: boolean) => void;
  toggleLayerPanel: () => void;
  setShowNewSkinDialog: (open: boolean) => void;
  setShowImportDialog: (showImportDialog: boolean) => void;
  setShowExportDialog: (open: boolean) => void;
  setShowRecentProjectsDialog: (open: boolean) => void;
  setShowColorAdjustDialog: (open: boolean) => void;
  setShowAlphaOperationsDialog: (open: boolean) => void;

  showToast: (text: string, tone?: 'neutral' | 'success' | 'error') => void;
  clearToast: () => void;
}

const storedViewportPrefs: StoredViewportPrefs = loadViewportPreferences();

let toastTimer: number | null = null;
let nextToastId = 1;

export const useEditorStore = create<EditorStoreState>((set) => ({
  layout: 'split',
  activePane: '3d',

  zoom2d: 7,
  mode2d: 'tool',
  fit2dSeq: 0,
  showPixelGrid2d: storedViewportPrefs.showPixelGrid2d ?? true,
  showRegionOutlines2d: true,
  showRegionLabels2d: false,
  activeBodyPart: null,

  lighting: { ...DEFAULT_LIGHTING_SETTINGS },
  viewport: { ...DEFAULT_VIEWPORT_SETTINGS, ...storedViewportPrefs.viewport },
  partLayerVisibility: createDefaultPartLayerVisibility(),
  cameraRequest: { preset: 'default', seq: 0 },
  zoom3dRequest: { factor: 1, seq: 0 },

  animationMode: 'none',
  animationPlaying: true,
  animationSpeed: 1,
  turntable: false,

  equippedCapeId: null,
  customCape: null,
  capeAnimated: false,
  showCapeGallery: false,

  // Docked on desktop; starts closed on phone-sized screens so it doesn't cover the workspace.
  showLayerPanel: typeof window === 'undefined' || matchesQuery(DOCKED_LAYERS_QUERY),
  showNewSkinDialog: false,
  showImportDialog: false,
  showExportDialog: false,
  showRecentProjectsDialog: false,
  showColorAdjustDialog: false,
  showAlphaOperationsDialog: false,
  toast: null,

  setLayout: (layout) => set({ layout }),
  setActivePane: (activePane) => set({ activePane }),

  setZoom2d: (zoom) => set({ zoom2d: Math.max(1, Math.min(20, zoom)) }),
  stepZoom2d: (delta) => set((s) => ({ zoom2d: Math.max(1, Math.min(20, s.zoom2d + delta)) })),
  setMode2d: (mode2d) => set({ mode2d }),
  requestFit2d: () => set((s) => ({ fit2dSeq: s.fit2dSeq + 1 })),
  togglePixelGrid2d: () => set((s) => ({ showPixelGrid2d: !s.showPixelGrid2d })),
  toggleRegionOutlines2d: () => set((s) => ({ showRegionOutlines2d: !s.showRegionOutlines2d })),
  toggleRegionLabels2d: () => set((s) => ({ showRegionLabels2d: !s.showRegionLabels2d })),
  setActiveBodyPart: (activeBodyPart) => set({ activeBodyPart }),

  setLightingPreset: (preset) =>
    set((s) => ({
      lighting: { ...s.lighting, preset },
    })),

  updateLighting: (partial) =>
    set((s) => ({
      lighting: { ...s.lighting, ...partial },
    })),

  updateViewport: (partial) =>
    set((s) => ({
      viewport: {
        ...s.viewport,
        ...partial,
        // Keep active animation on Default pose rather than allowing a conflicting static pose
        pose:
          s.animationMode !== 'none'
            ? DEFAULT_POSE_ID
            : (partial.pose ?? s.viewport.pose),
      },
    })),

  setBackgroundPreset: (backgroundPreset) =>
    set((s) => ({
      viewport: { ...s.viewport, backgroundPreset },
    })),

  setInteractionMode: (interactionMode) =>
    set((s) => ({
      viewport: { ...s.viewport, interactionMode },
    })),

  setPose: (pose) =>
    set((s) => ({
      viewport: s.viewport.pose === pose ? s.viewport : { ...s.viewport, pose },
      // Selecting or restoring a static pose exits any active animation cleanly
      animationMode: 'none',
    })),

  togglePartVisibility: (part) =>
    set((s) => {
      const next = !getAnyLayerVisibility(s.partLayerVisibility)[part];
      return {
        partLayerVisibility: {
          inner: { ...s.partLayerVisibility.inner, [part]: next },
          outer: { ...s.partLayerVisibility.outer, [part]: next },
        },
      };
    }),

  showAllParts: () =>
    set({
      partLayerVisibility: {
        inner: createAllPartsVisibility(true),
        outer: createAllPartsVisibility(true),
      },
    }),

  hideAllParts: () =>
    set({
      partLayerVisibility: {
        inner: createAllPartsVisibility(false),
        outer: createAllPartsVisibility(false),
      },
    }),

  togglePartLayerVisibility: (kind, part) =>
    set((s) => ({
      partLayerVisibility: setPartLayerVisibility(
        s.partLayerVisibility,
        kind,
        part,
        !s.partLayerVisibility[kind][part],
      ),
    })),

  setLayerKindVisibility: (kind, visible) =>
    set((s) => ({
      partLayerVisibility: setLayerKindForAllParts(s.partLayerVisibility, kind, visible),
    })),

  resetPartLayerVisibility: () =>
    set({ partLayerVisibility: createDefaultPartLayerVisibility() }),

  setPartLayerVisibilityState: (visibility) => set({ partLayerVisibility: visibility }),

  setAnimationMode: (animationMode) =>
    set((s) => {
      const next = resolveAnimationModeTransition(
        {
          pose: s.viewport.pose,
          animationMode: s.animationMode,
          animationPlaying: s.animationPlaying,
        },
        animationMode,
        DEFAULT_POSE_ID,
      );
      return {
        animationMode: next.animationMode,
        animationPlaying: next.animationPlaying,
        ...(s.viewport.pose !== next.pose
          ? { viewport: { ...s.viewport, pose: next.pose } }
          : {}),
      };
    }),
  setAnimationPlaying: (animationPlaying) =>
    set((s) => ({
      animationPlaying,
      ...(animationPlaying &&
      s.animationMode !== 'none' &&
      s.viewport.pose !== DEFAULT_POSE_ID
        ? { viewport: { ...s.viewport, pose: DEFAULT_POSE_ID } }
        : {}),
    })),
  toggleAnimationPlaying: () =>
    set((s) => {
      const nextPlaying = !s.animationPlaying;
      return {
        animationPlaying: nextPlaying,
        ...(nextPlaying &&
        s.animationMode !== 'none' &&
        s.viewport.pose !== DEFAULT_POSE_ID
          ? { viewport: { ...s.viewport, pose: DEFAULT_POSE_ID } }
          : {}),
      };
    }),
  setAnimationSpeed: (animationSpeed) =>
    set({ animationSpeed: Math.max(0.25, Math.min(3, animationSpeed)) }),
  setTurntable: (turntable) => set({ turntable }),
  toggleTurntable: () => set((s) => ({ turntable: !s.turntable })),

  equipOfficialCape: (capeId) => set({ equippedCapeId: capeId }),
  equipCustomCape: (asset) => set({ customCape: asset, equippedCapeId: 'custom' }),
  removeCustomCape: () =>
    set((s) => ({
      customCape: null,
      equippedCapeId: s.equippedCapeId === 'custom' ? null : s.equippedCapeId,
    })),
  unequipCape: () => set({ equippedCapeId: null }),
  setCapeAnimated: (capeAnimated) => set({ capeAnimated }),
  toggleCapeAnimated: () => set((s) => ({ capeAnimated: !s.capeAnimated })),
  setShowCapeGallery: (showCapeGallery) => set({ showCapeGallery }),

  requestCameraView: (preset) =>
    set((s) => ({
      cameraRequest: { preset, seq: s.cameraRequest.seq + 1 },
    })),

  requestZoom3d: (factor) =>
    set((s) => ({
      zoom3dRequest: { factor, seq: s.zoom3dRequest.seq + 1 },
    })),

  setShowLayerPanel: (showLayerPanel) => set({ showLayerPanel }),
  toggleLayerPanel: () => set((s) => ({ showLayerPanel: !s.showLayerPanel })),
  setShowNewSkinDialog: (showNewSkinDialog) => set({ showNewSkinDialog }),
  setShowImportDialog: (showImportDialog) => set({ showImportDialog }),
  setShowExportDialog: (showExportDialog) => set({ showExportDialog }),
  setShowRecentProjectsDialog: (showRecentProjectsDialog) => set({ showRecentProjectsDialog }),
  setShowColorAdjustDialog: (showColorAdjustDialog) => set({ showColorAdjustDialog }),
  setShowAlphaOperationsDialog: (showAlphaOperationsDialog) => set({ showAlphaOperationsDialog }),

  showToast: (text, tone = 'neutral') => {
    if (toastTimer) window.clearTimeout(toastTimer);
    const id = nextToastId++;
    set({ toast: { id, text, tone } });
    toastTimer = window.setTimeout(() => {
      set((s) => (s.toast?.id === id ? { toast: null } : s));
    }, 2800);
  },

  clearToast: () => set({ toast: null }),
}));

// Remember the viewport preferences that are not part of any project. Saves only when one of
// the remembered fields changes, so unrelated edits do not touch storage.
useEditorStore.subscribe((state, prev) => {
  if (state.viewport === prev.viewport && state.showPixelGrid2d === prev.showPixelGrid2d) return;
  const v = state.viewport;
  saveViewportPreferences({
    showPixelGrid2d: state.showPixelGrid2d,
    viewport: {
      backgroundPreset: v.backgroundPreset,
      customBackground: v.customBackground,
      showPixelGrid3d: v.showPixelGrid3d,
      pixelGridOpacity3d: v.pixelGridOpacity3d,
    },
  });
});
