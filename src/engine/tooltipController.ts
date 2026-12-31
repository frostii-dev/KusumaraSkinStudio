/**
 * Pure deterministic ownership state machine for application tooltips.
 * Guarantees at most one active or pending tooltip owner at any time so rapid
 * pointer transitions between adjacent controls never show stale or mismatched tooltips.
 */
export interface TooltipState {
  activeId: string | null;
  pendingId: string | null;
}

export function createTooltipState(): TooltipState {
  return { activeId: null, pendingId: null };
}

export function tooltipPointerEnter(state: TooltipState, id: string): {
  next: TooltipState;
  scheduleDelayFor: string | null;
} {
  // Moving onto the already-open tooltip owner is a no-op
  if (state.activeId === id && state.pendingId === null) {
    return { next: state, scheduleDelayFor: null };
  }
  // Immediately close any previous tooltip and cancel any previous pending owner
  return {
    next: { activeId: null, pendingId: id },
    scheduleDelayFor: id,
  };
}

export function tooltipPointerLeave(state: TooltipState, id: string): TooltipState {
  const nextActive = state.activeId === id ? null : state.activeId;
  const nextPending = state.pendingId === id ? null : state.pendingId;
  if (nextActive === state.activeId && nextPending === state.pendingId) {
    return state;
  }
  return { activeId: nextActive, pendingId: nextPending };
}

export function tooltipActivatePending(state: TooltipState, id: string): TooltipState {
  // Reject stale timer fires whose owner is no longer the current pending target
  if (state.pendingId !== id) {
    return state;
  }
  return { activeId: id, pendingId: null };
}

export function tooltipFocus(id: string): TooltipState {
  return { activeId: id, pendingId: null };
}

export function tooltipBlur(state: TooltipState, id: string): TooltipState {
  return tooltipPointerLeave(state, id);
}

export function tooltipDismissAll(): TooltipState {
  return { activeId: null, pendingId: null };
}
