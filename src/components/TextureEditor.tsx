import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Blend,
  Brush,
  CopyPlus,
  Eraser,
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
  buildDeduplicatedUVBoundarySegments,
  projectUVSegmentToScreenBar,
} from '../engine/uvOverlay';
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
import {
  checkSelectedLayerEditable,
  getCompositeBuffer,
  layerBuffers,
  useSkinStore,
} from '../stores/skinStore';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';
import type { BodyPartId, PixelChange, SelectionRect, ToolId } from '../types/skin';
import { cn } from '../lib/utils';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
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
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dpr, setDpr] = useState(() =>
    typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  );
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
  const activeUvRegion = useSkinStore((s) => s.activeUvRegion);
  const selectedLayerId = useSkinStore((s) => s.selectedLayerId);
  const isolatedLayerId = useSkinStore((s) => s.isolatedLayerId);
  const layers = useSkinStore((s) => s.layers);
  const textureVersion = useSkinStore((s) => s.textureVersion);
  const setActiveUvRegion = useSkinStore((s) => s.setActiveUvRegion);

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? layers[0];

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

  // Track live devicePixelRatio changes (browser zoom / moving between displays)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let mql: MediaQueryList | null = null;
    const syncDpr = () => {
      setDpr(window.devicePixelRatio || 1);
      mql?.removeEventListener('change', syncDpr);
      mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      mql.addEventListener('change', syncDpr);
    };
    syncDpr();
    window.addEventListener('resize', syncDpr);
    return () => {
      mql?.removeEventListener('change', syncDpr);
      window.removeEventListener('resize', syncDpr);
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

    // Render cached full composited stack (respecting visibility, opacity, blend modes, and Isolated Layer Mode)
    const compositeBuf = getCompositeBuffer();
    drawLayerBuffer(compositeBuf, 1);

    // UV regions & body-part highlight
    const activeRects = getSkinUVRects(model, format, activeUvRegion);
    if (activeBodyPart) {
      ctx.save();
      ctx.fillStyle = 'rgba(10, 12, 16, 0.62)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      for (const r of activeRects) {
        if (r.part !== activeBodyPart) continue;
        offCtx.clearRect(0, 0, w, h);
        offCtx.putImageData(new ImageData(new Uint8ClampedArray(compositeBuf), w, h), 0, 0);
        ctx.save();
        ctx.globalAlpha = 1;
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
        layer: activeUvRegion,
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

    // Crisp HiDPI screen-space overlay canvas (exact 1 CSS px UV boundaries, grid, marquee, labels, cursor)
    const overlay = overlayCanvasRef.current;
    if (overlay) {
      const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
      const backingW = Math.max(1, Math.round(canvasW * safeDpr));
      const backingH = Math.max(1, Math.round(canvasH * safeDpr));
      if (overlay.width !== backingW || overlay.height !== backingH) {
        overlay.width = backingW;
        overlay.height = backingH;
      }
      const octx = overlay.getContext('2d');
      if (octx) {
        octx.setTransform(1, 0, 0, 1, 0, 0);
        octx.clearRect(0, 0, backingW, backingH);
        octx.imageSmoothingEnabled = true;

        const cssPx = Math.max(1, Math.round(safeDpr));
        const scale = zoom * safeDpr;

        // 1px screen-space pixel grid (only when zoomed in enough to read individual texels)
        if (showPixelGrid && zoom >= 4) {
          octx.save();
          octx.fillStyle = 'rgba(255, 255, 255, 0.065)';
          for (let x = 0; x <= w; x++) {
            const gx = Math.max(0, Math.min(backingW - 1, Math.round(x * scale)));
            octx.fillRect(gx, 0, 1, backingH);
          }
          for (let y = 0; y <= h; y++) {
            const gy = Math.max(0, Math.min(backingH - 1, Math.round(y * scale)));
            octx.fillRect(0, gy, backingW, 1);
          }
          octx.restore();
        }

        // Exact 1 CSS pixel deduplicated UV region boundary lines (never disappear or double-thicken)
        if (showRegionOutlines) {
          const segments = buildDeduplicatedUVBoundarySegments(
            activeRects,
            PART_ACCENT_COLORS,
            activeBodyPart,
          );
          octx.save();
          for (const seg of segments) {
            const bar = projectUVSegmentToScreenBar(seg, zoom, safeDpr, canvasW, canvasH);
            octx.fillStyle = bar.color;
            octx.fillRect(bar.x, bar.y, bar.w, bar.h);
          }
          octx.restore();
        }

        // Readable crisp UV region labels
        if (showRegionLabels && zoom >= 5) {
          octx.save();
          octx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
          octx.font = `600 ${Math.max(8, Math.min(11, zoom + 1))}px sans-serif`;
          octx.textBaseline = 'top';
          for (const r of activeRects) {
            const short = r.face[0].toUpperCase();
            octx.fillStyle = 'rgba(12, 14, 18, 0.8)';
            octx.fillRect(r.x * zoom + 2, r.y * zoom + 2, 12, 12);
            octx.fillStyle = '#e8ecf2';
            octx.fillText(short, r.x * zoom + 4, r.y * zoom + 3);
          }
          octx.restore();
        }

        // Live gradient guide line
        if (shapePreview && activeTool2d === 'gradient') {
          octx.save();
          octx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
          const gx0 = (shapePreview.x0 + 0.5) * zoom;
          const gy0 = (shapePreview.y0 + 0.5) * zoom;
          const gx1 = (shapePreview.x1 + 0.5) * zoom;
          const gy1 = (shapePreview.y1 + 0.5) * zoom;
          octx.strokeStyle = '#f8fafc';
          octx.lineWidth = 1.5;
          octx.beginPath();
          octx.moveTo(gx0, gy0);
          octx.lineTo(gx1, gy1);
          octx.stroke();

          if (toolSettings2d.gradientType === 'radial') {
            const rad = Math.hypot(gx1 - gx0, gy1 - gy0);
            octx.setLineDash([4, 3]);
            octx.strokeStyle = '#a3e635';
            octx.beginPath();
            octx.arc(gx0, gy0, rad, 0, Math.PI * 2);
            octx.stroke();
            octx.setLineDash([]);
          }

          octx.fillStyle = primaryColor;
          octx.beginPath();
          octx.arc(gx0, gy0, 4, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();

          octx.fillStyle =
            toolSettings2d.gradientColorMode === 'fgToTransparent' ? 'transparent' : secondaryColor;
          octx.beginPath();
          octx.arc(gx1, gy1, 4, 0, Math.PI * 2);
          octx.fill();
          octx.stroke();
          octx.restore();
        }

        // Live freehand lasso trace
        if (lassoPreview && lassoPreview.length > 1) {
          octx.save();
          octx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
          octx.strokeStyle = '#a3e635';
          octx.lineWidth = 1.5;
          octx.setLineDash([4, 3]);
          octx.beginPath();
          octx.moveTo((lassoPreview[0].x + 0.5) * zoom, (lassoPreview[0].y + 0.5) * zoom);
          for (let i = 1; i < lassoPreview.length; i++) {
            octx.lineTo((lassoPreview[i].x + 0.5) * zoom, (lassoPreview[i].y + 0.5) * zoom);
          }
          octx.closePath();
          octx.stroke();
          octx.restore();
        }

        // Selection marquee (arbitrary pixel mask OR crisp rectangle)
        if (selection) {
          octx.save();
          octx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
          octx.strokeStyle = '#a3e635';
          octx.lineWidth = 1.5;
          octx.setLineDash([4, 3]);
          if (selection.mask) {
            const mask = selection.mask;
            octx.fillStyle = 'rgba(163, 230, 53, 0.1)';
            octx.beginPath();
            for (let y = selection.y; y < selection.y + selection.h; y++) {
              for (let x = selection.x; x < selection.x + selection.w; x++) {
                if (mask[y * SKIN_WIDTH + x] !== 1) continue;
                octx.fillRect(x * zoom, y * zoom, zoom, zoom);
                const left = x > 0 && mask[y * SKIN_WIDTH + (x - 1)] === 1;
                const right = x + 1 < SKIN_WIDTH && mask[y * SKIN_WIDTH + (x + 1)] === 1;
                const top = y > 0 && mask[(y - 1) * SKIN_WIDTH + x] === 1;
                const bottom = y + 1 < h && mask[(y + 1) * SKIN_WIDTH + x] === 1;
                if (!left) {
                  octx.moveTo(x * zoom + 0.5, y * zoom);
                  octx.lineTo(x * zoom + 0.5, (y + 1) * zoom);
                }
                if (!right) {
                  octx.moveTo((x + 1) * zoom - 0.5, y * zoom);
                  octx.lineTo((x + 1) * zoom - 0.5, (y + 1) * zoom);
                }
                if (!top) {
                  octx.moveTo(x * zoom, y * zoom + 0.5);
                  octx.lineTo((x + 1) * zoom, y * zoom + 0.5);
                }
                if (!bottom) {
                  octx.moveTo(x * zoom, (y + 1) * zoom - 0.5);
                  octx.lineTo((x + 1) * zoom, (y + 1) * zoom - 0.5);
                }
              }
            }
            octx.stroke();
          } else {
            octx.strokeRect(
              selection.x * zoom + 0.5,
              selection.y * zoom + 0.5,
              Math.max(1, selection.w * zoom - 1),
              Math.max(1, selection.h * zoom - 1),
            );
          }
          octx.restore();
        }

        // Clone source crosshair indicator
        if (cloneSource && (activeTool2d === 'clone' || clonePickingPane === '2d')) {
          const cx = (cloneSource.x + 0.5) * zoom;
          const cy = (cloneSource.y + 0.5) * zoom;
          const r = Math.max(4, zoom * 0.55);
          octx.save();
          octx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
          octx.strokeStyle = '#38bdf8';
          octx.lineWidth = 1.5;
          octx.beginPath();
          octx.arc(cx, cy, r, 0, Math.PI * 2);
          octx.moveTo(cx - r - 3, cy);
          octx.lineTo(cx + r + 3, cy);
          octx.moveTo(cx, cy - r - 3);
          octx.lineTo(cx, cy + r + 3);
          octx.stroke();
          octx.restore();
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
              layer: activeUvRegion,
              mirror,
              selection,
              bodyPartRestriction: activeBodyPart,
            },
          );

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

          octx.save();
          for (const p of previewPixels) {
            const x0 = Math.round(p.x * scale);
            const y0 = Math.round(p.y * scale);
            const x1 = Math.round((p.x + 1) * scale);
            const y1 = Math.round((p.y + 1) * scale);
            const pw = Math.max(1, x1 - x0);
            const ph = Math.max(1, y1 - y0);
            if (activeTool2d === 'texture' || activeTool2d === 'dither' || activeTool2d === 'blend') {
              octx.fillStyle = p.weight > 0.7 ? `${accent}44` : `${accent}20`;
              octx.fillRect(x0, y0, pw, ph);
            }
            const strokeW = p.x === hoverPx.x && p.y === hoverPx.y ? cssPx : 1;
            octx.fillStyle = p.x === hoverPx.x && p.y === hoverPx.y ? accent : `${accent}aa`;
            octx.fillRect(x0, y0, pw, strokeW);
            octx.fillRect(x0, y0 + ph - strokeW, pw, strokeW);
            octx.fillRect(x0, y0, strokeW, ph);
            octx.fillRect(x0 + pw - strokeW, y0, strokeW, ph);
          }
          octx.restore();
        }
      }
    }
  }, [
    format,
    model,
    activeUvRegion,
    selectedLayerId,
    isolatedLayerId,
    layers,
    zoom,
    dpr,
    canvasW,
    canvasH,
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
    const targetLayerId = skinState.selectedLayerId;
    const uvRegion = skinState.activeUvRegion;
    const activeBuffer = layerBuffers.get(targetLayerId);
    const color = hexToRgba(toolState.primaryColor, 255);

    // Clone source sampling via Alt+Click or active 2D Pick Source mode
    if (activeTool === 'clone' && (e.altKey || toolState.clonePickingPane === '2d')) {
      const uv = findUVRectAt(pt.x, pt.y, skinState.model, skinState.format, uvRegion);
      toolState.setCloneSource({
        x: pt.x,
        y: pt.y,
        layer: uvRegion,
        layerId: targetLayerId,
        part: uv?.part,
        face: uv?.face,
      });
      toolState.setClonePickingPane(null);
      editorState.showToast(`2D Clone source set (${pt.x}, ${pt.y})`);
      return;
    }

    if (activeTool === 'eyedropper' || e.altKey) {
      const sample = getPixel(getCompositeBuffer(), skinState.format, pt.x, pt.y);
      if (sample.a > 0) {
        const hex = rgbToHex(sample.r, sample.g, sample.b);
        toolState.setPrimaryColor(hex, true);
        editorState.showToast(`Sampled ${hex.toUpperCase()}`);
      }
      return;
    }

    // Selection creation is non-destructive and always allowed
    if (activeTool !== 'select') {
      const editable = checkSelectedLayerEditable();
      if (!editable.ok) {
        editorState.showToast(editable.reason || 'Selected layer cannot be edited');
        return;
      }
      if (!activeBuffer) return;
    }

    const buffer = activeBuffer!;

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
          layer: uvRegion,
          mirror: toolState.mirror,
          selection: toolState.selection,
          bodyPartRestriction: editorState.activeBodyPart,
        },
      );
      if (changes.length > 0) {
        skinState.commitHistory('Bucket Fill', targetLayerId, changes);
        skinState.bumpTexture();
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
      ? (toolState.cloneSource.layerId
          ? layerBuffers.get(toolState.cloneSource.layerId) ?? null
          : getCompositeBuffer())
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
        layer: uvRegion,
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
      skinState.bumpTexture();
      drawEditor();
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
      const targetBuf = layerBuffers.get(skinState.selectedLayerId);
      if (!targetBuf) return;
      const dx = pt.x - shapeStartRef.current.x;
      const dy = pt.y - shapeStartRef.current.y;
      translateRegion(
        moveSnapshotRef.current,
        targetBuf,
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
      skinState.bumpTexture();
      drawEditor();
      return;
    }

    if (draggingModeRef.current === 'paint' && strokeSessionRef.current) {
      const prev = lastPxRef.current ?? pt;
      if (prev.x === pt.x && prev.y === pt.y) return;
      const seg = getLinePixels(prev.x, prev.y, pt.x, pt.y);
      const stepPts = seg.length > 1 ? seg.slice(1) : seg;
      lastPxRef.current = pt;
      if (strokeSessionRef.current.step(stepPts)) {
        skinState.bumpTexture();
        drawEditor();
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

    const activeLayerId = skinState.selectedLayerId;
    const activeBuffer = layerBuffers.get(activeLayerId);
    const uvRegion = skinState.activeUvRegion;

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
            activeLayerId,
            changes,
          );
          skinState.bumpTexture();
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
    } else if (mode === 'gradient' && shapePreview && activeBuffer) {
      const changes = runGradientBrushCommit(
        shapePreview.x0,
        shapePreview.y0,
        shapePreview.x1,
        shapePreview.y1,
        toolState.primaryColor,
        toolState.secondaryColor,
        currentSettings,
        {
          buffer: activeBuffer,
          format: skinState.format,
          model: skinState.model,
          layer: uvRegion,
          mirror: toolState.mirror,
          selection: toolState.selection,
          bodyPartRestriction: editorState.activeBodyPart,
        },
      );
      setShapePreview(null);
      if (changes.length > 0) {
        skinState.commitHistory('Gradient Fill', activeLayerId, changes);
        skinState.bumpTexture();
        toolState.addRecentColor(toolState.primaryColor);
      }
    } else if (mode === 'shape' && shapePreview && activeBuffer) {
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
        buffer: activeBuffer,
        format: skinState.format,
        model: skinState.model,
        layer: uvRegion,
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
          activeLayerId,
          changes,
        );
        skinState.bumpTexture();
        toolState.addRecentColor(toolState.primaryColor);
      }
    } else if (mode === 'move' && moveSnapshotRef.current && activeBuffer) {
      const snap = moveSnapshotRef.current;
      const realChanges: PixelChange[] = [];
      for (let idx = 0; idx < activeBuffer.length / 4; idx++) {
        const i = idx * 4;
        if (
          snap[i] !== activeBuffer[i] ||
          snap[i + 1] !== activeBuffer[i + 1] ||
          snap[i + 2] !== activeBuffer[i + 2] ||
          snap[i + 3] !== activeBuffer[i + 3]
        ) {
          realChanges.push({
            index: idx,
            oldR: snap[i],
            oldG: snap[i + 1],
            oldB: snap[i + 2],
            oldA: snap[i + 3],
            newR: activeBuffer[i],
            newG: activeBuffer[i + 1],
            newB: activeBuffer[i + 2],
            newA: activeBuffer[i + 3],
          });
        }
      }
      moveSnapshotRef.current = null;
      moveStartSelectionRef.current = null;
      if (realChanges.length > 0) {
        skinState.commitHistory('Move Pixels', activeLayerId, realChanges);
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
                      <TooltipContent side="bottom">
                        <TooltipLabel label={item.label} shortcut={item.shortcut} />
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
            <Tooltip open={settingsOpen ? false : undefined}>
              <PopoverTrigger asChild>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    data-brush-settings-trigger="2d"
                    aria-label="2D tool settings"
                    aria-expanded={settingsOpen}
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
                </TooltipTrigger>
              </PopoverTrigger>
              <TooltipContent side="bottom">
                <TooltipLabel label={`${activeCap2d.label} Settings`} description="Configure 2D texture editing options" />
              </TooltipContent>
            </Tooltip>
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
            {(['base', 'outer'] as const).map((regionId) => {
              const isSelected = activeUvRegion === regionId;
              const label = regionId === 'base' ? 'Inner UV' : 'Outer UV';
              return (
                <Tooltip key={regionId}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setActiveUvRegion(regionId)}
                      aria-pressed={isSelected}
                      className={cn(
                        'h-5 rounded-[3px] px-1.5 text-[10px] font-medium transition-colors whitespace-nowrap',
                        isSelected
                          ? 'bg-[#262c36] text-[#a3e635]'
                          : 'text-[#8f98a6] hover:text-[#e8ecf2]',
                      )}
                    >
                      {label}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    <TooltipLabel label={`Show ${regionId === 'base' ? 'Inner' : 'Outer'} UV Guides`} />
                  </TooltipContent>
                </Tooltip>
              );
            })}
            {selectedLayer && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    tabIndex={0}
                    aria-label={`Editing layer: ${selectedLayer.name}`}
                    className={cn(
                      'max-w-[96px] truncate px-1.5 text-[10px] font-medium focus:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      isolatedLayerId ? 'text-[#fbbf24]' : 'text-[#8f98a6]',
                    )}
                  >
                    {isolatedLayerId ? `Solo: ${selectedLayer.name}` : selectedLayer.name}
                  </span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <TooltipLabel
                    label={`Editing Layer: ${selectedLayer.name}`}
                    description={isolatedLayerId ? 'Isolated mode active' : undefined}
                  />
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>

        {/* 2D View Controls: Zoom, Fit, Pan, Pixel Grid, UV Highlight, Labels */}
        <div className="flex flex-wrap items-center gap-1 shrink-0">
          <div className="flex items-center gap-0.5 rounded-[4px] border border-[#2b303a] bg-[#121417] px-0.5 h-6">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => stepZoom2d(-1)}
                  aria-label="Zoom out 2D canvas"
                  className="flex h-5 w-5 items-center justify-center rounded-[3px] text-[#8f98a6] hover:bg-[#242931] hover:text-[#e8ecf2]"
                >
                  <ZoomOut className="h-3 w-3" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <TooltipLabel label="Zoom Out" shortcut="-" />
              </TooltipContent>
            </Tooltip>
            <span className="min-w-[26px] text-center font-[var(--font-mono)] text-[10px] tabular-nums text-[#98a2b1]">
              {zoom}x
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => stepZoom2d(1)}
                  aria-label="Zoom in 2D canvas"
                  className="flex h-5 w-5 items-center justify-center rounded-[3px] text-[#8f98a6] hover:bg-[#242931] hover:text-[#e8ecf2]"
                >
                  <ZoomIn className="h-3 w-3" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <TooltipLabel label="Zoom In" shortcut="+" />
              </TooltipContent>
            </Tooltip>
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
          className="relative flex items-center justify-center rounded-[2px] border border-[#2f3641] shadow-lg"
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
              'pixelated block touch-none',
              mode2d === 'pan'
                ? 'cursor-grab active:cursor-grabbing'
                : 'cursor-crosshair',
            )}
            style={{ width: canvasW, height: canvasH }}
          />
          <canvas
            ref={overlayCanvasRef}
            data-testid="skin-2d-uv-overlay"
            data-dpr={dpr}
            data-zoom={zoom}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 block"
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
