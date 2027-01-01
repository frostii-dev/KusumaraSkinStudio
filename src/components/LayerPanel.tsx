import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ban,
  Copy,
  Eraser,
  Eye,
  EyeOff,
  Focus,
  GripVertical,
  ImagePlus,
  Layers,
  Lock,
  Merge,
  MoreHorizontal,
  Plus,
  Sliders,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Slider } from './ui/slider';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { CustomSelect } from './ui/select';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { BLEND_MODE_OPTIONS } from '../engine/layerCompositor';
import {
  canDeleteLayer,
  computeAutoScrollSpeed,
  computeLayerDropTarget,
  isPointerInBounds,
  type LayerDropTarget,
  type LayerRowRect,
} from '../engine/layerDrag';
import { SKIN_WIDTH, getSkinHeight } from '../engine/SkinTexture';
import { checkSelectedLayerEditable, layerBuffers, useSkinStore } from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import type { LayerBlendMode, SkinFormat, SkinLayer } from '../types/skin';
import { cn } from '../lib/utils';

type DestructiveAction =
  | { kind: 'merge-down'; layerId: string; layerName: string; belowName: string }
  | { kind: 'merge-visible'; count: number }
  | { kind: 'flatten'; count: number };

const DRAG_THRESHOLD_PX = 5;

const LayerThumbnail: React.FC<{
  layerId: string;
  format: SkinFormat;
  textureVersion: number;
}> = ({ layerId, format, textureVersion }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const buf = layerBuffers.get(layerId);
    const h = getSkinHeight(format);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!buf) return;
    const off = document.createElement('canvas');
    off.width = SKIN_WIDTH;
    off.height = h;
    const offCtx = off.getContext('2d');
    if (!offCtx) return;

    const expectedLen = SKIN_WIDTH * h * 4;
    if (buf.length < expectedLen) return;
    offCtx.putImageData(
      new ImageData(new Uint8ClampedArray(buf.subarray(0, expectedLen)), SKIN_WIDTH, h),
      0,
      0,
    );

    ctx.imageSmoothingEnabled = false;
    const drawH = format === '64x32' ? canvas.height / 2 : canvas.height;
    const drawY = format === '64x32' ? canvas.height / 4 : 0;
    ctx.drawImage(off, 0, 0, SKIN_WIDTH, h, 0, drawY, canvas.width, drawH);
  }, [layerId, format, textureVersion]);

  return (
    <canvas
      ref={canvasRef}
      width={32}
      height={32}
      aria-hidden="true"
      className="h-8 w-8 shrink-0 rounded-none border border-[#2f3641] checkerboard-dark pixelated"
    />
  );
};

interface ActiveDragState {
  layerId: string;
  layerName: string;
  pointerX: number;
  pointerY: number;
  overTrash: boolean;
  canTrash: boolean;
  trashReason?: string;
  dropTarget: LayerDropTarget | null;
}

interface LayerPanelProps {
  onImportAsLayer?: () => void;
}

export const LayerPanel: React.FC<LayerPanelProps> = ({ onImportAsLayer }) => {
  const layers = useSkinStore((s) => s.layers);
  const selectedLayerId = useSkinStore((s) => s.selectedLayerId);
  const isolatedLayerId = useSkinStore((s) => s.isolatedLayerId);
  const format = useSkinStore((s) => s.format);
  const textureVersion = useSkinStore((s) => s.textureVersion);

  const selectLayer = useSkinStore((s) => s.selectLayer);
  const toggleIsolateLayer = useSkinStore((s) => s.toggleIsolateLayer);
  const exitIsolation = useSkinStore((s) => s.exitIsolation);
  const createLayer = useSkinStore((s) => s.createLayer);
  const createBaseLayer = useSkinStore((s) => s.createBaseLayer);
  const duplicateLayer = useSkinStore((s) => s.duplicateLayer);
  const deleteLayer = useSkinStore((s) => s.deleteLayer);
  const renameLayer = useSkinStore((s) => s.renameLayer);
  const reorderLayers = useSkinStore((s) => s.reorderLayers);
  const toggleLayerVisibility = useSkinStore((s) => s.toggleLayerVisibility);
  const setLayerOpacity = useSkinStore((s) => s.setLayerOpacity);
  const setLayerBlendMode = useSkinStore((s) => s.setLayerBlendMode);
  const toggleLayerLock = useSkinStore((s) => s.toggleLayerLock);
  const clearSelectedLayer = useSkinStore((s) => s.clearSelectedLayer);
  const mergeLayerDown = useSkinStore((s) => s.mergeLayerDown);
  const mergeVisibleLayers = useSkinStore((s) => s.mergeVisibleLayers);
  const flattenLayers = useSkinStore((s) => s.flattenLayers);

  const showToast = useEditorStore((s) => s.showToast);
  const setShowImportDialog = useEditorStore((s) => s.setShowImportDialog);
  const setShowColorAdjustDialog = useEditorStore((s) => s.setShowColorAdjustDialog);

  const openColorAdjustForLayer = (layerId?: string) => {
    if (layerId) {
      useSkinStore.getState().selectLayer(layerId);
    }
    const editable = checkSelectedLayerEditable();
    if (!editable.ok) {
      showToast(editable.reason || 'Selected layer cannot be adjusted.', 'error');
      return;
    }
    setMenuOpen(false);
    setRowMenuId(null);
    setShowColorAdjustDialog(true);
  };

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<DestructiveAction | null>(null);
  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const trashZoneRef = useRef<HTMLButtonElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const autoScrollRafRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);

  const dragSessionRef = useRef<{
    pointerId: number;
    layerId: string;
    layerName: string;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    started: boolean;
  } | null>(null);

  const selectedIndex = layers.findIndex((l) => l.id === selectedLayerId);
  const selectedLayer = selectedIndex >= 0 ? layers[selectedIndex] : layers[0];
  const visibleLayersCount = layers.filter((l) => l.visible).length;

  // Display top-to-bottom (topmost composited layer at top, Base Skin at bottom)
  const displayLayers = [...layers].reverse();

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const updateDragVisuals = useCallback((clientX: number, clientY: number) => {
    const session = dragSessionRef.current;
    if (!session || !session.started) return;

    const currentLayers = useSkinStore.getState().layers;
    const draggedLayer = currentLayers.find((l) => l.id === session.layerId);
    const trashCheck = canDeleteLayer(draggedLayer, currentLayers.length);

    let overTrash = false;
    const trashEl = trashZoneRef.current;
    if (trashEl) {
      const rect = trashEl.getBoundingClientRect();
      overTrash = isPointerInBounds(clientX, clientY, rect, 10);
    }

    let dropTarget: LayerDropTarget | null = null;
    const listEl = scrollContainerRef.current;
    const withinPanelX = listEl
      ? clientX >= listEl.getBoundingClientRect().left - 36 &&
        clientX <= listEl.getBoundingClientRect().right + 36
      : true;
    if (!overTrash && withinPanelX) {
      const orderedTopToBottom = [...currentLayers].reverse();
      const rowRects: LayerRowRect[] = [];
      for (const layer of orderedTopToBottom) {
        const el = rowRefs.current.get(layer.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        rowRects.push({ id: layer.id, top: r.top, bottom: r.bottom });
      }
      dropTarget = computeLayerDropTarget(clientY, rowRects, session.layerId);
    }

    setActiveDrag({
      layerId: session.layerId,
      layerName: session.layerName,
      pointerX: clientX,
      pointerY: clientY,
      overTrash,
      canTrash: trashCheck.allowed,
      trashReason: trashCheck.reason,
      dropTarget,
    });
  }, []);

  const ensureAutoScrollLoop = useCallback(() => {
    if (autoScrollRafRef.current !== null) return;
    const step = () => {
      const session = dragSessionRef.current;
      const container = scrollContainerRef.current;
      if (!session || !session.started || !container) {
        autoScrollRafRef.current = null;
        return;
      }

      const rect = container.getBoundingClientRect();
      const delta = computeAutoScrollSpeed(session.currentY, rect.top, rect.bottom, 38, 10);
      if (delta !== 0) {
        const prevTop = container.scrollTop;
        container.scrollTop += delta;
        if (container.scrollTop !== prevTop) {
          updateDragVisuals(session.currentX, session.currentY);
        }
      }
      autoScrollRafRef.current = requestAnimationFrame(step);
    };
    autoScrollRafRef.current = requestAnimationFrame(step);
  }, [updateDragVisuals]);

  const finishDrag = useCallback(
    (commit: boolean) => {
      const session = dragSessionRef.current;
      if (!session) return;
      dragSessionRef.current = null;
      stopAutoScroll();
      document.body.style.userSelect = '';

      if (session.started) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);

        if (commit) {
          const currentLayers = useSkinStore.getState().layers;
          const draggedLayer = currentLayers.find((l) => l.id === session.layerId);
          const trashEl = trashZoneRef.current;
          const droppedOnTrash = trashEl
            ? isPointerInBounds(
                session.currentX,
                session.currentY,
                trashEl.getBoundingClientRect(),
                10,
              )
            : false;

          if (droppedOnTrash) {
            const check = canDeleteLayer(draggedLayer, currentLayers.length);
            if (!check.allowed) {
              showToast(check.reason || 'This layer cannot be deleted', 'error');
            } else if (draggedLayer) {
              const res = deleteLayer(draggedLayer.id);
              if (res.ok) {
                showToast(`Deleted "${draggedLayer.name}" — Undo with Ctrl+Z`, 'neutral');
              } else {
                showToast(res.reason || 'Could not delete layer', 'error');
              }
            }
          } else {
            const listEl = scrollContainerRef.current;
            const withinPanelX = listEl
              ? session.currentX >= listEl.getBoundingClientRect().left - 36 &&
                session.currentX <= listEl.getBoundingClientRect().right + 36
              : true;
            if (withinPanelX) {
              const orderedTopToBottom = [...currentLayers].reverse();
              const rowRects: LayerRowRect[] = [];
              for (const layer of orderedTopToBottom) {
                const el = rowRefs.current.get(layer.id);
                if (!el) continue;
                const r = el.getBoundingClientRect();
                rowRects.push({ id: layer.id, top: r.top, bottom: r.bottom });
              }
              const target = computeLayerDropTarget(
                session.currentY,
                rowRects,
                session.layerId,
              );
              if (target) {
                reorderLayers(session.layerId, target.targetId, target.position);
              }
            }
          }
        }
      }
      setActiveDrag(null);
    },
    [deleteLayer, reorderLayers, showToast, stopAutoScroll],
  );

  // Global pointer tracking for smooth drag reordering, auto-scroll, and trash drop
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session || e.pointerId !== session.pointerId) return;

      session.currentX = e.clientX;
      session.currentY = e.clientY;

      if (!session.started) {
        const dist = Math.hypot(e.clientX - session.startX, e.clientY - session.startY);
        if (dist < DRAG_THRESHOLD_PX) return;
        session.started = true;
        document.body.style.userSelect = 'none';
        ensureAutoScrollLoop();
      }

      e.preventDefault();
      updateDragVisuals(e.clientX, e.clientY);
    };

    const onPointerUp = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session || e.pointerId !== session.pointerId) return;
      session.currentX = e.clientX;
      session.currentY = e.clientY;
      finishDrag(true);
    };

    const onPointerCancel = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session || e.pointerId !== session.pointerId) return;
      finishDrag(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dragSessionRef.current) {
        finishDrag(false);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      stopAutoScroll();
      document.body.style.userSelect = '';
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [ensureAutoScrollLoop, finishDrag, stopAutoScroll, updateDragVisuals]);

  const beginRowPointerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    layer: SkinLayer,
  ) => {
    if (editingId === layer.id) return;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    // Do not start drags from interactive child controls (eye, lock, menu, input, combobox)
    if (target?.closest('button, input, select, [role="combobox"], [role="menuitem"]')) return;

    e.stopPropagation();
    dragSessionRef.current = {
      pointerId: e.pointerId,
      layerId: layer.id,
      layerName: layer.name,
      startX: e.clientX,
      startY: e.clientY,
      currentX: e.clientX,
      currentY: e.clientY,
      started: false,
    };
  };

  const beginRename = (layer: SkinLayer) => {
    setRowMenuId(null);
    setEditingId(layer.id);
    setEditingName(layer.name);
  };

  const commitRename = (layerId: string) => {
    const trimmed = editingName.trim();
    if (trimmed) {
      const res = renameLayer(layerId, trimmed);
      if (!res.ok) showToast(res.reason || 'Rename failed', 'error');
    }
    setEditingId(null);
  };

  const handleImportClick = () => {
    if (onImportAsLayer) onImportAsLayer();
    else setShowImportDialog(true);
  };

  const handleDelete = (layer: SkinLayer) => {
    setRowMenuId(null);
    const res = deleteLayer(layer.id);
    if (!res.ok) {
      showToast(res.reason || 'Could not delete layer', 'error');
    } else {
      showToast(`Deleted "${layer.name}"`, 'neutral');
    }
  };

  const handleDuplicate = (layer: SkinLayer) => {
    setRowMenuId(null);
    const res = duplicateLayer(layer.id);
    if (!res.ok) showToast(res.reason || 'Could not duplicate layer', 'error');
  };

  const handleClear = () => {
    setRowMenuId(null);
    setMenuOpen(false);
    const res = clearSelectedLayer();
    if (!res.ok) showToast(res.reason || 'Cannot clear layer', 'error');
    else showToast(`Cleared "${selectedLayer?.name}"`, 'neutral');
  };

  const requestMergeDown = (layer: SkinLayer) => {
    setRowMenuId(null);
    setMenuOpen(false);
    const idx = layers.findIndex((l) => l.id === layer.id);
    if (idx <= 0) {
      showToast('No layer below to merge down into', 'neutral');
      return;
    }
    const below = layers[idx - 1];
    if (below.locked) {
      showToast(`Lower layer "${below.name}" is locked`, 'error');
      return;
    }
    setConfirmAction({
      kind: 'merge-down',
      layerId: layer.id,
      layerName: layer.name,
      belowName: below.name,
    });
  };

  const executeConfirmedAction = () => {
    if (!confirmAction) return;
    if (confirmAction.kind === 'merge-down') {
      const res = mergeLayerDown(confirmAction.layerId);
      if (!res.ok) showToast(res.reason || 'Merge failed', 'error');
      else showToast(`Merged "${confirmAction.layerName}" into "${confirmAction.belowName}"`, 'success');
    } else if (confirmAction.kind === 'merge-visible') {
      const res = mergeVisibleLayers();
      if (!res.ok) showToast(res.reason || 'Merge failed', 'error');
      else showToast('Merged all visible layers', 'success');
    } else if (confirmAction.kind === 'flatten') {
      const res = flattenLayers();
      if (!res.ok) showToast(res.reason || 'Flatten failed', 'error');
      else showToast('Flattened stack into Base Skin', 'success');
    }
    setConfirmAction(null);
  };

  const selectedDeleteCheck = canDeleteLayer(selectedLayer, layers.length);
  const projectHasBase = layers.some((l) => l.isBase === true);
  const canMergeDownSelected = selectedIndex > 0;
  const isDraggingAny = Boolean(activeDrag);

  return (
    <aside
      data-testid="layer-panel"
      aria-label="Layers panel"
      className="relative flex h-full w-64 shrink-0 flex-col border-l border-[#2b303a] bg-[#16191e] text-[#e8ecf2]"
    >
      {/* Header */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-1 border-b border-[#262b34] px-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Layers className="h-3.5 w-3.5 shrink-0 text-[#a3e635]" />
          <span className="text-[11px] font-semibold tracking-wide text-[#e8ecf2]">
            Layers
          </span>
          <span className="font-[var(--font-mono)] text-[10px] text-[#737d8c]">
            {layers.length}
          </span>
        </div>

        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => createLayer()}
                aria-label="Create new layer"
                data-testid="layer-create-btn"
                className="flex h-6 w-6 items-center justify-center rounded-none border border-transparent text-[#98a2b1] transition-colors hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#a3e635] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="New Empty Layer" />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={handleImportClick}
                aria-label="Import skin as new layer"
                data-testid="layer-import-btn"
                className="flex h-6 w-6 items-center justify-center rounded-none border border-transparent text-[#98a2b1] transition-colors hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#a3e635] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
              >
                <ImagePlus className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel label="Import Skin as Layer" />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => toggleIsolateLayer()}
                aria-label="Toggle isolated layer mode"
                aria-pressed={Boolean(isolatedLayerId)}
                data-testid="layer-isolate-btn"
                className={cn(
                  'flex h-6 w-6 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  isolatedLayerId
                    ? 'border-[#f59e0b]/70 bg-[#2e2412] text-[#fbbf24] shadow-[inset_0_-2px_0_0_#f59e0b]'
                    : 'border-transparent text-[#98a2b1] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2]',
                )}
              >
                <Focus className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <TooltipLabel
                label={isolatedLayerId ? 'Exit Isolation Mode' : 'Isolate Layer'}
                description="Show only the selected layer"
              />
            </TooltipContent>
          </Tooltip>

          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <Tooltip open={menuOpen ? false : undefined}>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Layer stack actions"
                    aria-expanded={menuOpen}
                    data-testid="layer-stack-menu-btn"
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      menuOpen
                        ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264]'
                        : 'border-transparent text-[#98a2b1] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2]',
                    )}
                  >
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="end">
                <TooltipLabel label="Stack Actions" />
              </TooltipContent>
            </Tooltip>
            <PopoverContent align="end" sideOffset={6} className="w-48 p-1">
              {!projectHasBase && (
                <>
                  <button
                    type="button"
                    data-testid="layer-add-base-menu-btn"
                    onClick={() => {
                      setMenuOpen(false);
                      const res = createBaseLayer('transparent', 'Base Skin');
                      if (!res.ok) showToast(res.reason || 'Could not add Base Skin', 'error');
                      else showToast('Added new Base Skin layer', 'success');
                    }}
                    className="studio-menu-item studio-menu-item-accent justify-start px-2"
                  >
                    <Plus className="h-3.5 w-3.5 text-[#a3e635]" />
                    <span>Add Base Skin</span>
                  </button>
                  <div className="my-1 h-px bg-[#262b34]" />
                </>
              )}
              <button
                type="button"
                data-testid="layer-stack-adjust-colors-btn"
                disabled={!selectedLayer || selectedLayer.locked}
                onClick={() => openColorAdjustForLayer(selectedLayer?.id)}
                className="studio-menu-item justify-start px-2"
              >
                <Sliders className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>Adjust Colors…</span>
              </button>
              <div className="my-1 h-px bg-[#262b34]" />
              <button
                type="button"
                disabled={!canMergeDownSelected}
                onClick={() => selectedLayer && requestMergeDown(selectedLayer)}
                className="studio-menu-item justify-start px-2"
              >
                <Merge className="h-3.5 w-3.5" />
                <span>Merge Down</span>
              </button>
              <button
                type="button"
                disabled={visibleLayersCount < 2}
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmAction({ kind: 'merge-visible', count: visibleLayersCount });
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Merge Visible</span>
              </button>
              <button
                type="button"
                disabled={layers.length <= 1}
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmAction({ kind: 'flatten', count: layers.length });
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Flatten Image</span>
              </button>
              <div className="my-1 h-px bg-[#262b34]" />
              <button
                type="button"
                disabled={!selectedLayer || selectedLayer.locked}
                onClick={handleClear}
                className="studio-menu-item studio-menu-item-destructive justify-start px-2"
              >
                <Eraser className="h-3.5 w-3.5" />
                <span>Clear Active Layer</span>
              </button>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* Isolated Mode Banner */}
      {isolatedLayerId && selectedLayer && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#594218] bg-[#2a1f0f] px-2.5 py-1.5 text-[10px] text-[#fde68a]">
          <span className="truncate font-medium">
            Isolated: {selectedLayer.name}
          </span>
          <button
            type="button"
            onClick={exitIsolation}
            className="shrink-0 rounded-none border border-[#f59e0b]/45 px-1.5 py-0.5 text-[10px] font-medium text-[#fbbf24] hover:bg-[#f59e0b]/15 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f59e0b]"
          >
            Exit
          </button>
        </div>
      )}

      {/* Selected Layer Blend Mode & Opacity */}
      {selectedLayer && (
        <div className="shrink-0 space-y-2 border-b border-[#262b34] bg-[#13161b] px-2.5 py-2">
          <div className="flex items-center gap-2">
            <CustomSelect
              ariaLabel="Layer blend mode"
              triggerTestId="layer-blend-select"
              size="xs"
              className="min-w-0 flex-1 text-[11px]"
              value={selectedLayer.blendMode}
              onValueChange={(val) =>
                setLayerBlendMode(selectedLayer.id, val as LayerBlendMode)
              }
              options={BLEND_MODE_OPTIONS.map((opt) => ({
                value: opt.id,
                label: opt.label,
              }))}
            />

            <span
              data-testid="layer-opacity-value"
              className="w-8 shrink-0 text-right font-[var(--font-mono)] text-[10px] tabular-nums text-[#a8b2c1]"
            >
              {Math.round(selectedLayer.opacity * 100)}%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] text-[#7c8796]">Opacity</span>
            <Slider
              aria-label="Selected layer opacity"
              min={0}
              max={100}
              step={1}
              value={[Math.round(selectedLayer.opacity * 100)]}
              onValueChange={([v]) => setLayerOpacity(selectedLayer.id, v / 100)}
              className="flex-1"
            />
          </div>
        </div>
      )}

      {/* Scrollable Layer Stack Rows (top-to-bottom visual order) */}
      <div
        ref={scrollContainerRef}
        data-testid="layer-scroll-list"
        className="relative flex-1 space-y-1 overflow-y-auto px-1.5 py-1.5"
      >
        {displayLayers.map((layer) => {
          const isSelected = layer.id === selectedLayerId;
          const isIsolated = layer.id === isolatedLayerId;
          const isDimmedByIsolation = Boolean(isolatedLayerId) && !isIsolated;
          const isEditing = editingId === layer.id;
          const isBeingDragged = activeDrag?.layerId === layer.id;
          const layerIdx = layers.findIndex((l) => l.id === layer.id);
          const metaNote =
            layer.blendMode !== 'normal' || layer.opacity < 1
              ? `${BLEND_MODE_OPTIONS.find((b) => b.id === layer.blendMode)?.label ?? 'Normal'} · ${Math.round(layer.opacity * 100)}%`
              : null;

          return (
            <div
              key={layer.id}
              ref={(el) => {
                if (el) rowRefs.current.set(layer.id, el);
                else rowRefs.current.delete(layer.id);
              }}
              data-layer-row={layer.id}
              data-layer-selected={isSelected ? 'true' : 'false'}
              data-layer-dragging={isBeingDragged ? 'true' : 'false'}
              onPointerDown={(e) => beginRowPointerDrag(e, layer)}
              onClick={() => {
                if (suppressClickRef.current) return;
                selectLayer(layer.id);
              }}
              className={cn(
                'group relative flex items-center gap-1.5 rounded-none border px-1.5 py-1.5 transition-colors select-none touch-none',
                isSelected
                  ? 'border-[#84cc16]/75 bg-[#1c2319] shadow-[inset_2px_0_0_0_#84cc16]'
                  : 'border-[#262b34]/70 bg-[#1a1e24]/60 hover:border-[#343b48] hover:bg-[#1f242c]',
                isDimmedByIsolation && 'opacity-45',
                isBeingDragged && 'opacity-35 ring-1 ring-[#a3e635]/60',
                !isEditing && 'cursor-grab active:cursor-grabbing',
              )}
            >
              {/* Drag Handle */}
              <span
                className="flex h-6 w-3 shrink-0 items-center justify-center text-[#555e6e] group-hover:text-[#8f98a6]"
                aria-hidden="true"
              >
                <GripVertical className="h-3 w-3" />
              </span>

              {/* Visibility Eye */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                    aria-pressed={layer.visible}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleLayerVisibility(layer.id);
                    }}
                    className={cn(
                      'flex h-6 w-5 shrink-0 items-center justify-center rounded-none border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      layer.visible && !isDimmedByIsolation
                        ? 'text-[#a3e635] hover:border-[#4b6b28] hover:bg-[#2a3228]'
                        : 'text-[#5b6474] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#98a2b1]',
                    )}
                  >
                    {layer.visible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="left">
                  <TooltipLabel label={layer.visible ? 'Hide Layer' : 'Show Layer'} />
                </TooltipContent>
              </Tooltip>

              {/* Live Pixel Thumbnail */}
              <LayerThumbnail
                layerId={layer.id}
                format={format}
                textureVersion={textureVersion}
              />

              {/* Layer Name & Optional Metadata */}
              <div
                className="min-w-0 flex-1"
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  beginRename(layer);
                }}
              >
                {isEditing ? (
                  <Input
                    type="text"
                    size="xs"
                    autoFocus
                    aria-label="Rename layer"
                    value={editingName}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setEditingName(e.target.value)}
                    onBlur={() => commitRename(layer.id)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') commitRename(layer.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="h-5 border-[#84cc16] px-1 text-[11px]"
                  />
                ) : (
                  <>
                    <div className="flex items-center gap-1 min-w-0">
                      <span
                        className={cn(
                          'truncate text-[11px] font-medium',
                          isSelected ? 'text-[#f0f4f8]' : 'text-[#c5ccd7]',
                        )}
                      >
                        {layer.name}
                      </span>
                      {layer.isBase && (
                        <span className="shrink-0 rounded-none border border-[#323945] px-1 text-[8px] font-medium uppercase tracking-wider text-[#7c8796]">
                          Base
                        </span>
                      )}
                    </div>
                    {metaNote && (
                      <div className="truncate font-[var(--font-mono)] text-[9px] text-[#7c8796]">
                        {metaNote}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Lock Toggle */}
              <button
                type="button"
                aria-label={`${layer.locked ? 'Unlock' : 'Lock'} ${layer.name}`}
                aria-pressed={layer.locked}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleLayerLock(layer.id);
                }}
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-none border border-transparent transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  layer.locked
                    ? 'text-[#fbbf24] hover:border-[#f59e0b]/45 hover:bg-[#2a2417]'
                    : 'text-[#555e6e] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#c5ccd7]',
                )}
              >
                {layer.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
              </button>

              {/* Row Context Menu */}
              <Popover
                open={rowMenuId === layer.id}
                onOpenChange={(open) => setRowMenuId(open ? layer.id : null)}
              >
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={`More actions for ${layer.name}`}
                    onClick={(e) => e.stopPropagation()}
                    className="flex h-5 w-4 shrink-0 items-center justify-center rounded-none border border-transparent text-[#6d7787] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                  >
                    <MoreHorizontal className="h-3 w-3" />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  sideOffset={4}
                  className="w-36 p-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => beginRename(layer)}
                    className="studio-menu-item justify-start px-2 py-1"
                  >
                    <span>Rename</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDuplicate(layer)}
                    className="studio-menu-item justify-start px-2 py-1"
                  >
                    <span>Duplicate</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRowMenuId(null);
                      toggleIsolateLayer(layer.id);
                    }}
                    className="studio-menu-item justify-start px-2 py-1"
                  >
                    <span>{isolatedLayerId === layer.id ? 'Exit Isolate' : 'Isolate'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRowMenuId(null);
                      toggleLayerLock(layer.id);
                    }}
                    className="studio-menu-item justify-start px-2 py-1"
                  >
                    <span>{layer.locked ? 'Unlock' : 'Lock'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={layer.locked}
                    onClick={() => openColorAdjustForLayer(layer.id)}
                    className="studio-menu-item justify-start px-2 py-1"
                  >
                    <span>Adjust Colors…</span>
                  </button>
                  <button
                    type="button"
                    disabled={layerIdx <= 0}
                    onClick={() => requestMergeDown(layer)}
                    className="studio-menu-item justify-start px-2 py-1"
                  >
                    <span>Merge Down</span>
                  </button>
                  <div className="my-1 h-px bg-[#262b34]" />
                  <button
                    type="button"
                    disabled={!canDeleteLayer(layer, layers.length).allowed}
                    onClick={() => handleDelete(layer)}
                    className="studio-menu-item studio-menu-item-destructive justify-start px-2 py-1"
                  >
                    <span>Delete</span>
                  </button>
                </PopoverContent>
              </Popover>
            </div>
          );
        })}
      </div>

      {/* Precise Horizontal Insertion Indicator Line (fixed over layer list) */}
      {activeDrag?.dropTarget && (() => {
        const containerRect = scrollContainerRef.current?.getBoundingClientRect();
        if (!containerRect) return null;
        const clampedY = Math.max(
          containerRect.top + 1,
          Math.min(containerRect.bottom - 1, activeDrag.dropTarget.indicatorY),
        );
        return (
          <div
            data-testid="layer-drop-indicator"
            aria-hidden="true"
            className="pointer-events-none fixed z-[75] flex items-center"
            style={{
              left: containerRect.left + 8,
              width: containerRect.width - 16,
              top: clampedY - 2,
            }}
          >
            <span className="h-2 w-2 rounded-none border-2 border-[#a3e635] bg-[#16191e]" />
            <span className="h-[2px] flex-1 bg-[#a3e635] shadow-[0_0_6px_rgba(163,230,53,0.7)]" />
          </div>
        );
      })()}

      {/* Floating Drag Ghost Preview */}
      {activeDrag && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[76] flex items-center gap-1.5 rounded-none border border-[#84cc16]/75 bg-[#192016]/95 px-2.5 py-1 text-[11px] font-medium text-[#e8ecf2] shadow-2xl shadow-black/70"
          style={{
            left: activeDrag.pointerX + 12,
            top: activeDrag.pointerY - 12,
          }}
        >
          <GripVertical className="h-3 w-3 text-[#a3e635]" />
          <span className="max-w-[140px] truncate">{activeDrag.layerName}</span>
          {activeDrag.overTrash && (
            <span
              className={cn(
                'ml-1 rounded-none px-1 py-px text-[9px] font-semibold uppercase',
                activeDrag.canTrash
                  ? 'bg-[#ef4444]/20 text-[#fca5a5]'
                  : 'bg-[#f59e0b]/20 text-[#fde68a]',
              )}
            >
              {activeDrag.canTrash ? 'Delete' : 'Protected'}
            </span>
          )}
        </div>
      )}

      {/* Bottom Quick Action Bar + Photoshop-Style Trash Bin Drop Target */}
      <div className="flex h-10 shrink-0 items-center justify-between border-t border-[#262b34] bg-[#13161b] px-2">
        <div className="flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="Duplicate selected layer"
                data-testid="layer-duplicate-btn"
                onClick={() => selectedLayer && handleDuplicate(selectedLayer)}
                className="flex h-7 w-7 items-center justify-center rounded-none border border-transparent text-[#98a2b1] transition-colors hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <TooltipLabel label="Duplicate Layer" />
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="inline-flex"
                tabIndex={!canMergeDownSelected ? 0 : undefined}
              >
                <button
                  type="button"
                  disabled={!canMergeDownSelected}
                  aria-label="Merge selected layer down"
                  data-testid="layer-merge-down-btn"
                  onClick={() => selectedLayer && requestMergeDown(selectedLayer)}
                  className="flex h-7 w-7 items-center justify-center rounded-none border border-transparent text-[#98a2b1] transition-colors hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <Merge className="h-3.5 w-3.5" />
                </button>
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">
              <TooltipLabel
                label="Merge Down"
                description={canMergeDownSelected ? undefined : 'Requires an unlocked layer below'}
              />
            </TooltipContent>
          </Tooltip>
        </div>

        {/* Trash Bin: clickable for selected layer AND live drop target for dragged layers */}
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              className="inline-flex"
              tabIndex={!isDraggingAny && !selectedDeleteCheck.allowed ? 0 : undefined}
            >
              <button
                ref={trashZoneRef}
                type="button"
                disabled={!isDraggingAny && !selectedDeleteCheck.allowed}
                aria-label="Delete layer or drop layer here to delete"
                data-testid="layer-delete-btn"
                data-trash-active={activeDrag?.overTrash ? 'true' : 'false'}
                data-trash-allowed={
                  activeDrag ? (activeDrag.canTrash ? 'true' : 'false') : String(selectedDeleteCheck.allowed)
                }
                onClick={() => selectedLayer && handleDelete(selectedLayer)}
                className={cn(
                  'flex h-7 items-center justify-center gap-1 rounded-none border px-2 text-[10px] font-medium transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  activeDrag?.overTrash
                    ? activeDrag.canTrash
                      ? 'scale-105 border-[#ef4444]/80 bg-[#3a1616] text-[#fca5a5] shadow-[0_0_12px_rgba(239,68,68,0.35)]'
                      : 'border-[#f59e0b]/70 bg-[#2d2210] text-[#fde68a]'
                    : isDraggingAny
                      ? activeDrag?.canTrash
                        ? 'border-dashed border-[#ef4444]/40 bg-[#231414]/60 text-[#fca5a5]'
                        : 'border-dashed border-[#5a503a] text-[#8f8368]'
                      : 'border-transparent text-[#98a2b1] hover:border-[#7f1d1d] hover:bg-[#2b1a1a] hover:text-[#f87171] disabled:cursor-not-allowed disabled:opacity-35',
                )}
              >
                {activeDrag?.overTrash && !activeDrag.canTrash ? (
                  <Ban className="h-3.5 w-3.5" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {isDraggingAny && (
                  <span>
                    {activeDrag?.overTrash
                      ? activeDrag.canTrash
                        ? 'Drop to delete'
                        : 'Last layer'
                      : activeDrag?.canTrash
                        ? 'Trash'
                        : 'Last layer'}
                  </span>
                )}
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" align="end">
            <TooltipLabel
              label={
                selectedDeleteCheck.allowed
                  ? 'Delete Layer'
                  : selectedDeleteCheck.reason || 'Cannot delete layer'
              }
              description={selectedDeleteCheck.allowed ? 'Click or drag a layer here' : undefined}
            />
          </TooltipContent>
        </Tooltip>
      </div>

      {/* Confirmation Dialog for Destructive Layer Merge / Flatten Operations */}
      <Dialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {confirmAction?.kind === 'merge-down' && 'Merge Down Layer?'}
              {confirmAction?.kind === 'merge-visible' && 'Merge Visible Layers?'}
              {confirmAction?.kind === 'flatten' && 'Flatten Layer Stack?'}
            </DialogTitle>
            <DialogDescription>
              {confirmAction?.kind === 'merge-down' &&
                `Combines "${confirmAction.layerName}" onto "${confirmAction.belowName}" using its blend mode and opacity. You can undo this action with Ctrl+Z.`}
              {confirmAction?.kind === 'merge-visible' &&
                `Combines all ${confirmAction.count} visible layers into a single layer while keeping hidden layers separate. You can undo this action with Ctrl+Z.`}
              {confirmAction?.kind === 'flatten' &&
                `Collapses all ${confirmAction.count} layers into a single Base Skin layer. Hidden layers will be discarded. You can undo this action with Ctrl+Z.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setConfirmAction(null)}>
              Cancel
            </Button>
            <Button variant="default" size="sm" onClick={executeConfirmedAction}>
              {confirmAction?.kind === 'flatten' ? 'Flatten Image' : 'Merge Layers'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </aside>
  );
};
