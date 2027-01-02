import { useEditorStore } from '../stores/editorStore';
import {
  checkSelectedLayerEditable,
  getActivePaintTarget,
  layerBuffers,
  useSkinStore,
} from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';
import { hexToRgba } from './colorUtils';
import { growOrShrinkSelection, invertSelection } from './selectionOps';
import { applyPixelsToBuffer } from './PaintingEngine';
import { getDrawConstraintMask } from './drawConstraint';
import { cloneBuffer, getSkinHeight, SKIN_WIDTH } from './SkinTexture';
import type { PixelChange } from '../types/skin';
import {
  clampSelectionToTexture,
  clearSelectionPixels,
  copySelectionToClipboard,
  createPasteTransformSession,
  createSelectionTransformSession,
  cutSelectionToClipboard,
  extractSelectionToBuffer,
  renderSelectionTransform,
  type SelectionTransformSession,
  type SelectionTransformState,
} from './selectionTransform';

function applyPreviewForSession(session: SelectionTransformSession): void {
  const { previewBuffer, transformedSelection } = renderSelectionTransform(session);
  useSkinStore.getState().previewLayerBuffer(session.layerId, previewBuffer);
  useToolStore.getState().setSelection(transformedSelection);
}

/**
 * Starts an interactive non-destructive Transform session for the active selection
 * on the selected editable layer.
 */
export function enterSelectionTransform(): boolean {
  const toolState = useToolStore.getState();
  if (toolState.transformSession) return true;
  if (!toolState.selection) {
    useEditorStore.getState().showToast('Create a selection first to transform pixels');
    return false;
  }

  const editable = checkSelectedLayerEditable();
  if (!editable.ok) {
    useEditorStore.getState().showToast(editable.reason || 'Selected layer cannot be edited');
    return false;
  }

  const skinState = useSkinStore.getState();
  const buf = layerBuffers.get(skinState.selectedLayerId);
  if (!buf) return false;

  const session = createSelectionTransformSession(
    skinState.selectedLayerId,
    skinState.format,
    buf,
    toolState.selection,
  );
  if (!session) return false;

  toolState.setTransformSession(session);
  useEditorStore.getState().setMode2d('tool');
  return true;
}

/**
 * Updates the active transform preview in real time across 2D and 3D views without
 * pushing an Undo entry until committed.
 */
export function applySelectionTransformState(
  updater:
    | Partial<SelectionTransformState>
    | ((prev: SelectionTransformState) => SelectionTransformState),
): boolean {
  const toolState = useToolStore.getState();
  let session = toolState.transformSession;
  if (!session) {
    if (!enterSelectionTransform()) return false;
    session = useToolStore.getState().transformSession;
    if (!session) return false;
  }

  const nextTransform: SelectionTransformState =
    typeof updater === 'function'
      ? updater(session.transform)
      : { ...session.transform, ...updater };

  const updatedSession: SelectionTransformSession = {
    ...session,
    transform: {
      ...nextTransform,
      width: Math.max(1, nextTransform.width),
      height: Math.max(1, nextTransform.height),
    },
  };

  toolState.setTransformSession(updatedSession);
  applyPreviewForSession(updatedSession);
  return true;
}

/**
 * Restores the active transform preview back to its initial geometry without committing or exiting.
 */
export function resetSelectionTransform(): boolean {
  const session = useToolStore.getState().transformSession;
  if (!session) return false;
  const resetSession: SelectionTransformSession = {
    ...session,
    transform: { ...session.initialTransform },
  };
  useToolStore.getState().setTransformSession(resetSession);
  useSkinStore.getState().previewLayerBuffer(session.layerId, cloneBuffer(session.originalBuffer));
  useToolStore.getState().setSelection({
    ...session.origSelection,
    ...(session.origSelection.mask ? { mask: new Uint8Array(session.origSelection.mask) } : {}),
  });
  return true;
}

/**
 * Commits the active selection transformation as a single Undo/Redo history step.
 */
export function commitSelectionTransform(): boolean {
  const toolState = useToolStore.getState();
  const session = toolState.transformSession;
  if (!session) return false;

  const { previewBuffer, transformedSelection } = renderSelectionTransform(session);
  const label = session.mode === 'paste' ? 'Paste Selection' : 'Transform Selection';
  const committed = useSkinStore
    .getState()
    .commitLayerBufferDiff(label, session.layerId, session.originalBuffer, previewBuffer);

  toolState.setTransformSession(null);
  toolState.setSelection(transformedSelection);

  if (committed) {
    useEditorStore.getState().showToast(
      session.mode === 'paste' ? 'Pasted pixels applied' : 'Selection transform applied',
      'success',
    );
  }
  return true;
}

/**
 * Discards the active transform preview and restores exact pre-transform layer pixels & selection.
 */
export function cancelSelectionTransform(): boolean {
  const toolState = useToolStore.getState();
  const session = toolState.transformSession;
  if (!session) return false;

  useSkinStore.getState().previewLayerBuffer(session.layerId, cloneBuffer(session.originalBuffer));
  toolState.setSelection(
    session.mode === 'paste'
      ? null
      : {
          ...session.origSelection,
          ...(session.origSelection.mask ? { mask: new Uint8Array(session.origSelection.mask) } : {}),
        },
  );
  toolState.setTransformSession(null);
  useEditorStore.getState().showToast('Transform cancelled');
  return true;
}

export function copyActiveSelection(): boolean {
  const toolState = useToolStore.getState();
  if (!toolState.selection) {
    useEditorStore.getState().showToast('Select a region before copying');
    return false;
  }

  const skinState = useSkinStore.getState();
  const sourceBuf =
    toolState.transformSession && toolState.transformSession.layerId === skinState.selectedLayerId
      ? renderSelectionTransform(toolState.transformSession).previewBuffer
      : layerBuffers.get(skinState.selectedLayerId);

  if (!sourceBuf) return false;
  const clip = copySelectionToClipboard(skinState.format, sourceBuf, toolState.selection);
  if (!clip) return false;
  toolState.setClipboard(clip);
  useEditorStore.getState().showToast(`Copied ${clip.width}×${clip.height} selection`);
  return true;
}

export function cutActiveSelection(): boolean {
  const toolState = useToolStore.getState();
  if (toolState.transformSession) {
    commitSelectionTransform();
  }
  const activeSel = useToolStore.getState().selection;
  if (!activeSel) {
    useEditorStore.getState().showToast('Select a region before cutting');
    return false;
  }

  const editable = checkSelectedLayerEditable();
  if (!editable.ok) {
    useEditorStore.getState().showToast(editable.reason || 'Selected layer cannot be edited');
    return false;
  }

  const skinState = useSkinStore.getState();
  const buf = layerBuffers.get(skinState.selectedLayerId);
  if (!buf) return false;

  const result = cutSelectionToClipboard(skinState.format, buf, activeSel);
  if (!result) return false;
  toolState.setClipboard(result.clipboard);

  if (result.changes.length > 0) {
    skinState.commitHistory('Cut Selection', skinState.selectedLayerId, result.changes);
    skinState.bumpTexture();
  }
  useEditorStore.getState().showToast(`Cut ${result.clipboard.width}×${result.clipboard.height} selection`);
  return true;
}

export function pasteFromClipboard(): boolean {
  const toolState = useToolStore.getState();
  const clip = toolState.clipboard;
  if (!clip) {
    useEditorStore.getState().showToast('Clipboard is empty');
    return false;
  }
  if (toolState.transformSession) {
    commitSelectionTransform();
  }

  const editable = checkSelectedLayerEditable();
  if (!editable.ok) {
    useEditorStore.getState().showToast(editable.reason || 'Selected layer cannot be edited');
    return false;
  }

  const skinState = useSkinStore.getState();
  const buf = layerBuffers.get(skinState.selectedLayerId);
  if (!buf) return false;

  const pasteSession = createPasteTransformSession(
    skinState.selectedLayerId,
    skinState.format,
    buf,
    clip,
  );
  toolState.setTransformSession(pasteSession);
  toolState.setTool2d('move');
  useEditorStore.getState().setMode2d('tool');
  applyPreviewForSession(pasteSession);
  useEditorStore.getState().showToast(`Pasted ${clip.width}×${clip.height} — position or press Enter to commit`);
  return true;
}

export function deleteActiveSelectionPixels(): boolean {
  const toolState = useToolStore.getState();
  if (toolState.transformSession) {
    // Clearing a live floating transform removes the lifted selection cleanly
    const session = toolState.transformSession;
    const emptyResBuf = cloneBuffer(session.underlayBuffer);
    useSkinStore
      .getState()
      .commitLayerBufferDiff('Clear Selection', session.layerId, session.originalBuffer, emptyResBuf);
    toolState.setTransformSession(null);
    return true;
  }
  if (!toolState.selection) return false;

  const editable = checkSelectedLayerEditable();
  if (!editable.ok) {
    useEditorStore.getState().showToast(editable.reason || 'Selected layer cannot be edited');
    return false;
  }

  const skinState = useSkinStore.getState();
  const buf = layerBuffers.get(skinState.selectedLayerId);
  if (!buf) return false;

  const changes = clearSelectionPixels(skinState.format, buf, toolState.selection);
  if (changes.length > 0) {
    skinState.commitHistory('Clear Selection', skinState.selectedLayerId, changes);
    skinState.bumpTexture();
  }
  return true;
}

/**
 * Selects the entire 2D skin canvas (or commits any active transform first).
 */
export function selectAllCanvas(): boolean {
  const toolState = useToolStore.getState();
  if (toolState.transformSession) {
    commitSelectionTransform();
  }
  const format = useSkinStore.getState().format;
  const h = getSkinHeight(format);
  useToolStore.getState().setSelection({ x: 0, y: 0, w: SKIN_WIDTH, h });
  useEditorStore.getState().setMode2d('tool');
  return true;
}

/**
 * Fills the active 2D selection with the primary color on the active layer or layer mask.
 */
export function fillActiveSelectionWithFg(): boolean {
  const toolState = useToolStore.getState();
  if (toolState.transformSession) {
    commitSelectionTransform();
  }
  const activeSel = useToolStore.getState().selection;
  if (!activeSel) {
    useEditorStore.getState().showToast('Create a selection before filling');
    return false;
  }

  const editable = checkSelectedLayerEditable();
  if (!editable.ok) {
    useEditorStore.getState().showToast(editable.reason || 'Selected layer cannot be edited');
    return false;
  }

  const paintTarget = getActivePaintTarget();
  if (!paintTarget) return false;

  const skinState = useSkinStore.getState();
  const clamped = clampSelectionToTexture(activeSel, skinState.format);
  if (!clamped) return false;

  const pixels: Array<{ x: number; y: number }> = [];
  for (let sy = clamped.y; sy < clamped.y + clamped.h; sy++) {
    for (let sx = clamped.x; sx < clamped.x + clamped.w; sx++) {
      if (activeSel.mask && activeSel.mask[sy * SKIN_WIDTH + sx] !== 1) continue;
      pixels.push({ x: sx, y: sy });
    }
  }
  if (pixels.length === 0) return false;

  const fillRgba = hexToRgba(toolState.primaryColor, 255);
  const changeMap = new Map<number, PixelChange>();
  applyPixelsToBuffer(
    pixels,
    fillRgba,
    1,
    false,
    {
      buffer: paintTarget.buffer,
      format: skinState.format,
      model: skinState.model,
      layer: skinState.activeUvRegion,
      mirror: { enabled: false, horizontal: false, vertical: false },
      selection: activeSel,
      // Fill must honor Constrain Drawing to Skin Area just like brushes do.
      drawMask: getDrawConstraintMask(
        useToolStore.getState().drawConstraint,
        skinState.model,
        skinState.format,
        skinState.activeUvRegion,
        useEditorStore.getState().activeBodyPart,
      ),
    },
    changeMap,
  );
  const changes = Array.from(changeMap.values());
  if (changes.length > 0) {
    skinState.commitHistory(
      paintTarget.isMask ? 'Fill Mask Selection' : 'Fill Selection',
      paintTarget.layerId,
      changes,
      paintTarget.isMask,
    );
    skinState.bumpTexture();
    if (!paintTarget.isMask) {
      toolState.addRecentColor(toolState.primaryColor);
    }
    useEditorStore.getState().showToast('Filled selection', 'success');
  }
  return true;
}

/** Why "Separate Selection to New Layer" cannot run right now, or null when it can. */
export function getSeparateSelectionBlockReason(): string | null {
  const toolState = useToolStore.getState();
  if (toolState.transformSession) return 'Finish or cancel the transform first';
  if (!toolState.selection) return 'Create a selection first';
  const skin = useSkinStore.getState();
  const layer = skin.layers.find((l) => l.id === skin.selectedLayerId);
  if (!layer) return 'Select a layer first';
  if (layer.type === 'adjustment') return 'Adjustment layers have no pixels to separate';
  if (skin.activeMaskLayerId === layer.id) return 'Exit mask editing first';
  if (!layerBuffers.get(layer.id)) return 'Selected layer has no pixel data';
  return null;
}

/**
 * Copies the selected pixels of the active layer into a new layer named
 * "Separated Selection", placed directly above it. Pixels keep their original
 * texel positions; everything outside the selection is transparent. The source
 * layer is left unchanged. Recorded as one undoable layer-add step.
 */
export function separateSelectionToNewLayer(): boolean {
  const blockReason = getSeparateSelectionBlockReason();
  if (blockReason) {
    useEditorStore.getState().showToast(blockReason);
    return false;
  }
  const toolState = useToolStore.getState();
  const skin = useSkinStore.getState();
  const sourceBuf = layerBuffers.get(skin.selectedLayerId);
  if (!sourceBuf) return false;

  const pixels = extractSelectionToBuffer(skin.format, sourceBuf, toolState.selection);
  if (!pixels) {
    useEditorStore.getState().showToast('Selection contains no pixels');
    return false;
  }

  const result = skin.separateSelectionToNewLayer(skin.selectedLayerId, pixels);
  if (!result.ok) {
    useEditorStore.getState().showToast(result.reason ?? 'Could not separate selection');
    return false;
  }
  useEditorStore.getState().showToast('Separated selection to a new layer');
  return true;
}

/** Inverts the current selection across the whole texture. */
export function invertActiveSelection(): boolean {
  const toolState = useToolStore.getState();
  if (toolState.transformSession) return false;
  const skin = useSkinStore.getState();
  toolState.setSelection(invertSelection(toolState.selection, skin.format));
  useEditorStore.getState().showToast('Selection inverted');
  return true;
}

/**
 * Grows (delta > 0) or shrinks (delta < 0) the current selection by one texel per call.
 * A shrink that would leave nothing keeps the selection and shows a message.
 */
export function growActiveSelection(delta: number): boolean {
  const toolState = useToolStore.getState();
  if (toolState.transformSession || !toolState.selection) return false;
  const skin = useSkinStore.getState();
  const next = growOrShrinkSelection(toolState.selection, skin.format, delta);
  if (!next) {
    useEditorStore.getState().showToast('Selection would be empty');
    return false;
  }
  toolState.setSelection(next);
  return true;
}
