import { create } from 'zustand';
import type { LayerId, LayerState, PixelChange, SkinFormat, SkinModelType } from '../types/skin';
import { HistoryManager } from '../engine/HistoryManager';
import { applyHistoryChanges } from '../engine/PaintingEngine';
import {
  cloneBuffer,
  clearBuffer,
  createBlankSkinBuffers,
  resizeLayerBuffer,
} from '../engine/SkinTexture';

// Mutable pixel buffers live outside React state for zero-overhead 60fps painting.
const initialBuffers = createBlankSkinBuffers('classic', '64x64', 'mannequin');

export const skinBuffers: Record<LayerId, Uint8ClampedArray> = {
  base: initialBuffers.base,
  outer: initialBuffers.outer,
};

export const historyManager = new HistoryManager(120);

interface SkinStoreState {
  skinName: string;
  model: SkinModelType;
  format: SkinFormat;
  activeLayer: LayerId;
  layers: Record<LayerId, LayerState>;
  textureVersion: number;
  undoCount: number;
  redoCount: number;
  lastActionLabel: string | null;
  hasUnsavedChanges: boolean;

  setSkinName: (name: string) => void;
  setModel: (model: SkinModelType) => void;
  setFormat: (format: SkinFormat) => void;
  setActiveLayer: (layer: LayerId) => void;
  toggleLayerVisibility: (layer: LayerId) => void;
  setLayerOpacity: (layer: LayerId, opacity: number) => void;
  clearLayer: (layer: LayerId) => void;
  bumpTextureVersion: () => void;
  commitHistory: (label: string, layer: LayerId, changes: PixelChange[]) => void;
  undo: () => boolean;
  redo: () => boolean;
  markExported: () => void;
  createNewSkin: (
    name: string,
    model: SkinModelType,
    format: SkinFormat,
    mode: 'transparent' | 'mannequin',
  ) => void;
  loadImportedSkin: (
    name: string,
    format: SkinFormat,
    model: SkinModelType,
    base: Uint8ClampedArray,
    outer: Uint8ClampedArray,
  ) => void;
}

export const useSkinStore = create<SkinStoreState>((set, get) => ({
  skinName: 'Untitled Skin',
  model: 'classic',
  format: '64x64',
  activeLayer: 'base',
  layers: {
    base: { id: 'base', name: 'Inner Layer', visible: true, opacity: 1, locked: false },
    outer: { id: 'outer', name: 'Outer Layer', visible: true, opacity: 1, locked: false },
  },
  textureVersion: 1,
  undoCount: 0,
  redoCount: 0,
  lastActionLabel: null,
  hasUnsavedChanges: false,

  setSkinName: (skinName) =>
    set((s) => ({
      skinName,
      hasUnsavedChanges: s.hasUnsavedChanges || skinName !== s.skinName,
    })),

  setModel: (model) =>
    set((s) => ({
      model,
      hasUnsavedChanges: s.hasUnsavedChanges || model !== s.model,
      textureVersion: s.textureVersion + 1,
    })),

  setFormat: (format) => {
    const current = get().format;
    if (current === format) return;
    skinBuffers.base = resizeLayerBuffer(skinBuffers.base, current, format);
    skinBuffers.outer = resizeLayerBuffer(skinBuffers.outer, current, format);
    historyManager.clear();
    set((s) => ({
      format,
      undoCount: 0,
      redoCount: 0,
      lastActionLabel: null,
      hasUnsavedChanges: true,
      textureVersion: s.textureVersion + 1,
    }));
  },

  setActiveLayer: (activeLayer) => set({ activeLayer }),

  toggleLayerVisibility: (layer) =>
    set((s) => ({
      layers: {
        ...s.layers,
        [layer]: { ...s.layers[layer], visible: !s.layers[layer].visible },
      },
      textureVersion: s.textureVersion + 1,
    })),

  setLayerOpacity: (layer, opacity) =>
    set((s) => ({
      layers: {
        ...s.layers,
        [layer]: { ...s.layers[layer], opacity: Math.max(0, Math.min(1, opacity)) },
      },
      textureVersion: s.textureVersion + 1,
    })),

  clearLayer: (layer) => {
    const buf = skinBuffers[layer];
    const changes: PixelChange[] = [];
    for (let p = 0; p < buf.length / 4; p++) {
      const i = p * 4;
      if (buf[i + 3] > 0 || buf[i] > 0 || buf[i + 1] > 0 || buf[i + 2] > 0) {
        changes.push({
          index: p,
          oldR: buf[i],
          oldG: buf[i + 1],
          oldB: buf[i + 2],
          oldA: buf[i + 3],
          newR: 0,
          newG: 0,
          newB: 0,
          newA: 0,
        });
      }
    }
    if (changes.length === 0) return;
    clearBuffer(buf);
    historyManager.push(`Clear ${layer === 'base' ? 'Base' : 'Outer'}`, layer, changes);
    const counts = historyManager.getCounts();
    set((s) => ({
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastActionLabel: counts.lastLabel,
      hasUnsavedChanges: true,
      textureVersion: s.textureVersion + 1,
    }));
  },

  bumpTextureVersion: () => set((s) => ({ textureVersion: s.textureVersion + 1 })),

  commitHistory: (label, layer, changes) => {
    const added = historyManager.push(label, layer, changes);
    if (!added) return;
    const counts = historyManager.getCounts();
    set({
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastActionLabel: counts.lastLabel,
      hasUnsavedChanges: true,
    });
  },

  undo: () => {
    const entry = historyManager.undo();
    if (!entry) return false;
    applyHistoryChanges(skinBuffers[entry.layer], entry.changes, 'undo');
    const counts = historyManager.getCounts();
    set((s) => ({
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastActionLabel: counts.lastLabel,
      hasUnsavedChanges: true,
      textureVersion: s.textureVersion + 1,
    }));
    return true;
  },

  redo: () => {
    const entry = historyManager.redo();
    if (!entry) return false;
    applyHistoryChanges(skinBuffers[entry.layer], entry.changes, 'redo');
    const counts = historyManager.getCounts();
    set((s) => ({
      undoCount: counts.undoCount,
      redoCount: counts.redoCount,
      lastActionLabel: counts.lastLabel,
      hasUnsavedChanges: true,
      textureVersion: s.textureVersion + 1,
    }));
    return true;
  },

  markExported: () => set({ hasUnsavedChanges: false }),

  createNewSkin: (name, model, format, mode) => {
    const bufs = createBlankSkinBuffers(model, format, mode);
    skinBuffers.base = bufs.base;
    skinBuffers.outer = bufs.outer;
    historyManager.clear();
    set((s) => ({
      skinName: name.trim() || 'Untitled Skin',
      model,
      format,
      activeLayer: 'base',
      undoCount: 0,
      redoCount: 0,
      lastActionLabel: null,
      hasUnsavedChanges: false,
      textureVersion: s.textureVersion + 1,
    }));
  },

  loadImportedSkin: (name, format, model, base, outer) => {
    skinBuffers.base = cloneBuffer(base);
    skinBuffers.outer = cloneBuffer(outer);
    historyManager.clear();
    set((s) => ({
      skinName: name,
      format,
      model,
      undoCount: 0,
      redoCount: 0,
      lastActionLabel: null,
      hasUnsavedChanges: false,
      textureVersion: s.textureVersion + 1,
    }));
  },
}));
