import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Blend,
  Brush,
  CopyPlus,
  Eraser,
  Eye,
  EyeOff,
  Fingerprint,
  Frame,
  Grid2x2,
  Grid3x3,
  Hand,
  Highlighter,
  LassoSelect,
  Maximize2,
  Minus,
  MousePointerSquareDashed,
  Move,
  PaintBucket,
  Pencil,
  Pipette,
  Replace,
  SlidersHorizontal,
  Sparkles,
  Square,
  Stamp,
  SunMoon,
  Tag,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  findUVRectAt,
  getSkinUVRects,
  PART_ACCENT_COLORS,
} from '../engine/SkinUV';
import {
  applyPixelsToBuffer,
  expandWithSymmetry,
  floodFillBuffer,
  getLinePixels,
  getRectPixels,
  translateRegion,
} from '../engine/PaintingEngine';
import { cloneBuffer, getPixel, getSkinHeight, SKIN_WIDTH } from '../engine/SkinTexture';
import { hexToRgba, rgbToHex } from '../engine/colorUtils';
import {
  combineSelections,
  getBrushPreviewPixels,
  rasterizeFreehandSelection,
} from '../engine/advancedBrushes';
import { BrushStrokeSession, runGradientBrushCommit } from '../engine/brushStrokeRunner';
import { TOOL_CAPABILITIES } from '../engine/brushPresets';
import {
  TOOLS_2D_GROUPS,
  computeFitZoom2D,
  type Tool2DActionItem,
} from '../engine/workspaceTools';
import { skinBuffers, useSkinStore } from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';
import type { BodyPartId, PixelChange, SelectionRect, ToolId } from '../types/skin';
import { cn } from '../lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { PaneColorPickerButton } from './PaneColorPickerButton';
import { BrushSettingsPanel } from './BrushSettingsPanel';

const CONTINUOUS_STROKE_TOOLS = new Set<ToolId>([
  'pencil',
  'brush',
  'eraser',
  'pixelPerfect',
  'blend',
  'shading',
  'smudge',
  'clone',
  'dither',
  'texture',
  'selectFill',
  'replaceColor',
  'noise',
]);

const BODY_PART_OPTIONS: Array<{ id: BodyPartId | 'all'; label: string }> = [
  { id: 'all', label: 'All UV Parts' },
  { id: 'head', label: 'Head' },
  { id: 'body', label: 'Body' },
  { id: 'rightArm', label: 'Right Arm' },
  { id: 'leftArm', label: 'Left Arm' },
  { id: 'rightLeg', label: 'Right Leg' },
  { id: 'leftLeg', label: 'Left Leg' },
];

function getTool2DIcon(key: string): React.ReactNode {
  switch (key) {
    case 'pencil':
      return <Pencil className="h-3.5 w-3.5" />;
    case 'brush':
      return <Brush className="h-3.5 w-3.5" />;
    case 'pixelPerfect':
      return <Sparkles className="h-3.5 w-3.5" />;
    case 'eraser':
      return <Eraser className="h-3.5 w-3.5" />;
    case 'line':
      return <Minus className="h-3.5 w-3.5 -rotate-45" />;
    case 'rectangle':
      return <Square className="h-3.5 w-3.5" />;
    case 'blend':
      return <Blend className="h-3.5 w-3.5" />;
    case 'shading':
      return <SunMoon className="h-3.5 w-3.5" />;
    case 'gradient':
      return <Highlighter className="h-3.5 w-3.5" />;
    case 'replaceColor':
      return <Replace className="h-3.5 w-3.5" />;
    case 'eyedropper':
      return <Pipette className="h-3.5 w-3.5" />;
    case 'bucket':
      return <PaintBucket className="h-3.5 w-3.5" />;
    case 'dither':
      return <Grid2x2 className="h-3.5 w-3.5" />;
    case 'texture':
      return <CopyPlus className="h-3.5 w-3.5" />;
    case 'noise':
      return <SlidersHorizontal className="h-3.5 w-3.5" />;
    case 'smudge':
      return <Fingerprint className="h-3.5 w-3.5" />;
    case 'clone':
      return <Stamp className="h-3.5 w-3.5" />;
    case 'select-rect':
      return <MousePointerSquareDashed className="h-3.5 w-3.5" />;
    case 'select-freehand':
      return <LassoSelect className="h-3.5 w-3.5" />;
    case 'move':
      return <Move className="h-3.5 w-3.5" />;
    case 'selectFill':
      return <PaintBucket className="h-3.5 w-3.5" />;
    default:
      return <Pencil className="h-3.5 w-3.5" />;
  }
}

export const TextureEditor: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hoverPx, setHoverPx] = useState<{ x: number; y: number } | null>(null);
  const [shapePreview, setShapePreview] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const [lassoPreview, setLassoPreview] = useState<Array<{ x: number; y: number }> | null>(null);

  const draggingModeRef = useRef<null | 'paint' | 'pan' | 'shape' | 'gradient' | 'select' | 'move'>(null);
  const panStartRef = useRef({ mx: 0, my: 0, px: 0, py: 0 });
  const shapeStartRef = useRef({ x: 0, y: 0 });
  const lastPxRef = useRef<{ x: number; y: number } | null>(null);
  const strokeSessionRef = useRef<BrushStrokeSession | null>(null);
  const selectBeforeRef = useRef<SelectionRect | null>(null);
  const freehandPointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const moveSnapshotRef = useRef<Uint8ClampedArray | null>(null);
  const moveStartSelectionRef = useRef<SelectionRect | null>(null);
  const spaceHeldRef = useRef(false);

  const model = useSkinStore((s) => s.model);
  const format = useSkinStore((s) => s.format);
  const activeLayer = useSkinStore((s) => s.activeLayer);
  const layers = useSkinStore((s) => s.layers);
  const textureVersion = useSkinStore((s) => s.textureVersion);
  const setActiveLayer = useSkinStore((s) => s.setActiveLayer);
  const toggleLayerVisibility = useSkinStore((s) => s.toggleLayerVisibility);

  const activeTool2d = useToolStore((s) => s.activeTool2d);
  const primaryColor = useToolStore((s) => s.primaryColor);
  const secondaryColor = useToolStore((s) => s.secondaryColor);
  const toolSettings2d = useToolStore((s) => s.settingsByTool[s.activeTool2d]);
  const selectionShape2d = useToolStore((s) => s.settingsByTool.select.selectionShape);
  const mirror = useToolStore((s) => s.mirror);
  const selection = useToolStore((s) => s.selection);
  const cloneSource = useToolStore((s) => s.cloneSource);
  const clonePickingPane = useToolStore((s) => s.clonePickingPane);
  const setTool2d = useToolStore((s) => s.setTool2d);
  const setSelectionShape = useToolStore((s) => s.setSelectionShape);

  const activePane = useEditorStore((s) => s.activePane);
  const zoom = useEditorStore((s) => s.zoom2d);
  const mode2d = useEditorStore((s) => s.mode2d);
  const fit2dSeq = useEditorStore((s) => s.fit2dSeq);
  const showPixelGrid = useEditorStore((s) => s.showPixelGrid2d);
  const showRegionOutlines = useEditorStore((s) => s.showRegionOutlines2d);
  const showRegionLabels = useEditorStore((s) => s.showRegionLabels2d);
  const activeBodyPart = useEditorStore((s) => s.activeBodyPart);
  const setActivePane = useEditorStore((s) => s.setActivePane);
  const setZoom2d = useEditorStore((s) => s.setZoom2d);
  const stepZoom2d = useEditorStore((s) => s.stepZoom2d);
  const setMode2d = useEditorStore((s) => s.setMode2d);
  const requestFit2d = useEditorStore((s) => s.requestFit2d);
  const togglePixelGrid = useEditorStore((s) => s.togglePixelGrid2d);
  const toggleRegionOutlines = useEditorStore((s) => s.toggleRegionOutlines2d);
  const toggleRegionLabels = useEditorStore((s) => s.toggleRegionLabels2d);
  const setActiveBodyPart = useEditorStore((s) => s.setActiveBodyPart);

  const texHeight = getSkinHeight(format);
  const canvasW = SKIN_WIDTH * zoom;
  const canvasH = texHeight * zoom;
  const activeCap2d = TOOL_CAPABILITIES[activeTool2d];

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        spaceHeldRef.current = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceHeldRef.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Fit 2D canvas cleanly to container bounds when requested
  useEffect(() => {
    if (fit2dSeq === 0) return;
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const fitZoom = computeFitZoom2D(rect.width, rect.height, SKIN_WIDTH, texHeight);
    setZoom2d(fitZoom);
    setPan({ x: 0, y: 0 });
  }, [fit2dSeq, texHeight, setZoom2d]);

  const drawEditor = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = SKIN_WIDTH;
    const h = getSkinHeight(format);
    if (!offscreenRef.current) {
      offscreenRef.current = document.createElement('canvas');
    }
    const off = offscreenRef.current;
    if (off.width !== w || off.height !== h) {
      off.width = w;
      off.height = h;
    }
    const offCtx = off.getContext('2d')!;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Checkerboard background for true pixel transparency visualization
    const tile = Math.max(4, Math.floor(zoom / 2));
    for (let y = 0; y < canvas.height; y += tile) {
      for (let x = 0; x < canvas.width; x += tile) {
        const light = (Math.floor(x / tile) + Math.floor(y / tile)) % 2 === 0;
        ctx.fillStyle = light ? '#232830' : '#1b1f26';
        ctx.fillRect(x, y, tile, tile);
      }
    }

    ctx.imageSmoothingEnabled = false;

    const drawLayerBuffer = (buffer: Uint8ClampedArray, opacity: number) => {
      if (opacity <= 0) return;
      offCtx.clearRect(0, 0, w, h);
      offCtx.putImageData(new ImageData(new Uint8ClampedArray(buffer), w, h), 0, 0);
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.drawImage(off, 0, 0, w, h, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    };

    // Draw inactive layer gently faded so active layer stands out clearly
    const baseOp = layers.base.visible
      ? layers.base.opacity * (activeLayer === 'outer' ? 0.35 : 1)
      : 0;
    const outerOp = layers.outer.visible
      ? layers.outer.opacity * (activeLayer === 'base' ? 0.35 : 1)
      : 0;

    drawLayerBuffer(skinBuffers.base, baseOp);
    drawLayerBuffer(skinBuffers.outer, outerOp);

    // UV regions & body-part highlight
    const activeRects = getSkinUVRects(model, format, activeLayer);
    if (activeBodyPart) {
      ctx.save();
      ctx.fillStyle = 'rgba(10, 12, 16, 0.62)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      if (layers[activeLayer].visible && layers[activeLayer].opacity > 0) {
        for (const r of activeRects) {
          if (r.part !== activeBodyPart) continue;
          offCtx.clearRect(0, 0, w, h);
          offCtx.putImageData(new ImageData(new Uint8ClampedArray(skinBuffers[activeLayer]), w, h), 0, 0);
          ctx.save();
          ctx.globalAlpha = layers[activeLayer].opacity;
          ctx.drawImage(
            off,
            r.x,
            r.y,
            r.w,
            r.h,
            r.x * zoom,
            r.y * zoom,
            r.w * zoom,
            r.h * zoom,
          );
          ctx.restore();
        }
      }
    }

    // Live shape or gradient preview
    if (shapePreview && activeTool2d === 'gradient') {
      const gx0 = (shapePreview.x0 + 0.5) * zoom;
      const gy0 = (shapePreview.y0 + 0.5) * zoom;
      const gx1 = (shapePreview.x1 + 0.5) * zoom;
      const gy1 = (shapePreview.y1 + 0.5) * zoom;
      ctx.save();
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(gx0, gy0);
      ctx.lineTo(gx1, gy1);
      ctx.stroke();

      if (toolSettings2d.gradientType === 'radial') {
        const rad = Math.hypot(gx1 - gx0, gy1 - gy0);
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = '#a3e635';
        ctx.beginPath();
        ctx.arc(gx0, gy0, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.fillStyle = primaryColor;
      ctx.beginPath();
      ctx.arc(gx0, gy0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle =
        toolSettings2d.gradientColorMode === 'fgToTransparent' ? 'transparent' : secondaryColor;
      ctx.beginPath();
      ctx.arc(gx1, gy1, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (shapePreview) {
      const pts =
        activeTool2d === 'line'
          ? getLinePixels(shapePreview.x0, shapePreview.y0, shapePreview.x1, shapePreview.y1)
          : getRectPixels(
              shapePreview.x0,
              shapePreview.y0,
              shapePreview.x1,
              shapePreview.y1,
              toolSettings2d.rectFilled,
            );

      const previewColor = hexToRgba(primaryColor, 220);
      ctx.save();
      ctx.fillStyle = `rgba(${previewColor.r},${previewColor.g},${previewColor.b},${toolSettings2d.brushOpacity})`;
      const previewCtx = {
        format,
        model,
        layer: activeLayer,
        mirror,
        selection,
        bodyPartRestriction: activeBodyPart,
      };
      for (const p of pts) {
        const size = activeTool2d === 'line' ? toolSettings2d.brushSize : 1;
        const expanded = expandWithSymmetry(p.x, p.y, size, previewCtx);
        for (const ep of expanded) {
          ctx.fillRect(ep.x * zoom, ep.y * zoom, zoom, zoom);
        }
      }
      ctx.restore();
    }

    // Live freehand lasso trace
    if (lassoPreview && lassoPreview.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#a3e635';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo((lassoPreview[0].x + 0.5) * zoom, (lassoPreview[0].y + 0.5) * zoom);
      for (let i = 1; i < lassoPreview.length; i++) {
        ctx.lineTo((lassoPreview[i].x + 0.5) * zoom, (lassoPreview[i].y + 0.5) * zoom);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // Pixel grid lines
    if (showPixelGrid && zoom >= 4) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= w; x++) {
        const gx = x * zoom + 0.5;
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, canvas.height);
      }
      for (let y = 0; y <= h; y++) {
        const gy = y * zoom + 0.5;
        ctx.moveTo(0, gy);
        ctx.lineTo(canvas.width, gy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // UV region outlines & labels for active layer
    if (showRegionOutlines || showRegionLabels) {
      ctx.save();
      for (const r of activeRects) {
        const isPart = activeBodyPart === r.part;
        const stroke = PART_ACCENT_COLORS[r.part];
        if (showRegionOutlines) {
          ctx.strokeStyle = isPart ? '#a3e635' : `${stroke}88`;
          ctx.lineWidth = isPart ? 1.5 : 1;
          ctx.strokeRect(
            r.x * zoom + 0.5,
            r.y * zoom + 0.5,
            r.w * zoom - 1,
            r.h * zoom - 1,
          );
        }
        if (showRegionLabels && zoom >= 5) {
          ctx.font = `600 ${Math.max(8, Math.min(11, zoom + 1))}px sans-serif`;
          ctx.fillStyle = 'rgba(12, 14, 18, 0.78)';
          const short = r.face[0].toUpperCase();
          ctx.fillRect(r.x * zoom + 2, r.y * zoom + 2, 12, 12);
          ctx.fillStyle = '#e8ecf2';
          ctx.textBaseline = 'top';
          ctx.fillText(short, r.x * zoom + 4, r.y * zoom + 3);
        }
      }
      ctx.restore();
    }

    // Selection marquee (arbitrary pixel mask OR crisp rectangle)
    if (selection) {
      ctx.save();
      ctx.strokeStyle = '#a3e635';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      if (selection.mask) {
        const mask = selection.mask;
        ctx.fillStyle = 'rgba(163, 230, 53, 0.1)';
        ctx.beginPath();
        for (let y = selection.y; y < selection.y + selection.h; y++) {
          for (let x = selection.x; x < selection.x + selection.w; x++) {
            if (mask[y * SKIN_WIDTH + x] !== 1) continue;
            ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
            const left = x > 0 && mask[y * SKIN_WIDTH + (x - 1)] === 1;
            const right = x + 1 < SKIN_WIDTH && mask[y * SKIN_WIDTH + (x + 1)] === 1;
            const top = y > 0 && mask[(y - 1) * SKIN_WIDTH + x] === 1;
            const bottom = y + 1 < h && mask[(y + 1) * SKIN_WIDTH + x] === 1;
            if (!left) {
              ctx.moveTo(x * zoom + 0.5, y * zoom);
              ctx.lineTo(x * zoom + 0.5, (y + 1) * zoom);
            }
            if (!right) {
              ctx.moveTo((x + 1) * zoom - 0.5, y * zoom);
              ctx.lineTo((x + 1) * zoom - 0.5, (y + 1) * zoom);
            }
            if (!top) {
              ctx.moveTo(x * zoom, y * zoom + 0.5);
              ctx.lineTo((x + 1) * zoom, y * zoom + 0.5);
            }
            if (!bottom) {
              ctx.moveTo(x * zoom, (y + 1) * zoom - 0.5);
              ctx.lineTo((x + 1) * zoom, (y + 1) * zoom - 0.5);
            }
          }
        }
        ctx.stroke();
      } else {
        ctx.strokeRect(
          selection.x * zoom + 0.5,
          selection.y * zoom + 0.5,
          selection.w * zoom - 1,
          selection.h * zoom - 1,
        );
      }
      ctx.restore();
    }

    // Clone source crosshair indicator
    if (cloneSource && (activeTool2d === 'clone' || clonePickingPane === '2d')) {
      const cx = (cloneSource.x + 0.5) * zoom;
      const cy = (cloneSource.y + 0.5) * zoom;
      const r = Math.max(4, zoom * 0.55);
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.moveTo(cx - r - 3, cy);
      ctx.lineTo(cx + r + 3, cy);
      ctx.moveTo(cx, cy - r - 3);
      ctx.lineTo(cx, cy + r + 3);
      ctx.stroke();
      ctx.restore();
    }

    // Hover affected-area & pattern preview (hidden while Pan mode active)
    if (hoverPx && !draggingModeRef.current && mode2d !== 'pan') {
      const previewPixels = getBrushPreviewPixels(
        activeTool2d,
        hoverPx.x,
        hoverPx.y,
        toolSettings2d,
        {
          format,
          model,
          layer: activeLayer,
          mirror,
          selection,
          bodyPartRestriction: activeBodyPart,
        },
      );

      ctx.save();
      const accent =
        activeTool2d === 'clone' || clonePickingPane === '2d'
          ? '#38bdf8'
          : activeTool2d === 'eraser'
            ? '#f87171'
            : activeTool2d === 'shading'
              ? '#fbbf24'
              : activeTool2d === 'blend' || activeTool2d === 'smudge'
                ? '#60a5fa'
                : '#a3e635';

      for (const p of previewPixels) {
        if (activeTool2d === 'texture' || activeTool2d === 'dither' || activeTool2d === 'blend') {
          ctx.fillStyle = p.weight > 0.7 ? `${accent}44` : `${accent}20`;
          ctx.fillRect(p.x * zoom, p.y * zoom, zoom, zoom);
        }
        ctx.strokeStyle = p.x === hoverPx.x && p.y === hoverPx.y ? accent : `${accent}99`;
        ctx.lineWidth = p.x === hoverPx.x && p.y === hoverPx.y ? 1.5 : 1;
        ctx.strokeRect(p.x * zoom + 0.5, p.y * zoom + 0.5, zoom - 1, zoom - 1);
      }
      ctx.restore();
    }
  }, [
    format,
    model,
    activeLayer,
    layers,
    zoom,
    mode2d,
    showPixelGrid,
    showRegionOutlines,
    showRegionLabels,
    activeBodyPart,
    selection,
    hoverPx,
    shapePreview,
    lassoPreview,
    activeTool2d,
    primaryColor,
    secondaryColor,
    toolSettings2d,
    mirror,
    cloneSource,
    clonePickingPane,
  ]);

  useEffect(() => {
    drawEditor();
  }, [drawEditor, textureVersion]);

  const getPixelFromEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor((e.clientX - rect.left) / zoom);
    const y = Math.floor((e.clientY - rect.top) / zoom);
    if (x < 0 || y < 0 || x >= SKIN_WIDTH || y >= texHeight) return null;
    return { x, y };
  };

  const handleWellPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setActivePane('2d');
    if (e.button === 1 || e.button === 2 || spaceHeldRef.current || mode2d === 'pan') {
      if (e.target === canvasRef.current) return; // canvas handler takes care of it
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      draggingModeRef.current = 'pan';
      panStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
    }
  };

  const handleWellPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingModeRef.current === 'pan') {
      setPan({
        x: panStartRef.current.px + (e.clientX - panStartRef.current.mx),
        y: panStartRef.current.py + (e.clientY - panStartRef.current.my),
      });
    }
  };

  const handleWellPointerUp = () => {
    if (draggingModeRef.current === 'pan') {
      draggingModeRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setActivePane('2d');

    // Dedicated Pan mode, middle-click, right-click, or Space+drag pans canvas
    if (
      e.button === 1 ||
      e.button === 2 ||
      spaceHeldRef.current ||
      useEditorStore.getState().mode2d === 'pan'
    ) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      draggingModeRef.current = 'pan';
      panStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
      return;
    }

    const pt = getPixelFromEvent(e);
    if (!pt) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    const skinState = useSkinStore.getState();
    const toolState = useToolStore.getState();
    const editorState = useEditorStore.getState();
    const activeTool = toolState.activeTool2d;
    const currentSettings = toolState.settingsByTool[activeTool];
    const targetLayer = skinState.activeLayer;
    const buffer = skinBuffers[targetLayer];
    const color = hexToRgba(toolState.primaryColor, 255);

    // Clone source sampling via Alt+Click or active 2D Pick Source mode
    if (activeTool === 'clone' && (e.altKey || toolState.clonePickingPane === '2d')) {
      const uv = findUVRectAt(pt.x, pt.y, skinState.model, skinState.format, targetLayer);
      toolState.setCloneSource({
        x: pt.x,
        y: pt.y,
        layer: targetLayer,
        part: uv?.part,
        face: uv?.face,
      });
      toolState.setClonePickingPane(null);
      editorState.showToast(`2D Clone source set (${pt.x}, ${pt.y})`);
      return;
    }

    if (activeTool === 'eyedropper' || e.altKey) {
      const sample = getPixel(buffer, skinState.format, pt.x, pt.y);
      if (sample.a > 0) {
        const hex = rgbToHex(sample.r, sample.g, sample.b);
        toolState.setPrimaryColor(hex, true);
        editorState.showToast(`Sampled ${hex.toUpperCase()}`);
      }
      return;
    }

    if (activeTool === 'bucket') {
      const changes = floodFillBuffer(
        pt.x,
        pt.y,
        color,
        currentSettings.brushOpacity,
        currentSettings.bucketTolerance,
        {
          buffer,
          format: skinState.format,
          model: skinState.model,
          layer: targetLayer,
          mirror: toolState.mirror,
          selection: toolState.selection,
          bodyPartRestriction: editorState.activeBodyPart,
        },
      );
      if (changes.length > 0) {
        skinState.commitHistory('Bucket Fill', targetLayer, changes);
        skinState.bumpTextureVersion();
        toolState.addRecentColor(toolState.primaryColor);
      }
      return;
    }

    if (activeTool === 'gradient') {
      draggingModeRef.current = 'gradient';
      shapeStartRef.current = pt;
      setShapePreview({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
      return;
    }

    if (activeTool === 'line' || activeTool === 'rectangle') {
      draggingModeRef.current = 'shape';
      shapeStartRef.current = pt;
      setShapePreview({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
      return;
    }

    if (activeTool === 'select') {
      draggingModeRef.current = 'select';
      shapeStartRef.current = pt;
      const selectSettings = toolState.settingsByTool.select;
      selectBeforeRef.current =
        selectSettings.selectionCombine === 'replace' ? null : toolState.selection;
      if (selectSettings.selectionShape === 'freehand') {
        freehandPointsRef.current = [pt];
        setLassoPreview([pt]);
      } else {
        const incoming = { x: pt.x, y: pt.y, w: 1, h: 1 };
        toolState.setSelection(
          combineSelections(
            selectBeforeRef.current,
            incoming,
            selectSettings.selectionCombine,
            skinState.format,
          ),
        );
      }
      return;
    }

    if (activeTool === 'move') {
      draggingModeRef.current = 'move';
      shapeStartRef.current = pt;
      moveSnapshotRef.current = cloneBuffer(buffer);
      moveStartSelectionRef.current = toolState.selection ? { ...toolState.selection } : null;
      return;
    }

    if (activeTool === 'clone' && !toolState.cloneSource) {
      editorState.showToast('Hold Alt+Click or press Pick Source to set clone origin first');
      return;
    }

    if (activeTool === 'selectFill' && !toolState.selection) {
      editorState.showToast('Create a selection with Rectangular or Freehand Selection first');
      return;
    }

    if (!CONTINUOUS_STROKE_TOOLS.has(activeTool)) return;

    draggingModeRef.current = 'paint';
    lastPxRef.current = pt;

    const cloneBuf = toolState.cloneSource
      ? skinBuffers[toolState.cloneSource.layer]
      : null;

    const session = new BrushStrokeSession({
      tool: activeTool,
      startX: pt.x,
      startY: pt.y,
      primaryColorHex: toolState.primaryColor,
      secondaryColorHex: toolState.secondaryColor,
      settings: currentSettings,
      paintCtx: {
        buffer,
        format: skinState.format,
        model: skinState.model,
        layer: targetLayer,
        mirror: toolState.mirror,
        selection: toolState.selection,
        bodyPartRestriction: editorState.activeBodyPart,
      },
      changeMap: new Map(),
      cloneSource: toolState.cloneSource,
      cloneSourceBuffer: cloneBuf,
    });
    strokeSessionRef.current = session;

    if (session.step([pt])) {
      drawEditor();
      skinState.bumpTextureVersion();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (draggingModeRef.current === 'pan') {
      setPan({
        x: panStartRef.current.px + (e.clientX - panStartRef.current.mx),
        y: panStartRef.current.py + (e.clientY - panStartRef.current.my),
      });
      return;
    }

    const pt = getPixelFromEvent(e);
    setHoverPx(pt);

    if (!pt || !draggingModeRef.current) return;

    const skinState = useSkinStore.getState();
    const toolState = useToolStore.getState();
    const selectSettings = toolState.settingsByTool.select;

    if (draggingModeRef.current === 'shape' || draggingModeRef.current === 'gradient') {
      setShapePreview({
        x0: shapeStartRef.current.x,
        y0: shapeStartRef.current.y,
        x1: pt.x,
        y1: pt.y,
      });
      return;
    }

    if (draggingModeRef.current === 'select') {
      if (selectSettings.selectionShape === 'freehand') {
        const last = freehandPointsRef.current[freehandPointsRef.current.length - 1];
        if (!last || last.x !== pt.x || last.y !== pt.y) {
          freehandPointsRef.current.push(pt);
          setLassoPreview([...freehandPointsRef.current]);
        }
      } else {
        const x0 = shapeStartRef.current.x;
        const y0 = shapeStartRef.current.y;
        const incoming: SelectionRect = {
          x: Math.min(x0, pt.x),
          y: Math.min(y0, pt.y),
          w: Math.abs(pt.x - x0) + 1,
          h: Math.abs(pt.y - y0) + 1,
        };
        toolState.setSelection(
          combineSelections(
            selectBeforeRef.current,
            incoming,
            selectSettings.selectionCombine,
            skinState.format,
          ),
        );
      }
      return;
    }

    if (draggingModeRef.current === 'move' && moveSnapshotRef.current) {
      const dx = pt.x - shapeStartRef.current.x;
      const dy = pt.y - shapeStartRef.current.y;
      translateRegion(
        moveSnapshotRef.current,
        skinBuffers[skinState.activeLayer],
        skinState.format,
        moveStartSelectionRef.current,
        dx,
        dy,
      );
      if (moveStartSelectionRef.current) {
        toolState.setSelection({
          ...moveStartSelectionRef.current,
          x: Math.max(0, Math.min(SKIN_WIDTH - moveStartSelectionRef.current.w, moveStartSelectionRef.current.x + dx)),
          y: Math.max(0, Math.min(getSkinHeight(skinState.format) - moveStartSelectionRef.current.h, moveStartSelectionRef.current.y + dy)),
        });
      }
      drawEditor();
      skinState.bumpTextureVersion();
      return;
    }

    if (draggingModeRef.current === 'paint' && strokeSessionRef.current) {
      const prev = lastPxRef.current ?? pt;
      if (prev.x === pt.x && prev.y === pt.y) return;
      const seg = getLinePixels(prev.x, prev.y, pt.x, pt.y);
      const stepPts = seg.length > 1 ? seg.slice(1) : seg;
      lastPxRef.current = pt;
      if (strokeSessionRef.current.step(stepPts)) {
        drawEditor();
        skinState.bumpTextureVersion();
      }
    }
  };

  const handlePointerUp = () => {
    const mode = draggingModeRef.current;
    draggingModeRef.current = null;
    const skinState = useSkinStore.getState();
    const toolState = useToolStore.getState();
    const editorState = useEditorStore.getState();
    const activeTool = toolState.activeTool2d;
    const currentSettings = toolState.settingsByTool[activeTool];

    if (mode === 'paint') {
      const session = strokeSessionRef.current;
      strokeSessionRef.current = null;
      lastPxRef.current = null;
      if (session) {
        session.finish();
        const changes = session.getChanges();
        if (changes.length > 0) {
          const cap = TOOL_CAPABILITIES[activeTool];
          skinState.commitHistory(
            `${cap?.label ?? 'Brush'} Stroke`,
            skinState.activeLayer,
            changes,
          );
          skinState.bumpTextureVersion();
          if (
            activeTool !== 'eraser' &&
            activeTool !== 'blend' &&
            activeTool !== 'shading' &&
            activeTool !== 'smudge'
          ) {
            toolState.addRecentColor(toolState.primaryColor);
          }
        }
      }
    } else if (mode === 'select') {
      const selectSettings = toolState.settingsByTool.select;
      if (selectSettings.selectionShape === 'freehand' && freehandPointsRef.current.length > 0) {
        const freeSel = rasterizeFreehandSelection(freehandPointsRef.current, skinState.format);
        toolState.setSelection(
          combineSelections(
            selectBeforeRef.current,
            freeSel,
            selectSettings.selectionCombine,
            skinState.format,
          ),
        );
      }
      freehandPointsRef.current = [];
      selectBeforeRef.current = null;
      setLassoPreview(null);
    } else if (mode === 'gradient' && shapePreview) {
      const changes = runGradientBrushCommit(
        shapePreview.x0,
        shapePreview.y0,
        shapePreview.x1,
        shapePreview.y1,
        toolState.primaryColor,
        toolState.secondaryColor,
        currentSettings,
        {
          buffer: skinBuffers[skinState.activeLayer],
          format: skinState.format,
          model: skinState.model,
          layer: skinState.activeLayer,
          mirror: toolState.mirror,
          selection: toolState.selection,
          bodyPartRestriction: editorState.activeBodyPart,
        },
      );
      setShapePreview(null);
      if (changes.length > 0) {
        skinState.commitHistory('Gradient Fill', skinState.activeLayer, changes);
        skinState.bumpTextureVersion();
        toolState.addRecentColor(toolState.primaryColor);
      }
    } else if (mode === 'shape' && shapePreview) {
      const pts =
        activeTool === 'line'
          ? getLinePixels(shapePreview.x0, shapePreview.y0, shapePreview.x1, shapePreview.y1)
          : getRectPixels(
              shapePreview.x0,
              shapePreview.y0,
              shapePreview.x1,
              shapePreview.y1,
              currentSettings.rectFilled,
            );
      const ctx = {
        buffer: skinBuffers[skinState.activeLayer],
        format: skinState.format,
        model: skinState.model,
        layer: skinState.activeLayer,
        mirror: toolState.mirror,
        selection: toolState.selection,
        bodyPartRestriction: editorState.activeBodyPart,
      };
      const changeMap = new Map<number, PixelChange>();
      const color = hexToRgba(toolState.primaryColor, 255);
      for (const p of pts) {
        const size = activeTool === 'line' ? currentSettings.brushSize : 1;
        const expanded = expandWithSymmetry(p.x, p.y, size, ctx);
        applyPixelsToBuffer(expanded, color, currentSettings.brushOpacity, false, ctx, changeMap);
      }
      const changes = Array.from(changeMap.values());
      setShapePreview(null);
      if (changes.length > 0) {
        skinState.commitHistory(
          activeTool === 'line' ? 'Draw Line' : 'Draw Rectangle',
          skinState.activeLayer,
          changes,
        );
        skinState.bumpTextureVersion();
        toolState.addRecentColor(toolState.primaryColor);
      }
    } else if (mode === 'move' && moveSnapshotRef.current) {
      const buf = skinBuffers[skinState.activeLayer];
      const snap = moveSnapshotRef.current;
      const realChanges: PixelChange[] = [];
      for (let idx = 0; idx < buf.length / 4; idx++) {
        const i = idx * 4;
        if (
          snap[i] !== buf[i] ||
          snap[i + 1] !== buf[i + 1] ||
          snap[i + 2] !== buf[i + 2] ||
          snap[i + 3] !== buf[i + 3]
        ) {
          realChanges.push({
            index: idx,
            oldR: snap[i],
            oldG: snap[i + 1],
            oldB: snap[i + 2],
            oldA: snap[i + 3],
            newR: buf[i],
            newG: buf[i + 1],
            newB: buf[i + 2],
            newA: buf[i + 3],
          });
        }
      }
      moveSnapshotRef.current = null;
      moveStartSelectionRef.current = null;
      if (realChanges.length > 0) {
        skinState.commitHistory('Move Pixels', skinState.activeLayer, realChanges);
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    stepZoom2d(e.deltaY < 0 ? 1 : -1);
  };

  const handleSelect2DTool = (item: Tool2DActionItem) => {
    setActivePane('2d');
    setMode2d('tool');
    setTool2d(item.toolId);
    if (item.selectionShape) {
      setSelectionShape(item.selectionShape);
    }
  };

  const isToolItemActive = (item: Tool2DActionItem): boolean => {
    if (mode2d === 'pan') return false;
    if (activeTool2d !== item.toolId) return false;
    if (item.selectionShape) {
      return selectionShape2d === item.selectionShape;
    }
    return true;
  };

  return (
    <section
      aria-label="2D Texture Editor"
      data-pane="2d"
      data-pane-active={activePane === '2d'}
      onPointerDown={() => setActivePane('2d')}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-[#14171c] border-t lg:border-t-0 lg:border-l border-[#2b303a]"
    >
      {/* Dedicated 2D Texture Tools Bar */}
      <div
        data-toolbar="2d"
        className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-1.5 gap-y-1 border-b border-[#2b303a] bg-[#16191e] px-2 py-1"
      >
        <div className="flex flex-wrap items-center gap-1">
          {TOOLS_2D_GROUPS.map((group, gIdx) => (
            <React.Fragment key={group.id}>
              {gIdx > 0 && <div className="mx-0.5 h-4 w-px bg-[#2b303a] shrink-0" />}
              <div
                role="group"
                aria-label={`2D ${group.label} tools`}
                className="flex items-center gap-px"
              >
                {group.items.map((item) => {
                  const active = isToolItemActive(item);
                  return (
                    <Tooltip key={item.key}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          data-tool-2d={item.key}
                          onClick={() => handleSelect2DTool(item)}
                          aria-label={`2D ${item.label} (${item.shortcut})`}
                          aria-pressed={active}
                          className={cn(
                            'flex h-6 w-[22px] items-center justify-center rounded-[4px] border transition-colors',
                            active
                              ? 'border-[#84cc16]/75 bg-[#84cc16]/18 text-[#a3e635]'
                              : 'border-transparent text-[#8f98a6] hover:bg-[#242931] hover:text-[#e8ecf2]',
                          )}
                        >
                          {getTool2DIcon(item.key)}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent>
                        {item.label} ({item.shortcut})
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </React.Fragment>
          ))}
        </div>

        {/* 2D Contextual Brush Settings + Synchronized Color Picker */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                data-brush-settings-trigger="2d"
                aria-label="2D tool settings"
                aria-expanded={settingsOpen}
                title={`Configure ${activeCap2d.label} for 2D texture editing`}
                className={cn(
                  'flex h-6 items-center gap-1 rounded-[4px] border px-2 text-[10px] font-medium transition-colors whitespace-nowrap',
                  settingsOpen
                    ? 'border-[#84cc16]/70 bg-[#20261e] text-[#a3e635]'
                    : 'border-[#2b303a] bg-[#121417] text-[#c5ccd7] hover:border-[#3e4654] hover:text-[#e8ecf2]',
                )}
              >
                <SlidersHorizontal className="h-3 w-3 shrink-0" />
                <span>{activeCap2d.label}</span>
                {activeCap2d.hasSize && (
                  <span className="font-[var(--font-mono)] text-[10px] tabular-nums text-[#8f98a6]">
                    {toolSettings2d.brushSize}px
                  </span>
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="bottom"
              align="end"
              sideOffset={8}
              data-brush-settings-popover="2d"
              className="w-[272px] max-w-[calc(100vw-24px)] max-h-[70vh] overflow-y-auto p-3"
            >
              <div className="mb-2 flex items-center justify-between border-b border-[#262b34] pb-1.5">
                <span className="text-[11px] font-semibold text-[#e8ecf2]">
                  {activeCap2d.label}
                </span>
                <span className="font-[var(--font-mono)] text-[10px] uppercase tabular-nums text-[#7b8594]">
                  2D Tool
                </span>
              </div>
              <BrushSettingsPanel pane="2d" tool={activeTool2d} />
            </PopoverContent>
          </Popover>

          <PaneColorPickerButton pane="2d" side="bottom" align="end" compact />
        </div>
      </div>

      {/* 2D View Controls & Active Texture Map Sub-bar */}
      <div
        data-viewbar="2d"
        className="flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[#262b34] bg-[#13161b] px-2.5 py-1"
      >
        {/* Texture dimensions & Inner/Outer layer target */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] font-[var(--font-mono)] tabular-nums text-[#7b8594]">
            {SKIN_WIDTH}×{texHeight}
          </span>
          <div className="flex items-center gap-0.5 rounded-[4px] border border-[#2b303a] bg-[#121417] p-0.5">
            {(['base', 'outer'] as const).map((layerId) => {
              const layer = layers[layerId];
              const isSelected = activeLayer === layerId;
              return (
                <div key={layerId} className="flex items-center">
                  <button
                    type="button"
                    onClick={() => setActiveLayer(layerId)}
                    aria-pressed={isSelected}
                    title={`Edit ${layer.name} UV map`}
                    className={cn(
                      'h-5 rounded-[3px] px-1.5 text-[10px] font-medium transition-colors whitespace-nowrap',
                      isSelected
                        ? 'bg-[#262c36] text-[#a3e635]'
                        : 'text-[#8f98a6] hover:text-[#e8ecf2]',
                    )}
                  >
                    {layerId === 'base' ? 'Inner' : 'Outer'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleLayerVisibility(layerId)}
                    aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name} in 2D`}
                    aria-pressed={layer.visible}
                    className={cn(
                      'flex h-5 w-5 items-center justify-center rounded-[3px] transition-colors',
                      layer.visible ? 'text-[#a3e635]' : 'text-[#5a6270]',
                    )}
                  >
                    {layer.visible ? (
                      <Eye className="h-3 w-3" />
                    ) : (
                      <EyeOff className="h-3 w-3" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* 2D View Controls: Zoom, Fit, Pan, Pixel Grid, UV Highlight, Labels */}
        <div className="flex flex-wrap items-center gap-1 shrink-0">
          <div className="flex items-center gap-0.5 rounded-[4px] border border-[#2b303a] bg-[#121417] px-0.5 h-6">
            <button
              type="button"
              onClick={() => stepZoom2d(-1)}
              aria-label="Zoom out 2D canvas"
              title="Zoom out (-)"
              className="flex h-5 w-5 items-center justify-center rounded-[3px] text-[#8f98a6] hover:bg-[#242931] hover:text-[#e8ecf2]"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <span className="min-w-[26px] text-center font-[var(--font-mono)] text-[10px] tabular-nums text-[#98a2b1]">
              {zoom}x
            </span>
            <button
              type="button"
              onClick={() => stepZoom2d(1)}
              aria-label="Zoom in 2D canvas"
              title="Zoom in (+)"
              className="flex h-5 w-5 items-center justify-center rounded-[3px] text-[#8f98a6] hover:bg-[#242931] hover:text-[#e8ecf2]"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
          </div>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-action="fit-2d"
                onClick={requestFit2d}
                aria-label="Fit 2D texture to view"
                className="flex h-6 items-center gap-1 rounded-[4px] border border-[#2b303a] bg-[#121417] px-1.5 text-[10px] font-medium text-[#c5ccd7] hover:border-[#3e4654] hover:text-[#e8ecf2]"
              >
                <Maximize2 className="h-3 w-3" />
                <span>Fit</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>Fit texture to 2D view</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-mode-2d="pan"
                onClick={() => setMode2d(mode2d === 'pan' ? 'tool' : 'pan')}
                aria-label="Pan 2D canvas"
                aria-pressed={mode2d === 'pan'}
                className={cn(
                  'flex h-6 items-center gap-1 rounded-[4px] border px-1.5 text-[10px] font-medium transition-colors',
                  mode2d === 'pan'
                    ? 'border-[#84cc16]/60 bg-[#84cc16]/16 text-[#a3e635]'
                    : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:text-[#e8ecf2]',
                )}
              >
                <Hand className="h-3 w-3" />
                <span>Pan</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>Pan 2D canvas (or hold Space / Right-drag)</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={togglePixelGrid}
                aria-label="Toggle 2D pixel grid"
                aria-pressed={showPixelGrid}
                className={cn(
                  'flex h-6 w-6 items-center justify-center rounded-[4px] border transition-colors',
                  showPixelGrid
                    ? 'border-[#84cc16]/60 bg-[#84cc16]/16 text-[#a3e635]'
                    : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:text-[#e8ecf2]',
                )}
              >
                <Grid3x3 className="h-3 w-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Toggle 2D Pixel Grid</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleRegionOutlines}
                aria-label="Toggle UV region outlines"
                aria-pressed={showRegionOutlines}
                className={cn(
                  'flex h-6 w-6 items-center justify-center rounded-[4px] border transition-colors',
                  showRegionOutlines
                    ? 'border-[#84cc16]/60 bg-[#84cc16]/16 text-[#a3e635]'
                    : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:text-[#e8ecf2]',
                )}
              >
                <Frame className="h-3 w-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Toggle UV Region Highlighting</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleRegionLabels}
                aria-label="Toggle texture region labels"
                aria-pressed={showRegionLabels}
                className={cn(
                  'flex h-6 w-6 items-center justify-center rounded-[4px] border transition-colors',
                  showRegionLabels
                    ? 'border-[#84cc16]/60 bg-[#84cc16]/16 text-[#a3e635]'
                    : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:text-[#e8ecf2]',
                )}
              >
                <Tag className="h-3 w-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Toggle Texture Region Labels</TooltipContent>
          </Tooltip>

          <select
            aria-label="Highlight UV region by body part"
            value={activeBodyPart ?? 'all'}
            onChange={(e) => {
              const val = e.target.value;
              setActiveBodyPart(val === 'all' ? null : (val as BodyPartId));
            }}
            className="h-6 rounded-[4px] border border-[#2b303a] bg-[#121417] px-1.5 text-[10px] text-[#c5ccd7] focus:border-[#84cc16] focus:outline-none"
          >
            {BODY_PART_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Panning/Zoomable Canvas Well */}
      <div
        ref={containerRef}
        onWheel={handleWheel}
        onPointerDown={handleWellPointerDown}
        onPointerMove={handleWellPointerMove}
        onPointerUp={handleWellPointerUp}
        onPointerCancel={handleWellPointerUp}
        onContextMenu={(e) => e.preventDefault()}
        className={cn(
          'relative flex flex-1 items-center justify-center overflow-hidden bg-[#121417] select-none',
          mode2d === 'pan' && 'cursor-grab active:cursor-grabbing',
        )}
      >
        <div
          style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
          className="flex items-center justify-center"
        >
          <canvas
            ref={canvasRef}
            width={canvasW}
            height={canvasH}
            data-testid="skin-2d-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={() => {
              setHoverPx(null);
              if (draggingModeRef.current === 'paint') handlePointerUp();
            }}
            className={cn(
              'pixelated rounded-[2px] border border-[#2f3641] shadow-lg touch-none',
              mode2d === 'pan'
                ? 'cursor-grab active:cursor-grabbing'
                : 'cursor-crosshair',
            )}
            style={{ width: canvasW, height: canvasH }}
          />
        </div>

        {/* Quiet Hover Coordinate Readout */}
        {hoverPx && (
          <div className="pointer-events-none absolute bottom-2 left-2.5 font-[var(--font-mono)] text-[10px] tabular-nums text-[#8f98a6]">
            ({hoverPx.x}, {hoverPx.y})
          </div>
        )}
      </div>
    </section>
  );
};
