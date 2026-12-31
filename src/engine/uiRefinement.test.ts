import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createTooltipState,
  tooltipActivatePending,
  tooltipBlur,
  tooltipDismissAll,
  tooltipFocus,
  tooltipPointerEnter,
  tooltipPointerLeave,
} from './tooltipController.ts';
import {
  canDeleteLayer,
  computeAutoScrollSpeed,
  computeLayerDropTarget,
  isPointerInBounds,
  type LayerRowRect,
} from './layerDrag.ts';

describe('tooltipController state machine', () => {
  it('guarantees a single pending or active owner across rapid hover switches', () => {
    let state = createTooltipState();

    // Hover button A
    const enterA = tooltipPointerEnter(state, 'btn-a');
    assert.equal(enterA.scheduleDelayFor, 'btn-a');
    state = enterA.next;
    assert.deepEqual(state, { activeId: null, pendingId: 'btn-a' });

    // Rapidly move to button B before A finishes its delay
    const enterB = tooltipPointerEnter(state, 'btn-b');
    assert.equal(enterB.scheduleDelayFor, 'btn-b');
    state = enterB.next;
    assert.deepEqual(state, { activeId: null, pendingId: 'btn-b' });

    // Stale timer for A fires — must be ignored
    const afterStaleA = tooltipActivatePending(state, 'btn-a');
    assert.deepEqual(afterStaleA, { activeId: null, pendingId: 'btn-b' });

    // Timer for B fires — B activates
    state = tooltipActivatePending(state, 'btn-b');
    assert.deepEqual(state, { activeId: 'btn-b', pendingId: null });

    // Re-entering already active B is a no-op
    const reEnterB = tooltipPointerEnter(state, 'btn-b');
    assert.equal(reEnterB.scheduleDelayFor, null);
    assert.equal(reEnterB.next, state);
  });

  it('closes active tooltip immediately when entering another control', () => {
    let state = tooltipActivatePending(tooltipPointerEnter(createTooltipState(), 'btn-a').next, 'btn-a');
    assert.equal(state.activeId, 'btn-a');

    const enterB = tooltipPointerEnter(state, 'btn-b');
    state = enterB.next;
    assert.equal(state.activeId, null);
    assert.equal(state.pendingId, 'btn-b');
    assert.equal(enterB.scheduleDelayFor, 'btn-b');
  });

  it('handles leave, focus, blur, and global dismissal cleanly without clobbering another owner', () => {
    let state = tooltipFocus('btn-a');
    assert.deepEqual(state, { activeId: 'btn-a', pendingId: null });

    // Leave for an unrelated id must not dismiss btn-a
    const unrelatedLeave = tooltipPointerLeave(state, 'btn-other');
    assert.equal(unrelatedLeave, state);

    // Blur for btn-a clears it
    state = tooltipBlur(state, 'btn-a');
    assert.deepEqual(state, { activeId: null, pendingId: null });

    // Global dismissal always clears both active and pending
    state = tooltipPointerEnter(state, 'btn-c').next;
    assert.deepEqual(tooltipDismissAll(), { activeId: null, pendingId: null });
  });
});

describe('layerDrag geometry helpers', () => {
  const rows: LayerRowRect[] = [
    { id: 'top', top: 100, bottom: 140 },
    { id: 'mid', top: 144, bottom: 184 },
    { id: 'low', top: 188, bottom: 228 },
    { id: 'base', top: 232, bottom: 272 },
  ];

  it('returns null for single-layer stacks or unknown dragged ids', () => {
    assert.equal(computeLayerDropTarget(100, [rows[0]], 'top'), null);
    assert.equal(computeLayerDropTarget(150, rows, 'missing'), null);
  });

  it('returns null when dropping onto the dragged layer current slot (no-op)', () => {
    // Dragging 'mid' near its own upper or lower edge
    assert.equal(computeLayerDropTarget(150, rows, 'mid'), null);
    assert.equal(computeLayerDropTarget(180, rows, 'mid'), null);
  });

  it('resolves snapping above the top row and below the bottom row', () => {
    const toTop = computeLayerDropTarget(95, rows, 'low');
    assert.deepEqual(toTop, {
      targetId: 'top',
      position: 'above',
      indicatorY: 98,
    });

    const toBottom = computeLayerDropTarget(280, rows, 'top');
    assert.deepEqual(toBottom, {
      targetId: 'base',
      position: 'below',
      indicatorY: 274,
    });
  });

  it('resolves middle insertions anchored to a non-dragged sibling', () => {
    // Drag 'base' between 'top' and 'mid'
    const up = computeLayerDropTarget(145, rows, 'base');
    assert.deepEqual(up, {
      targetId: 'mid',
      position: 'above',
      indicatorY: 142,
    });

    // Drag 'top' between 'mid' and 'low'
    const down = computeLayerDropTarget(190, rows, 'top');
    assert.deepEqual(down, {
      targetId: 'low',
      position: 'above',
      indicatorY: 186,
    });
  });

  it('computes edge auto-scroll speed accurately across top, bottom, and dead zones', () => {
    // Dead zone in the middle
    assert.equal(computeAutoScrollSpeed(250, 100, 400, 38, 11), 0);

    // Near top edge scrolls up (negative)
    const upGentle = computeAutoScrollSpeed(130, 100, 400, 38, 11);
    const upFast = computeAutoScrollSpeed(102, 100, 400, 38, 11);
    assert.ok(upGentle < 0);
    assert.ok(upFast < upGentle);

    // Near bottom edge scrolls down (positive)
    const downGentle = computeAutoScrollSpeed(370, 100, 400, 38, 11);
    const downFast = computeAutoScrollSpeed(398, 100, 400, 38, 11);
    assert.ok(downGentle > 0);
    assert.ok(downFast > downGentle);

    // Far outside the edge zone returns 0
    assert.equal(computeAutoScrollSpeed(40, 100, 400, 38, 11), 0);
    assert.equal(computeAutoScrollSpeed(460, 100, 400, 38, 11), 0);
  });

  it('hit-tests trash bin bounds with padding', () => {
    const bounds = { left: 100, right: 130, top: 500, bottom: 530 };
    assert.equal(isPointerInBounds(115, 515, bounds, 6), true);
    assert.equal(isPointerInBounds(95, 515, bounds, 6), true);
    assert.equal(isPointerInBounds(90, 515, bounds, 6), false);
    assert.equal(isPointerInBounds(115, 540, bounds, 6), false);
  });

  it('allows deleting Base Skin while still protecting the final remaining layer', () => {
    assert.deepEqual(canDeleteLayer(null, 2), { allowed: false, reason: 'No layer selected' });
    assert.deepEqual(canDeleteLayer({ id: 'a' }, 1), {
      allowed: false,
      reason: 'Cannot delete the last layer',
    });
    assert.deepEqual(canDeleteLayer({ id: 'base', isBase: true }, 1), {
      allowed: false,
      reason: 'Cannot delete the last layer',
    });
    assert.deepEqual(canDeleteLayer({ id: 'base', isBase: true }, 3), { allowed: true });
    assert.deepEqual(canDeleteLayer({ id: 'overlay', isBase: false }, 2), { allowed: true });
  });
});
