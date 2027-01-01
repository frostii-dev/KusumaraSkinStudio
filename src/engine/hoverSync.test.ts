import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hoverSyncBus,
  normalizeOpaqueHex,
  resolve2dPixelTo3dTargets,
  resolve3dHitTo2dPixel,
} from './hoverSync';
import { useEditorStore } from '../stores/editorStore';
import { DEFAULT_POSE_ID } from './poses';

test('normalizeOpaqueHex strips alpha suffixes and expands shorthand hex colors cleanly', () => {
  assert.equal(normalizeOpaqueHex('#FF3366'), '#ff3366');
  assert.equal(normalizeOpaqueHex('#ff336644'), '#ff3366');
  assert.equal(normalizeOpaqueHex('#f36'), '#ff3366');
  assert.equal(normalizeOpaqueHex('not-a-hex', '#a3e635'), '#a3e635');
});

test('resolve2dPixelTo3dTargets maps 64x64 Classic and Slim UV regions accurately and returns empty for unmapped areas', () => {
  // Unmapped corners return []
  assert.deepEqual(resolve2dPixelTo3dTargets(0, 0, 'classic', '64x64', 'base'), []);
  assert.deepEqual(resolve2dPixelTo3dTargets(32, 0, 'classic', '64x64', 'outer'), []);
  assert.deepEqual(resolve2dPixelTo3dTargets(64, 8, 'classic', '64x64', 'base'), []);

  // Head Base Front (8, 8)
  const headBase = resolve2dPixelTo3dTargets(8, 8, 'classic', '64x64', 'base');
  assert.equal(headBase.length, 1);
  assert.equal(headBase[0].part, 'head');
  assert.equal(headBase[0].layer, 'base');
  assert.equal(headBase[0].face, 'front');
  assert.equal(headBase[0].localX, 0);
  assert.equal(headBase[0].localY, 0);

  // Head Outer Front (40, 8) resolves to outer even when preferredLayer is 'base'
  const headOuter = resolve2dPixelTo3dTargets(40, 8, 'classic', '64x64', 'base');
  assert.equal(headOuter.length, 1);
  assert.equal(headOuter[0].part, 'head');
  assert.equal(headOuter[0].layer, 'outer');
  assert.equal(headOuter[0].face, 'front');

  // Classic vs Slim arm front width difference at x=47, y=20
  // Classic: rightArm front is [44..47] (w=4), Slim: front is [44..46] (w=3), so x=47 is left face!
  const classicArm = resolve2dPixelTo3dTargets(47, 20, 'classic', '64x64', 'base');
  assert.equal(classicArm[0].part, 'rightArm');
  assert.equal(classicArm[0].face, 'front');
  assert.equal(classicArm[0].slotW, 4);

  const slimArm = resolve2dPixelTo3dTargets(47, 20, 'slim', '64x64', 'base');
  assert.equal(slimArm[0].part, 'rightArm');
  assert.equal(slimArm[0].face, 'left');
  assert.equal(slimArm[0].localX, 0);

  // Left Arm & Left Leg on 64x64
  const leftArm = resolve2dPixelTo3dTargets(36, 52, 'classic', '64x64', 'base');
  assert.equal(leftArm[0].part, 'leftArm');
  assert.equal(leftArm[0].layer, 'base');
  assert.equal(leftArm[0].face, 'front');

  const leftLeg = resolve2dPixelTo3dTargets(20, 52, 'classic', '64x64', 'base');
  assert.equal(leftLeg[0].part, 'leftLeg');
  assert.equal(leftLeg[0].layer, 'base');
  assert.equal(leftLeg[0].face, 'front');
});

test('resolve2dPixelTo3dTargets and resolve3dHitTo2dPixel agree bidirectionally including 64x32 legacy mirroring', () => {
  // Round-trip on 64x64 Body Back (32..39, 20..31)
  const hitBack = resolve3dHitTo2dPixel('body', 'base', 'back', 3, 5, 'classic', '64x64');
  assert.ok(hitBack);
  assert.equal(hitBack.x, 35);
  assert.equal(hitBack.y, 25);

  const backTargets = resolve2dPixelTo3dTargets(hitBack.x, hitBack.y, 'classic', '64x64', 'base');
  assert.equal(backTargets[0].part, 'body');
  assert.equal(backTargets[0].face, 'back');
  assert.equal(backTargets[0].localX, 3);
  assert.equal(backTargets[0].localY, 5);

  // Legacy 64x32: Right Arm front (44..47, 20..31) maps to rightArm + mirrored leftArm alias
  const legacyTargets = resolve2dPixelTo3dTargets(44, 20, 'classic', '64x32', 'base');
  assert.equal(legacyTargets.length, 2);
  assert.equal(legacyTargets[0].part, 'rightArm');
  assert.equal(legacyTargets[0].face, 'front');
  assert.equal(legacyTargets[0].localX, 0);
  assert.equal(legacyTargets[1].part, 'leftArm');
  assert.equal(legacyTargets[1].face, 'front');
  assert.equal(legacyTargets[1].localX, 3);
  assert.equal(legacyTargets[1].mirroredLegacyAlias, true);

  // Legacy 64x32: Hovering mirrored leftArm 'right' face (localX=0) resolves back to rightArm 'left' face (localX=3)
  const legacyReverse = resolve3dHitTo2dPixel('leftArm', 'base', 'right', 0, 2, 'classic', '64x32');
  assert.ok(legacyReverse);
  assert.equal(legacyReverse.sourcePart, 'rightArm');
  assert.equal(legacyReverse.sourceFace, 'left');
  assert.equal(legacyReverse.x, 48 + 3);
  assert.equal(legacyReverse.y, 20 + 2);

  // Out of bounds on 64x32
  assert.deepEqual(resolve2dPixelTo3dTargets(36, 52, 'classic', '64x32', 'base'), []);
});

test('hoverSyncBus deduplicates identical states and respects source-scoped clearing', () => {
  hoverSyncBus.clearAll();
  let calls = 0;
  const unsub = hoverSyncBus.subscribe(() => {
    calls++;
  });

  const sample = {
    source: '2d' as const,
    x: 8,
    y: 8,
    target: resolve2dPixelTo3dTargets(8, 8, 'classic', '64x64', 'base')[0],
    extraTargets: [],
    faceRect: { x: 8, y: 8, w: 8, h: 8 },
    tool: 'pencil' as const,
    toolMode: 'paint' as const,
    brushSize: 1,
    colorHex: '#ff3366',
    secondaryColorHex: '#ffffff',
  };

  hoverSyncBus.setHover(sample);
  assert.equal(calls, 1);

  // Identical payload does not re-notify listeners
  hoverSyncBus.setHover({ ...sample });
  assert.equal(calls, 1);

  // Clearing from the other source ('3d') leaves '2d' intact
  hoverSyncBus.clearFromSource('3d');
  assert.equal(hoverSyncBus.getSnapshot()?.source, '2d');
  assert.equal(calls, 1);

  // Clearing from matching source clears cleanly
  hoverSyncBus.clearFromSource('2d');
  assert.equal(hoverSyncBus.getSnapshot(), null);
  assert.equal(calls, 2);

  unsub();
  hoverSyncBus.clearAll();
});

test('editorStore animation <-> static pose round-trip switches seamlessly without overrides', () => {
  const store = useEditorStore.getState();

  // Reset initial state
  store.setPose(DEFAULT_POSE_ID);
  assert.equal(useEditorStore.getState().animationMode, 'none');
  assert.equal(useEditorStore.getState().viewport.pose, 'default');

  // Step 1: Select static pose 'hero', then enable 'walk' -> pose switches to 'default'
  store.setPose('hero');
  assert.equal(useEditorStore.getState().viewport.pose, 'hero');
  store.setAnimationMode('walk');
  assert.equal(useEditorStore.getState().animationMode, 'walk');
  assert.equal(useEditorStore.getState().viewport.pose, 'default');

  // Step 2: Select static pose 'hero' directly while Walk animation is active -> stops animation & applies 'hero'
  store.setPose('hero');
  assert.equal(useEditorStore.getState().animationMode, 'none');
  assert.equal(useEditorStore.getState().viewport.pose, 'hero');

  // Step 3: Select another static pose 'action' -> updates normally while staying Static
  store.setPose('action');
  assert.equal(useEditorStore.getState().animationMode, 'none');
  assert.equal(useEditorStore.getState().viewport.pose, 'action');

  // Step 4: Enable 'run' animation again -> resumes animation and resets pose to 'default'
  store.setAnimationMode('run');
  assert.equal(useEditorStore.getState().animationMode, 'run');
  assert.equal(useEditorStore.getState().viewport.pose, 'default');

  // Cleanup back to default static state
  store.setPose(DEFAULT_POSE_ID);
});
