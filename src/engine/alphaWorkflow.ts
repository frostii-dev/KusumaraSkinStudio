/**
 * Raster alpha-operation workflow (Make Opaque, Remove Translucency, Remove All Transparency).
 * Validates the target, applies the alpha rule to the pixels in scope, and records one undoable
 * history entry with the original pixel values. Nothing is applied when the scope is empty.
 */

import { useToolStore } from '../stores/toolStore';
import {
  checkSelectedLayerEditable,
  getActivePaintTarget,
  layerBuffers,
  layerMasks,
  useSkinStore,
} from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import type { PixelBatchPart, SkinLayer } from '../types/skin';
import {
  applyAlphaOperationToBuffer,
  countAlphaOperationCandidates,
  type AlphaOperation,
  type MakeOpaqueOptions,
} from './alphaOps';
import { ALPHA_OPERATION_LABELS } from './alphaRule';

/**
 * - layer: the active raster layer, whole layer.
 * - selection: the active raster layer, only the current selection.
 * - all-visible: every visible, unlocked raster layer, as one undo step. Masks still apply.
 */
export type AlphaScope = 'layer' | 'selection' | 'all-visible';

/** Kept for the Make Opaque dialog's original two-scope API. */
export type MakeOpaqueScope = 'layer' | 'selection';

/** Raster layers an all-visible operation touches (visible, unlocked, pixel layers). */
export function getAllVisibleRasterLayers(layers: SkinLayer[]): SkinLayer[] {
  return layers.filter((l) => l.visible && !l.locked && l.type !== 'adjustment');
}

/** Why the operation cannot run for this scope right now, or null when it can. */
export function getAlphaOperationBlockReason(scope: AlphaScope): string | null {
  if (useToolStore.getState().transformSession) return 'Finish or cancel the transform first';
  if (scope === 'all-visible') {
    const targets = getAllVisibleRasterLayers(useSkinStore.getState().layers);
    if (targets.length === 0) return 'No visible, unlocked raster layers';
    return null;
  }
  const target = getActivePaintTarget();
  if (!target) return 'Select a raster layer';
  if (target.isMask) return 'Alpha operations work on layer pixels, not masks';
  const editable = checkSelectedLayerEditable();
  if (!editable.ok) return editable.reason || 'Selected layer cannot be edited';
  if (scope === 'selection' && !useToolStore.getState().selection) {
    return 'Make a selection first';
  }
  return null;
}

function buildOptions(scope: AlphaScope, layerId: string): MakeOpaqueOptions | null {
  const skin = useSkinStore.getState();
  const layer = skin.layers.find((l) => l.id === layerId);
  const maskBuf = layer && layer.maskEnabled !== false ? layerMasks.get(layerId) : undefined;
  const selection = scope === 'selection' ? useToolStore.getState().selection : null;
  if (scope === 'selection' && !selection) return null;
  return { format: skin.format, selection, layerMask: maskBuf ?? null };
}

/** Pixel buffers in scope, paired with their options. */
function collectTargets(
  scope: AlphaScope,
): Array<{ layerId: string; buffer: Uint8ClampedArray; opts: MakeOpaqueOptions }> {
  if (scope === 'all-visible') {
    const out: Array<{ layerId: string; buffer: Uint8ClampedArray; opts: MakeOpaqueOptions }> = [];
    for (const layer of getAllVisibleRasterLayers(useSkinStore.getState().layers)) {
      const buffer = layerBuffers.get(layer.id);
      const opts = buildOptions('layer', layer.id);
      if (buffer && opts) out.push({ layerId: layer.id, buffer, opts });
    }
    return out;
  }
  const target = getActivePaintTarget();
  if (!target || target.isMask) return [];
  const opts = buildOptions(scope, target.layerId);
  if (!opts) return [];
  return [{ layerId: target.layerId, buffer: target.buffer, opts }];
}

/** Number of pixels this operation would change in the scope (0 when blocked). */
export function previewAlphaOperationCount(op: AlphaOperation, scope: AlphaScope): number {
  if (getAlphaOperationBlockReason(scope)) return 0;
  let total = 0;
  for (const t of collectTargets(scope)) {
    total += countAlphaOperationCandidates(t.buffer, op, t.opts);
  }
  return total;
}

const COMMIT_LABEL: Record<AlphaOperation, Record<AlphaScope, string>> = {
  'make-opaque': {
    layer: 'Make Layer Opaque',
    selection: 'Make Selection Opaque',
    'all-visible': 'Make Visible Layers Opaque',
  },
  'remove-translucency': {
    layer: 'Remove Layer Translucency',
    selection: 'Remove Selection Translucency',
    'all-visible': 'Remove Translucency on Visible Layers',
  },
  'remove-all-transparency': {
    layer: 'Remove Layer Transparency',
    selection: 'Remove Selection Transparency',
    'all-visible': 'Remove Transparency on Visible Layers',
  },
};

export interface AlphaOperationResult {
  ok: boolean;
  count: number;
  reason?: string;
}

/** Applies an alpha operation to the scope as one undoable step. */
export function applyAlphaOperation(op: AlphaOperation, scope: AlphaScope): AlphaOperationResult {
  const reason = getAlphaOperationBlockReason(scope);
  if (reason) return { ok: false, count: 0, reason };
  const targets = collectTargets(scope);
  if (targets.length === 0) return { ok: false, count: 0, reason: 'Nothing to change in this scope' };

  const parts: PixelBatchPart[] = [];
  let count = 0;
  for (const t of targets) {
    const changes = applyAlphaOperationToBuffer(t.buffer, op, t.opts);
    if (changes.length > 0) {
      parts.push({ layerId: t.layerId, changes });
      count += changes.length;
    }
  }
  if (count === 0) return { ok: true, count: 0 };

  const label = COMMIT_LABEL[op][scope];
  const skin = useSkinStore.getState();
  if (scope === 'all-visible') {
    skin.commitHistoryBatch(label, parts);
  } else {
    skin.commitHistory(label, parts[0].layerId, parts[0].changes, false);
  }
  skin.bumpTexture();
  useEditorStore
    .getState()
    .showToast(`${ALPHA_OPERATION_LABELS[op]}: ${count} pixel${count === 1 ? '' : 's'} changed`, 'success');
  return { ok: true, count };
}

// --- Make Opaque wrappers (original API) ---

export function getMakeOpaqueBlockReason(scope: MakeOpaqueScope): string | null {
  return getAlphaOperationBlockReason(scope);
}

export function previewMakeOpaqueCount(scope: MakeOpaqueScope): number {
  return previewAlphaOperationCount('make-opaque', scope);
}

export function applyMakeOpaqueToActiveLayer(scope: MakeOpaqueScope): AlphaOperationResult {
  return applyAlphaOperation('make-opaque', scope);
}
