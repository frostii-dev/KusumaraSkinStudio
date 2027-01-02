import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Ban,
  BoxSelect,
  Contrast,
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
  Palette,
  Plus,
  Scan,
  Sliders,
  SunMedium,
  Thermometer,
  Droplet,
  Trash2,
  TrendingUp,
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
import { AdjustmentSettingsPanel } from './AdjustmentSettingsPanel';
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
import {
  checkSelectedLayerEditable,
  layerBuffers,
  layerMasks,
  useSkinStore,
} from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import { useToolStore } from '../stores/toolStore';
import { openContextMenuFromEvent } from '../stores/contextMenuStore';
import {
  buildLayerEmptyContextMenu,
  buildLayerMaskContextMenu,
  buildLayerRowContextMenu,
} from '../engine/contextMenuBuilders';
import { shouldAllowNativeContextMenu } from '../engine/contextMenuRegistry';
import type {
  AdjustmentType,
  LayerBlendMode,
  SkinFormat,
  SkinLayer,
} from '../types/skin';
import { cn } from '../lib/utils';

type DestructiveAction =
  | { kind: 'merge-down'; layerId: string; layerName: string; belowName: string }
  | { kind: 'merge-visible'; count: number }
  | { kind: 'flatten'; count: number };

const DRAG_THRESHOLD_PX = 5;

const thumbnailScratchCache = new Map<
  string,
  { canvas: HTMLCanvasElement; imageData: ImageData }
>();

function getThumbnailScratch(key: string, w: number, h: number) {
  let entry = thumbnailScratchCache.get(key);
  if (!entry || entry.canvas.width !== w || entry.canvas.height !== h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const imageData = new ImageData(w, h);
    entry = { canvas, imageData };
    thumbnailScratchCache.set(key, entry);
  }
  return entry;
}

const LayerThumbnail: React.FC<{
  layerId: string;
  layerName: string;
  format: SkinFormat;
  textureVersion: number;
  hasMask?: boolean;
  isSelected?: boolean;
  isEditingPixels?: boolean;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
}> = ({
  layerId,
  layerName,
  format,
  textureVersion,
  hasMask = false,
  isSelected = false,
  isEditingPixels = false,
  onClick,
}) => {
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
    const expectedLen = SKIN_WIDTH * h * 4;
    if (buf.length < expectedLen) return;

    const scratch = getThumbnailScratch('layer', SKIN_WIDTH, h);
    const offCtx = scratch.canvas.getContext('2d');
    if (!offCtx) return;
    scratch.imageData.data.set(buf.subarray(0, expectedLen));
    offCtx.putImageData(scratch.imageData, 0, 0);

    ctx.imageSmoothingEnabled = false;
    const drawH = format === '64x32' ? canvas.height / 2 : canvas.height;
    const drawY = format === '64x32' ? canvas.height / 4 : 0;
    ctx.drawImage(scratch.canvas, 0, 0, SKIN_WIDTH, h, 0, drawY, canvas.width, drawH);
  }, [layerId, format, textureVersion]);

  if (!hasMask) {
    return (
      <canvas
        ref={canvasRef}
        width={32}
        height={32}
        aria-hidden="true"
        className="h-8 w-8 shrink-0 rounded-none border border-[#2f3641] checkerboard-dark pixelated"
      />
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-testid={`layer-thumbnail-${layerId}`}
          aria-label={`Edit pixels for ${layerName}`}
          aria-pressed={isEditingPixels}
          onClick={onClick}
          className={cn(
            'relative h-8 w-8 shrink-0 overflow-hidden rounded-none border checkerboard-dark transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
            isEditingPixels
              ? 'border-[#84cc16] ring-1 ring-[#84cc16]'
              : isSelected
                ? 'border-[#5c6d42] hover:border-[#84cc16]'
                : 'border-[#2f3641] hover:border-[#84cc16]/70',
          )}
        >
          <canvas
            ref={canvasRef}
            width={32}
            height={32}
            aria-hidden="true"
            className="h-full w-full pixelated"
          />
        </button>
      </TooltipTrigger>
      <TooltipContent side="left">
        <TooltipLabel
          label="Edit Layer Pixels"
          description="Switch painting back to layer pixels"
        />
      </TooltipContent>
    </Tooltip>
  );
};

const ADJUSTMENT_VISUALS: Record<
  AdjustmentType,
  {
    badge: string;
    label: string;
    iconBg: string;
    iconBorder: string;
    iconColor: string;
    accentHex: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  recolor: {
    badge: 'REC',
    label: 'Recolor',
    iconBg: 'bg-[#1b2616]',
    iconBorder: 'border-[#4d6b28]',
    iconColor: 'text-[#a3e635]',
    accentHex: '#84cc16',
    Icon: Palette,
  },
  curves: {
    badge: 'CRV',
    label: 'RGB Curves',
    iconBg: 'bg-[#14232d]',
    iconBorder: 'border-[#2f5d7a]',
    iconColor: 'text-[#7dd3fc]',
    accentHex: '#38bdf8',
    Icon: TrendingUp,
  },
  hsv: {
    badge: 'HSV',
    label: 'Hue & Saturation',
    iconBg: 'bg-[#261f13]',
    iconBorder: 'border-[#6e5423]',
    iconColor: 'text-[#fbbf24]',
    accentHex: '#f59e0b',
    Icon: SunMedium,
  },
  tone: {
    badge: 'TON',
    label: 'Tone & Color',
    iconBg: 'bg-[#1d2129]',
    iconBorder: 'border-[#4b5563]',
    iconColor: 'text-[#d4d4d8]',
    accentHex: '#a1a1aa',
    Icon: Thermometer,
  },
  alpha: {
    badge: 'ALP',
    label: 'Make Opaque',
    iconBg: 'bg-[#102a2a]',
    iconBorder: 'border-[#2f6b66]',
    iconColor: 'text-[#5eead4]',
    accentHex: '#2dd4bf',
    Icon: Droplet,
  },
};

const AdjustmentThumbnail: React.FC<{
  layer: SkinLayer;
  isSelected: boolean;
  isEditingAdjustment: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}> = ({ layer, isSelected, isEditingAdjustment, onClick }) => {
  const type: AdjustmentType = layer.adjustmentType ?? 'recolor';
  const meta = ADJUSTMENT_VISUALS[type];
  const Icon = meta.Icon;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-testid={`adjustment-thumbnail-${layer.id}`}
          aria-label={`Open ${meta.label} adjustment settings for ${layer.name}`}
          aria-pressed={isEditingAdjustment}
          onClick={onClick}
          className={cn(
            'relative flex h-8 w-8 shrink-0 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
            meta.iconBg,
            meta.iconColor,
            isEditingAdjustment
              ? 'border-[#84cc16] ring-1 ring-[#84cc16]'
              : isSelected
                ? 'border-[#5c6d42] hover:border-[#84cc16]'
                : cn(meta.iconBorder, 'hover:border-[#84cc16]/80'),
          )}
        >
          <Icon className="h-4 w-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="left">
        <TooltipLabel
          label={`${meta.label} Settings`}
          description="Click to edit adjustment parameters"
        />
      </TooltipContent>
    </Tooltip>
  );
};

const MaskThumbnail: React.FC<{
  layer: SkinLayer;
  format: SkinFormat;
  textureVersion: number;
  isEditingMask: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onContextMenu?: (e: React.MouseEvent<HTMLButtonElement>) => void;
}> = ({ layer, format, textureVersion, isEditingMask, onClick, onContextMenu }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const maskEnabled = layer.maskEnabled !== false;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const h = getSkinHeight(format);
    const expectedLen = SKIN_WIDTH * h * 4;
    const mask = layerMasks.get(layer.id);
    const scratch = getThumbnailScratch('mask', SKIN_WIDTH, h);
    const display = scratch.imageData.data;

    for (let i = 0; i < expectedLen; i += 4) {
      let val = 255;
      if (mask && mask.length >= expectedLen) {
        const a = mask[i + 3];
        if (a === 0) {
          val = 0;
        } else {
          const luma = 0.299 * mask[i] + 0.587 * mask[i + 1] + 0.114 * mask[i + 2];
          val = Math.round(luma * (a / 255));
        }
      }
      if (layer.maskInverted) val = 255 - val;
      display[i] = val;
      display[i + 1] = val;
      display[i + 2] = val;
      display[i + 3] = 255;
    }

    const offCtx = scratch.canvas.getContext('2d');
    if (!offCtx) return;
    offCtx.putImageData(scratch.imageData, 0, 0);

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    const drawH = format === '64x32' ? canvas.height / 2 : canvas.height;
    const drawY = format === '64x32' ? canvas.height / 4 : 0;
    ctx.drawImage(scratch.canvas, 0, 0, SKIN_WIDTH, h, 0, drawY, canvas.width, drawH);
  }, [layer.id, layer.maskInverted, format, textureVersion]);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-testid={`mask-thumbnail-${layer.id}`}
          aria-label={`${isEditingMask ? 'Exit' : 'Edit'} mask for ${layer.name}${!maskEnabled ? ' (disabled)' : ''}`}
          aria-pressed={isEditingMask}
          onClick={onClick}
          onContextMenu={onContextMenu}
          className={cn(
            'relative h-8 w-8 shrink-0 overflow-hidden rounded-none border bg-[#0e1013] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
            isEditingMask
              ? 'border-[#e8ecf2] ring-1 ring-[#84cc16]'
              : maskEnabled
                ? 'border-[#3a4250] hover:border-[#84cc16]/70'
                : 'border-[#7f1d1d] opacity-75 hover:border-[#ef4444]',
          )}
        >
          <canvas
            ref={canvasRef}
            width={32}
            height={32}
            aria-hidden="true"
            className="h-full w-full pixelated"
          />
          {!maskEnabled && (
            <svg
              aria-hidden="true"
              viewBox="0 0 32 32"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <line x1="2" y1="2" x2="30" y2="30" stroke="#ef4444" strokeWidth="2.5" />
              <line x1="30" y1="2" x2="2" y2="30" stroke="#ef4444" strokeWidth="2.5" />
            </svg>
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent side="left">
        <TooltipLabel
          label={
            !maskEnabled
              ? 'Mask Disabled'
              : isEditingMask
                ? 'Exit Mask Editing'
                : 'Edit Layer Mask'
          }
          description="Paint white to reveal, black/erase to hide"
        />
      </TooltipContent>
    </Tooltip>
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
  const activeMaskLayerId = useSkinStore((s) => s.activeMaskLayerId);
  const format = useSkinStore((s) => s.format);
  const textureVersion = useSkinStore((s) => s.textureVersion);

  const selectLayer = useSkinStore((s) => s.selectLayer);
  const toggleIsolateLayer = useSkinStore((s) => s.toggleIsolateLayer);
  const exitIsolation = useSkinStore((s) => s.exitIsolation);
  const createLayer = useSkinStore((s) => s.createLayer);
  const createAdjustmentLayer = useSkinStore((s) => s.createAdjustmentLayer);
  const addLayerMask = useSkinStore((s) => s.addLayerMask);
  const deleteLayerMask = useSkinStore((s) => s.deleteLayerMask);
  const toggleMaskEditing = useSkinStore((s) => s.toggleMaskEditing);
  const exitMaskEditing = useSkinStore((s) => s.exitMaskEditing);
  const toggleMaskEnabled = useSkinStore((s) => s.toggleMaskEnabled);
  const toggleMaskInvert = useSkinStore((s) => s.toggleMaskInvert);
  const toggleMaskVisible = useSkinStore((s) => s.toggleMaskVisible);
  const resetLayerMask = useSkinStore((s) => s.resetLayerMask);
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

  const selection = useToolStore((s) => s.selection);
  const showToast = useEditorStore((s) => s.showToast);
  const setShowImportDialog = useEditorStore((s) => s.setShowImportDialog);
  const setShowColorAdjustDialog = useEditorStore((s) => s.setShowColorAdjustDialog);

  const handleAddMask = (layer: SkinLayer, mode: 'white' | 'black' | 'selection') => {
    setMaskMenuOpen(false);
    setRowMenuId(null);
    const activeSel = useToolStore.getState().selection;
    const res = addLayerMask(layer.id, mode, activeSel);
    if (!res.ok) {
      showToast(res.reason || 'Could not add layer mask', 'error');
      return;
    }
    showToast(
      mode === 'selection'
        ? `Created mask from selection on "${layer.name}"`
        : mode === 'black'
          ? `Added black mask to "${layer.name}"`
          : `Added white mask to "${layer.name}"`,
      'success',
    );
  };

  const handleDeleteMask = (layer: SkinLayer) => {
    setRowMenuId(null);
    const res = deleteLayerMask(layer.id);
    if (!res.ok) {
      showToast(res.reason || 'Could not delete mask', 'error');
    } else {
      showToast(`Deleted mask on "${layer.name}" — Undo with Ctrl+Z`, 'neutral');
    }
  };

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
  const [adjustMenuOpen, setAdjustMenuOpen] = useState(false);
  const [maskMenuOpen, setMaskMenuOpen] = useState(false);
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

  const selectedHasMask = selectedLayer ? layerMasks.has(selectedLayer.id) : false;
  const isDeletingActiveMask = Boolean(
    selectedLayer && activeMaskLayerId === selectedLayer.id && selectedHasMask,
  );
  const selectedDeleteCheck = isDeletingActiveMask
    ? { allowed: true as const }
    : canDeleteLayer(selectedLayer, layers.length);
  const projectHasBase = layers.some((l) => l.isBase === true);
  const canMergeDownSelected = selectedIndex > 0;
  const isDraggingAny = Boolean(activeDrag);

  const closeLayerPopovers = () => {
    setRowMenuId(null);
    setMenuOpen(false);
    setAdjustMenuOpen(false);
    setMaskMenuOpen(false);
  };

  const handleMaskContextMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    layer: SkinLayer,
  ) => {
    if (activeDrag || dragSessionRef.current?.started) return;
    closeLayerPopovers();
    const isEditingMask = layerMasks.has(layer.id) && activeMaskLayerId === layer.id;
    openContextMenuFromEvent(e, 'layer-mask', () =>
      buildLayerMaskContextMenu({
        layer,
        isEditingMask,
        hasSelection: Boolean(useToolStore.getState().selection),
        onToggleMaskEditing: () => toggleMaskEditing(layer.id),
        onToggleMaskVisible: () => toggleMaskVisible(layer.id),
        onToggleMaskEnabled: () => toggleMaskEnabled(layer.id),
        onInvertMask: () => toggleMaskInvert(layer.id),
        onClearMaskWhite: () => resetLayerMask(layer.id, 'white'),
        onFillMaskBlack: () => resetLayerMask(layer.id, 'black'),
        onReplaceMaskFromSelection: () => handleAddMask(layer, 'selection'),
        onDeleteMask: () => handleDeleteMask(layer),
      }),
    );
  };

  const handleLayerRowContextMenu = (
    e: React.MouseEvent<HTMLDivElement>,
    layer: SkinLayer,
    layerIdx: number,
  ) => {
    if (shouldAllowNativeContextMenu(e.target)) return;
    if (activeDrag || dragSessionRef.current?.started) return;
    closeLayerPopovers();
    const hasMask = layerMasks.has(layer.id);
    const isEditingMask = hasMask && activeMaskLayerId === layer.id;
    const isAdj = layer.type === 'adjustment';
    const currentLayers = useSkinStore.getState().layers;
    const canMoveUp = layerIdx >= 0 && layerIdx < currentLayers.length - 1;
    const canMoveDown = layerIdx > 0;
    const canMergeDown = layerIdx > 0;
    const canDelete = canDeleteLayer(layer, currentLayers.length).allowed;

    openContextMenuFromEvent(e, 'layer-row', () =>
      buildLayerRowContextMenu({
        layer,
        hasMask,
        isEditingMask,
        isIsolated: isolatedLayerId === layer.id,
        hasSelection: Boolean(useToolStore.getState().selection),
        canMoveUp,
        canMoveDown,
        canMergeDown,
        canDelete,
        onEditTarget: () => exitMaskEditing(layer.id),
        onRename: () => beginRename(layer),
        onDuplicate: () => handleDuplicate(layer),
        onToggleVisibility: () => toggleLayerVisibility(layer.id),
        onToggleLock: () => toggleLayerLock(layer.id),
        onToggleIsolate: () => toggleIsolateLayer(layer.id),
        onAddWhiteMask: () => handleAddMask(layer, 'white'),
        onAddBlackMask: () => handleAddMask(layer, 'black'),
        onAddMaskFromSelection: () => handleAddMask(layer, 'selection'),
        onToggleMaskEditing: () => toggleMaskEditing(layer.id),
        onToggleMaskVisible: () => toggleMaskVisible(layer.id),
        onToggleMaskEnabled: () => toggleMaskEnabled(layer.id),
        onInvertMask: () => toggleMaskInvert(layer.id),
        onClearMaskWhite: () => resetLayerMask(layer.id, 'white'),
        onFillMaskBlack: () => resetLayerMask(layer.id, 'black'),
        onDeleteMask: () => handleDeleteMask(layer),
        onMoveUp: () => {
          if (canMoveUp) reorderLayers(layer.id, currentLayers[layerIdx + 1].id, 'above');
        },
        onMoveDown: () => {
          if (canMoveDown) reorderLayers(layer.id, currentLayers[layerIdx - 1].id, 'below');
        },
        onMergeDown: () => requestMergeDown(layer),
        onMakeOpaque: () => {
          selectLayer(layer.id);
          useEditorStore.getState().setShowAlphaOperationsDialog(true);
        },
        onClearLayerPixels: () => {
          selectLayer(layer.id);
          const res = clearSelectedLayer();
          if (!res.ok) showToast(res.reason || 'Cannot clear layer', 'error');
          else showToast(`Cleared "${layer.name}"`, 'neutral');
        },
        onDeleteLayer: () => handleDelete(layer),
      }),
    );
  };

  const handleLayerEmptyContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (shouldAllowNativeContextMenu(e.target)) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-layer-row]')) return;
    if (activeDrag || dragSessionRef.current?.started) return;
    closeLayerPopovers();
    openContextMenuFromEvent(e, 'layer-empty', () =>
      buildLayerEmptyContextMenu({
        hasBaseLayer: projectHasBase,
        canMergeVisible: visibleLayersCount >= 2,
        canFlatten: layers.length > 1,
        hasIsolated: Boolean(isolatedLayerId),
        onCreateLayer: () => createLayer(),
        onCreateAdjustment: (type) => createAdjustmentLayer(type),
        onAddBaseLayer: () => {
          const res = createBaseLayer('transparent', 'Base Skin');
          if (!res.ok) showToast(res.reason || 'Could not add Base Skin', 'error');
          else showToast('Added new Base Skin layer', 'success');
        },
        onImportSkinAsLayer: handleImportClick,
        onMergeVisible: () =>
          setConfirmAction({ kind: 'merge-visible', count: visibleLayersCount }),
        onFlattenImage: () =>
          setConfirmAction({ kind: 'flatten', count: layers.length }),
        onExitIsolation: exitIsolation,
      }),
    );
  };

  return (
    <aside
      data-testid="layer-panel"
      aria-label="Layers panel"
      className="relative flex h-full w-72 shrink-0 flex-col border-l border-[#2b303a] bg-[#16191e] text-[#e8ecf2] max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30 max-md:w-[min(18rem,88vw)] max-md:shadow-2xl md:h-auto md:self-stretch md:mb-16"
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

          <Popover open={adjustMenuOpen} onOpenChange={setAdjustMenuOpen}>
            <Tooltip open={adjustMenuOpen ? false : undefined}>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Add adjustment layer"
                    aria-expanded={adjustMenuOpen}
                    data-testid="layer-add-adjustment-btn"
                    className={cn(
                      'flex h-6 w-6 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      adjustMenuOpen
                        ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264]'
                        : 'border-transparent text-[#98a2b1] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#a3e635]',
                    )}
                  >
                    <Contrast className="h-3.5 w-3.5" />
                  </button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <TooltipLabel
                  label="New Adjustment Layer"
                  description="Non-destructive Recolor, Curves, or HSV"
                />
              </TooltipContent>
            </Tooltip>
            <PopoverContent align="end" sideOffset={6} className="w-44 p-1">
              <button
                type="button"
                data-testid="add-adjustment-recolor"
                onClick={() => {
                  setAdjustMenuOpen(false);
                  createAdjustmentLayer('recolor');
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Contrast className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>Recolor</span>
              </button>
              <button
                type="button"
                data-testid="add-adjustment-curves"
                onClick={() => {
                  setAdjustMenuOpen(false);
                  createAdjustmentLayer('curves');
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Sliders className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>RGB Curves</span>
              </button>
              <button
                type="button"
                data-testid="add-adjustment-hsv"
                onClick={() => {
                  setAdjustMenuOpen(false);
                  createAdjustmentLayer('hsv');
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Contrast className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>Hue &amp; Saturation</span>
              </button>
              <button
                type="button"
                data-testid="add-adjustment-tone"
                onClick={() => {
                  setAdjustMenuOpen(false);
                  createAdjustmentLayer('tone');
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Thermometer className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>Tone &amp; Color</span>
              </button>
            </PopoverContent>
          </Popover>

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
                data-testid="layer-stack-add-recolor-btn"
                onClick={() => {
                  setMenuOpen(false);
                  createAdjustmentLayer('recolor');
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Contrast className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>New Recolor Adjustment</span>
              </button>
              <button
                type="button"
                data-testid="layer-stack-add-curves-btn"
                onClick={() => {
                  setMenuOpen(false);
                  createAdjustmentLayer('curves');
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Sliders className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>New Curves Adjustment</span>
              </button>
              <button
                type="button"
                data-testid="layer-stack-add-hsv-btn"
                onClick={() => {
                  setMenuOpen(false);
                  createAdjustmentLayer('hsv');
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Contrast className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>New HSV Adjustment</span>
              </button>
              <button
                type="button"
                data-testid="layer-stack-add-tone-btn"
                onClick={() => {
                  setMenuOpen(false);
                  createAdjustmentLayer('tone');
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Thermometer className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>New Tone &amp; Color Adjustment</span>
              </button>
              <button
                type="button"
                data-testid="layer-stack-add-alpha-btn"
                onClick={() => {
                  setMenuOpen(false);
                  createAdjustmentLayer('alpha');
                }}
                className="studio-menu-item justify-start px-2"
              >
                <Droplet className="h-3.5 w-3.5 text-[#a3e635]" />
                <span>New Make Opaque Layer</span>
              </button>
              <div className="my-1 h-px bg-[#262b34]" />
              <button
                type="button"
                data-testid="layer-stack-adjust-colors-btn"
                disabled={
                  !selectedLayer ||
                  selectedLayer.locked ||
                  selectedLayer.type === 'adjustment'
                }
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
            {selectedLayer.type === 'adjustment' ? (
              <div className="flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-none border border-[#2f3a20] bg-[#171d14] px-2 text-[10px] font-medium text-[#a3e635]">
                <Contrast className="h-3 w-3 shrink-0" />
                <span className="truncate">Non-Destructive</span>
              </div>
            ) : (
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
            )}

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
        onContextMenu={handleLayerEmptyContextMenu}
        className="relative flex-1 space-y-1 overflow-y-auto px-1.5 py-1.5"
      >
        {displayLayers.map((layer) => {
          const isSelected = layer.id === selectedLayerId;
          const isIsolated = layer.id === isolatedLayerId;
          const isDimmedByIsolation = Boolean(isolatedLayerId) && !isIsolated;
          const isEditing = editingId === layer.id;
          const isBeingDragged = activeDrag?.layerId === layer.id;
          const hasMask = layerMasks.has(layer.id);
          const isEditingThisMask = hasMask && activeMaskLayerId === layer.id;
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
              data-layer-kind={layer.type === 'adjustment' ? 'adjustment' : 'pixel'}
              data-layer-has-mask={hasMask ? 'true' : 'false'}
              data-layer-selected={isSelected ? 'true' : 'false'}
              data-layer-editing-target={
                isEditingThisMask
                  ? 'mask'
                  : isSelected
                    ? layer.type === 'adjustment'
                      ? 'adjustment'
                      : 'pixels'
                    : 'none'
              }
              data-layer-dragging={isBeingDragged ? 'true' : 'false'}
              onPointerDown={(e) => beginRowPointerDrag(e, layer)}
              onContextMenu={(e) => handleLayerRowContextMenu(e, layer, layerIdx)}
              onClick={() => {
                if (suppressClickRef.current) return;
                selectLayer(layer.id);
              }}
              className={cn(
                'group relative flex items-center gap-1 rounded-none border px-1.5 py-1.5 transition-colors select-none touch-none',
                layer.type === 'adjustment'
                  ? isSelected
                    ? isEditingThisMask
                      ? 'border-[#a3e635]/85 bg-[#1b2220] shadow-[inset_3px_0_0_0_#e8ecf2]'
                      : 'border-[#84cc16] bg-[#1f2c1a] shadow-[inset_3px_0_0_0_#84cc16]'
                    : 'border-[#334028] bg-[#171f16]/90 shadow-[inset_2px_0_0_0_#4d7c0f] hover:border-[#4b6334] hover:bg-[#1d271a]'
                  : isSelected
                    ? isEditingThisMask
                      ? 'border-[#84cc16]/75 bg-[#1a2122] shadow-[inset_3px_0_0_0_#e8ecf2]'
                      : 'border-[#84cc16]/75 bg-[#1c2319] shadow-[inset_2px_0_0_0_#84cc16]'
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

              {/* Live Pixel Thumbnail OR Adjustment Icon + Optional Linked Mask Thumbnail */}
              <div className="flex shrink-0 items-center">
                {layer.type === 'adjustment' ? (
                  <AdjustmentThumbnail
                    layer={layer}
                    isSelected={isSelected}
                    isEditingAdjustment={isSelected && !isEditingThisMask}
                    onClick={(e) => {
                      e.stopPropagation();
                      exitMaskEditing(layer.id);
                    }}
                  />
                ) : (
                  <LayerThumbnail
                    layerId={layer.id}
                    layerName={layer.name}
                    format={format}
                    textureVersion={textureVersion}
                    hasMask={hasMask}
                    isSelected={isSelected}
                    isEditingPixels={isSelected && !isEditingThisMask}
                    onClick={(e) => {
                      e.stopPropagation();
                      exitMaskEditing(layer.id);
                    }}
                  />
                )}
                {hasMask && (
                  <>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-px w-1.5 shrink-0',
                        layer.maskEnabled === false ? 'bg-[#7f1d1d]' : 'bg-[#4d5d40]',
                      )}
                    />
                    <MaskThumbnail
                      layer={layer}
                      format={format}
                      textureVersion={textureVersion}
                      isEditingMask={isEditingThisMask}
                      onContextMenu={(e) => handleMaskContextMenu(e, layer)}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleMaskEditing(layer.id);
                      }}
                    />
                  </>
                )}
              </div>

              {/* Layer Name & Clear Kind/Mode Metadata */}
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
                    <div className="flex min-w-0 items-center gap-1">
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
                    {layer.type === 'adjustment' ? (
                      <div className="flex min-w-0 items-center gap-1 truncate font-[var(--font-mono)] text-[9px]">
                        <span
                          className={cn(
                            'truncate',
                            isEditingThisMask
                              ? 'font-semibold text-[#e8ecf2]'
                              : ADJUSTMENT_VISUALS[layer.adjustmentType ?? 'recolor'].iconColor,
                          )}
                        >
                          {isEditingThisMask
                            ? 'Editing Mask'
                            : ADJUSTMENT_VISUALS[layer.adjustmentType ?? 'recolor'].label}
                        </span>
                        {hasMask && layer.maskEnabled === false && (
                          <span className="shrink-0 text-[#f87171]">· No Mask</span>
                        )}
                        {hasMask && layer.maskInverted && layer.maskEnabled !== false && (
                          <span className="shrink-0 text-[#98a2b1]">· Inv</span>
                        )}
                      </div>
                    ) : (
                      (metaNote || isEditingThisMask || (hasMask && (layer.maskEnabled === false || layer.maskInverted))) && (
                        <div className="flex min-w-0 items-center gap-1 truncate font-[var(--font-mono)] text-[9px] text-[#7c8796]">
                          <span className={cn('truncate', isEditingThisMask && 'font-semibold text-[#e8ecf2]')}>
                            {isEditingThisMask ? 'Editing Mask' : metaNote ?? 'Masked'}
                          </span>
                          {hasMask && layer.maskEnabled === false && (
                            <span className="shrink-0 text-[#f87171]">· Off</span>
                          )}
                          {hasMask && layer.maskInverted && layer.maskEnabled !== false && (
                            <span className="shrink-0 text-[#98a2b1]">· Inv</span>
                          )}
                        </div>
                      )
                    )}
                  </>
                )}
              </div>

              {/* Lock & Context Actions (overlay on hover/focus so masked layer names stay readable) */}
              <div
                className={cn(
                  'absolute top-1/2 right-1 flex -translate-y-1/2 items-center gap-0.5 rounded-none pl-1.5 transition-opacity',
                  layer.locked || rowMenuId === layer.id
                    ? 'opacity-100'
                    : 'pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100',
                  layer.type === 'adjustment'
                    ? isSelected
                      ? isEditingThisMask
                        ? 'bg-[#1b2220]/95'
                        : 'bg-[#1f2c1a]/95'
                      : 'bg-[#171f16]/95 group-hover:bg-[#1d271a]/95'
                    : isSelected
                      ? isEditingThisMask
                        ? 'bg-[#1a2122]/95'
                        : 'bg-[#1c2319]/95'
                      : 'bg-[#1a1e24]/95 group-hover:bg-[#1f242c]/95',
                )}
              >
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
                      : 'text-[#8f98a6] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2]',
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
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-none border border-transparent text-[#8f98a6] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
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
                  <div className="my-1 h-px bg-[#262b34]" />
                  {!hasMask ? (
                    <>
                      <button
                        type="button"
                        data-testid={`layer-menu-add-white-mask-${layer.id}`}
                        onClick={() => handleAddMask(layer, 'white')}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>Add White Mask</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`layer-menu-add-black-mask-${layer.id}`}
                        onClick={() => handleAddMask(layer, 'black')}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>Add Black Mask</span>
                      </button>
                      <button
                        type="button"
                        disabled={!selection}
                        data-testid={`layer-menu-add-selection-mask-${layer.id}`}
                        onClick={() => handleAddMask(layer, 'selection')}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>Add Mask from Selection</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuId(null);
                          toggleMaskEditing(layer.id);
                        }}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>{isEditingThisMask ? 'Exit Mask Edit' : 'Edit Mask'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuId(null);
                          toggleMaskVisible(layer.id);
                        }}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>{layer.maskVisible ? 'Hide Mask Overlay' : 'View Mask'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuId(null);
                          toggleMaskEnabled(layer.id);
                        }}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>
                          {layer.maskEnabled === false ? 'Enable Mask' : 'Disable Mask'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuId(null);
                          toggleMaskInvert(layer.id);
                        }}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>Invert Mask</span>
                      </button>
                      <button
                        type="button"
                        disabled={layer.locked}
                        onClick={() => {
                          setRowMenuId(null);
                          resetLayerMask(layer.id, 'white');
                        }}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>Clear Mask (White)</span>
                      </button>
                      <button
                        type="button"
                        disabled={layer.locked}
                        onClick={() => {
                          setRowMenuId(null);
                          resetLayerMask(layer.id, 'black');
                        }}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>Fill Mask Black</span>
                      </button>
                      <button
                        type="button"
                        disabled={!selection}
                        onClick={() => handleAddMask(layer, 'selection')}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>Mask from Selection</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`layer-menu-delete-mask-${layer.id}`}
                        onClick={() => handleDeleteMask(layer)}
                        className="studio-menu-item studio-menu-item-destructive justify-start px-2 py-1"
                      >
                        <span>Delete Mask</span>
                      </button>
                    </>
                  )}
                  {layer.type !== 'adjustment' && (
                    <>
                      <div className="my-1 h-px bg-[#262b34]" />
                      <button
                        type="button"
                        disabled={layer.locked}
                        onClick={() => openColorAdjustForLayer(layer.id)}
                        className="studio-menu-item justify-start px-2 py-1"
                      >
                        <span>Adjust Colors…</span>
                      </button>
                    </>
                  )}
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

      {/* Docked Adjustment Settings Panel when an adjustment layer is selected */}
      {selectedLayer && selectedLayer.type === 'adjustment' && (
        <AdjustmentSettingsPanel layer={selectedLayer} />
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

          {/* Compact Universal Add Mask Menu */}
          <Popover open={maskMenuOpen} onOpenChange={setMaskMenuOpen}>
            <Tooltip open={maskMenuOpen ? false : undefined}>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    disabled={!selectedLayer}
                    aria-label="Add or replace layer mask"
                    aria-expanded={maskMenuOpen}
                    data-testid="layer-add-mask-btn"
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16] disabled:cursor-not-allowed disabled:opacity-35',
                      selectedHasMask
                        ? 'border-[#3c4a26] bg-[#1c2418] text-[#a3e635] hover:border-[#84cc16]'
                        : maskMenuOpen
                          ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264]'
                          : 'border-transparent text-[#98a2b1] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#a3e635]',
                    )}
                  >
                    <Scan className="h-3.5 w-3.5" />
                  </button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent side="top">
                <TooltipLabel
                  label={selectedHasMask ? 'Replace Layer Mask' : 'Add Layer Mask'}
                  description="White, black, or from 2D selection"
                />
              </TooltipContent>
            </Tooltip>
            <PopoverContent align="start" side="top" sideOffset={6} className="w-52 p-1">
              <button
                type="button"
                data-testid="add-mask-white-btn"
                onClick={() => selectedLayer && handleAddMask(selectedLayer, 'white')}
                className="studio-menu-item justify-start px-2"
              >
                <span className="h-3 w-3 shrink-0 border border-[#64748b] bg-[#f8fafc]" />
                <span>{selectedHasMask ? 'Replace with White Mask' : 'Add White Mask'}</span>
              </button>
              <button
                type="button"
                data-testid="add-mask-black-btn"
                onClick={() => selectedLayer && handleAddMask(selectedLayer, 'black')}
                className="studio-menu-item justify-start px-2"
              >
                <span className="h-3 w-3 shrink-0 border border-[#64748b] bg-[#0b0d10]" />
                <span>{selectedHasMask ? 'Replace with Black Mask' : 'Add Black Mask'}</span>
              </button>
              <button
                type="button"
                data-testid="add-mask-selection-btn"
                disabled={!selection}
                onClick={() => selectedLayer && handleAddMask(selectedLayer, 'selection')}
                className="studio-menu-item justify-start px-2"
              >
                <BoxSelect className="h-3.5 w-3.5 shrink-0 text-[#a3e635]" />
                <span>
                  {selectedHasMask ? 'Replace from Selection' : 'Add Mask from Selection'}
                </span>
              </button>
              {selectedHasMask && selectedLayer && (
                <>
                  <div className="my-1 h-px bg-[#262b34]" />
                  <button
                    type="button"
                    data-testid="delete-mask-menu-btn"
                    onClick={() => {
                      setMaskMenuOpen(false);
                      handleDeleteMask(selectedLayer);
                    }}
                    className="studio-menu-item studio-menu-item-destructive justify-start px-2"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Delete Mask</span>
                  </button>
                </>
              )}
            </PopoverContent>
          </Popover>
        </div>

        {/* Trash Bin: deletes active mask when mask-editing, otherwise deletes selected layer or drop target */}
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
                aria-label={
                  isDeletingActiveMask
                    ? `Delete mask on ${selectedLayer?.name}`
                    : 'Delete layer or drop layer here to delete'
                }
                data-testid="layer-delete-btn"
                data-trash-mode={isDeletingActiveMask ? 'mask' : 'layer'}
                data-trash-active={activeDrag?.overTrash ? 'true' : 'false'}
                data-trash-allowed={
                  activeDrag ? (activeDrag.canTrash ? 'true' : 'false') : String(selectedDeleteCheck.allowed)
                }
                onClick={() => {
                  if (!selectedLayer) return;
                  if (isDeletingActiveMask) handleDeleteMask(selectedLayer);
                  else handleDelete(selectedLayer);
                }}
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
                      : isDeletingActiveMask
                        ? 'border-[#7f1d1d]/70 bg-[#231414]/50 text-[#fca5a5] hover:border-[#ef4444] hover:bg-[#3a1616]'
                        : 'border-transparent text-[#98a2b1] hover:border-[#7f1d1d] hover:bg-[#2b1a1a] hover:text-[#f87171] disabled:cursor-not-allowed disabled:opacity-35',
                )}
              >
                {activeDrag?.overTrash && !activeDrag.canTrash ? (
                  <Ban className="h-3.5 w-3.5" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {isDraggingAny ? (
                  <span>
                    {activeDrag?.overTrash
                      ? activeDrag.canTrash
                        ? 'Drop to delete'
                        : 'Last layer'
                      : activeDrag?.canTrash
                        ? 'Trash'
                        : 'Last layer'}
                  </span>
                ) : isDeletingActiveMask ? (
                  <span className="text-[9px] font-medium">Mask</span>
                ) : null}
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" align="end">
            <TooltipLabel
              label={
                isDeletingActiveMask
                  ? 'Delete Layer Mask'
                  : selectedDeleteCheck.allowed
                    ? 'Delete Layer'
                    : selectedDeleteCheck.reason || 'Cannot delete layer'
              }
              description={
                isDeletingActiveMask
                  ? 'Removes mask without altering layer pixels'
                  : selectedDeleteCheck.allowed
                    ? 'Click or drag a layer here'
                    : undefined
              }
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
