import type React from 'react';
import { create } from 'zustand';
import {
  normalizeContextMenuItems,
  resolveContextMenuPoint,
  type ContextMenuNode,
} from '../engine/contextMenuRegistry';

export interface ContextMenuSession {
  key: number;
  x: number;
  y: number;
  source: string;
  items: ContextMenuNode[];
}

interface ContextMenuStoreState {
  session: ContextMenuSession | null;
  openContextMenu: (source: string, x: number, y: number, items: ContextMenuNode[]) => void;
  closeContextMenu: () => void;
}

let nextSessionKey = 1;

export const useContextMenuStore = create<ContextMenuStoreState>((set) => ({
  session: null,

  openContextMenu: (source, x, y, items) => {
    const normalized = normalizeContextMenuItems(items);
    if (normalized.length === 0) return;

    // Dismiss any active hover tooltips before presenting the context menu
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('pointerdown'));
    }

    set({
      session: {
        key: nextSessionKey++,
        x,
        y,
        source,
        items: normalized,
      },
    });
  },

  closeContextMenu: () => set({ session: null }),
}));

/**
 * Helper for React onContextMenu handlers: prevents the native browser menu, stops propagation
 * from bubbling to outer container context menus, resolves pointer/keyboard coordinates,
 * and opens the custom menu when normalized items are non-empty.
 */
export function openContextMenuFromEvent(
  e: Pick<
    React.MouseEvent<Element>,
    'preventDefault' | 'stopPropagation' | 'clientX' | 'clientY'
  > & { currentTarget?: Element | null },
  source: string,
  buildItems: () => ContextMenuNode[],
): void {
  e.preventDefault();
  e.stopPropagation();

  const items = normalizeContextMenuItems(buildItems());
  if (items.length === 0) return;

  const rect = e.currentTarget?.getBoundingClientRect?.() ?? null;
  const point = resolveContextMenuPoint(e.clientX, e.clientY, rect);
  useContextMenuStore.getState().openContextMenu(source, point.x, point.y, items);
}
