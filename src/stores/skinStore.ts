import { create } from 'zustand';
import type {
  LayerBlendMode,
  LayerId,
  LayerSnapshot,
  PixelChange,
  SkinFormat,
  SkinLayer,
  SkinModelType,
} from '../types/skin';
import {
  cloneBuffer,
  createBlankSkinBuffers,
  createEmptyLayerBuffer,
  resizeLayerBuffer,
  splitImportedSkinPixels,
  upgradeLegacyToModern,
} from '../engine/SkinTexture';
import { getSkinUVRects } from '../engine/SkinUV';
import {
  LayerCompositeCache,
  cloneSkinLayerMeta,
  compositeLayerStack,
  computeLayerPixelDiff,
  mergeTwoLayers,
} from '../engine/layerCompositor';
import {
  createBaseLayerMeta,
  findBaseLayer,
} from '../engine/baseLayer';
import {
  loadProjectFromBytes,
  serializeKsspProject,
  type LoadedKsspProject,
  type ProjectEditorSettings,
} from '../engine/projectFormat';
import { HistoryManager } from '../engine/HistoryManager';
import { applyHistoryChanges } from '../engine/PaintingEngine';

export const BASE_LAYER_ID = 'layer-base';

/** Mutable off-state RGBA pixel buffers keyed by SkinLayer.id for 60fps painting. */
export const layerBuffers = new Map<string, Uint8ClampedArray>();

/** Shared lazy composite cache for 2D canvas rendering and 3D split texture uploads. */
export const compositeCache = new LayerCompositeCache();

export const historyManager = new HistoryManager(120);

let nextLayerSeq = 1;
function createLayerId(): string {
  return `layer-${Date.now().toString(36)}-${nextLayerSeq++}`;
}

export function createProjectId(): string {
  return `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeBaseLayer(name = 'Base Skin', isModified = false): SkinLayer {
  return createBaseLayerMeta(BASE_LAYER_ID, name, isModified);
}

function combineBaseAndOuter(base: Uint8ClampedArray, outer: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(base.length);
  out.set(base);
  for (let i = 0; i < out.length; i += 4) {
    if (outer[i + 3] > 0) {
      out[i] = outer[i];
      out[i + 1] = outer[i + 1];
      out[i + 2] = outer[i + 2];
      out[i + 3] = outer[i + 3];
    }
  }
  return out;
}

/**
 * Normalizes an imported skin sheet to match `targetFormat` without losing legacy UV mirroring.
 */
function normalizeImportedSheet(
  rawPixels: Uint8ClampedArray,
  sourceFormat: SkinFormat,
  targetFormat: SkinFormat,
  model: SkinModelType,
): Uint8ClampedArray {
  if (sourceFormat === targetFormat) {
    return cloneBuffer(rawPixels);
  }
  if (sourceFormat === '64x32' && targetFormat === '64x64') {
    const uvRects = getSkinUVRects(model, '64x32');
    const split = splitImportedSkinPixels(rawPixels, '64x32', model, uvRects);
    const upgraded = upgradeLegacyToModern(split.base, split.outer, model);
    return combineBaseAndOuter(upgraded.base, upgraded.outer);
  }
  // 64x64 -> 64x32 crop
  return resizeLayerBuffer(rawPixels, sourceFormat, targetFormat);
}

// Initialize clean single-layer default project ("Base Skin")
const initialBlank = createBlankSkinBuffers('classic', '64x64', 'mannequin');
layerBuffers.set(BASE_LAYER_ID, combineBaseAndOuter(initialBlank.base, initialBlank.outer));

function snapshotLayer(layer: SkinLayer): LayerSnapshot {
  const buf = layerBuffers.get(layer.id);
  return {
    layer: cloneSkinLayerMeta(layer),
    buffer: buf ? cloneBuffer(buf) : new Uint8ClampedArray(0),
  };
}

function getNextDefaultLayerName(layers: SkinLayer[]): string {
  let max = 0;
  for (const l of layers) {
    const m = /^Layer\s+(\d+)$/i.exec(l.name.trim());
    if (m) {
      max = Math.max(max, Number(m[1]));
    }
  }
  return `Layer ${max + 1}`;
}

export interface LayerActionResult {
  ok: boolean;
  reason?: string;
}

interface SkinStoreState {
  projectId: string;
  skinName: string;
  model: SkinModelType;
  format: SkinFormat;
  /** Ordered bottom-to-top (index 0 = bottommost, last = topmost). */
  layers: SkinLayer[];
  /** Photoshop layer currently targeted by painting and editing tools. */
  selectedLayerId: string;
  /** UV region highlight/raycast target ('base' = Inner, 'outer' = Outer). */
  activeUvRegion: LayerId;
  /** When non-null, ONLY this layer is rendered in both 2D & 3D. */
  isolatedLayerId: string | null;
  /** Monotonic counter bumped whenever any layer pixels/properties/order/isolation change. */
  textureVersion: number;
  undoCount: number;
  redoCount: number;
  lastHistoryLabel: string | null;
  hasUnsavedChanges: boolean;

  setProjectId: (id: string) => void;
  setSkinName: (name: string) => void;
  setModel: (model: SkinModelType) => void;
  setFormat: (format: SkinFormat) => void;

  selectLayer: (layerId: string) => void;
  setActiveUvRegion: (region: LayerId) => void;
  toggleIsolateLayer: (layerId?: string) => void;
  exitIsolation: () => void;

  createLayer: (name?: string) => string;
  createBaseLayer: (mode?: 'transparent' | 'mannequin', name?: string) => LayerActionResult;
  duplicateLayer: (layerId: string) => LayerActionResult;
  deleteLayer: (layerId: string) => LayerActionResult;
  renameLayer: (layerId: string, name: string) => LayerActionResult;
  reorderLayers: (fromId: string, toId: string, position: 'above' | 'below') => void;
  toggleLayerVisibility: (layerId: string) => void;
  setLayerOpacity: (layerId: string, opacity: number) => void;
  setLayerBlendMode: (layerId: string, blendMode: LayerBlendMode) => void;
  toggleLayerLock: (layerId: string) => void;
  clearSelectedLayer: () => LayerActionResult;

  mergeLayerDown: (layerId: string) => LayerActionResult;
  mergeVisibleLayers: () => LayerActionResult;
  flattenLayers: () => LayerActionResult;

  importSkinAsLayer: (
    name: string,
    rawPixels: Uint8ClampedArray,
    sourceFormat: SkinFormat,
    model: SkinModelType,
  ) => LayerActionResult;
  replaceBaseSkin: (
    rawPixels: Uint8ClampedArray,
    sourceFormat: SkinFormat,
    model: SkinModelType,
    name?: string,
  ) => LayerActionResult & { created?: boolean };
  replaceSelectedLayer: (
    rawPixels: Uint8ClampedArray,
    sourceFormat: SkinFormat,
    model: SkinModelType,
    name?: string,
  ) => LayerActionResult;
  replaceProjectWithSkin: (
    name: string,
    format: SkinFormat,
    model: SkinModelType,
    rawPixels: Uint8ClampedArray,
  ) => void;

  bumpTexture: () => void;
  previewLayerBuffer: (layerId: string, buffer: Uint8ClampedArray) => void;
  commitLayerBufferDiff: (
    label: string,
    layerId: string,
    originalBuffer: Uint8ClampedArray,
    nextBuffer: Uint8ClampedArray,
  ) => boolean;
  commitHistory: (label: string, layerId: string, changes: PixelChange[]) => void;
  undo: () => string | null;
  redo: () => string | null;

  createNewSkin: (
    name: string,
    model: SkinModelType,
    format: SkinFormat,
    mode: 'transparent' | 'mannequin',
  ) => void;
  saveProjectKssp: (editorSettings?: ProjectEditorSettings) => Uint8Array;
  loadProjectBytes: (bytes: Uint8Array) => LoadedKsspProject;
  markExported: () => void;
  markSaved: () => void;
}

export const useSkinStore = create<SkinStoreState>((set, get) => ({
  projectId: createProjectId(),
  skinName: 'Untitled Skin',
  model: 'classic',
  format: '64x64',
  layers: [makeBaseLayer('Base Skin')],
  selectedLayerId: BASE_LAYER_ID,
  activeUvRegion: 'base',
  isolatedLayerId: null,
  textureVersion: 0,
  undoCount: 0,
  redoCount: 0,
  lastHistoryLabel: null,
  hasUnsavedChanges: false,

  setProjectId: (projectId) => set({ projectId }),
  setSkinName: (skinName) => set({ skinName, hasUnsavedChanges: true }),

  setModel: (model) =>
    set((s) => ({
      model,
      textureVersion: s.textureVersion + 1,
      hasUnsavedChanges: true,
    })),

  setFormat: (format) => {
    const state = get();
    if (state.format === format) return;
    for (const layer of state.layers) {
      const existing = layerBuffers.get(layer.id);
      if (existing) {
        layerBuffers.set(layer.id, resizeLayerBuffer(existing, state.format, format));
      } else {
        layerBuffers.set(layer.id, createEmptyLayerBuffer(format));
      }
    }
    historyManager.clear();
    compositeCache.reset();
    set((s) => ({
      format,
      textureVersion: s.textureVersion + 1,
      undoCount: 0,
      redoCount: 0,
      lastHistoryLabel: null,
      hasUnsavedChanges: true,
    }));
  },

  selectLayer: (layerId) => {
    const state = get();
    if (!state.layers.some((l) => l.id === layerId)) return;
    set((s) => ({
      selectedLayerId: layerId,
      // If currently isolating another layer, switch isolation focus to keep UX coherent
      isolatedLayerId: s.isolatedLayerId ? layerId : null,
      textureVersion: s.isolatedLayerId ? s.textureVersion + 1 : s.textureVersion,
    }));
  },

  setActiveUvRegion: (activeUvRegion) => set({ activeUvRegion }),

  toggleIsolateLayer: (layerId) => {
    const state = get();
    const target = layerId ?? state.selectedLayerId;
    if (!state.layers.some((l) => l.id === target)) return;
    const nextIsolated = state.isolatedLayerId === target ? null : target;
    set((s) => ({
      isolatedLayerId: nextIsolated,
      selectedLayerId: nextIsolated ?? s.selectedLayerId,
      textureVersion: s.textureVersion + 1,
    }));
  },

  exitIsolation: () => {
    if (!get().isolatedLayerId) return;
    set((s) => ({ isolatedLayerId: null, textureVersion: s.textureVersion + 1 }));
  },

  createLayer: (name) => {
    const state = get();
    const newId = createLayerId();
    const layerName = name?.trim() || getNextDefaultLayerName(state.layers);
    const newLayer: SkinLayer = {
      id: newId,
      name: layerName,
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      locked: false,
    };
    const newBuf = createEmptyLayerBuffer(state.format);
    layerBuffers.set(newId, newBuf);

    const selectedIdx = state.layers.findIndex((l) => l.id === state.selectedLayerId);
    const insertIdx = selectedIdx >= 0 ? selectedIdx + 1 : state.layers.length;
    const nextLayers = [...state.layers];
    nextLayers.splice(insertIdx, 0, newLayer);

    historyManager.pushEntry({
      kind: 'layer-add',
      label: `New Layer (${layerName})`,
      index: insertIdx,
      snapshot: { layer: cloneSkinLayerMeta(newLayer), buffer: cloneBuffer(newBuf) },
      prevSelectedLayerId: state.selectedLayerId,
      nextSelectedLayerId: newId,
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: nextLayers,
      selectedLayerId: newId,
      isolatedLayerId: s.isolatedLayerId ? newId : null,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return newId;
  },

  createBaseLayer: (mode = 'transparent', name = 'Base Skin') => {
    const state = get();
    if (findBaseLayer(state.layers)) {
      return { ok: false, reason: 'A Base Skin layer already exists in this project.' };
    }
    const newId = layerBuffers.has(BASE_LAYER_ID) ? createLayerId() : BASE_LAYER_ID;
    const blank = createBlankSkinBuffers(state.model, state.format, mode);
    const buf = combineBaseAndOuter(blank.base, blank.outer);
    const baseLayer = createBaseLayerMeta(newId, name, false);
    layerBuffers.set(newId, buf);

    const nextLayers = [baseLayer, ...state.layers];
    historyManager.pushEntry({
      kind: 'layer-add',
      label: 'Add Base Skin',
      index: 0,
      snapshot: { layer: cloneSkinLayerMeta(baseLayer), buffer: cloneBuffer(buf) },
      prevSelectedLayerId: state.selectedLayerId,
      nextSelectedLayerId: newId,
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: nextLayers,
      selectedLayerId: newId,
      isolatedLayerId: s.isolatedLayerId ? newId : null,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true };
  },

  duplicateLayer: (layerId) => {
    const state = get();
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return { ok: false, reason: 'Layer not found.' };
    const srcLayer = state.layers[idx];
    const srcBuf = layerBuffers.get(layerId) ?? createEmptyLayerBuffer(state.format);

    const newId = createLayerId();
    const copyName = `${srcLayer.name} Copy`;
    const newLayer: SkinLayer = {
      ...cloneSkinLayerMeta(srcLayer),
      id: newId,
      name: copyName,
      isBase: false,
      locked: false,
    };
    delete newLayer.isBase;

    const newBuf = cloneBuffer(srcBuf);
    layerBuffers.set(newId, newBuf);

    const insertIdx = idx + 1;
    const nextLayers = [...state.layers];
    nextLayers.splice(insertIdx, 0, newLayer);

    historyManager.pushEntry({
      kind: 'layer-add',
      label: `Duplicate ${srcLayer.name}`,
      index: insertIdx,
      snapshot: { layer: cloneSkinLayerMeta(newLayer), buffer: cloneBuffer(newBuf) },
      prevSelectedLayerId: state.selectedLayerId,
      nextSelectedLayerId: newId,
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: nextLayers,
      selectedLayerId: newId,
      isolatedLayerId: s.isolatedLayerId ? newId : null,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true };
  },

  deleteLayer: (layerId) => {
    const state = get();
    if (state.layers.length <= 1) {
      return { ok: false, reason: 'Cannot delete the last remaining layer.' };
    }
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx < 0) return { ok: false, reason: 'Layer not found.' };
    const target = state.layers[idx];
    // Base Skin is now deletable just like ordinary layers (undo restores it completely)

    const snap = snapshotLayer(target);
    const nextLayers = state.layers.filter((l) => l.id !== layerId);
    layerBuffers.delete(layerId);

    const nextSelectedId =
      state.selectedLayerId === layerId
        ? nextLayers[Math.max(0, idx - 1)].id
        : state.selectedLayerId;

    historyManager.pushEntry({
      kind: 'layer-delete',
      label: `Delete ${target.name}`,
      index: idx,
      snapshot: snap,
      prevSelectedLayerId: state.selectedLayerId,
      nextSelectedLayerId: nextSelectedId,
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: nextLayers,
      selectedLayerId: nextSelectedId,
      isolatedLayerId: s.isolatedLayerId === layerId ? null : s.isolatedLayerId,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true };
  },

  renameLayer: (layerId, rawName) => {
    const state = get();
    const target = state.layers.find((l) => l.id === layerId);
    if (!target) return { ok: false, reason: 'Layer not found.' };
    const trimmed = rawName.trim();
    if (!trimmed) return { ok: false, reason: 'Layer name cannot be empty.' };
    if (trimmed === target.name) return { ok: true };

    historyManager.pushEntry({
      kind: 'layer-meta',
      label: `Rename Layer`,
      layerId,
      before: { name: target.name },
      after: { name: trimmed },
    });
    const counts = historyManager.getCounts();

    set({
      layers: state.layers.map((l) => (l.id === layerId ? { ...l, name: trimmed } : l)),
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    });
    return { ok: true };
  },

  reorderLayers: (fromId, toId, position) => {
    if (fromId === toId) return;
    const state = get();
    const fromIdx = state.layers.findIndex((l) => l.id === fromId);
    const toIdx = state.layers.findIndex((l) => l.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;

    const beforeOrder = state.layers.map((l) => l.id);
    const next = [...state.layers];
    const [moved] = next.splice(fromIdx, 1);

    const updatedToIdx = next.findIndex((l) => l.id === toId);
    const insertIdx = position === 'above' ? updatedToIdx + 1 : updatedToIdx;
    next.splice(insertIdx, 0, moved);

    const afterOrder = next.map((l) => l.id);
    if (beforeOrder.every((id, i) => id === afterOrder[i])) return;

    historyManager.pushEntry({
      kind: 'layer-reorder',
      label: `Reorder ${moved.name}`,
      beforeOrder,
      afterOrder,
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: next,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
  },

  toggleLayerVisibility: (layerId) => {
    const state = get();
    const target = state.layers.find((l) => l.id === layerId);
    if (!target) return;
    const nextVisible = !target.visible;

    historyManager.pushEntry({
      kind: 'layer-meta',
      label: `${nextVisible ? 'Show' : 'Hide'} ${target.name}`,
      layerId,
      before: { visible: target.visible },
      after: { visible: nextVisible },
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: s.layers.map((l) => (l.id === layerId ? { ...l, visible: nextVisible } : l)),
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
  },

  setLayerOpacity: (layerId, opacity) => {
    const state = get();
    const target = state.layers.find((l) => l.id === layerId);
    if (!target) return;
    const clamped = Math.max(0, Math.min(1, opacity));
    if (Math.abs(clamped - target.opacity) < 0.0001) return;

    historyManager.pushMetaCoalesced(
      `Opacity ${target.name}`,
      layerId,
      { opacity: target.opacity },
      { opacity: clamped },
    );
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: s.layers.map((l) => (l.id === layerId ? { ...l, opacity: clamped } : l)),
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
  },

  setLayerBlendMode: (layerId, blendMode) => {
    const state = get();
    const target = state.layers.find((l) => l.id === layerId);
    if (!target || target.blendMode === blendMode) return;

    historyManager.pushEntry({
      kind: 'layer-meta',
      label: `Blend Mode ${target.name}`,
      layerId,
      before: { blendMode: target.blendMode },
      after: { blendMode },
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: s.layers.map((l) => (l.id === layerId ? { ...l, blendMode } : l)),
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
  },

  toggleLayerLock: (layerId) => {
    const state = get();
    const target = state.layers.find((l) => l.id === layerId);
    if (!target) return;
    const nextLocked = !target.locked;

    historyManager.pushEntry({
      kind: 'layer-meta',
      label: `${nextLocked ? 'Lock' : 'Unlock'} ${target.name}`,
      layerId,
      before: { locked: target.locked },
      after: { locked: nextLocked },
    });
    const counts = historyManager.getCounts();

    set({
      layers: state.layers.map((l) => (l.id === layerId ? { ...l, locked: nextLocked } : l)),
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    });
  },

  clearSelectedLayer: () => {
    const state = get();
    const target = state.layers.find((l) => l.id === state.selectedLayerId);
    if (!target) return { ok: false, reason: 'No layer selected.' };
    if (target.locked) {
      return { ok: false, reason: `Layer "${target.name}" is locked.` };
    }
    const buf = layerBuffers.get(target.id);
    if (!buf) return { ok: false, reason: 'Layer buffer missing.' };

    const empty = createEmptyLayerBuffer(state.format);
    const changes = computeLayerPixelDiff(buf, empty);
    if (changes.length === 0) return { ok: true };

    buf.fill(0);
    const prevModified = Boolean(target.isModified);
    historyManager.pushEntry({
      kind: 'pixels',
      label: `Clear ${target.name}`,
      layerId: target.id,
      changes,
      ...(target.isBase ? { prevIsModified: prevModified, nextIsModified: true } : {}),
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: target.isBase
        ? s.layers.map((l) => (l.id === target.id ? { ...l, isModified: true } : l))
        : s.layers,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true };
  },

  mergeLayerDown: (layerId) => {
    const state = get();
    const idx = state.layers.findIndex((l) => l.id === layerId);
    if (idx <= 0) {
      return { ok: false, reason: 'No layer below to merge down into.' };
    }
    const topLayer = state.layers[idx];
    const bottomLayer = state.layers[idx - 1];
    if (bottomLayer.locked) {
      return { ok: false, reason: `Lower layer "${bottomLayer.name}" is locked.` };
    }

    const beforeLayers = state.layers.map(snapshotLayer);
    const beforeSelected = state.selectedLayerId;
    const beforeIsolated = state.isolatedLayerId;

    const topBuf = layerBuffers.get(topLayer.id) ?? createEmptyLayerBuffer(state.format);
    const bottomBuf = layerBuffers.get(bottomLayer.id) ?? createEmptyLayerBuffer(state.format);

    const mergedBuf = mergeTwoLayers(bottomLayer, bottomBuf, topLayer, topBuf, state.format);
    const mergedLayer: SkinLayer = {
      ...cloneSkinLayerMeta(bottomLayer),
      visible: true,
      opacity: 1,
      blendMode: 'normal',
    };

    const nextLayers = [...state.layers];
    nextLayers.splice(idx - 1, 2, mergedLayer);

    layerBuffers.delete(topLayer.id);
    layerBuffers.set(mergedLayer.id, mergedBuf);

    const afterLayers = nextLayers.map(snapshotLayer);
    historyManager.pushEntry({
      kind: 'layer-stack',
      label: `Merge Down ${topLayer.name}`,
      beforeLayers,
      afterLayers,
      beforeSelectedLayerId: beforeSelected,
      afterSelectedLayerId: mergedLayer.id,
      beforeIsolatedLayerId: beforeIsolated,
      afterIsolatedLayerId: null,
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: nextLayers,
      selectedLayerId: mergedLayer.id,
      isolatedLayerId: null,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true };
  },

  mergeVisibleLayers: () => {
    const state = get();
    const visibleLayers = state.layers.filter((l) => l.visible);
    if (visibleLayers.length < 2) {
      return { ok: false, reason: 'Need at least two visible layers to merge.' };
    }

    const beforeLayers = state.layers.map(snapshotLayer);
    const beforeSelected = state.selectedLayerId;
    const beforeIsolated = state.isolatedLayerId;

    const mergedBuf = compositeLayerStack(visibleLayers, layerBuffers, state.format, null);
    const hasBaseVisible = visibleLayers.some((l) => l.isBase);
    const topVisible = visibleLayers[visibleLayers.length - 1];
    const targetId = hasBaseVisible
      ? (visibleLayers.find((l) => l.isBase)?.id ?? topVisible.id)
      : topVisible.id;

    const mergedLayer: SkinLayer = {
      id: targetId,
      name: hasBaseVisible ? 'Base Skin' : 'Merged Layer',
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      locked: false,
      ...(hasBaseVisible ? { isBase: true } : {}),
    };

    // Place merged result at the index of the topmost visible layer while retaining hidden layers
    const topVisibleIndex = state.layers.reduce(
      (acc, l, i) => (l.visible ? i : acc),
      0,
    );
    const nextLayers: SkinLayer[] = [];
    for (let i = 0; i < state.layers.length; i++) {
      const l = state.layers[i];
      if (!l.visible) {
        nextLayers.push(cloneSkinLayerMeta(l));
      } else if (i === topVisibleIndex) {
        nextLayers.push(mergedLayer);
      }
    }

    for (const vl of visibleLayers) {
      if (vl.id !== targetId) layerBuffers.delete(vl.id);
    }
    layerBuffers.set(targetId, mergedBuf);

    const afterLayers = nextLayers.map(snapshotLayer);
    historyManager.pushEntry({
      kind: 'layer-stack',
      label: 'Merge Visible Layers',
      beforeLayers,
      afterLayers,
      beforeSelectedLayerId: beforeSelected,
      afterSelectedLayerId: targetId,
      beforeIsolatedLayerId: beforeIsolated,
      afterIsolatedLayerId: null,
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: nextLayers,
      selectedLayerId: targetId,
      isolatedLayerId: null,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true };
  },

  flattenLayers: () => {
    const state = get();
    if (
      state.layers.length === 1 &&
      state.layers[0].isBase &&
      state.layers[0].visible &&
      state.layers[0].opacity === 1 &&
      state.layers[0].blendMode === 'normal'
    ) {
      return { ok: true };
    }

    const beforeLayers = state.layers.map(snapshotLayer);
    const beforeSelected = state.selectedLayerId;
    const beforeIsolated = state.isolatedLayerId;

    const flattenedBuf = compositeLayerStack(state.layers, layerBuffers, state.format, null);
    const baseLayer = makeBaseLayer('Base Skin');

    layerBuffers.clear();
    layerBuffers.set(BASE_LAYER_ID, flattenedBuf);
    const nextLayers = [baseLayer];

    const afterLayers = nextLayers.map(snapshotLayer);
    historyManager.pushEntry({
      kind: 'layer-stack',
      label: 'Flatten Image',
      beforeLayers,
      afterLayers,
      beforeSelectedLayerId: beforeSelected,
      afterSelectedLayerId: BASE_LAYER_ID,
      beforeIsolatedLayerId: beforeIsolated,
      afterIsolatedLayerId: null,
    });
    const counts = historyManager.getCounts();

    set((s) => ({
      layers: nextLayers,
      selectedLayerId: BASE_LAYER_ID,
      isolatedLayerId: null,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true };
  },

  importSkinAsLayer: (name, rawPixels, sourceFormat, model) => {
    const state = get();
    const targetFormat: SkinFormat =
      state.format === '64x32' && sourceFormat === '64x64' ? '64x64' : state.format;

    // Auto-upgrade existing 64x32 layers to 64x64 so importing a modern 64x64 layer never crops pixels
    if (targetFormat !== state.format) {
      for (const layer of state.layers) {
        const existing = layerBuffers.get(layer.id);
        if (existing) {
          layerBuffers.set(layer.id, resizeLayerBuffer(existing, state.format, targetFormat));
        }
      }
      compositeCache.reset();
    }

    const newBuf = normalizeImportedSheet(rawPixels, sourceFormat, targetFormat, model);
    const newId = createLayerId();
    const layerName = name.trim() || 'Imported Layer';
    const newLayer: SkinLayer = {
      id: newId,
      name: layerName,
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      locked: false,
    };

    layerBuffers.set(newId, newBuf);

    const selectedIdx = state.layers.findIndex((l) => l.id === state.selectedLayerId);
    const insertIdx = selectedIdx >= 0 ? selectedIdx + 1 : state.layers.length;
    const nextLayers = [...state.layers];
    nextLayers.splice(insertIdx, 0, newLayer);

    if (targetFormat === state.format) {
      historyManager.pushEntry({
        kind: 'layer-add',
        label: `Import Layer (${layerName})`,
        index: insertIdx,
        snapshot: { layer: cloneSkinLayerMeta(newLayer), buffer: cloneBuffer(newBuf) },
        prevSelectedLayerId: state.selectedLayerId,
        nextSelectedLayerId: newId,
      });
    } else {
      historyManager.clear();
    }
    const counts = historyManager.getCounts();

    set((s) => ({
      format: targetFormat,
      layers: nextLayers,
      selectedLayerId: newId,
      isolatedLayerId: s.isolatedLayerId ? newId : null,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true };
  },

  replaceBaseSkin: (rawPixels, sourceFormat, model, newName) => {
    const state = get();
    const existingBase = findBaseLayer(state.layers);

    const targetFormat: SkinFormat =
      state.format === '64x32' && sourceFormat === '64x64' ? '64x64' : state.format;
    if (targetFormat !== state.format) {
      for (const layer of state.layers) {
        const existing = layerBuffers.get(layer.id);
        if (existing) {
          layerBuffers.set(layer.id, resizeLayerBuffer(existing, state.format, targetFormat));
        }
      }
      compositeCache.reset();
    }

    const replacementBuf = normalizeImportedSheet(rawPixels, sourceFormat, targetFormat, model);

    // If no Base Skin currently exists, insert a fresh Base Skin at the bottom of the stack
    if (!existingBase) {
      const newId = layerBuffers.has(BASE_LAYER_ID) ? createLayerId() : BASE_LAYER_ID;
      const baseLayer = createBaseLayerMeta(newId, newName?.trim() || 'Base Skin', true);
      layerBuffers.set(newId, replacementBuf);
      const nextLayers = [baseLayer, ...state.layers];

      if (targetFormat === state.format) {
        historyManager.pushEntry({
          kind: 'layer-add',
          label: `Import Base Skin`,
          index: 0,
          snapshot: {
            layer: cloneSkinLayerMeta(baseLayer),
            buffer: cloneBuffer(replacementBuf),
          },
          prevSelectedLayerId: state.selectedLayerId,
          nextSelectedLayerId: newId,
        });
      } else {
        historyManager.clear();
      }
      const counts = historyManager.getCounts();

      set((s) => ({
        format: targetFormat,
        layers: nextLayers,
        selectedLayerId: newId,
        isolatedLayerId: s.isolatedLayerId ? newId : null,
        textureVersion: s.textureVersion + 1,
        undoCount: counts.undoCount,
        redoCount: counts.redoCount,
        lastHistoryLabel: counts.lastLabel,
        hasUnsavedChanges: true,
      }));
      return { ok: true, created: true };
    }

    if (existingBase.locked) {
      return {
        ok: false,
        reason: `Base layer "${existingBase.name}" is locked. Unlock it first.`,
      };
    }

    // Preserve existing Base Skin ID, stack position, visibility, opacity, blendMode, and overlays
    const existingBuf = layerBuffers.get(existingBase.id) ?? createEmptyLayerBuffer(targetFormat);
    const changes = computeLayerPixelDiff(existingBuf, replacementBuf);
    layerBuffers.set(existingBase.id, replacementBuf);

    const beforeMeta: Partial<Pick<SkinLayer, 'isModified'>> = {
      isModified: Boolean(existingBase.isModified),
    };
    const afterMeta: Partial<Pick<SkinLayer, 'isModified'>> = {
      isModified: true,
    };

    if (targetFormat === state.format) {
      historyManager.pushEntry({
        kind: 'layer-replace',
        label: `Replace Base Skin`,
        layerId: existingBase.id,
        beforeMeta,
        afterMeta,
        changes,
      });
    } else {
      historyManager.clear();
    }
    const counts = historyManager.getCounts();

    set((s) => ({
      format: targetFormat,
      layers: s.layers.map((l) =>
        l.id === existingBase.id ? { ...l, isModified: true } : l,
      ),
      selectedLayerId: existingBase.id,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true, created: false };
  },

  replaceSelectedLayer: (rawPixels, sourceFormat, model, newName) => {
    const state = get();
    const target = state.layers.find((l) => l.id === state.selectedLayerId);
    if (!target) return { ok: false, reason: 'No layer selected.' };
    if (target.locked) {
      return { ok: false, reason: `Layer "${target.name}" is locked. Unlock it first.` };
    }

    const targetFormat: SkinFormat =
      state.format === '64x32' && sourceFormat === '64x64' ? '64x64' : state.format;
    if (targetFormat !== state.format) {
      for (const layer of state.layers) {
        const existing = layerBuffers.get(layer.id);
        if (existing) {
          layerBuffers.set(layer.id, resizeLayerBuffer(existing, state.format, targetFormat));
        }
      }
      compositeCache.reset();
    }

    const existingBuf = layerBuffers.get(target.id) ?? createEmptyLayerBuffer(targetFormat);
    const replacementBuf = normalizeImportedSheet(rawPixels, sourceFormat, targetFormat, model);
    const changes = computeLayerPixelDiff(existingBuf, replacementBuf);

    layerBuffers.set(target.id, replacementBuf);

    const nextName = newName?.trim() || target.name;
    const beforeMeta: Partial<Pick<SkinLayer, 'name' | 'isModified'>> = {};
    const afterMeta: Partial<Pick<SkinLayer, 'name' | 'isModified'>> = {};
    if (nextName !== target.name) {
      beforeMeta.name = target.name;
      afterMeta.name = nextName;
    }
    if (target.isBase) {
      beforeMeta.isModified = Boolean(target.isModified);
      afterMeta.isModified = true;
    }
    const hasMeta = Object.keys(afterMeta).length > 0;

    if (targetFormat === state.format) {
      historyManager.pushEntry({
        kind: 'layer-replace',
        label: `Replace ${target.name}`,
        layerId: target.id,
        beforeMeta: hasMeta ? beforeMeta : undefined,
        afterMeta: hasMeta ? afterMeta : undefined,
        changes,
      });
    } else {
      historyManager.clear();
    }
    const counts = historyManager.getCounts();

    set((s) => ({
      format: targetFormat,
      layers: hasMeta
        ? s.layers.map((l) => (l.id === target.id ? { ...l, ...afterMeta } : l))
        : s.layers,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return { ok: true };
  },

  replaceProjectWithSkin: (name, format, model, rawPixels) => {
    layerBuffers.clear();
    layerBuffers.set(BASE_LAYER_ID, cloneBuffer(rawPixels));
    historyManager.clear();
    compositeCache.reset();

    set((s) => ({
      projectId: createProjectId(),
      skinName: name.trim() || 'Imported Skin',
      format,
      model,
      layers: [makeBaseLayer('Base Skin', true)],
      selectedLayerId: BASE_LAYER_ID,
      activeUvRegion: 'base',
      isolatedLayerId: null,
      textureVersion: s.textureVersion + 1,
      undoCount: 0,
      redoCount: 0,
      lastHistoryLabel: null,
      hasUnsavedChanges: false,
    }));
  },

  bumpTexture: () =>
    set((s) => ({
      textureVersion: s.textureVersion + 1,
    })),

  previewLayerBuffer: (layerId, buffer) => {
    if (!layerBuffers.has(layerId)) return;
    layerBuffers.set(layerId, buffer);
    set((s) => ({
      textureVersion: s.textureVersion + 1,
    }));
  },

  commitLayerBufferDiff: (label, layerId, originalBuffer, nextBuffer) => {
    const state = get();
    const target = state.layers.find((l) => l.id === layerId);
    if (!target) return false;
    const changes = computeLayerPixelDiff(originalBuffer, nextBuffer);
    if (changes.length === 0) {
      layerBuffers.set(layerId, cloneBuffer(originalBuffer));
      set((s) => ({ textureVersion: s.textureVersion + 1 }));
      return false;
    }
    layerBuffers.set(layerId, cloneBuffer(nextBuffer));
    const isBase = Boolean(target.isBase);
    const prevModified = Boolean(target.isModified);
    historyManager.pushEntry({
      kind: 'pixels',
      label,
      layerId,
      changes,
      ...(isBase ? { prevIsModified: prevModified, nextIsModified: true } : {}),
    });
    const counts = historyManager.getCounts();
    set((s) => ({
      layers:
        isBase && !prevModified
          ? s.layers.map((l) => (l.id === layerId ? { ...l, isModified: true } : l))
          : s.layers,
      textureVersion: s.textureVersion + 1,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
    return true;
  },

  commitHistory: (label, layerId, changes) => {
    const target = get().layers.find((l) => l.id === layerId);
    const isBase = Boolean(target?.isBase);
    const prevModified = Boolean(target?.isModified);
    const added = isBase
      ? historyManager.pushEntry({
          kind: 'pixels',
          label,
          layerId,
          changes,
          prevIsModified: prevModified,
          nextIsModified: true,
        })
      : historyManager.push(label, layerId, changes);
    if (!added) return;
    const counts = historyManager.getCounts();
    set((s) => ({
      layers:
        isBase && !prevModified
          ? s.layers.map((l) => (l.id === layerId ? { ...l, isModified: true } : l))
          : s.layers,
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastHistoryLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    }));
  },

  undo: () => {
    const entry = historyManager.undo();
    if (!entry) return null;
    const state = get();
    const counts = historyManager.getCounts();

    switch (entry.kind) {
      case 'pixels': {
        const buf = layerBuffers.get(entry.layerId);
        if (buf) applyHistoryChanges(buf, entry.changes, 'undo');
        set((s) => ({
          layers:
            entry.prevIsModified !== undefined
              ? s.layers.map((l) =>
                  l.id === entry.layerId ? { ...l, isModified: entry.prevIsModified } : l,
                )
              : s.layers,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-add': {
        layerBuffers.delete(entry.snapshot.layer.id);
        const nextLayers = state.layers.filter((l) => l.id !== entry.snapshot.layer.id);
        set((s) => ({
          layers: nextLayers,
          selectedLayerId: nextLayers.some((l) => l.id === entry.prevSelectedLayerId)
            ? entry.prevSelectedLayerId
            : (nextLayers[nextLayers.length - 1]?.id ?? BASE_LAYER_ID),
          isolatedLayerId:
            s.isolatedLayerId === entry.snapshot.layer.id ? null : s.isolatedLayerId,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-delete': {
        layerBuffers.set(entry.snapshot.layer.id, cloneBuffer(entry.snapshot.buffer));
        const nextLayers = [...state.layers];
        const insertIdx = Math.max(0, Math.min(entry.index, nextLayers.length));
        nextLayers.splice(insertIdx, 0, cloneSkinLayerMeta(entry.snapshot.layer));
        set((s) => ({
          layers: nextLayers,
          selectedLayerId: entry.prevSelectedLayerId,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-meta': {
        set((s) => ({
          layers: s.layers.map((l) =>
            l.id === entry.layerId ? { ...l, ...entry.before } : l,
          ),
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-reorder': {
        const byId = new Map(state.layers.map((l) => [l.id, l]));
        const restored = entry.beforeOrder
          .map((id) => byId.get(id))
          .filter((l): l is SkinLayer => Boolean(l));
        set((s) => ({
          layers: restored,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-replace': {
        const buf = layerBuffers.get(entry.layerId);
        if (buf) applyHistoryChanges(buf, entry.changes, 'undo');
        set((s) => ({
          layers: entry.beforeMeta
            ? s.layers.map((l) =>
                l.id === entry.layerId ? { ...l, ...entry.beforeMeta } : l,
              )
            : s.layers,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-stack': {
        layerBuffers.clear();
        const restoredLayers = entry.beforeLayers.map((snap) => {
          layerBuffers.set(snap.layer.id, cloneBuffer(snap.buffer));
          return cloneSkinLayerMeta(snap.layer);
        });
        set((s) => ({
          layers: restoredLayers,
          selectedLayerId: entry.beforeSelectedLayerId,
          isolatedLayerId: entry.beforeIsolatedLayerId ?? null,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
    }

    return entry.label;
  },

  redo: () => {
    const entry = historyManager.redo();
    if (!entry) return null;
    const state = get();
    const counts = historyManager.getCounts();

    switch (entry.kind) {
      case 'pixels': {
        const buf = layerBuffers.get(entry.layerId);
        if (buf) applyHistoryChanges(buf, entry.changes, 'redo');
        set((s) => ({
          layers:
            entry.nextIsModified !== undefined
              ? s.layers.map((l) =>
                  l.id === entry.layerId ? { ...l, isModified: entry.nextIsModified } : l,
                )
              : s.layers,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-add': {
        layerBuffers.set(entry.snapshot.layer.id, cloneBuffer(entry.snapshot.buffer));
        const nextLayers = [...state.layers];
        const insertIdx = Math.max(0, Math.min(entry.index, nextLayers.length));
        nextLayers.splice(insertIdx, 0, cloneSkinLayerMeta(entry.snapshot.layer));
        set((s) => ({
          layers: nextLayers,
          selectedLayerId: entry.nextSelectedLayerId,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-delete': {
        layerBuffers.delete(entry.snapshot.layer.id);
        const nextLayers = state.layers.filter((l) => l.id !== entry.snapshot.layer.id);
        set((s) => ({
          layers: nextLayers,
          selectedLayerId: entry.nextSelectedLayerId,
          isolatedLayerId:
            s.isolatedLayerId === entry.snapshot.layer.id ? null : s.isolatedLayerId,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-meta': {
        set((s) => ({
          layers: s.layers.map((l) =>
            l.id === entry.layerId ? { ...l, ...entry.after } : l,
          ),
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-reorder': {
        const byId = new Map(state.layers.map((l) => [l.id, l]));
        const restored = entry.afterOrder
          .map((id) => byId.get(id))
          .filter((l): l is SkinLayer => Boolean(l));
        set((s) => ({
          layers: restored,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-replace': {
        const buf = layerBuffers.get(entry.layerId);
        if (buf) applyHistoryChanges(buf, entry.changes, 'redo');
        set((s) => ({
          layers: entry.afterMeta
            ? s.layers.map((l) =>
                l.id === entry.layerId ? { ...l, ...entry.afterMeta } : l,
              )
            : s.layers,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
      case 'layer-stack': {
        layerBuffers.clear();
        const nextLayers = entry.afterLayers.map((snap) => {
          layerBuffers.set(snap.layer.id, cloneBuffer(snap.buffer));
          return cloneSkinLayerMeta(snap.layer);
        });
        set((s) => ({
          layers: nextLayers,
          selectedLayerId: entry.afterSelectedLayerId,
          isolatedLayerId: entry.afterIsolatedLayerId ?? null,
          textureVersion: s.textureVersion + 1,
          undoCount: counts.undoCount,
          redoCount: counts.redoCount,
          lastHistoryLabel: counts.lastLabel,
          hasUnsavedChanges: true,
        }));
        break;
      }
    }

    return entry.label;
  },

  createNewSkin: (name, model, format, mode) => {
    const bufs = createBlankSkinBuffers(model, format, mode);
    layerBuffers.clear();
    layerBuffers.set(BASE_LAYER_ID, combineBaseAndOuter(bufs.base, bufs.outer));
    historyManager.clear();
    compositeCache.reset();

    set((s) => ({
      projectId: createProjectId(),
      skinName: name.trim() || 'Untitled Skin',
      model,
      format,
      layers: [makeBaseLayer('Base Skin')],
      selectedLayerId: BASE_LAYER_ID,
      activeUvRegion: 'base',
      isolatedLayerId: null,
      textureVersion: s.textureVersion + 1,
      undoCount: 0,
      redoCount: 0,
      lastHistoryLabel: null,
      hasUnsavedChanges: false,
    }));
  },

  saveProjectKssp: (editorSettings) => {
    const state = get();
    return serializeKsspProject({
      skinName: state.skinName,
      model: state.model,
      skinFormat: state.format,
      selectedLayerId: state.selectedLayerId,
      activeUvRegion: state.activeUvRegion,
      layers: state.layers,
      buffers: layerBuffers,
      editorSettings,
    });
  },

  loadProjectBytes: (bytes) => {
    const loaded = loadProjectFromBytes(bytes);
    layerBuffers.clear();
    for (const [id, buf] of loaded.buffers.entries()) {
      layerBuffers.set(id, buf);
    }
    historyManager.clear();
    compositeCache.reset();

    set((s) => ({
      projectId: createProjectId(),
      skinName: loaded.skinName,
      model: loaded.model,
      format: loaded.skinFormat,
      layers: loaded.layers,
      selectedLayerId: loaded.selectedLayerId,
      activeUvRegion: loaded.activeUvRegion,
      isolatedLayerId: null,
      textureVersion: s.textureVersion + 1,
      undoCount: 0,
      redoCount: 0,
      lastHistoryLabel: null,
      // Legacy migrated projects stay flagged dirty so the user is encouraged to save as .kssp
      hasUnsavedChanges: loaded.migratedFromLegacy,
    }));
    return loaded;
  },

  markExported: () => set({ hasUnsavedChanges: false }),
  markSaved: () => set({ hasUnsavedChanges: false }),
}));

/**
 * Returns the cached full composited RGBA buffer for the current stack & isolation mode.
 */
export function getCompositeBuffer(): Uint8ClampedArray {
  const s = useSkinStore.getState();
  return compositeCache.getComposite(
    s.textureVersion,
    s.layers,
    layerBuffers,
    s.format,
    s.isolatedLayerId,
  );
}

/**
 * Returns the cached split `{ base, outer }` RGBA buffers derived from the single
 * shared layer stack composite for 3D rendering.
 */
export function getSplitCompositeBuffers(): {
  base: Uint8ClampedArray;
  outer: Uint8ClampedArray;
} {
  const s = useSkinStore.getState();
  const uvRects = getSkinUVRects(s.model, s.format);
  return compositeCache.getSplitFor3D(
    s.textureVersion,
    s.layers,
    layerBuffers,
    s.format,
    s.model,
    s.isolatedLayerId,
    uvRects,
  );
}

/**
 * Returns the mutable RGBA pixel buffer for the currently selected layer.
 */
export function getSelectedLayerBuffer(): Uint8ClampedArray | null {
  const s = useSkinStore.getState();
  return layerBuffers.get(s.selectedLayerId) ?? null;
}

/**
 * Validates whether painting/editing tools are allowed to modify the currently selected layer.
 */
export function checkSelectedLayerEditable(): LayerActionResult {
  const s = useSkinStore.getState();
  const layer = s.layers.find((l) => l.id === s.selectedLayerId);
  if (!layer) {
    return { ok: false, reason: 'No active layer selected.' };
  }
  if (layer.locked) {
    return { ok: false, reason: `Layer "${layer.name}" is locked. Unlock it to paint.` };
  }
  if (!s.isolatedLayerId && !layer.visible) {
    return { ok: false, reason: `Layer "${layer.name}" is hidden. Show it or isolate it to paint.` };
  }
  return { ok: true };
}
