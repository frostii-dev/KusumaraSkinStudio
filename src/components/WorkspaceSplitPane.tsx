import React, { useState, useSyncExternalStore } from 'react';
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

// Breakpoints mirror Tailwind's `md` and `lg` defaults.
// Phone: one pane at a time, switched with tabs.
// Tablet: panes stacked vertically with the resizable divider.
// Desktop: panes side by side.
const PHONE_QUERY = '(max-width: 767.98px)';
const STACKED_QUERY = '(max-width: 1023.98px)';

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

// The separator itself is the hit area (12px wide/tall, so it is easy to grab
// by finger). The visible line and grip are pseudo-elements centred inside it.
const SEPARATOR_BASE =
  'relative z-10 flex-none touch-none select-none transition-colors duration-150 ease-out ' +
  'before:absolute before:content-[""] after:absolute after:content-[""] ' +
  'after:left-1/2 after:top-1/2 after:-translate-x-1/2 after:-translate-y-1/2 after:bg-[#3a414e] after:transition-colors after:duration-150 ' +
  'focus-visible:outline-none ' +
  // Default: subtle 2px line.
  'before:bg-[#2b303a] ' +
  // Hover: slightly brighter line and grip.
  'data-[separator=hover]:before:bg-[#3e4654] data-[separator=hover]:after:bg-[#5b6577] ' +
  // Keyboard focus: lime line so the focused divider is visible.
  'data-[separator=focus]:before:bg-[#84cc16]/70 data-[separator=focus]:after:bg-[#a3e635] ' +
  // Dragging: accent-coloured line and grip.
  'data-[separator=active]:before:bg-[#84cc16] data-[separator=active]:after:bg-[#a3e635]';

const SEPARATOR_HORIZONTAL =
  'h-full w-3 cursor-col-resize ' +
  'before:inset-y-0 before:left-1/2 before:w-0.5 before:-translate-x-1/2 ' +
  'after:h-12 after:w-[3px]';

const SEPARATOR_VERTICAL =
  'h-3 w-full cursor-row-resize ' +
  'before:inset-x-0 before:top-1/2 before:h-0.5 before:-translate-y-1/2 ' +
  'after:h-[3px] after:w-12';

type PhonePane = 'viewport' | 'texture';

interface WorkspaceSplitPaneProps {
  layout: WorkspaceLayout;
  viewport: React.ReactNode;
  texture: React.ReactNode;
}

/**
 * Two-pane workspace: the 3D skin viewport and the 2D texture editor.
 *
 * - Desktop `split`: side by side, resizable with a divider constrained to 30–70%.
 * - Tablet `split`: stacked vertically, with the same resizable divider.
 * - Phone `split`: one pane at a time, switched with bottom tabs. Both panes stay
 *   mounted (only hidden), so the 3D canvas and editor state survive switching.
 * - `2d` / `3d`: only the requested pane, filling the whole workspace.
 */
export function WorkspaceSplitPane({ layout, viewport, texture }: WorkspaceSplitPaneProps) {
  const groupRef = useGroupRef();
  const isPhone = useMediaQuery(PHONE_QUERY);
  const isStacked = useMediaQuery(STACKED_QUERY);
  const [phonePane, setPhonePane] = useState<PhonePane>('viewport');

  if (layout === 'split' && isPhone) {
    return <PhoneSplit pane={phonePane} onPaneChange={setPhonePane} viewport={viewport} texture={texture} />;
  }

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
      groupRef={groupRef}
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

interface PhoneSplitProps {
  pane: PhonePane;
  onPaneChange: (pane: PhonePane) => void;
  viewport: React.ReactNode;
  texture: React.ReactNode;
}

const PHONE_TABS: { id: PhonePane; label: string }[] = [
  { id: 'viewport', label: '3D Viewer' },
  { id: 'texture', label: '2D Texture' },
];

function PhoneSplit({ pane, onPaneChange, viewport, texture }: PhoneSplitProps) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <div
        className={cn(
          'relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
          pane === 'viewport' ? 'flex' : 'hidden',
        )}
      >
        {viewport}
      </div>
      <div
        className={cn(
          'relative min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
          pane === 'texture' ? 'flex' : 'hidden',
        )}
      >
        {texture}
      </div>
      <nav
        role="tablist"
        aria-label="Workspace panes"
        className="grid shrink-0 grid-cols-2 gap-1.5 border-t border-[#2b303a] bg-[#16191e] px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))]"
      >
        {PHONE_TABS.map((tab) => {
          const active = pane === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onPaneChange(tab.id)}
              className={cn(
                'flex min-h-11 items-center justify-center rounded-none border text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                active
                  ? 'border-[#84cc16]/80 bg-[#1c2418] font-semibold text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                  : 'border-[#2b303a] bg-[#121417] text-[#98a2b1] hover:border-[#3e4654] hover:text-[#e8ecf2]',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
