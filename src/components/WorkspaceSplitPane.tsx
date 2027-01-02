import React, { useSyncExternalStore } from 'react';
import { Group, Panel, Separator, useGroupRef } from 'react-resizable-panels';
import type { WorkspaceLayout } from '../types/skin';
import { cn } from '../lib/utils';

const VIEWPORT_PANE_ID = 'workspace-viewport-pane';
const TEXTURE_PANE_ID = 'workspace-texture-pane';

// Each pane may occupy between 30% and 70% of the split; since the two panes
// always fill the group, this keeps both panes within 30–70% at all times.
const PANE_MIN_SIZE = '30%';
const PANE_MAX_SIZE = '70%';
const PANE_DEFAULT_SIZE = '50%';

// Mirrors Tailwind's `lg` breakpoint: below it the panes stack vertically.
const STACKED_QUERY = '(max-width: 1023.98px)';

function subscribeToStacked(onChange: () => void) {
  const mql = window.matchMedia(STACKED_QUERY);
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

function getIsStacked() {
  return window.matchMedia(STACKED_QUERY).matches;
}

function useIsStacked(): boolean {
  return useSyncExternalStore(subscribeToStacked, getIsStacked, () => false);
}

const SEPARATOR_BASE =
  'relative z-10 flex-none touch-none select-none bg-[#2b303a] transition-colors duration-150 ease-out ' +
  // Wide invisible hit area, centred on the visible 1px line.
  'before:absolute before:content-[""] ' +
  // Short grip marker centred on the line.
  'after:absolute after:left-1/2 after:top-1/2 after:-translate-x-1/2 after:-translate-y-1/2 after:bg-[#3a414e] after:transition-colors after:duration-150 ' +
  // Hover: slightly more visible line and grip.
  'data-[separator=hover]:bg-[#3e4654] data-[separator=hover]:after:bg-[#5b6577] ' +
  // Keyboard focus: lime line so the focused divider is visible.
  'data-[separator=focus]:bg-[#84cc16]/70 data-[separator=focus]:after:bg-[#a3e635] ' +
  // Dragging: accent-coloured line and grip.
  'data-[separator=active]:bg-[#84cc16] data-[separator=active]:after:bg-[#a3e635] ' +
  'focus-visible:outline-none';

const SEPARATOR_HORIZONTAL =
  'h-full w-px before:inset-y-0 before:-inset-x-1 after:h-10 after:w-[3px] cursor-col-resize';

const SEPARATOR_VERTICAL =
  'h-px w-full before:inset-x-0 before:-inset-y-1 after:h-[3px] after:w-10 cursor-row-resize';

interface WorkspaceSplitPaneProps {
  layout: WorkspaceLayout;
  viewport: React.ReactNode;
  texture: React.ReactNode;
}

/**
 * Two-pane workspace: the 3D skin viewport and the 2D texture editor.
 *
 * In `split` layout both panes are shown side by side (stacked on narrow
 * screens) with a draggable divider constrained to 30–70%. In `2d` / `3d`
 * layout only the requested pane is rendered, filling the whole group.
 */
export function WorkspaceSplitPane({ layout, viewport, texture }: WorkspaceSplitPaneProps) {
  const isStacked = useIsStacked();
  const isSplit = layout === 'split';
  const showViewport = layout === 'split' || layout === '3d';
  const showTexture = layout === 'split' || layout === '2d';

  // Single-pane layouts must fill the group, so they get no min/max limits.
  const paneSizing = isSplit
    ? { defaultSize: PANE_DEFAULT_SIZE, minSize: PANE_MIN_SIZE, maxSize: PANE_MAX_SIZE }
    : { minSize: 0, maxSize: '100%' };

  return (
    <Group
      id="workspace-split"
      orientation={isStacked ? 'vertical' : 'horizontal'}
      className="flex min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      {showViewport && (
        <Panel
          key="viewport"
          id={VIEWPORT_PANE_ID}
          {...paneSizing}
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          style={{ overflow: 'hidden' }}
        >
          {viewport}
        </Panel>
      )}

      {isSplit && (
        <Separator
          key="divider"
          aria-label="Resize panes"
          className={cn(SEPARATOR_BASE, isStacked ? SEPARATOR_VERTICAL : SEPARATOR_HORIZONTAL)}
        />
      )}

      {showTexture && (
        <Panel
          key="texture"
          id={TEXTURE_PANE_ID}
          {...paneSizing}
          className="flex min-h-0 min-w-0 flex-1 flex-col"
          style={{ overflow: 'hidden' }}
        >
          {texture}
        </Panel>
      )}
    </Group>
  );
}
