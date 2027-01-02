import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAlphaOperationRule,
  makeOpaqueAlpha,
  removeAllTransparencyAlpha,
  removeTranslucencyAlpha,
  type AlphaOperation,
} from './alphaRule';
import {
  applyAlphaOperationToBuffer,
  countAlphaOperationCandidates,
} from './alphaOps';
import { createEmptyLayerBuffer, SKIN_WIDTH } from './SkinTexture';
import { createFullBlackMask } from './adjustmentCompositor';
import { applyAlphaOperation, previewAlphaOperationCount } from './alphaWorkflow';
import { useSkinStore, layerBuffers, historyManager, BASE_LAYER_ID } from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';

// Exact expected alpha for every operation at the boundary values the spec requires.
const EXPECTED: Record<AlphaOperation, Record<number, number>> = {
  'make-opaque': { 0: 0, 1: 255, 127: 255, 254: 255, 255: 255 },
  'remove-translucency': { 0: 0, 1: 0, 127: 0, 254: 0, 255: 255 },
  'remove-all-transparency': { 0: 255, 1: 255, 127: 255, 254: 255, 255: 255 },
};

for (const op of Object.keys(EXPECTED) as AlphaOperation[]) {
  test(`${op}: exact alpha results at 0, 1, 127, 254, 255`, () => {
    for (const [a, want] of Object.entries(EXPECTED[op])) {
      assert.equal(applyAlphaOperationRule(op, Number(a)), want, `${op} alpha ${a}`);
    }
  });
}

test('rules never change RGB, only alpha, in the buffer path', () => {
  for (const op of Object.keys(EXPECTED) as AlphaOperation[]) {
    const buf = createEmptyLayerBuffer('64x64');
    const alphas = [0, 1, 127, 254, 255];
    alphas.forEach((a, i) => {
      const p = i * 4;
      buf[p] = 10 + i;
      buf[p + 1] = 20 + i;
      buf[p + 2] = 30 + i;
      buf[p + 3] = a;
    });
    const changes = applyAlphaOperationToBuffer(buf, op, { format: '64x64' });
    alphas.forEach((a, i) => {
      const p = i * 4;
      assert.equal(buf[p], 10 + i, `${op} R at ${a}`);
      assert.equal(buf[p + 1], 20 + i, `${op} G at ${a}`);
      assert.equal(buf[p + 2], 30 + i, `${op} B at ${a}`);
      assert.equal(buf[p + 3], EXPECTED[op][a], `${op} A at ${a}`);
    });
    for (const c of changes) {
      assert.equal(c.newR, c.oldR);
      assert.equal(c.newG, c.oldG);
      assert.equal(c.newB, c.oldB);
    }
  }
});

test('Remove Translucency keeps opaque and fully transparent pixels', () => {
  assert.equal(removeTranslucencyAlpha(0), 0);
  assert.equal(removeTranslucencyAlpha(255), 255);
  assert.equal(removeTranslucencyAlpha(200), 0);
});

test('Remove All Transparency turns alpha 0 visible (intentional destructive case)', () => {
  assert.equal(removeAllTransparencyAlpha(0), 255);
  assert.equal(makeOpaqueAlpha(0), 0, 'Make Opaque still leaves alpha 0 alone');
});

test('weights scale each move; weight 0 changes nothing', () => {
  assert.equal(removeTranslucencyAlpha(100, 0.5), 50);
  assert.equal(removeTranslucencyAlpha(100, 0), 100);
  assert.equal(removeAllTransparencyAlpha(0, 0.5), 128);
  assert.equal(removeAllTransparencyAlpha(0, 0), 0);
});

test('counts match applied changes for each operation and do not mutate', () => {
  for (const op of Object.keys(EXPECTED) as AlphaOperation[]) {
    const buf = createEmptyLayerBuffer('64x64');
    [0, 1, 127, 254, 255].forEach((a, i) => (buf[i * 4 + 3] = a));
    const snap = new Uint8ClampedArray(buf);
    // Brute-force the expected count over every pixel (empty pixels are alpha 0 too)
    let expected = 0;
    for (let p = 0; p < SKIN_WIDTH * 64; p++) {
      const a = buf[p * 4 + 3];
      if (applyAlphaOperationRule(op, a) !== a) expected++;
    }
    assert.equal(countAlphaOperationCandidates(buf, op, { format: '64x64' }), expected, op);
    assert.deepEqual(buf, snap);
  }
});

test('selection and layer mask limits apply to each operation', () => {
  for (const op of Object.keys(EXPECTED) as AlphaOperation[]) {
    const buf = createEmptyLayerBuffer('64x64');
    // inside selection, translucent
    buf[(2 * SKIN_WIDTH + 2) * 4 + 3] = 127;
    // outside selection, translucent
    buf[(20 * SKIN_WIDTH + 20) * 4 + 3] = 127;
    applyAlphaOperationToBuffer(buf, op, {
      format: '64x64',
      selection: { x: 0, y: 0, w: 5, h: 5 },
    });
    assert.equal(buf[(2 * SKIN_WIDTH + 2) * 4 + 3], EXPECTED[op][127], `${op} inside`);
    assert.equal(buf[(20 * SKIN_WIDTH + 20) * 4 + 3], 127, `${op} outside unchanged`);
  }
  // Fully masked-out layer keeps its alpha for every operation
  for (const op of Object.keys(EXPECTED) as AlphaOperation[]) {
    const buf = createEmptyLayerBuffer('64x64');
    buf[3] = 127;
    applyAlphaOperationToBuffer(buf, op, { format: '64x64', layerMask: createFullBlackMask('64x64') });
    assert.equal(buf[3], 127, `${op} masked out`);
  }
});

// --- Store-level: all-visible scope and batch undo/redo ---

// The editor toast uses window timers; provide a minimal stub for the Node test runner.
(globalThis as unknown as { window?: unknown }).window ??= {
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
};

test('all-visible scope changes visible unlocked layers, skips locked, undoes in one step', () => {
  historyManager.clear();
  useToolStore.getState().setSelection(null);
  const store = useSkinStore.getState();
  const idxA = (3 * SKIN_WIDTH + 3) * 4 + 3;
  const baseBuf = layerBuffers.get(BASE_LAYER_ID)!;
  baseBuf[idxA] = 100;

  const secondId = store.createLayer('Second');
  const lockedId = useSkinStore.getState().createLayer('Locked');
  layerBuffers.get(secondId)![idxA] = 60;
  layerBuffers.get(lockedId)![idxA] = 60;
  useSkinStore.getState().toggleLayerLock(lockedId);
  const snapBase = new Uint8ClampedArray(baseBuf);
  const snapSecond = new Uint8ClampedArray(layerBuffers.get(secondId)!);
  const snapLocked = new Uint8ClampedArray(layerBuffers.get(lockedId)!);

  const res = applyAlphaOperation('make-opaque', 'all-visible');
  assert.equal(res.ok, true);
  assert.equal(baseBuf[idxA], 255, 'base changed');
  assert.equal(layerBuffers.get(secondId)![idxA], 255, 'second visible layer changed');
  assert.equal(layerBuffers.get(lockedId)![idxA], 60, 'locked layer untouched');

  const undone = useSkinStore.getState().undo();
  assert.ok(undone !== null, 'undo returned an entry');
  assert.deepEqual(layerBuffers.get(BASE_LAYER_ID), snapBase, 'base restored');
  assert.deepEqual(layerBuffers.get(secondId), snapSecond, 'second restored');
  assert.deepEqual(layerBuffers.get(lockedId), snapLocked, 'locked unchanged');

  useSkinStore.getState().redo();
  assert.equal(layerBuffers.get(BASE_LAYER_ID)![idxA], 255, 'redo base');
  assert.equal(layerBuffers.get(secondId)![idxA], 255, 'redo second');
});
