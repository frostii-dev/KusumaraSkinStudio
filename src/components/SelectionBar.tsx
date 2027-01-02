import React, { useMemo } from 'react';
import {
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Contrast,
  Expand,
  Shrink,
  FlipHorizontal2,
  FlipVertical2,
  RotateCcw,
  RotateCw,
  Scaling,
  Scissors,
  SquareSplitHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useToolStore } from '../stores/toolStore';
import {
  applySelectionTransformState,
  cancelSelectionTransform,
  commitSelectionTransform,
  copyActiveSelection,
  cutActiveSelection,
  deleteActiveSelectionPixels,
  enterSelectionTransform,
  pasteFromClipboard,
  resetSelectionTransform,
  growActiveSelection,
  invertActiveSelection,
  separateSelectionToNewLayer,
} from '../engine/selectionWorkflow';
import { useSkinStore } from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import { openContextMenuFromEvent } from '../stores/contextMenuStore';
import { buildCanvas2dContextMenu } from '../engine/contextMenuBuilders';
import { shouldAllowNativeContextMenu } from '../engine/contextMenuRegistry';
import { countSelectedPixels, wrapAngleDeg } from '../engine/selectionTransform';
import { fillActiveSelectionWithFg, selectAllCanvas } from '../engine/selectionWorkflow';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { cn } from '../lib/utils';

const ROTATION_PRESETS: Array<90 | 180 | 270> = [90, 180, 270];

export const SelectionBar: React.FC = () => {
  const selection = useToolStore((s) => s.selection);
  const transformSession = useToolStore((s) => s.transformSession);
  const clipboard = useToolStore((s) => s.clipboard);
  const setSelection = useToolStore((s) => s.setSelection);
  const skinFormat = useSkinStore((s) => s.format);
  const separateBlockReason = useSkinStore((s) => {
    const layer = s.layers.find((l) => l.id === s.selectedLayerId);
    if (!layer) return 'Select a layer first';
    if (layer.type === 'adjustment') return 'Adjustment layers have no pixels to separate';
    if (s.activeMaskLayerId === layer.id) return 'Exit mask editing first';
    return null;
  });
  const selectedPixelCount = useMemo(
    () => countSelectedPixels(selection, skinFormat),
    [selection, skinFormat],
  );
  const separateDisabledReason =
    separateBlockReason ?? (selectedPixelCount === 0 ? 'Selection contains no pixels' : null);

  const openSelectionContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (shouldAllowNativeContextMenu(e.target)) return;
    openContextMenuFromEvent(e, 'selection-bar', () => {
      const skin = useSkinStore.getState();
      const tool = useToolStore.getState();
      const ed = useEditorStore.getState();
      const layer = skin.layers.find((l) => l.id === skin.selectedLayerId) ?? skin.layers[0];
      const isMaskEditing = Boolean(layer && skin.activeMaskLayerId === layer.id);
      return buildCanvas2dContextMenu({
        hasSelection: Boolean(tool.selection || tool.transformSession),
        hasClipboard: Boolean(tool.clipboard),
        isTransforming: Boolean(tool.transformSession),
        hasTransformSession: Boolean(tool.transformSession),
        isLocked: Boolean(layer?.locked),
        isAdjustment: layer?.type === 'adjustment',
        isMaskEditing,
        hasMask: Boolean(layer && layer.maskEnabled !== undefined),
        canUndo: skin.undoCount > 0,
        canRedo: skin.redoCount > 0,
        hasOpaqueSample: false,
        sampleHex: null,
        uvFaceLabel: null,
        activeUvRegion: skin.activeUvRegion,
        showPixelGrid: ed.showPixelGrid2d,
        showRegionOutlines: ed.showRegionOutlines2d,
        showRegionLabels: ed.showRegionLabels2d,
        mode2dPan: ed.mode2d === 'pan',
        zoom: ed.zoom2d,
        onCut: () => cutActiveSelection(),
        onCopy: () => copyActiveSelection(),
        onPaste: () => pasteFromClipboard(),
        onDeleteSelectionPixels: () => deleteActiveSelectionPixels(),
        onSelectAll: () => selectAllCanvas(),
        onSelectUvFace: () => {},
        onFillSelection: () => fillActiveSelectionWithFg(),
        onAddMaskFromSelection: () => {
          if (layer) skin.addLayerMask(layer.id, 'selection', tool.selection);
        },
        onDeselect: () => {
          if (useToolStore.getState().transformSession) cancelSelectionTransform();
          setSelection(null);
        },
        onEnterTransform: () => enterSelectionTransform(),
        onTransformFlipH: () => {
          const cur = useToolStore.getState().transformSession?.transform;
          applySelectionTransformState({ flipH: !(cur?.flipH ?? false) });
        },
        onTransformFlipV: () => {
          const cur = useToolStore.getState().transformSession?.transform;
          applySelectionTransformState({ flipV: !(cur?.flipV ?? false) });
        },
        onTransformRotate90: () => {
          const cur = useToolStore.getState().transformSession?.transform.angleDeg ?? 0;
          applySelectionTransformState({ angleDeg: wrapAngleDeg(cur + 90) });
        },
        onTransformRotate180: () => {
          const cur = useToolStore.getState().transformSession?.transform.angleDeg ?? 0;
          applySelectionTransformState({ angleDeg: wrapAngleDeg(cur + 180) });
        },
        onTransformRotate270: () => {
          const cur = useToolStore.getState().transformSession?.transform.angleDeg ?? 0;
          applySelectionTransformState({ angleDeg: wrapAngleDeg(cur + 270) });
        },
        onTransformCommit: () => commitSelectionTransform(),
        onTransformCancel: () => cancelSelectionTransform(),
        onTransformReset: () => resetSelectionTransform(),
        onSampleColor: () => {},
        onUndo: () => skin.undo(),
        onRedo: () => skin.redo(),
        onFitView: () => ed.requestFit2d(),
        onResetPan: () => ed.requestFit2d(),
        onZoomIn: () => ed.stepZoom2d(1),
        onZoomOut: () => ed.stepZoom2d(-1),
        onTogglePanMode: () => ed.setMode2d(ed.mode2d === 'pan' ? 'tool' : 'pan'),
        onTogglePixelGrid: () => ed.togglePixelGrid2d(),
        onToggleRegionOutlines: () => ed.toggleRegionOutlines2d(),
        onToggleRegionLabels: () => ed.toggleRegionLabels2d(),
        onSetUvRegion: (region) => skin.setActiveUvRegion(region),
      });
    });
  };

  if (!selection && !transformSession) {
    return null;
  }

  if (!transformSession && selection) {
    return (
      <div
        data-testid="selection-bar"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        onContextMenu={openSelectionContextMenu}
        className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex min-h-8 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[#2b303a] bg-[#16191e]/95 px-2.5 py-1 backdrop-blur-sm"
      >
        <div className="flex items-center gap-2 text-[10px]">
          <span className="font-medium text-[#e8ecf2]">Selection</span>
          <span className="font-[var(--font-mono)] tabular-nums text-[#8f98a6]">
            {selection.x},{selection.y} · {selection.w}×{selection.h}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="chipActive"
                size="xs"
                data-testid="selection-enter-transform-btn"
                onClick={() => enterSelectionTransform()}
                aria-label="Transform selected pixels"
              >
                <Scaling className="h-3 w-3" />
                <span>Transform</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel
                label="Transform Selection"
                shortcut="Ctrl+T"
                description="Move, rotate, resize, and flip selected pixels"
              />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-testid="selection-copy-btn"
                onClick={() => copyActiveSelection()}
                aria-label="Copy selected pixels"
              >
                <ClipboardCopy className="h-3 w-3" />
                <span>Copy</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Copy Selection" shortcut="Ctrl+C" />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-testid="selection-cut-btn"
                onClick={() => cutActiveSelection()}
                aria-label="Cut selected pixels"
              >
                <Scissors className="h-3 w-3" />
                <span>Cut</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Cut Selection" shortcut="Ctrl+X" />
            </TooltipContent>
          </Tooltip>

          {clipboard && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  data-testid="selection-paste-btn"
                  onClick={() => pasteFromClipboard()}
                  aria-label="Paste copied pixels"
                >
                  <ClipboardPaste className="h-3 w-3" />
                  <span>Paste</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <TooltipLabel label="Paste" shortcut="Ctrl+V" />
              </TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-testid="selection-separate-layer-btn"
                onClick={() => separateSelectionToNewLayer()}
                disabled={separateDisabledReason !== null}
                aria-label="Separate selection to new layer"
              >
                <SquareSplitHorizontal className="h-3 w-3" />
                <span>Separate</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel
                label="Separate Selection to New Layer"
                description="Copies the selected pixels into a new layer. The original layer is unchanged."
              />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                data-testid="selection-delete-pixels-btn"
                onClick={() => deleteActiveSelectionPixels()}
                aria-label="Clear pixels inside selection"
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Clear Selected Pixels" shortcut="Del" />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-testid="selection-invert-btn"
                onClick={() => invertActiveSelection()}
                aria-label="Invert selection"
              >
                <Contrast className="h-3 w-3" />
                <span>Invert</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Invert Selection" description="Select everything outside the current selection" />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-testid="selection-grow-btn"
                onClick={() => growActiveSelection(1)}
                aria-label="Grow selection by one pixel"
              >
                <Expand className="h-3 w-3" />
                <span>Grow</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Grow Selection" description="Expand the selection by 1 pixel" />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-testid="selection-shrink-btn"
                onClick={() => growActiveSelection(-1)}
                aria-label="Shrink selection by one pixel"
              >
                <Shrink className="h-3 w-3" />
                <span>Shrink</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Shrink Selection" description="Contract the selection by 1 pixel" />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                data-testid="selection-deselect-btn"
                onClick={() => setSelection(null)}
                aria-label="Deselect"
              >
                <X className="h-3 w-3" />
                <span>Deselect</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Deselect" shortcut="Esc" />
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    );
  }

  const t = transformSession!.transform;

  return (
    <div
      data-testid="selection-transform-bar"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onContextMenu={openSelectionContextMenu}
      className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex min-h-8 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[#84cc16]/45 bg-[#16191e]/95 px-2.5 py-1 backdrop-blur-sm"
    >
      {/* Dimensions & Angle Inputs + 90/180/270 Presets + Flip */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-semibold text-[#bef264]">
          {transformSession!.mode === 'paste' ? 'Paste Transform' : 'Transform'}
        </span>

        <div className="flex items-center gap-1 border-l border-[#262c36] pl-1.5 text-[10px] text-[#8f98a6]">
          <span>W</span>
          <Input
            type="number"
            size="xs"
            min={1}
            max={128}
            step={1}
            value={Math.round(t.width)}
            aria-label="Transform width"
            data-testid="transform-width-input"
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) {
                applySelectionTransformState({ width: Math.max(1, Math.min(128, Math.round(v))) });
              }
            }}
            className="w-10 px-1 text-center font-[var(--font-mono)] tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span>H</span>
          <Input
            type="number"
            size="xs"
            min={1}
            max={128}
            step={1}
            value={Math.round(t.height)}
            aria-label="Transform height"
            data-testid="transform-height-input"
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) {
                applySelectionTransformState({ height: Math.max(1, Math.min(128, Math.round(v))) });
              }
            }}
            className="w-10 px-1 text-center font-[var(--font-mono)] tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
        </div>

        <div className="flex items-center gap-1 border-l border-[#262c36] pl-1.5 text-[10px] text-[#8f98a6]">
          <RotateCw className="h-3 w-3 text-[#8f98a6]" />
          <Input
            type="number"
            size="xs"
            min={-360}
            max={360}
            step={1}
            value={Math.round(t.angleDeg * 10) / 10}
            aria-label="Custom rotation angle"
            data-testid="transform-angle-input"
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) {
                applySelectionTransformState({ angleDeg: wrapAngleDeg(v) });
              }
            }}
            className="w-12 px-1 text-center font-[var(--font-mono)] tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span>°</span>
          <div className="flex items-center gap-px" role="group" aria-label="Rotation angle presets">
            {ROTATION_PRESETS.map((deg) => {
              const active = Math.abs(wrapAngleDeg(t.angleDeg) - deg) < 0.05;
              return (
                <button
                  key={deg}
                  type="button"
                  data-testid={`transform-preset-${deg}`}
                  aria-pressed={active}
                  aria-label={`Rotate to ${deg} degrees`}
                  onClick={() => applySelectionTransformState({ angleDeg: deg })}
                  className={cn(
                    'h-5 rounded-none border px-1.5 font-[var(--font-mono)] text-[10px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                    active
                      ? 'border-[#84cc16] bg-[#1c2418] text-[#bef264] font-semibold'
                      : 'border-[#2b303a] bg-[#121417] text-[#98a2b1] hover:border-[#3e4654] hover:text-[#e8ecf2]',
                  )}
                >
                  {deg}°
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1 border-l border-[#262c36] pl-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant={t.flipH ? 'chipActive' : 'chip'}
                size="xs"
                aria-pressed={t.flipH}
                aria-label="Flip selection horizontally"
                data-testid="transform-flip-h-btn"
                onClick={() => applySelectionTransformState({ flipH: !t.flipH })}
              >
                <FlipHorizontal2 className="h-3 w-3" />
                <span>Flip H</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Flip Horizontal" />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant={t.flipV ? 'chipActive' : 'chip'}
                size="xs"
                aria-pressed={t.flipV}
                aria-label="Flip selection vertically"
                data-testid="transform-flip-v-btn"
                onClick={() => applySelectionTransformState({ flipV: !t.flipV })}
              >
                <FlipVertical2 className="h-3 w-3" />
                <span>Flip V</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Flip Vertical" />
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Reset / Cancel / Apply */}
      <div className="flex items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              data-testid="transform-reset-btn"
              onClick={() => resetSelectionTransform()}
              aria-label="Reset selection transformation"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <TooltipLabel label="Reset Transform" description="Restore original selection pixels and bounds" />
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-testid="transform-cancel-btn"
              onClick={() => cancelSelectionTransform()}
              aria-label="Cancel transformation"
            >
              <X className="h-3 w-3" />
              <span>Cancel</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <TooltipLabel label="Cancel Transform" shortcut="Esc" />
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="default"
              size="xs"
              data-testid="transform-apply-btn"
              onClick={() => commitSelectionTransform()}
              aria-label="Commit transformation"
            >
              <Check className="h-3 w-3" />
              <span>Apply</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <TooltipLabel label="Apply Transform" shortcut="Enter" description="Commit as single undo step" />
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
};
