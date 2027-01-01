import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_COLOR_ADJUST,
  applyColorAdjustToBuffer,
  hslToRgb,
  isIdentityColorAdjust,
  rgbToHsl,
} from './colorAdjust';
import {
  ANIMATION_PRESETS,
  ANIMATION_TRANSITION_DURATION_SEC,
  TURNTABLE_RAD_PER_SEC,
  computeTransitionBlendAlpha,
  resolveAnimationModeTransition,
  resolveStaticPoseTransition,
  sampleAnimationRig,
} from './animations';
import { DEFAULT_POSE_ID } from './poses';
import {
  _resetMemoryProjectStorageForTests,
  clearAutosaveSession,
  deleteRecentProject,
  formatByteSize,
  formatRelativeTime,
  getRecentProject,
  listRecentProjects,
  loadAutosaveSession,
  saveAutosaveSession,
  selectProjectsToPrune,
  upsertRecentProject,
} from './projectStorage';

test('colorAdjust: identity parameters leave buffer untouched and do not mutate input', () => {
  const src = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 128,
    12, 34, 56, 0,
  ]);
  const copy = new Uint8ClampedArray(src);
  assert.equal(isIdentityColorAdjust(DEFAULT_COLOR_ADJUST), true);

  const out = applyColorAdjustToBuffer(src, DEFAULT_COLOR_ADJUST);
  assert.deepEqual(Array.from(out), Array.from(copy));
  assert.notEqual(out, src);
});

test('colorAdjust: rgbToHsl and hslToRgb round-trip primary colors accurately', () => {
  const cases: Array<[number, number, number]> = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [0.2, 0.6, 0.85],
    [0.5, 0.5, 0.5],
  ];
  for (const [r, g, b] of cases) {
    const [h, s, l] = rgbToHsl(r, g, b);
    const [rr, gg, bb] = hslToRgb(h, s, l);
    assert.ok(Math.abs(rr - r) < 1e-6);
    assert.ok(Math.abs(gg - g) < 1e-6);
    assert.ok(Math.abs(bb - b) < 1e-6);
  }
});

test('colorAdjust: hue rotation wraps around 360 and +180 equals -180', () => {
  const src = new Uint8ClampedArray([255, 0, 0, 255]); // Pure red -> cyan
  const plus180 = applyColorAdjustToBuffer(src, {
    ...DEFAULT_COLOR_ADJUST,
    hue: 180,
  });
  const minus180 = applyColorAdjustToBuffer(src, {
    ...DEFAULT_COLOR_ADJUST,
    hue: -180,
  });
  assert.deepEqual(Array.from(plus180), [0, 255, 255, 255]);
  assert.deepEqual(Array.from(plus180), Array.from(minus180));
});

test('colorAdjust: saturation -100 desaturates to neutral gray while preserving alpha', () => {
  const src = new Uint8ClampedArray([220, 40, 80, 190]);
  const out = applyColorAdjustToBuffer(src, {
    ...DEFAULT_COLOR_ADJUST,
    saturation: -100,
  });
  assert.equal(out[0], out[1]);
  assert.equal(out[1], out[2]);
  assert.equal(out[3], 190);
});

test('colorAdjust: brightness and contrast clamp cleanly and preserve transparent pixels', () => {
  const src = new Uint8ClampedArray([
    10, 20, 30, 0,     // Transparent pixel must remain exact RGB + alpha=0
    180, 200, 220, 255,
    40, 60, 80, 255,
  ]);
  const out = applyColorAdjustToBuffer(src, {
    hue: 45,
    saturation: 50,
    brightness: 80,
    contrast: 80,
  });
  assert.deepEqual(Array.from(out.slice(0, 4)), [10, 20, 30, 0]);
  for (let i = 4; i < out.length; i++) {
    assert.ok(out[i] >= 0 && out[i] <= 255);
  }
  assert.equal(out[7], 255);
  assert.equal(out[11], 255);
});

test('animations: static returns null and active modes return bounded symmetric rigs', () => {
  assert.equal(sampleAnimationRig('none', 1.25), null);
  assert.ok(TURNTABLE_RAD_PER_SEC > 0 && Number.isFinite(TURNTABLE_RAD_PER_SEC));
  assert.deepEqual(
    ANIMATION_PRESETS.map((p) => p.id),
    ['none', 'idle', 'walk', 'run'],
  );

  for (const mode of ['idle', 'walk', 'run'] as const) {
    const sample = sampleAnimationRig(mode, 0.37);
    assert.ok(sample !== null);
    assert.ok(Number.isFinite(sample.bodyBobY));
    assert.ok(Math.abs(sample.bodyBobY) < 2);
    for (const part of [
      sample.upperBody,
      sample.head,
      sample.rightArm,
      sample.leftArm,
      sample.rightLeg,
      sample.leftLeg,
    ]) {
      assert.ok(Number.isFinite(part.rx) && Math.abs(part.rx) <= 95);
      assert.ok(Number.isFinite(part.ry) && Math.abs(part.ry) <= 95);
      assert.ok(Number.isFinite(part.rz) && Math.abs(part.rz) <= 95);
    }
  }

  // Opposite arm/leg swing at non-zero walk stride
  const walk = sampleAnimationRig('walk', 0.25);
  assert.ok(walk !== null);
  assert.ok(walk.rightArm.rx * walk.leftArm.rx < 0);
  assert.ok(walk.rightLeg.rx * walk.leftLeg.rx < 0);
  assert.ok(walk.rightArm.rx * walk.rightLeg.rx < 0);
});

test('animations: idle keeps bodyBobY strictly 0 and legs planted across extended time while preserving upper-body sway', () => {
  let maxHeadMove = 0;
  let maxArmMove = 0;
  let maxTorsoMove = 0;

  for (let i = 0; i <= 1200; i++) {
    const t = i * 0.1; // 0s to 120s
    const s = sampleAnimationRig('idle', t);
    assert.ok(s !== null);
    assert.equal(s.bodyBobY, 0);
    assert.deepEqual(s.rightLeg, { rx: 0, ry: 0, rz: 0 });
    assert.deepEqual(s.leftLeg, { rx: 0, ry: 0, rz: 0 });

    maxHeadMove = Math.max(maxHeadMove, Math.abs(s.head.rx), Math.abs(s.head.ry), Math.abs(s.head.rz));
    maxArmMove = Math.max(
      maxArmMove,
      Math.abs(s.rightArm.rx),
      Math.abs(s.leftArm.rx),
      Math.abs(s.rightArm.rz),
    );
    maxTorsoMove = Math.max(
      maxTorsoMove,
      Math.abs(s.upperBody.rx),
      Math.abs(s.upperBody.ry),
      Math.abs(s.upperBody.rz),
    );
  }

  assert.ok(maxHeadMove > 0.5);
  assert.ok(maxArmMove > 1);
  assert.ok(maxTorsoMove > 0.3);
});

test('animations: enabling animation switches pose to Default and disabling restores static pose flow', () => {
  // Entering Walk from a non-default static pose resets pose to DEFAULT_POSE_ID once
  const toWalk = resolveAnimationModeTransition(
    { pose: 'hero', animationMode: 'none', animationPlaying: true },
    'walk',
    DEFAULT_POSE_ID,
  );
  assert.deepEqual(toWalk, {
    pose: 'default',
    animationMode: 'walk',
    animationPlaying: true,
  });

  // Switching between Idle / Walk / Run preserves Default pose and keeps playing
  const toRun = resolveAnimationModeTransition(toWalk, 'run', DEFAULT_POSE_ID);
  assert.deepEqual(toRun, {
    pose: 'default',
    animationMode: 'run',
    animationPlaying: true,
  });

  // Disabling animation restores static pose workflow without modifying skin data
  const toStatic = resolveAnimationModeTransition(toRun, 'none', DEFAULT_POSE_ID);
  assert.equal(toStatic.animationMode, 'none');
  assert.equal(toStatic.pose, 'default');

  // Selecting a static pose after disabling animation sets the chosen preset cleanly
  const backToHero = resolveStaticPoseTransition('cute');
  assert.equal(backToHero.pose, 'cute');
  assert.equal(backToHero.animationMode, 'none');
});

test('animations: computeTransitionBlendAlpha eases monotonically from 0 to 1 without overshoot', () => {
  assert.equal(computeTransitionBlendAlpha(-0.1), 0);
  assert.equal(computeTransitionBlendAlpha(0), 0);
  const mid = computeTransitionBlendAlpha(ANIMATION_TRANSITION_DURATION_SEC * 0.5);
  assert.ok(Math.abs(mid - 0.5) < 1e-6);
  const quarter = computeTransitionBlendAlpha(ANIMATION_TRANSITION_DURATION_SEC * 0.25);
  assert.ok(quarter > 0 && quarter < mid);
  assert.equal(computeTransitionBlendAlpha(ANIMATION_TRANSITION_DURATION_SEC), 1);
  assert.equal(computeTransitionBlendAlpha(ANIMATION_TRANSITION_DURATION_SEC * 2), 1);
});

test('projectStorage: pure helpers format sizes, relative times, and prune oldest entries', () => {
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(2048), '2.0 KB');
  assert.equal(formatByteSize(2 * 1024 * 1024), '2.0 MB');

  const now = 1_700_000_000_000;
  assert.equal(formatRelativeTime(now - 5_000, now), 'Just now');
  assert.equal(formatRelativeTime(now - 45_000, now), '45s ago');
  assert.equal(formatRelativeTime(now - 5 * 60_000, now), '5m ago');
  assert.equal(formatRelativeTime(now - 3 * 3_600_000, now), '3h ago');
  assert.equal(formatRelativeTime(now - 24 * 3_600_000, now), 'Yesterday');

  const records = Array.from({ length: 15 }, (_, i) => ({
    id: `p-${i}`,
    updatedAt: i * 100,
  }));
  const pruneIds = selectProjectsToPrune(records, 12);
  assert.equal(pruneIds.length, 3);
  assert.deepEqual(pruneIds.sort(), ['p-0', 'p-1', 'p-2']);
});

test('projectStorage: graceful fallback supports autosave and recent project lifecycle', async () => {
  _resetMemoryProjectStorageForTests();
  const sampleBytes = new Uint8Array([80, 75, 3, 4, 1, 2, 3]);

  const savedAuto = await saveAutosaveSession({
    id: 'auto-1',
    name: 'Draft Hero',
    model: 'slim',
    skinFormat: '64x64',
    layerCount: 3,
    updatedAt: 5000,
    hasUnsavedChanges: true,
    thumbnailDataUrl: 'data:image/png;base64,AA==',
    ksspBytes: sampleBytes,
  });
  assert.equal(savedAuto.ok, true);

  const loadedAuto = await loadAutosaveSession();
  assert.equal(loadedAuto.ok, true);
  assert.equal(loadedAuto.data?.name, 'Draft Hero');
  assert.equal(loadedAuto.data?.hasUnsavedChanges, true);

  await clearAutosaveSession();
  const clearedAuto = await loadAutosaveSession();
  assert.equal(clearedAuto.data, null);

  for (let i = 0; i < 14; i++) {
    await upsertRecentProject(
      {
        id: `proj-${i}`,
        name: `Skin ${i}`,
        model: i % 2 === 0 ? 'classic' : 'slim',
        skinFormat: '64x64',
        layerCount: 1,
        updatedAt: 1000 + i,
        hasUnsavedChanges: false,
        thumbnailDataUrl: null,
        ksspBytes: sampleBytes,
      },
      12,
    );
  }

  const list = await listRecentProjects();
  assert.equal(list.ok, true);
  assert.equal(list.data?.length, 12);
  assert.equal(list.data?.[0].id, 'proj-13');
  assert.equal(list.data?.[11].id, 'proj-2');

  const fetched = await getRecentProject('proj-13');
  assert.equal(fetched.data?.name, 'Skin 13');

  await deleteRecentProject('proj-13');
  const afterDelete = await listRecentProjects();
  assert.equal(afterDelete.data?.length, 11);
  assert.equal(afterDelete.data?.some((r) => r.id === 'proj-13'), false);
});
