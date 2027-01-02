/**
 * Raster "Make Opaque" workflow: validates the active layer, applies the alpha rule to the
 * layer's pixels (or its selection), and records one undoable history entry containing the
 * original pixel values.
 */

import { useToolStore } from '../stores/toolStore';
import {
  checkSelectedLayerEditable,
  getActivePaintTarget,
  layerMasks,
  useSkinStore,
} from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import {
  countMakeOpaqueCandidates,
  makeTranslucentPixelsOpaque,
  type MakeOpaqueOptions,
} from './alphaOps';

export type MakeOpaqueScope = 'layer' | 'selection';

/** Why Make Opaque cannot run for this scope right now, or null when it can. */
export function getMakeOpaqueBlockReason(scope: MakeOpaqueScope): string | null {
  const target = getActivePaintTarget();
  if (!target) return 'Select a raster layer';
  if (target.isMask) return 'Make Opaque works on layer pixels, not masks';
  const editable = checkSelectedLayerEditable();
  if (!editable.ok) return editable.reason || 'Selected layer cannot be edited';
  if (useToolStore.getState().transformSession) return 'Finish or cancel the transform first';
  if (scope === 'selection' && !useToolStore.getState().selection) {
    return 'Make a selection first';
  }
  return null;
}

function buildOptions(scope: MakeOpaqueScope, layerId: string): MakeOpaqueOptions | null {
  const skin = useSkinStore.getState();
  const format = skin.format;
  const layer = skin.layers.find((l) => l.id === layerId);
  const maskBuf = layer && layer.maskEnabled !== false ? layerMasks.get(layerId) : undefined;
  const selection = scope === 'selection' ? useToolStore.getState().selection : null;
  if (scope === 'selection' && !selection) return null;
  return { format, selection, layerMask: maskBuf ?? null };
}

/** Number of pixels that Make Opaque would change for the scope (0 when blocked). */
export function previewMakeOpaqueCount(scope: MakeOpaqueScope): number {
  if (getMakeOpaqueBlockReason(scope)) return 0;
  const target = getActivePaintTarget();
  if (!target) return 0;
  const opts = buildOptions(scope, target.layerId);
  if (!opts) return 0;
  return countMakeOpaqueCandidates(target.buffer, opts);
}

/** Applies Make Opaque to the active raster layer as one undoable step. */
export function applyMakeOpaqueToActiveLayer(scope: MakeOpaqueScope): {
  ok: boolean;
  count: number;
  reason?: string;
} {
  const reason = getMakeOpaqueBlockReason(scope);
  if (reason) return { ok: false, count: 0, reason };
  const target = getActivePaintTarget();
  if (!target) return { ok: false, count: 0, reason: 'Select a raster layer' };
  const opts = buildOptions(scope, target.layerId);
  if (!opts) return { ok: false, count: 0, reason: 'Make a selection first' };

  const changes = makeTranslucentPixelsOpaque(target.buffer, opts);
  if (changes.length === 0) {
    return { ok: true, count: 0 };
  }
  const skin = useSkinStore.getState();
  skin.commitHistory(
    scope === 'selection' ? 'Make Selection Opaque' : 'Make Layer Opaque',
    target.layerId,
    changes,
    false,
  );
  skin.bumpTexture();
  useEditorStore
    .getState()
    .showToast(`Made ${changes.length} pixel${changes.length === 1 ? '' : 's'} opaque`, 'success');
  return { ok: true, count: changes.length };
}
