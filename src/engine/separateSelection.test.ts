import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyLayerBuffer, getPixel, setPixel } from './SkinTexture';
import { separateSelectionToNewLayer, getSeparateSelectionBlockReason } from './selectionWorkflow';
import { layerBuffers, historyManager, useSkinStore, BASE_LAYER_ID } from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';

// editorStore.showToast schedules its dismiss timer through window.setTimeout.
// Bun's test runtime has no DOM, so provide just the timer functions.
if (typeof (globalThis as { window?: unknown }).window === 'undefined') {
  (globalThis as { window?: unknown }).window = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  };
}

const rgba = (p: { r: number; g: number; b: number; a: number }) => [p.r, p.g, p.b, p.a];

/** Resets to a fresh 64x64 classic skin with painted pixels on the base layer. */
function setupSkin(): void {
  useSkinStore.getState().createNewSkin('Test', 'classic', '64x64', 'transparent');
  const buf = layerBuffers.get(BASE_LAYER_ID)!;
  setPixel(buf, '64x64', 4, 4, { r: 10, g: 20, b: 30, a: 255 });
  setPixel(buf, '64x64', 5, 4, { r: 40, g: 50, b: 60, a: 128 });
  setPixel(buf, '64x64', 30, 30, { r: 99, g: 98, b: 97, a: 255 });
  useToolStore.getState().setSelection(null);
  useToolStore.getState().setClipboard(null);
  useEditorStore.setState({ toast: null } as never);
}

test('Separate Selection creates a layer with only the selected pixels and leaves the source unchanged', () => {
  setupSkin();
  const skin = useSkinStore.getState();
  skin.setLayerOpacity(BASE_LAYER_ID, 0.4);
  skin.setLayerBlendMode(BASE_LAYER_ID, 'multiply');
  const sourceBefore = new Uint8ClampedArray(layerBuffers.get(BASE_LAYER_ID)!);
  useToolStore.getState().setSelection({ x: 4, y: 4, w: 2, h: 1 });

  assert.equal(separateSelectionToNewLayer(), true);

  const after = useSkinStore.getState();
  const newLayer = after.layers.find((l) => l.name === 'Separated Selection');
  assert.ok(newLayer, 'new layer is created with the default name');
  assert.equal(after.selectedLayerId, newLayer.id, 'new layer becomes active');
  assert.equal(after.layers[after.layers.findIndex((l) => l.id === newLayer.id) - 1].id, BASE_LAYER_ID, 'placed directly above the source');
  assert.equal(newLayer.opacity, 0.4, 'opacity carries over');
  assert.equal(newLayer.blendMode, 'multiply', 'blend mode carries over');
  assert.equal(newLayer.visible, true);
  assert.equal(newLayer.locked, false);

  const newBuf = layerBuffers.get(newLayer.id)!;
  assert.deepEqual(rgba(getPixel(newBuf, '64x64', 4, 4)), [10, 20, 30, 255]);
  assert.deepEqual(rgba(getPixel(newBuf, '64x64', 5, 4)), [40, 50, 60, 128]);
  assert.equal(getPixel(newBuf, '64x64', 30, 30).a, 0, 'pixels outside selection are transparent');

  assert.deepEqual(layerBuffers.get(BASE_LAYER_ID), sourceBefore, 'source layer pixels are unchanged');
});

test('Separate Selection undo and redo restore layer stack and pixels exactly', () => {
  setupSkin();
  useToolStore.getState().setSelection({ x: 4, y: 4, w: 2, h: 1 });
  const layerCountBefore = useSkinStore.getState().layers.length;
  assert.equal(separateSelectionToNewLayer(), true);
  const newId = useSkinStore.getState().selectedLayerId;
  const newBufBefore = new Uint8ClampedArray(layerBuffers.get(newId)!);

  assert.equal(useSkinStore.getState().layers.length, layerCountBefore + 1);
  useSkinStore.getState().undo();
  assert.equal(useSkinStore.getState().layers.length, layerCountBefore, 'undo removes the new layer');
  assert.equal(useSkinStore.getState().layers.some((l) => l.id === newId), false);
  assert.equal(layerBuffers.has(newId), false);
  assert.equal(useSkinStore.getState().selectedLayerId, BASE_LAYER_ID);

  useSkinStore.getState().redo();
  assert.equal(useSkinStore.getState().layers.length, layerCountBefore + 1, 'redo restores the layer');
  assert.equal(useSkinStore.getState().selectedLayerId, newId);
  assert.deepEqual(layerBuffers.get(newId), newBufBefore, 'redo restores identical pixels');
});

test('Separate Selection supports repeated operations, each as its own undo step', () => {
  setupSkin();
  useToolStore.getState().setSelection({ x: 4, y: 4, w: 2, h: 1 });
  assert.equal(separateSelectionToNewLayer(), true);
  useSkinStore.getState().selectLayer(BASE_LAYER_ID);
  useToolStore.getState().setSelection({ x: 30, y: 30, w: 1, h: 1 });
  assert.equal(separateSelectionToNewLayer(), true);

  const names = useSkinStore.getState().layers.map((l) => l.name);
  assert.equal(names.filter((n) => n === 'Separated Selection').length, 2);
  useSkinStore.getState().undo();
  assert.equal(useSkinStore.getState().layers.filter((l) => l.name === 'Separated Selection').length, 1);
  useSkinStore.getState().undo();
  assert.equal(useSkinStore.getState().layers.some((l) => l.name === 'Separated Selection'), false);
});

test('Separate Selection is blocked for empty selections, no selection, adjustment layers, and mask editing', () => {
  setupSkin();
  const before = useSkinStore.getState().layers.length;

  // No selection
  assert.equal(separateSelectionToNewLayer(), false);
  assert.equal(getSeparateSelectionBlockReason(), 'Create a selection first');

  // Empty irregular selection (no selected texels)
  useToolStore.getState().setSelection({ x: 0, y: 0, w: 4, h: 4, mask: new Uint8Array(64 * 64) });
  assert.equal(separateSelectionToNewLayer(), false);
  assert.equal(useSkinStore.getState().layers.length, before);

  // Adjustment layer active
  useToolStore.getState().setSelection({ x: 4, y: 4, w: 2, h: 1 });
  useSkinStore.getState().createAdjustmentLayer('hsv');
  assert.equal(separateSelectionToNewLayer(), false);
  assert.match(getSeparateSelectionBlockReason() ?? '', /Adjustment/);
  useSkinStore.getState().selectLayer(BASE_LAYER_ID);

  // Mask editing active on the selected layer (mask must exist first)
  useSkinStore.getState().addLayerMask(BASE_LAYER_ID, 'white');
  if (useSkinStore.getState().activeMaskLayerId !== BASE_LAYER_ID) {
    useSkinStore.getState().toggleMaskEditing(BASE_LAYER_ID);
  }
  assert.equal(useSkinStore.getState().activeMaskLayerId, BASE_LAYER_ID);
  assert.equal(separateSelectionToNewLayer(), false);
  assert.match(getSeparateSelectionBlockReason() ?? '', /mask/i);
});

test('Separate Selection keeps selections touching canvas edges and 64x32 skins intact', () => {
  useSkinStore.getState().createNewSkin('Test', 'classic', '64x32', 'transparent');
  const buf = layerBuffers.get(BASE_LAYER_ID)!;
  setPixel(buf, '64x32', 63, 31, { r: 9, g: 8, b: 7, a: 255 });
  useToolStore.getState().setSelection({ x: 60, y: 28, w: 10, h: 10 });
  assert.equal(separateSelectionToNewLayer(), true);
  const newBuf = layerBuffers.get(useSkinStore.getState().selectedLayerId)!;
  assert.equal(newBuf.length, 64 * 32 * 4);
  assert.deepEqual(rgba(getPixel(newBuf, '64x32', 63, 31)), [9, 8, 7, 255]);
  assert.equal(historyManager.getCounts().undoCount > 0, true);
});
