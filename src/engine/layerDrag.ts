/**
 * Pure geometry helpers for pointer-driven Photoshop-style layer drag reordering,
 * edge auto-scrolling, and trash bin drop hit-testing.
 */

export interface LayerRowRect {
  id: string;
  top: number;
  bottom: number;
}

export interface RectBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface LayerDropTarget {
  /** Target layer ID relative to which the dragged layer should be placed. */
  targetId: string;
  /**
   * Visual/store position relative to `targetId` in the bottom-to-top render stack:
   * - `'above'` = higher in stack (visually above row in Photoshop top-to-bottom UI)
   * - `'below'` = lower in stack (visually below row in Photoshop top-to-bottom UI)
   */
  position: 'above' | 'below';
  /** Y coordinate (client space) where the horizontal insertion indicator line should render. */
  indicatorY: number;
}

/**
 * Resolves the exact insertion position for a pointer Y coordinate against a list
 * of visible layer row rectangles ordered top-to-bottom (matching visual panel order).
 * Returns `null` when dropping would be a no-op (dropping onto the dragged layer's
 * current slot or when there are no other rows).
 */
export function computeLayerDropTarget(
  pointerY: number,
  rowsTopToBottom: LayerRowRect[],
  draggedId: string,
): LayerDropTarget | null {
  if (rowsTopToBottom.length <= 1) return null;
  const draggedVisualIdx = rowsTopToBottom.findIndex((r) => r.id === draggedId);
  if (draggedVisualIdx < 0) return null;

  // Determine visual insertion slot index [0..rowsTopToBottom.length]
  let slotIdx = rowsTopToBottom.length;
  for (let i = 0; i < rowsTopToBottom.length; i++) {
    const r = rowsTopToBottom[i];
    const midY = (r.top + r.bottom) * 0.5;
    if (pointerY < midY) {
      slotIdx = i;
      break;
    }
  }

  // Dropping immediately before or after the dragged row leaves order unchanged (no-op)
  if (slotIdx === draggedVisualIdx || slotIdx === draggedVisualIdx + 1) {
    return null;
  }

  if (slotIdx === 0) {
    const first = rowsTopToBottom[0];
    return {
      targetId: first.id,
      position: 'above',
      indicatorY: first.top - 2,
    };
  }

  if (slotIdx === rowsTopToBottom.length) {
    const last = rowsTopToBottom[rowsTopToBottom.length - 1];
    return {
      targetId: last.id,
      position: 'below',
      indicatorY: last.bottom + 2,
    };
  }

  // Between rows[slotIdx - 1] (above) and rows[slotIdx] (below)
  const aboveRow = rowsTopToBottom[slotIdx - 1];
  const belowRow = rowsTopToBottom[slotIdx];
  const boundaryY = (aboveRow.bottom + belowRow.top) * 0.5;

  // Anchor relative to the row that is NOT the dragged item
  if (belowRow.id !== draggedId) {
    return {
      targetId: belowRow.id,
      position: 'above',
      indicatorY: boundaryY,
    };
  }
  return {
    targetId: aboveRow.id,
    position: 'below',
    indicatorY: boundaryY,
  };
}

/**
 * Computes auto-scroll delta (px per animation frame) when dragging near the
 * top or bottom edge of the scrollable layer list.
 * Returns negative values to scroll up, positive to scroll down, or 0 outside edge zones.
 */
export function computeAutoScrollSpeed(
  pointerY: number,
  containerTop: number,
  containerBottom: number,
  edgeZonePx = 38,
  maxSpeedPx = 11,
): number {
  if (edgeZonePx <= 0 || maxSpeedPx <= 0) return 0;
  const distFromTop = pointerY - containerTop;
  const distFromBottom = containerBottom - pointerY;

  if (distFromTop < edgeZonePx && distFromTop > -edgeZonePx) {
    const intensity = Math.min(1, Math.max(0, (edgeZonePx - distFromTop) / edgeZonePx));
    return -Math.ceil(intensity * maxSpeedPx);
  }
  if (distFromBottom < edgeZonePx && distFromBottom > -edgeZonePx) {
    const intensity = Math.min(1, Math.max(0, (edgeZonePx - distFromBottom) / edgeZonePx));
    return Math.ceil(intensity * maxSpeedPx);
  }
  return 0;
}

/**
 * Returns true if the pointer lies within the expanded hit-box of the trash bin drop target.
 */
export function isPointerInBounds(
  pointerX: number,
  pointerY: number,
  bounds: RectBounds,
  padPx = 6,
): boolean {
  return (
    pointerX >= bounds.left - padPx &&
    pointerX <= bounds.right + padPx &&
    pointerY >= bounds.top - padPx &&
    pointerY <= bounds.bottom + padPx
  );
}

/**
 * Evaluates whether a specific layer is eligible for deletion.
 * Base Skin layers are now deletable just like ordinary layers; only the final
 * remaining layer in the stack cannot be removed so the canvas stays valid.
 */
export function canDeleteLayer(
  layer: { id: string; isBase?: boolean } | null | undefined,
  totalLayers: number,
): { allowed: boolean; reason?: string } {
  if (!layer) return { allowed: false, reason: 'No layer selected' };
  if (totalLayers <= 1) return { allowed: false, reason: 'Cannot delete the last layer' };
  return { allowed: true };
}
