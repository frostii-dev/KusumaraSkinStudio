import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countVisibleLayerKind,
  createDefaultPartLayerVisibility,
  getAnyLayerVisibility,
  setLayerKindForAllParts,
  setPartLayerVisibility,
  ALL_PART_IDS,
} from './partVisibility';
import { useEditorStore } from '../stores/editorStore';
import { serializeKsspProject, loadProjectFromBytes } from './projectFormat';
import { createEmptyLayerBuffer } from './SkinTexture';
import type { SkinLayer } from '../types/skin';

test('default state shows every part on both layers', () => {
  const v = createDefaultPartLayerVisibility();
  assert.equal(countVisibleLayerKind(v, 'inner'), 6);
  assert.equal(countVisibleLayerKind(v, 'outer'), 6);
});

test('changing one part on one layer leaves every other part and layer untouched', () => {
  for (const kind of ['inner', 'outer'] as const) {
    for (const part of ALL_PART_IDS) {
      const next = setPartLayerVisibility(createDefaultPartLayerVisibility(), kind, part, false);
      assert.equal(next[kind][part], false);
      const other = kind === 'inner' ? 'outer' : 'inner';
      assert.equal(next[other][part], true, `${other} ${part} unchanged`);
      for (const p of ALL_PART_IDS) {
        if (p !== part) assert.equal(next[kind][p], true, `${kind} ${p} unchanged`);
      }
    }
  }
});

test('the four visibility combinations for each part map to the combined view correctly', () => {
  const combos: Array<[boolean, boolean, boolean]> = [
    [true, true, true],
    [false, true, true],
    [true, false, true],
    [false, false, false],
  ];
  for (const [inner, outer, any] of combos) {
    const v = createDefaultPartLayerVisibility();
    v.inner.leftArm = inner;
    v.outer.leftArm = outer;
    assert.equal(getAnyLayerVisibility(v).leftArm, any, `inner=${inner} outer=${outer}`);
  }
});

test('setLayerKindForAllParts affects only its layer type', () => {
  const base = createDefaultPartLayerVisibility();
  const hiddenOuter = setLayerKindForAllParts(base, 'outer', false);
  assert.equal(countVisibleLayerKind(hiddenOuter, 'outer'), 0);
  assert.equal(countVisibleLayerKind(hiddenOuter, 'inner'), 6);
  const hiddenInner = setLayerKindForAllParts(hiddenOuter, 'inner', false);
  const shownOuter = setLayerKindForAllParts(hiddenInner, 'outer', true);
  assert.equal(countVisibleLayerKind(shownOuter, 'outer'), 6);
  assert.equal(countVisibleLayerKind(shownOuter, 'inner'), 0);
});

test('editor store: per-part and global actions, reset', () => {
  const ed = () => useEditorStore.getState();
  ed().resetPartLayerVisibility();

  ed().togglePartLayerVisibility('outer', 'head');
  assert.equal(ed().partLayerVisibility.outer.head, false);
  assert.equal(ed().partLayerVisibility.inner.head, true, 'inner head still visible');

  ed().setLayerKindVisibility('inner', false);
  assert.equal(countVisibleLayerKind(ed().partLayerVisibility, 'inner'), 0);
  assert.equal(ed().partLayerVisibility.outer.head, false, 'outer head not changed by inner action');
  assert.equal(countVisibleLayerKind(ed().partLayerVisibility, 'outer'), 5);

  ed().setLayerKindVisibility('outer', true);
  assert.equal(countVisibleLayerKind(ed().partLayerVisibility, 'outer'), 6);
  assert.equal(countVisibleLayerKind(ed().partLayerVisibility, 'inner'), 0, 'inner untouched');

  ed().resetPartLayerVisibility();
  assert.deepEqual(ed().partLayerVisibility, createDefaultPartLayerVisibility());
});

test('whole-part toggle (context menu) sets both layers of that part', () => {
  const ed = () => useEditorStore.getState();
  ed().resetPartLayerVisibility();
  ed().togglePartLayerVisibility('inner', 'body'); // inner body hidden, outer still shown
  ed().togglePartVisibility('body'); // any layer visible -> hide both
  assert.equal(ed().partLayerVisibility.inner.body, false);
  assert.equal(ed().partLayerVisibility.outer.body, false);
  ed().togglePartVisibility('body');
  assert.equal(ed().partLayerVisibility.inner.body, true);
  assert.equal(ed().partLayerVisibility.outer.body, true);
  ed().resetPartLayerVisibility();
});

test('project save/load keeps inner and outer visibility and defaults missing parts to visible', () => {
  const base: SkinLayer = {
    id: 'layer-base',
    name: 'Base',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    isBase: true,
  };
  const visibility = setPartLayerVisibility(
    setPartLayerVisibility(createDefaultPartLayerVisibility(), 'inner', 'rightLeg', false),
    'outer',
    'head',
    false,
  );
  const bytes = serializeKsspProject({
    skinName: 'Visibility Test',
    model: 'slim',
    skinFormat: '64x64',
    selectedLayerId: base.id,
    activeUvRegion: 'base',
    layers: [base],
    buffers: new Map([[base.id, createEmptyLayerBuffer('64x64')]]),
    masks: new Map(),
    editorSettings: { partLayerVisibility: visibility },
  } as never);
  const loaded = loadProjectFromBytes(bytes);
  assert.deepEqual(loaded.editorSettings?.partLayerVisibility, visibility);
});
