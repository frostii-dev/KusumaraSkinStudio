import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_PART_IDS,
  countVisibleParts,
  createAllPartsVisibility,
  createDefaultPartVisibility,
  isPartLayerMeshVisible,
} from './partVisibility';

test('default part visibility enables all 6 body parts independently', () => {
  const v = createDefaultPartVisibility();
  assert.equal(countVisibleParts(v), 6);
  for (const part of ALL_PART_IDS) {
    assert.equal(v[part], true);
  }
});

test('Show All, Hide All, and Reset produce independent snapshots', () => {
  const hidden = createAllPartsVisibility(false);
  assert.equal(countVisibleParts(hidden), 0);
  const shown = createAllPartsVisibility(true);
  assert.equal(countVisibleParts(shown), 6);

  // Mutating one snapshot must never affect another
  hidden.head = true;
  assert.equal(countVisibleParts(hidden), 1);
  assert.equal(countVisibleParts(createDefaultPartVisibility()), 6);
});

test('effective mesh visibility requires BOTH layer visibility and part visibility', () => {
  assert.equal(isPartLayerMeshVisible(true, true), true);
  assert.equal(isPartLayerMeshVisible(true, false), false); // Part hidden hides inner & outer
  assert.equal(isPartLayerMeshVisible(false, true), false); // Layer hidden keeps part hidden for that layer
  assert.equal(isPartLayerMeshVisible(false, false), false);
});
