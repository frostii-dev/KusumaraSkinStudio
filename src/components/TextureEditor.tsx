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
  Grip,
  Hand,
  Highlighter,
  LassoSelect,
  Maximize2,
  Minus,
  MousePointerSquareDashed,
  Move,
  PaintBucket,
  Palette,
  Pencil,
  Pipette,
  Replace,
  Scan,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Square,
  Stamp,
  Sun,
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
import { ellipseSelectionFromRect, magicWandSelection } from '../engine/selectionOps';
import { BrushStrokeSession, runGradientBrushCommit } from '../engine/brushStrokeRunner';
import { TOOL_CAPABILITIES } from '../engine/brushPresets';
import {
  TOOLS_2D_GROUPS,
  computeFitZoom2D,
  type Tool2DActionItem,
} from '../engine/workspaceTools';
import { buildMaskVisualizationBuffer } from '../engine/adjustmentCompositor';
import {
  checkSelectedLayerEditable,
  getActivePaintTarget,
  getCompositeBuffer,
  layerBuffers,
  layerMasks,
  useSkinStore,
} from '../stores/skinStore';
import { colorPreviewBus } from '../engine/colorPreviewBus';
import { getDrawConstraintMask } from '../engine/drawConstraint';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';
import type { BodyPartId, PixelChange, SelectionRect, ToolId } from '../types/skin';
import { cn } from '../lib/utils';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { CustomSelect } from './ui/select';
import { SegmentedButton, SegmentedGroup } from './ui/segmented';
import { PaneColorPickerButton } from './PaneColorPickerButton';
import { BrushSettingsPanel } from './BrushSettingsPanel';
import { SelectionBar } from './SelectionBar';
import { SelectionTransformGizmo } from './SelectionTransformGizmo';
import {
  computeResizedTransform,
  computeRotatedTransformAngle,
  extractSelectionBoundarySegments,
  getTransformCursorForTarget,
  hitTestTransformHandle,
  type SelectionTransformState,
  type TransformHitTarget,
} from '../engine/selectionTransform';
import {
  applySelectionTransformState,
  cancelSelectionTransform,
  commitSelectionTransform,
  copyActiveSelection,
  cutActiveSelection,
  deleteActiveSelectionPixels,
  enterSelectionTransform,
  fillActiveSelectionWithFg,
  pasteFromClipboard,
  resetSelectionTransform,
  selectAllCanvas,
} from '../engine/selectionWorkflow';
import { wrapAngleDeg } from '../engine/selectionTransform';
import {
  buildCanvas2dContextMenu,
  buildToolbarContextMenu,
  buildToolButtonContextMenu,
} from '../engine/contextMenuBuilders';
import { isRightDragExceeded } from '../engine/contextMenuRegistry';
import {
  BACKGROUND_GRID_STEP_TEXELS,
  applyCheckerContrast,
  checkerTilePixels,
  grid2dRenderStyle,
  withAlpha,
} from '../engine/viewportAppearance';
import { useViewportAppearanceStore } from '../stores/viewportAppearanceStore';
import { Appearance2dPopover } from './ViewportAppearancePanels';
import { openContextMenuFromEvent, useContextMenuStore } from '../stores/contextMenuStore';
import {
  hoverSyncBus,
  normalizeOpaqueHex,
  resolve2dPixelTo3dTargets,
} from '../engine/hoverSync';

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
  'outline',
  'cluster',
  'edgeHighlight',
  'scatter',
  'paletteRemap',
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
    case 'cluster':
      return <Shapes className="h-3.5 w-3.5" />;
    case 'outline':
      return <Scan className="h-3.5 w-3.5" />;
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
    case 'edgeHighlight':
      return <Sun className="h-3.5 w-3.5" />;
    case 'gradient':
      return <Highlighter className="h-3.5 w-3.5" />;
    case 'replaceColor':
      return <Replace className="h-3.5 w-3.5" />;
    case 'paletteRemap':
      return <Palette className="h-3.5 w-3.5" />;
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
    case 'scatter':
      return <Grip className="h-3.5 w-3.5" />;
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

// Accumulated vertical wheel distance (CSS px) required for one 2D zoom step.
// A typical mouse notch is ~100px (Chrome) or 3 lines (Firefox, ~48px).
const WHEEL_ZOOM_STEP_PX = 40;

/**
 * Checkerboard pattern cache. The pattern is rebuilt only when tile size or colours change,
 * not on every redraw. Pattern colours are visual only; skin pixels are never touched.
 */
let checkerPatternCache: { key: string; ctx: CanvasRenderingContext2D; pattern: CanvasPattern } | null =
  null;

function getCheckerPattern(
  ctx: CanvasRenderingContext2D,
  tile: number,
  light: string,
  dark: string,
): CanvasPattern | null {
  const key = `${tile}|${light}|${dark}`;
  if (checkerPatternCache && checkerPatternCache.key === key && checkerPatternCache.ctx === ctx) {
    return checkerPatternCache.pattern;
  }
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = tile * 2;
  tileCanvas.height = tile * 2;
  const tctx = tileCanvas.getContext('2d');
  if (!tctx) return null;
  tctx.fillStyle = dark;
  tctx.fillRect(0, 0, tile * 2, tile * 2);
  tctx.fillStyle = light;
  tctx.fillRect(0, 0, tile, tile);
  tctx.fillRect(tile, tile, tile, tile);
  const pattern = ctx.createPattern(tileCanvas, 'repeat');
  if (!pattern) return null;
  checkerPatternCache = { key, ctx, pattern };
  return pattern;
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
  const localHoverPxRef = useRef<{ x: number; y: number } | null>(null);
  const coordReadoutRef = useRef<HTMLDivElement>(null);
  const [shapePreview, setShapePreview] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const [lassoPreview, setLassoPreview] = useState<Array<{ x: number; y: number }> | null>(null);
  const [hoveredTransformTarget, setHoveredTransformTarget] = useState<TransformHitTarget>(null);
  const [activeTransformTarget, setActiveTransformTarget] = useState<TransformHitTarget>(null);

  const draggingModeRef = useRef<
    null | 'paint' | 'pan' | 'shape' | 'gradient' | 'select' | 'move' | 'transform'
  >(null);
  const panStartRef = useRef({ mx: 0, my: 0, px: 0, py: 0 });
  const rightClickStartRef = useRef<{
    mx: number;
    my: number;
    px: number;
    py: number;
    active: boolean;
    dragged: boolean;
  }>({ mx: 0, my: 0, px: 0, py: 0, active: false, dragged: false });
  const rightDragOccurredRef = useRef(false);
  const rightDragClearTimerRef = useRef<number | null>(null);
  const rightClickWindowCleanupRef = useRef<(() => void) | null>(null);
  const shapeStartRef = useRef({ x: 0, y: 0 });
  const lastPxRef = useRef<{ x: number; y: number } | null>(null);
  const strokeSessionRef = useRef<BrushStrokeSession | null>(null);
  const strokeIsMaskRef = useRef(false);
  const strokeLayerIdRef = useRef('');
  const selectBeforeRef = useRef<SelectionRect | null>(null);
  const freehandPointsRef = useRef<Array<{ x: number; y: number }>>([]);
  const moveSnapshotRef = useRef<Uint8ClampedArray | null>(null);
  const moveStartSelectionRef = useRef<SelectionRect | null>(null);
  const transformDragRef = useRef<{
    target: Exclude<TransformHitTarget, null>;
    startPointerTexel: { x: number; y: number };
    startTransform: SelectionTransformState;
  } | null>(null);
  const marchOffsetRef = useRef(0);
  const spaceHeldRef = useRef(false);
  const scratchImageDataRef = useRef<ImageData | null>(null);

  const model = useSkinStore((s) => s.model);
  const format = useSkinStore((s) => s.format);
  const activeUvRegion = useSkinStore((s) => s.activeUvRegion);
  const selectedLayerId = useSkinStore((s) => s.selectedLayerId);
  const isolatedLayerId = useSkinStore((s) => s.isolatedLayerId);
  const activeMaskLayerId = useSkinStore((s) => s.activeMaskLayerId);
  const layers = useSkinStore((s) => s.layers);
  const textureVersion = useSkinStore((s) => s.textureVersion);
  const setActiveUvRegion = useSkinStore((s) => s.setActiveUvRegion);
  const toggleMaskEditing = useSkinStore((s) => s.toggleMaskEditing);
  const toggleMaskVisible = useSkinStore((s) => s.toggleMaskVisible);
  const toggleMaskInvert = useSkinStore((s) => s.toggleMaskInvert);

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? layers[0];
  const selectedHasMask = Boolean(selectedLayer && layerMasks.has(selectedLayer.id));
  const isMaskActive = Boolean(
    selectedLayer && activeMaskLayerId === selectedLayer.id && selectedHasMask,
  );
  const showMaskPreview = Boolean(
    selectedLayer && selectedLayer.maskVisible && selectedHasMask,
  );

  const activeTool2d = useToolStore((s) => s.activeTool2d);
  const toolSettings2d = useToolStore((s) => s.settingsByTool[s.activeTool2d]);
  const selectionShape2d = useToolStore((s) => s.settingsByTool.select.selectionShape);
  const mirror = useToolStore((s) => s.mirror);
  const selection = useToolStore((s) => s.selection);
  const transformSession = useToolStore((s) => s.transformSession);
  const cloneSource = useToolStore((s) => s.cloneSource);
  const clonePickingPane = useToolStore((s) => s.clonePickingPane);
  const setTool2d = useToolStore((s) => s.setTool2d);
  const setSelectionShape = useToolStore((s) => s.setSelectionShape);

  const activePane = useEditorStore((s) => s.activePane);
  const zoom = useEditorStore((s) => s.zoom2d);
  const mode2d = useEditorStore((s) => s.mode2d);
  const fit2dSeq = useEditorStore((s) => s.fit2dSeq);
  const showPixelGrid = useEditorStore((s) => s.showPixelGrid2d);
  const appearance2d = useViewportAppearanceStore((s) => s.appearance2d);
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

  // Wheel zoom. React attaches onWheel listeners as passive, so preventDefault() there
  // is ignored and logs a console warning. A native listener with passive: false is
  // required to suppress page scrolling/zoom while the pointer is over the 2D well.
  // Only the vertical axis zooms; horizontal wheel and trackpad swipes pass through.
  // Small deltas (trackpads) accumulate and step zoom once per WHEEL_ZOOM_STEP_PX.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let accumulated = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const pxPerUnit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      const dy = e.deltaY * pxPerUnit;
      if (accumulated !== 0 && Math.sign(accumulated) !== Math.sign(dy)) accumulated = 0;
      accumulated += dy;
      if (Math.abs(accumulated) < WHEEL_ZOOM_STEP_PX) return;
      const direction = accumulated < 0 ? 1 : -1;
      accumulated = 0;
      useEditorStore.getState().stepZoom2d(direction);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    return () => {
      rightClickWindowCleanupRef.current?.();
      if (rightDragClearTimerRef.current !== null) {
        window.clearTimeout(rightDragClearTimerRef.current);
        rightDragClearTimerRef.current = null;
      }
    };
  }, []);

  const syncCoordReadout = useCallback(
    (
      info: {
        x: number;
        y: number;
        source: '2d' | '3d';
        part?: BodyPartId | null;
      } | null,
    ) => {
      const el = coordReadoutRef.current;
      if (!el) return;
      if (!info) {
        el.style.display = 'none';
        el.textContent = '';
        delete el.dataset.hoverX;
        delete el.dataset.hoverY;
        delete el.dataset.hoverSource;
        delete el.dataset.hoverPart;
        return;
      }
      el.style.display = 'block';
      el.textContent = `(${info.x}, ${info.y})`;
      el.dataset.hoverX = String(info.x);
      el.dataset.hoverY = String(info.y);
      el.dataset.hoverSource = info.source;
      if (info.part) {
        el.dataset.hoverPart = info.part;
      } else {
        delete el.dataset.hoverPart;
      }
    },
    [],
  );

  const drawOverlayCanvas = useCallback(() => {
    const overlay = overlayCanvasRef.current;
    if (!overlay) return;

    const w = SKIN_WIDTH;
    const h = getSkinHeight(format);
    const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
    const backingW = Math.max(1, Math.round(canvasW * safeDpr));
    const backingH = Math.max(1, Math.round(canvasH * safeDpr));
    if (overlay.width !== backingW || overlay.height !== backingH) {
      overlay.width = backingW;
      overlay.height = backingH;
    }
    const octx = overlay.getContext('2d');
    if (!octx) return;

    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.globalAlpha = 1;
    octx.clearRect(0, 0, backingW, backingH);
    octx.imageSmoothingEnabled = true;

    const cssPx = Math.max(1, Math.round(safeDpr));
    const scale = zoom * safeDpr;
    const activeRects = getSkinUVRects(model, format, activeUvRegion);

    // Pixel grid on exact texel boundaries. Visibility and strength follow the zoom level.
    const gridStyle = grid2dRenderStyle(zoom, appearance2d.grid);
    if (showPixelGrid && gridStyle.visible) {
      const t = Math.max(1, Math.round(appearance2d.grid.thickness * safeDpr));
      octx.save();
      octx.fillStyle = withAlpha(
        appearance2d.grid.color,
        appearance2d.grid.opacity * gridStyle.alphaScale,
      );
      for (let x = 0; x <= w; x++) {
        const gx = Math.max(0, Math.min(backingW - t, Math.round(x * scale)));
        octx.fillRect(gx, 0, t, backingH);
      }
      for (let y = 0; y <= h; y++) {
        const gy = Math.max(0, Math.min(backingH - t, Math.round(y * scale)));
        octx.fillRect(0, gy, backingW, t);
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

      octx.fillStyle = colorPreviewBus.getCurrent() ?? useToolStore.getState().primaryColor;
      octx.beginPath();
      octx.arc(gx0, gy0, 4, 0, Math.PI * 2);
      octx.fill();
      octx.stroke();

      octx.fillStyle =
        toolSettings2d.gradientColorMode === 'fgToTransparent'
          ? 'transparent'
          : useToolStore.getState().secondaryColor;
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

    // Photoshop-style animated marching-ants selection boundary (zero interior color wash)
    if (selection) {
      const boundarySegs = extractSelectionBoundarySegments(selection, format);
      if (boundarySegs.length > 0) {
        octx.save();
        octx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
        octx.lineWidth = 1.5;
        octx.lineCap = 'butt';

        const traceBoundary = () => {
          octx.beginPath();
          for (const seg of boundarySegs) {
            if (seg.orientation === 'h') {
              const py = Math.max(
                0.75,
                Math.min(
                  canvasH - 0.75,
                  seg.coord === h ? canvasH - 0.75 : seg.coord * zoom + (seg.coord === 0 ? 0.75 : 0),
                ),
              );
              const x0 = Math.max(0, Math.min(canvasW, seg.start * zoom));
              const x1 = Math.max(0, Math.min(canvasW, seg.end * zoom));
              octx.moveTo(x0, py);
              octx.lineTo(x1, py);
            } else {
              const px = Math.max(
                0.75,
                Math.min(
                  canvasW - 0.75,
                  seg.coord === w ? canvasW - 0.75 : seg.coord * zoom + (seg.coord === 0 ? 0.75 : 0),
                ),
              );
              const y0 = Math.max(0, Math.min(canvasH, seg.start * zoom));
              const y1 = Math.max(0, Math.min(canvasH, seg.end * zoom));
              octx.moveTo(px, y0);
              octx.lineTo(px, y1);
            }
          }
        };

        // Pass 1: Dark solid contrast backing (visible on bright skins & transparent checkerboard)
        octx.strokeStyle = '#0b0e14';
        octx.setLineDash([]);
        octx.lineDashOffset = 0;
        traceBoundary();
        octx.stroke();

        // Pass 2: Bright animated marching ants
        octx.strokeStyle = '#ffffff';
        octx.setLineDash([4, 4]);
        octx.lineDashOffset = -marchOffsetRef.current;
        traceBoundary();
        octx.stroke();

        octx.restore();
      }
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

    // Synchronized Hover & Fully Opaque Brush Cursor Preview
    // Either local 2D hover OR synchronized 3D->2D hover
    const syncState = hoverSyncBus.getSnapshot();
    const isSyncedFrom3d = syncState?.source === '3d';
    const activeHoverPt = isSyncedFrom3d
      ? { x: syncState.x, y: syncState.y }
      : !draggingModeRef.current && mode2d !== 'pan'
        ? localHoverPxRef.current
        : null;

    if (activeHoverPt) {
      const toolState = useToolStore.getState();
      const previewTool = isSyncedFrom3d ? syncState.tool : activeTool2d;
      const baseSettings = toolState.settingsByTool[previewTool] ?? toolSettings2d;
      const effectiveSettings = isSyncedFrom3d
        ? { ...baseSettings, brushSize: syncState.brushSize }
        : toolSettings2d;
      const previewLayer =
        isSyncedFrom3d && syncState.target ? syncState.target.layer : activeUvRegion;

      const previewPixels = getBrushPreviewPixels(
        previewTool,
        activeHoverPt.x,
        activeHoverPt.y,
        effectiveSettings,
        {
          format,
          model,
          layer: previewLayer,
          mirror,
          selection,
          bodyPartRestriction: activeBodyPart,
          drawMask: getDrawConstraintMask(useToolStore.getState().drawConstraint, model, format, previewLayer, activeBodyPart),
        },
        isSyncedFrom3d ? (syncState.faceRect ?? undefined) : undefined,
        isSyncedFrom3d ? syncState.target?.face : undefined,
      );

      const primaryOpaque = normalizeOpaqueHex(
        isSyncedFrom3d
          ? syncState.colorHex
          : (colorPreviewBus.getCurrent() ?? toolState.primaryColor),
      );
      const secondaryOpaque = normalizeOpaqueHex(
        isSyncedFrom3d ? syncState.secondaryColorHex : toolState.secondaryColor,
      );

      const isEyedropper =
        previewTool === 'eyedropper' || (isSyncedFrom3d && syncState.toolMode === 'eyedropper');
      const isClone =
        previewTool === 'clone' || (!isSyncedFrom3d && clonePickingPane === '2d');

      const footprintFillHex =
        previewTool === 'eraser'
          ? '#ef4444'
          : isClone
            ? '#38bdf8'
            : previewTool === 'shading' || previewTool === 'edgeHighlight'
              ? '#fbbf24'
              : previewTool === 'blend' || previewTool === 'smudge'
                ? '#60a5fa'
                : previewTool === 'outline' && !effectiveSettings.outlineUseFg
                  ? normalizeOpaqueHex(effectiveSettings.outlineColor)
                  : previewTool === 'select' || previewTool === 'move' || previewTool === 'paletteRemap'
                    ? '#a3e635'
                    : primaryOpaque;

      const pixelSet = new Set<string>();
      for (const p of previewPixels) {
        pixelSet.add(`${p.x},${p.y}`);
      }

      if (!transformSession) {
        octx.save();
        octx.globalAlpha = 1;

        // 1. Solid 100% opaque color fill aligned cleanly to the pixel grid
      if (!isEyedropper) {
        for (const p of previewPixels) {
          const x0 = Math.round(p.x * scale);
          const y0 = Math.round(p.y * scale);
          const x1 = Math.round((p.x + 1) * scale);
          const y1 = Math.round((p.y + 1) * scale);
          const pw = Math.max(1, x1 - x0);
          const ph = Math.max(1, y1 - y0);

          octx.fillStyle =
            previewTool === 'dither' && p.weight < 0.7
              ? secondaryOpaque
              : footprintFillHex;
          octx.fillRect(x0, y0, pw, ph);
        }
      }

      // 2. High-contrast dual-ink perimeter contour (opaque) so preview stands out on light, dark, and identical colors
      const outerStroke = cssPx;
      for (const p of previewPixels) {
        const x0 = Math.round(p.x * scale);
        const y0 = Math.round(p.y * scale);
        const x1 = Math.round((p.x + 1) * scale);
        const y1 = Math.round((p.y + 1) * scale);
        const pw = Math.max(1, x1 - x0);
        const ph = Math.max(1, y1 - y0);
        const innerStroke = pw >= 4 && ph >= 4 ? Math.max(1, cssPx) : 0;

        const hasLeft = pixelSet.has(`${p.x - 1},${p.y}`);
        const hasRight = pixelSet.has(`${p.x + 1},${p.y}`);
        const hasTop = pixelSet.has(`${p.x},${p.y - 1}`);
        const hasBottom = pixelSet.has(`${p.x},${p.y + 1}`);

        octx.fillStyle = '#0b0e14';
        if (!hasTop) octx.fillRect(x0, y0, pw, outerStroke);
        if (!hasBottom) octx.fillRect(x0, y0 + ph - outerStroke, pw, outerStroke);
        if (!hasLeft) octx.fillRect(x0, y0, outerStroke, ph);
        if (!hasRight) octx.fillRect(x0 + pw - outerStroke, y0, outerStroke, ph);

        if (innerStroke > 0) {
          octx.fillStyle = '#f8fafc';
          if (!hasTop) {
            octx.fillRect(
              x0 + (hasLeft ? 0 : outerStroke),
              y0 + outerStroke,
              Math.max(1, pw - (hasLeft ? 0 : outerStroke) - (hasRight ? 0 : outerStroke)),
              innerStroke,
            );
          }
          if (!hasBottom) {
            octx.fillRect(
              x0 + (hasLeft ? 0 : outerStroke),
              y0 + ph - outerStroke - innerStroke,
              Math.max(1, pw - (hasLeft ? 0 : outerStroke) - (hasRight ? 0 : outerStroke)),
              innerStroke,
            );
          }
          if (!hasLeft) {
            octx.fillRect(
              x0 + outerStroke,
              y0 + (hasTop ? 0 : outerStroke),
              innerStroke,
              Math.max(1, ph - (hasTop ? 0 : outerStroke) - (hasBottom ? 0 : outerStroke)),
            );
          }
          if (!hasRight) {
            octx.fillRect(
              x0 + pw - outerStroke - innerStroke,
              y0 + (hasTop ? 0 : outerStroke),
              innerStroke,
              Math.max(1, ph - (hasTop ? 0 : outerStroke) - (hasBottom ? 0 : outerStroke)),
            );
          }
        }
      }

      // 3. When 3D->2D sync highlights a multi-pixel brush footprint, subtly mark exact raycast target pixel corner ticks
      if (isSyncedFrom3d && previewPixels.length > 1) {
        const cx0 = Math.round(activeHoverPt.x * scale);
        const cy0 = Math.round(activeHoverPt.y * scale);
        const cx1 = Math.round((activeHoverPt.x + 1) * scale);
        const cy1 = Math.round((activeHoverPt.y + 1) * scale);
        const cpw = Math.max(1, cx1 - cx0);
        const cph = Math.max(1, cy1 - cy0);
        octx.fillStyle = '#f8fafc';
        octx.fillRect(cx0, cy0, cpw, 1);
        octx.fillRect(cx0, cy0 + cph - 1, cpw, 1);
        octx.fillRect(cx0, cy0, 1, cph);
        octx.fillRect(cx0 + cpw - 1, cy0, 1, cph);
      }

        octx.restore();
      }

      const resolvedPart =
        isSyncedFrom3d
          ? syncState.target?.part ?? null
          : findUVRectAt(activeHoverPt.x, activeHoverPt.y, model, format, activeUvRegion)?.part ??
            findUVRectAt(
              activeHoverPt.x,
              activeHoverPt.y,
              model,
              format,
              activeUvRegion === 'base' ? 'outer' : 'base',
            )?.part ??
            null;

      syncCoordReadout({
        x: activeHoverPt.x,
        y: activeHoverPt.y,
        source: isSyncedFrom3d ? '3d' : '2d',
        part: resolvedPart,
      });
    } else {
      syncCoordReadout(null);
    }
  }, [
    format,
    model,
    activeUvRegion,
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
    transformSession,
    shapePreview,
    lassoPreview,
    activeTool2d,
    toolSettings2d,
    mirror,
    cloneSource,
    clonePickingPane,
    syncCoordReadout,
    appearance2d,
  ]);

  const drawBaseCanvas = useCallback(() => {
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

    // Backdrop behind transparent pixels: checkerboard (cached pattern) or solid colour
    const ap = appearance2d;
    if (ap.checker.enabled) {
      const tile = checkerTilePixels(ap.checker, zoom, dpr);
      const pattern = getCheckerPattern(
        ctx,
        tile,
        applyCheckerContrast(ap.checker.light, ap.checker.contrast),
        applyCheckerContrast(ap.checker.dark, ap.checker.contrast),
      );
      ctx.fillStyle = pattern ?? ap.background;
    } else {
      ctx.fillStyle = ap.background;
    }
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Optional background grid: faint lines every 8 texels, drawn under the texture
    if (ap.backgroundGrid) {
      const step = BACKGROUND_GRID_STEP_TEXELS * zoom * (Number.isFinite(dpr) && dpr > 0 ? dpr : 1);
      if (step >= 4) {
        ctx.save();
        ctx.fillStyle = withAlpha(ap.grid.color, 0.08);
        for (let x = step; x < canvas.width; x += step) ctx.fillRect(Math.round(x), 0, 1, canvas.height);
        for (let y = step; y < canvas.height; y += step) ctx.fillRect(0, Math.round(y), canvas.width, 1);
        ctx.restore();
      }
    }

    ctx.imageSmoothingEnabled = false;

    const drawLayerBuffer = (buffer: Uint8ClampedArray, opacity: number) => {
      if (opacity <= 0) return;
      if (
        !scratchImageDataRef.current ||
        scratchImageDataRef.current.width !== w ||
        scratchImageDataRef.current.height !== h
      ) {
        scratchImageDataRef.current = new ImageData(w, h);
      }
      scratchImageDataRef.current.data.set(buffer.subarray(0, w * h * 4));
      offCtx.putImageData(scratchImageDataRef.current, 0, 0);
      ctx.save();
      ctx.globalAlpha = opacity;
      ctx.drawImage(off, 0, 0, w, h, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    };

    // Render grayscale mask preview if enabled on any masked selected layer; otherwise full composited stack
    const compositeBuf =
      selectedLayer && selectedLayer.maskVisible && layerMasks.has(selectedLayer.id)
        ? buildMaskVisualizationBuffer(
            layerMasks.get(selectedLayer.id),
            format,
            Boolean(selectedLayer.maskInverted),
          )
        : getCompositeBuffer();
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

      ctx.fillStyle = colorPreviewBus.getCurrent() ?? useToolStore.getState().primaryColor;
      ctx.beginPath();
      ctx.arc(gx0, gy0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle =
        toolSettings2d.gradientColorMode === 'fgToTransparent'
          ? 'transparent'
          : useToolStore.getState().secondaryColor;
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

      const previewColor = hexToRgba(
        colorPreviewBus.getCurrent() ?? useToolStore.getState().primaryColor,
        220,
      );
      ctx.save();
      ctx.fillStyle = `rgba(${previewColor.r},${previewColor.g},${previewColor.b},${toolSettings2d.brushOpacity})`;
      const previewCtx = {
        format,
        model,
        layer: activeUvRegion,
        mirror,
        selection,
        bodyPartRestriction: activeBodyPart,
        drawMask: getDrawConstraintMask(useToolStore.getState().drawConstraint, model, format, activeUvRegion, activeBodyPart),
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
  }, [
    format,
    model,
    activeUvRegion,
    selectedLayerId,
    isolatedLayerId,
    selectedLayer,
    showMaskPreview,
    layers,
    zoom,
    activeBodyPart,
    selection,
    shapePreview,
    activeTool2d,
    toolSettings2d,
    mirror,
    appearance2d,
    dpr,
  ]);

  const drawEditor = useCallback(() => {
    drawBaseCanvas();
    drawOverlayCanvas();
  }, [drawBaseCanvas, drawOverlayCanvas]);

  useEffect(() => {
    drawBaseCanvas();
  }, [drawBaseCanvas, textureVersion]);

  useEffect(() => {
    drawOverlayCanvas();
  }, [drawOverlayCanvas]);

  // Animate Photoshop-style marching ants via lightweight imperative canvas redraws
  useEffect(() => {
    if (!selection && !transformSession) return;
    if (typeof window === 'undefined') return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reducedMotion) return;

    const timer = window.setInterval(() => {
      marchOffsetRef.current = (marchOffsetRef.current + 1) % 8;
      drawOverlayCanvas();
    }, 110);
    return () => window.clearInterval(timer);
  }, [selection, transformSession, drawOverlayCanvas]);

  // Cancel stale transform preview if active layer or skin format changes underneath it
  useEffect(() => {
    const activeTransform = useToolStore.getState().transformSession;
    if (!activeTransform) return;
    if (activeTransform.layerId !== selectedLayerId || activeTransform.format !== format) {
      cancelSelectionTransform();
    }
  }, [selectedLayerId, format]);

  // Imperative subscription to synchronized 2D <-> 3D hover bus (zero React re-renders)
  useEffect(() => {
    const unsub = hoverSyncBus.subscribe((state) => {
      if (state?.source !== '2d') {
        drawOverlayCanvas();
      }
    });
    return () => {
      unsub();
      hoverSyncBus.clearFromSource('2d');
    };
  }, [drawOverlayCanvas]);

  // Refresh active 2D->3D hover metadata immediately when tool, size, model, or UV region changes
  useEffect(() => {
    if (mode2d === 'pan') {
      hoverSyncBus.clearFromSource('2d');
      drawOverlayCanvas();
      return;
    }
    const pt = localHoverPxRef.current;
    if (!pt || draggingModeRef.current) return;
    const toolState = useToolStore.getState();
    const targets = resolve2dPixelTo3dTargets(pt.x, pt.y, model, format, activeUvRegion);
    const cap = TOOL_CAPABILITIES[activeTool2d];
    hoverSyncBus.setHover({
      source: '2d',
      x: pt.x,
      y: pt.y,
      target: targets[0] ?? null,
      extraTargets: targets.slice(1),
      faceRect: targets[0]?.faceRect ?? null,
      tool: activeTool2d,
      toolMode:
        activeTool2d === 'eraser'
          ? 'erase'
          : activeTool2d === 'eyedropper'
            ? 'eyedropper'
            : 'paint',
      brushSize: cap?.hasSize ? toolSettings2d.brushSize : 1,
      colorHex: normalizeOpaqueHex(colorPreviewBus.getCurrent() ?? toolState.primaryColor),
      secondaryColorHex: normalizeOpaqueHex(toolState.secondaryColor),
    });
  }, [
    activeTool2d,
    toolSettings2d.brushSize,
    model,
    format,
    activeUvRegion,
    mode2d,
    drawOverlayCanvas,
  ]);

  // Update 2D overlay cursor imperatively on live color-picker drags or committed color changes
  // without re-rendering TextureEditor or redrawing the base texture canvas.
  useEffect(() => {
    const syncColorCursor = () => {
      if (localHoverPxRef.current && !draggingModeRef.current && mode2d !== 'pan') {
        drawOverlayCanvas();
        const pt = localHoverPxRef.current;
        const toolState = useToolStore.getState();
        const targets = resolve2dPixelTo3dTargets(pt.x, pt.y, model, format, activeUvRegion);
        const cap = TOOL_CAPABILITIES[activeTool2d];
        hoverSyncBus.setHover({
          source: '2d',
          x: pt.x,
          y: pt.y,
          target: targets[0] ?? null,
          extraTargets: targets.slice(1),
          faceRect: targets[0]?.faceRect ?? null,
          tool: activeTool2d,
          toolMode:
            activeTool2d === 'eraser'
              ? 'erase'
              : activeTool2d === 'eyedropper'
                ? 'eyedropper'
                : 'paint',
          brushSize: cap?.hasSize ? toolState.settingsByTool[activeTool2d].brushSize : 1,
          colorHex: normalizeOpaqueHex(colorPreviewBus.getCurrent() ?? toolState.primaryColor),
          secondaryColorHex: normalizeOpaqueHex(toolState.secondaryColor),
        });
      }
    };
    const unsubPreview = colorPreviewBus.subscribe(syncColorCursor);
    const unsubStore = useToolStore.subscribe((state, prevState) => {
      if (
        state.primaryColor !== prevState.primaryColor ||
        state.secondaryColor !== prevState.secondaryColor
      ) {
        syncColorCursor();
      }
    });
    return () => {
      unsubPreview();
      unsubStore();
    };
  }, [activeTool2d, model, format, activeUvRegion, mode2d, drawOverlayCanvas]);

  const getPixelFromClient = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width / SKIN_WIDTH;
    const scaleY = rect.height / texHeight;
    if (scaleX <= 0 || scaleY <= 0) return null;
    const x = Math.floor((clientX - rect.left) / scaleX);
    const y = Math.floor((clientY - rect.top) / scaleY);
    if (x < 0 || y < 0 || x >= SKIN_WIDTH || y >= texHeight) return null;
    return { x, y };
  };

  const getPixelFromEvent = (e: React.PointerEvent<HTMLCanvasElement>) =>
    getPixelFromClient(e.clientX, e.clientY);

  const getContinuousTexelFromClient = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width / SKIN_WIDTH;
    const scaleY = rect.height / texHeight;
    if (scaleX <= 0 || scaleY <= 0) return null;
    return {
      x: (clientX - rect.left) / scaleX,
      y: (clientY - rect.top) / scaleY,
      cssX: clientX - rect.left,
      cssY: clientY - rect.top,
    };
  };

  const handleStartTransformDrag = (
    target: Exclude<TransformHitTarget, null>,
    e: React.PointerEvent<HTMLElement | SVGElement>,
  ) => {
    const session = useToolStore.getState().transformSession;
    if (!session) return;
    const cont = getContinuousTexelFromClient(e.clientX, e.clientY);
    if (!cont) return;

    e.preventDefault();
    try {
      containerRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without active pointer id
    }
    draggingModeRef.current = 'transform';
    setActiveTransformTarget(target);
    transformDragRef.current = {
      target,
      startPointerTexel: { x: cont.x, y: cont.y },
      startTransform: { ...session.transform },
    };
  };

  const handleTransformPointerMove = (clientX: number, clientY: number, shiftKey: boolean) => {
    const drag = transformDragRef.current;
    if (!drag) return;
    const cont = getContinuousTexelFromClient(clientX, clientY);
    if (!cont) return;

    if (drag.target === 'inside') {
      const dx = Math.round(cont.x - drag.startPointerTexel.x);
      const dy = Math.round(cont.y - drag.startPointerTexel.y);
      applySelectionTransformState({
        ...drag.startTransform,
        centerX: drag.startTransform.centerX + dx,
        centerY: drag.startTransform.centerY + dy,
      });
    } else if (drag.target === 'rotate') {
      const nextAngle = computeRotatedTransformAngle(
        drag.startTransform.centerX,
        drag.startTransform.centerY,
        drag.startPointerTexel.x,
        drag.startPointerTexel.y,
        cont.x,
        cont.y,
        drag.startTransform.angleDeg,
        shiftKey,
      );
      applySelectionTransformState({ angleDeg: nextAngle });
    } else {
      const resized = computeResizedTransform(
        drag.startTransform,
        drag.target,
        cont.x,
        cont.y,
        shiftKey,
      );
      applySelectionTransformState(resized);
    }
  };

  const beginRightClickCandidate = (clientX: number, clientY: number) => {
    rightClickWindowCleanupRef.current?.();
    if (rightDragClearTimerRef.current !== null) {
      window.clearTimeout(rightDragClearTimerRef.current);
      rightDragClearTimerRef.current = null;
    }
    rightDragOccurredRef.current = false;
    rightClickStartRef.current = {
      mx: clientX,
      my: clientY,
      px: pan.x,
      py: pan.y,
      active: true,
      dragged: false,
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onWindowMove, true);
      window.removeEventListener('pointerup', onWindowUp, true);
      window.removeEventListener('pointercancel', onWindowCancel, true);
      window.removeEventListener('blur', onWindowCancel);
      if (rightClickWindowCleanupRef.current === cleanup) {
        rightClickWindowCleanupRef.current = null;
      }
    };

    const onWindowMove = (moveEv: PointerEvent) => {
      const rc = rightClickStartRef.current;
      if (!rc.active) return;

      if (!rc.dragged) {
        if (!isRightDragExceeded(rc.mx, rc.my, moveEv.clientX, moveEv.clientY, 4)) {
          return;
        }
        rc.dragged = true;
        rightDragOccurredRef.current = true;
        draggingModeRef.current = 'pan';
        panStartRef.current = { mx: rc.mx, my: rc.my, px: rc.px, py: rc.py };
        const cm = useContextMenuStore.getState();
        if (cm.session?.source === 'canvas-2d') {
          cm.closeContextMenu();
        }
      }

      if (draggingModeRef.current === 'pan') {
        setPan({
          x: rc.px + (moveEv.clientX - rc.mx),
          y: rc.py + (moveEv.clientY - rc.my),
        });
      }
    };

    const finalizeRightDrag = () => {
      cleanup();
      const rc = rightClickStartRef.current;
      const wasDragged = rc.dragged;
      rc.active = false;
      if (wasDragged) {
        rightDragOccurredRef.current = true;
        if (draggingModeRef.current === 'pan') {
          draggingModeRef.current = null;
        }
        if (rightDragClearTimerRef.current !== null) {
          window.clearTimeout(rightDragClearTimerRef.current);
        }
        rightDragClearTimerRef.current = window.setTimeout(() => {
          rightDragOccurredRef.current = false;
          rightClickStartRef.current.dragged = false;
          rightDragClearTimerRef.current = null;
        }, 120);
      }
    };

    const onWindowUp = (upEv: PointerEvent) => {
      if (upEv.button !== 2 && (upEv.buttons & 2) !== 0) return;
      finalizeRightDrag();
    };

    const onWindowCancel = () => {
      finalizeRightDrag();
    };

    window.addEventListener('pointermove', onWindowMove, true);
    window.addEventListener('pointerup', onWindowUp, true);
    window.addEventListener('pointercancel', onWindowCancel, true);
    window.addEventListener('blur', onWindowCancel);
    rightClickWindowCleanupRef.current = cleanup;
  };

  const promoteRightDragToPan = (e: React.PointerEvent<HTMLElement>): boolean => {
    const rc = rightClickStartRef.current;
    if (!rc.active || rc.dragged) return false;
    if (!isRightDragExceeded(rc.mx, rc.my, e.clientX, e.clientY, 4)) return false;

    rc.dragged = true;
    rightDragOccurredRef.current = true;
    draggingModeRef.current = 'pan';
    panStartRef.current = { mx: rc.mx, my: rc.my, px: rc.px, py: rc.py };
    const cm = useContextMenuStore.getState();
    if (cm.session?.source === 'canvas-2d') {
      cm.closeContextMenu();
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    setPan({
      x: rc.px + (e.clientX - rc.mx),
      y: rc.py + (e.clientY - rc.my),
    });
    return true;
  };

  const handleWellPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setActivePane('2d');
    if (e.button === 2) {
      if (e.target === canvasRef.current) return; // canvas handler records it
      if (draggingModeRef.current) return;
      beginRightClickCandidate(e.clientX, e.clientY);
      return;
    }
    if (e.button === 1 || spaceHeldRef.current || mode2d === 'pan') {
      if (e.target === canvasRef.current) return; // canvas handler takes care of it
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      draggingModeRef.current = 'pan';
      panStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
    }
  };

  const handleWellPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (promoteRightDragToPan(e)) {
      return;
    }
    if (draggingModeRef.current === 'pan') {
      setPan({
        x: panStartRef.current.px + (e.clientX - panStartRef.current.mx),
        y: panStartRef.current.py + (e.clientY - panStartRef.current.my),
      });
      return;
    }
    if (draggingModeRef.current === 'transform') {
      handleTransformPointerMove(e.clientX, e.clientY, e.shiftKey);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setActivePane('2d');

    // Defer right-click pan until pointer moves > 4px so clean right-click opens context menu
    if (e.button === 2) {
      if (draggingModeRef.current) return;
      beginRightClickCandidate(e.clientX, e.clientY);
      return;
    }

    // Dedicated Pan mode, middle-click, or Space+drag pans canvas immediately
    if (
      e.button === 1 ||
      spaceHeldRef.current ||
      useEditorStore.getState().mode2d === 'pan'
    ) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      draggingModeRef.current = 'pan';
      panStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
      return;
    }

    const skinState = useSkinStore.getState();
    const toolState = useToolStore.getState();
    const editorState = useEditorStore.getState();
    const activeTool = toolState.activeTool2d;
    const currentSettings = toolState.settingsByTool[activeTool];
    const paintTarget = getActivePaintTarget();
    const targetLayerId = paintTarget?.layerId ?? skinState.selectedLayerId;
    const uvRegion = skinState.activeUvRegion;
    const activeBuffer = paintTarget?.buffer ?? layerBuffers.get(targetLayerId);
    const targetIsMask = Boolean(paintTarget?.isMask);
    const color = hexToRgba(toolState.primaryColor, 255);

    // Interactive transform hit-test when transform handles/box are active
    if (toolState.transformSession) {
      const cont = getContinuousTexelFromClient(e.clientX, e.clientY);
      const hit = cont
        ? hitTestTransformHandle(
            cont.cssX,
            cont.cssY,
            toolState.transformSession.transform,
            editorState.zoom2d,
          )
        : null;
      if (hit) {
        handleStartTransformDrag(hit, e);
        return;
      }
      commitSelectionTransform();
      if (activeTool !== 'select') {
        return;
      }
    }

    const pt = getPixelFromEvent(e);
    if (!pt) return;

    e.currentTarget.setPointerCapture(e.pointerId);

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
          drawMask: getDrawConstraintMask(useToolStore.getState().drawConstraint, skinState.model, skinState.format, uvRegion, editorState.activeBodyPart),
        },
      );
      if (changes.length > 0) {
        skinState.commitHistory(
          targetIsMask ? 'Mask Bucket Fill' : 'Bucket Fill',
          targetLayerId,
          changes,
          targetIsMask,
        );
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

    if (activeTool === 'select' && toolState.settingsByTool.select.selectionShape === 'wand') {
      // Magic Wand is a single click: select matching colors on the active layer
      const wandSettings = toolState.settingsByTool.select;
      const wandBuf = layerBuffers.get(skinState.selectedLayerId);
      const wandSel = wandBuf
        ? magicWandSelection(
            wandBuf,
            skinState.format,
            pt.x,
            pt.y,
            wandSettings.wandTolerance,
            wandSettings.wandContiguous,
          )
        : null;
      const wandBefore = wandSettings.selectionCombine === 'replace' ? null : toolState.selection;
      toolState.setSelection(
        combineSelections(wandBefore, wandSel, wandSettings.selectionCombine, skinState.format),
      );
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
      if (toolState.selection) {
        if (enterSelectionTransform()) {
          handleStartTransformDrag('inside', e);
        }
        return;
      }
      draggingModeRef.current = 'move';
      shapeStartRef.current = pt;
      moveSnapshotRef.current = cloneBuffer(buffer);
      moveStartSelectionRef.current = null;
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
    strokeLayerIdRef.current = targetLayerId;
    strokeIsMaskRef.current = targetIsMask;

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
        drawMask: getDrawConstraintMask(useToolStore.getState().drawConstraint, skinState.model, skinState.format, uvRegion, editorState.activeBodyPart),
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
    if (promoteRightDragToPan(e)) {
      return;
    }

    if (draggingModeRef.current === 'pan') {
      setPan({
        x: panStartRef.current.px + (e.clientX - panStartRef.current.mx),
        y: panStartRef.current.py + (e.clientY - panStartRef.current.my),
      });
      return;
    }

    if (draggingModeRef.current === 'transform') {
      handleTransformPointerMove(e.clientX, e.clientY, e.shiftKey);
      return;
    }

    const pt = getPixelFromEvent(e);
    const prevHover = localHoverPxRef.current;
    const hoverChanged =
      (prevHover === null && pt !== null) ||
      (prevHover !== null && pt === null) ||
      (prevHover !== null && pt !== null && (prevHover.x !== pt.x || prevHover.y !== pt.y));

    localHoverPxRef.current = pt;

    const skinState = useSkinStore.getState();
    const toolState = useToolStore.getState();
    const editorState = useEditorStore.getState();

    if (!draggingModeRef.current && toolState.transformSession && editorState.mode2d !== 'pan') {
      const cont = getContinuousTexelFromClient(e.clientX, e.clientY);
      const hit = cont
        ? hitTestTransformHandle(
            cont.cssX,
            cont.cssY,
            toolState.transformSession.transform,
            editorState.zoom2d,
          )
        : null;
      setHoveredTransformTarget((prev) => (prev === hit ? prev : hit));
    } else if (hoveredTransformTarget !== null && !draggingModeRef.current) {
      setHoveredTransformTarget(null);
    }

    if (!draggingModeRef.current && editorState.mode2d !== 'pan') {
      if (pt) {
        const activeTool = toolState.activeTool2d;
        const cap = TOOL_CAPABILITIES[activeTool];
        const settings = toolState.settingsByTool[activeTool];
        const targets = resolve2dPixelTo3dTargets(
          pt.x,
          pt.y,
          skinState.model,
          skinState.format,
          skinState.activeUvRegion,
        );
        hoverSyncBus.setHover({
          source: '2d',
          x: pt.x,
          y: pt.y,
          target: targets[0] ?? null,
          extraTargets: targets.slice(1),
          faceRect: targets[0]?.faceRect ?? null,
          tool: activeTool,
          toolMode:
            activeTool === 'eraser'
              ? 'erase'
              : activeTool === 'eyedropper'
                ? 'eyedropper'
                : 'paint',
          brushSize: cap?.hasSize ? settings.brushSize : 1,
          colorHex: normalizeOpaqueHex(toolState.primaryColor),
          secondaryColorHex: normalizeOpaqueHex(toolState.secondaryColor),
        });
      } else {
        hoverSyncBus.clearFromSource('2d');
      }
      if (hoverChanged || hoverSyncBus.getSnapshot()?.source === '3d') {
        drawOverlayCanvas();
      }
    } else if (hoverChanged) {
      hoverSyncBus.clearFromSource('2d');
      drawOverlayCanvas();
    }

    if (!pt || !draggingModeRef.current) return;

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
        const dragRect = {
          x: Math.min(x0, pt.x),
          y: Math.min(y0, pt.y),
          w: Math.abs(pt.x - x0) + 1,
          h: Math.abs(pt.y - y0) + 1,
        };
        const incoming: SelectionRect | null =
          selectSettings.selectionShape === 'ellipse'
            ? ellipseSelectionFromRect(dragRect, skinState.format)
            : dragRect;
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
      const target = getActivePaintTarget();
      const targetBuf = target?.buffer ?? layerBuffers.get(skinState.selectedLayerId);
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

  const handlePointerUp = (e?: React.PointerEvent<HTMLElement>) => {
    if (rightClickStartRef.current.active) {
      rightClickStartRef.current.active = false;
      if (rightClickStartRef.current.dragged) {
        rightDragClearTimerRef.current = window.setTimeout(() => {
          rightDragOccurredRef.current = false;
          rightDragClearTimerRef.current = null;
        }, 120);
      }
    }
    const mode = draggingModeRef.current;
    if (!mode) return;
    if (e && e.currentTarget?.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }
    draggingModeRef.current = null;
    if (mode === 'transform') {
      transformDragRef.current = null;
      setActiveTransformTarget(null);
      return;
    }
    const skinState = useSkinStore.getState();
    const toolState = useToolStore.getState();
    const editorState = useEditorStore.getState();
    const activeTool = toolState.activeTool2d;
    const currentSettings = toolState.settingsByTool[activeTool];

    const paintTarget = getActivePaintTarget();
    const activeLayerId = strokeLayerIdRef.current || paintTarget?.layerId || skinState.selectedLayerId;
    const activeBuffer = paintTarget?.buffer ?? layerBuffers.get(activeLayerId);
    const activeIsMask = mode === 'paint' ? strokeIsMaskRef.current : Boolean(paintTarget?.isMask);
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
            `${activeIsMask ? 'Mask ' : ''}${cap?.label ?? 'Brush'} Stroke`,
            activeLayerId,
            changes,
            activeIsMask,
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
          drawMask: getDrawConstraintMask(useToolStore.getState().drawConstraint, skinState.model, skinState.format, uvRegion, editorState.activeBodyPart),
        },
      );
      setShapePreview(null);
      if (changes.length > 0) {
        skinState.commitHistory(
          activeIsMask ? 'Mask Gradient Fill' : 'Gradient Fill',
          activeLayerId,
          changes,
          activeIsMask,
        );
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
        drawMask: getDrawConstraintMask(useToolStore.getState().drawConstraint, skinState.model, skinState.format, uvRegion, editorState.activeBodyPart),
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
          activeTool === 'line'
            ? (activeIsMask ? 'Mask Draw Line' : 'Draw Line')
            : (activeIsMask ? 'Mask Draw Rectangle' : 'Draw Rectangle'),
          activeLayerId,
          changes,
          activeIsMask,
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
        skinState.commitHistory(
          activeIsMask ? 'Move Mask Pixels' : 'Move Pixels',
          activeLayerId,
          realChanges,
          activeIsMask,
        );
      }
    }
  };

  const handleSelect2DTool = (item: Tool2DActionItem) => {
    if (useToolStore.getState().transformSession && item.toolId !== 'move') {
      commitSelectionTransform();
    }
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

  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const wasDragged = rightDragOccurredRef.current || rightClickStartRef.current.dragged;
    if (wasDragged) {
      rightClickStartRef.current.active = false;
      rightClickStartRef.current.dragged = false;
      rightDragOccurredRef.current = false;
      return;
    }

    if (draggingModeRef.current && draggingModeRef.current !== 'pan') return;

    const pt = getPixelFromClient(e.clientX, e.clientY);
    openContextMenuFromEvent(e, 'canvas-2d', () => {
      const skin = useSkinStore.getState();
      const tool = useToolStore.getState();
      const ed = useEditorStore.getState();
      const layer = skin.layers.find((l) => l.id === skin.selectedLayerId) ?? skin.layers[0];
      const isMaskEditing = Boolean(
        layer && skin.activeMaskLayerId === layer.id && layerMasks.has(layer.id),
      );
      const uvFace = pt
        ? (findUVRectAt(pt.x, pt.y, skin.model, skin.format, skin.activeUvRegion) ??
            findUVRectAt(
              pt.x,
              pt.y,
              skin.model,
              skin.format,
              skin.activeUvRegion === 'base' ? 'outer' : 'base',
            ))
        : null;
      const sample = pt ? getPixel(getCompositeBuffer(), skin.format, pt.x, pt.y) : null;
      const sampleHex = sample && sample.a > 0 ? rgbToHex(sample.r, sample.g, sample.b) : null;

      return buildCanvas2dContextMenu({
        hasSelection: Boolean(tool.selection || tool.transformSession),
        hasClipboard: Boolean(tool.clipboard),
        isTransforming: Boolean(tool.transformSession),
        hasTransformSession: Boolean(tool.transformSession),
        isLocked: Boolean(layer?.locked),
        isAdjustment: layer?.type === 'adjustment',
        isMaskEditing,
        hasMask: Boolean(layer && layerMasks.has(layer.id)),
        canUndo: skin.undoCount > 0,
        canRedo: skin.redoCount > 0,
        hasOpaqueSample: Boolean(sampleHex),
        sampleHex,
        uvFaceLabel: uvFace ? `${uvFace.part} ${uvFace.face}` : null,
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
        onSelectUvFace: () => {
          if (!uvFace) return;
          if (useToolStore.getState().transformSession) commitSelectionTransform();
          useToolStore.getState().setSelection({
            x: uvFace.x,
            y: uvFace.y,
            w: uvFace.w,
            h: uvFace.h,
          });
          ed.setMode2d('tool');
        },
        onFillSelection: () => fillActiveSelectionWithFg(),
        onAddMaskFromSelection: () => {
          if (!layer || !tool.selection) return;
          const res = skin.addLayerMask(layer.id, 'selection', tool.selection);
          if (!res.ok) ed.showToast(res.reason || 'Could not add mask', 'error');
          else ed.showToast(`Created mask from selection on "${layer.name}"`, 'success');
        },
        onDeselect: () => {
          if (useToolStore.getState().transformSession) cancelSelectionTransform();
          useToolStore.getState().setSelection(null);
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
        onSampleColor: () => {
          if (!sampleHex) return;
          tool.setPrimaryColor(sampleHex, true);
          ed.showToast(`Sampled ${sampleHex.toUpperCase()}`);
        },
        onUndo: () => skin.undo(),
        onRedo: () => skin.redo(),
        onFitView: () => ed.requestFit2d(),
        onResetPan: () => setPan({ x: 0, y: 0 }),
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

  const handle2dToolbarContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    openContextMenuFromEvent(e, 'toolbar-2d', () => {
      const tool = useToolStore.getState();
      const ed = useEditorStore.getState();
      return buildToolbarContextMenu({
        kind: '2d',
        toolLabel: TOOL_CAPABILITIES[tool.activeTool2d]?.label ?? 'Tool',
        mirrorEnabled: tool.mirror.enabled,
        onOpenToolSettings: () => setSettingsOpen(true),
        onResetCurrentTool: () => tool.restoreDefaultToolSettings(tool.activeTool2d, '2d'),
        onSwapColors: () => tool.swapColors(),
        onToggleMirror: () => tool.toggleMirror(),
        onResetPaneView: () => ed.requestFit2d(),
      });
    });
  };

  const handle2dToolButtonContextMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    item: Tool2DActionItem,
  ) => {
    openContextMenuFromEvent(e, `tool-2d-${item.key}`, () => {
      const tool = useToolStore.getState();
      const active = isToolItemActive(item);
      return buildToolButtonContextMenu({
        pane: '2d',
        tool: item.toolId,
        toolLabel: item.label,
        shortcut: item.shortcut,
        isSelected: active,
        mirror: tool.mirror,
        presets: tool.brushPresets,
        activePresetId: tool.activePresetIdByPane['2d'],
        selection: tool.selection,
        onSelectTool: () => handleSelect2DTool(item),
        onOpenSettings: () => {
          handleSelect2DTool(item);
          setSettingsOpen(true);
        },
        onResetToolSettings: () => tool.restoreDefaultToolSettings(item.toolId, '2d'),
        onToggleMirror: () => tool.toggleMirror(),
        onApplyPreset: (presetId) => tool.applyBrushPreset(presetId, '2d'),
        onSelectAll: () => selectAllCanvas(),
        onDeselect: () => {
          if (useToolStore.getState().transformSession) cancelSelectionTransform();
          useToolStore.getState().setSelection(null);
        },
        onToggleTextureFlipH: () =>
          tool.setTextureFlipH(!tool.settingsByTool.texture.textureFlipH),
        onToggleTextureFlipV: () =>
          tool.setTextureFlipV(!tool.settingsByTool.texture.textureFlipV),
      });
    });
  };

  return (
    <section
      aria-label="2D Texture Editor"
      data-pane="2d"
      data-pane-active={activePane === '2d'}
      onPointerDown={() => setActivePane('2d')}
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-[#14171c]"
    >
      {/* Dedicated 2D Texture Tools Bar */}
      <div
        data-toolbar="2d"
        onContextMenu={handle2dToolbarContextMenu}
        className="flex min-h-[5.6rem] shrink-0 flex-wrap content-center items-center justify-between gap-x-2 gap-y-1 border-b border-[#2b303a] bg-[#16191e] px-2.5 py-1"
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
                          onContextMenu={(e) => handle2dToolButtonContextMenu(e, item)}
                          aria-label={item.shortcut ? `2D ${item.label} (${item.shortcut})` : `2D ${item.label}`}
                          aria-pressed={active}
                          className={cn(
                            'flex h-6 w-[22px] items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                            active
                              ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                              : 'border-transparent text-[#8f98a6] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2]',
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
                      'flex h-6 items-center gap-1 rounded-none border px-2 text-[10px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      settingsOpen
                        ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                        : 'border-[#2b303a] bg-[#121417] text-[#c5ccd7] hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2]',
                    )}
                  >
                    <SlidersHorizontal className="h-3 w-3 shrink-0" />
                    <span>{activeCap2d.label}</span>
                    {(activeCap2d.hasSize || activeCap2d.hasCluster) && (
                      <span className="font-[var(--font-mono)] text-[10px] tabular-nums text-[#8f98a6]">
                        {activeCap2d.hasCluster
                          ? toolSettings2d.clusterSize
                          : toolSettings2d.brushSize}
                        px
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
        onContextMenu={handle2dToolbarContextMenu}
        className="flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[#262b34] bg-[#13161b] px-2.5 py-1"
      >
        {/* Texture dimensions & Inner/Outer layer target */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[10px] font-[var(--font-mono)] tabular-nums text-[#7b8594]">
            {SKIN_WIDTH}×{texHeight}
          </span>
          <SegmentedGroup>
            {(['base', 'outer'] as const).map((regionId) => {
              const isSelected = activeUvRegion === regionId;
              const label = regionId === 'base' ? 'Inner UV' : 'Outer UV';
              return (
                <Tooltip key={regionId}>
                  <TooltipTrigger asChild>
                    <SegmentedButton
                      selected={isSelected}
                      size="xs"
                      onClick={() => setActiveUvRegion(regionId)}
                      aria-pressed={isSelected}
                    >
                      {label}
                    </SegmentedButton>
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
                      'max-w-[110px] truncate border-l border-[#262b34] px-1.5 text-[10px] font-medium focus:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      isolatedLayerId
                        ? 'text-[#fbbf24]'
                        : isMaskActive
                          ? 'text-[#a3e635]'
                          : 'text-[#8f98a6]',
                    )}
                  >
                    {isolatedLayerId
                      ? `Solo: ${selectedLayer.name}`
                      : isMaskActive
                        ? `Mask: ${selectedLayer.name}`
                        : selectedLayer.name}
                  </span>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <TooltipLabel
                    label={
                      isMaskActive
                        ? `Editing Mask: ${selectedLayer.name}`
                        : `Editing Layer: ${selectedLayer.name}`
                    }
                    description={
                      isolatedLayerId
                        ? 'Isolated mode active'
                        : isMaskActive
                          ? 'Paint white to reveal, black/erase to hide'
                          : undefined
                    }
                  />
                </TooltipContent>
              </Tooltip>
            )}
          </SegmentedGroup>
        </div>

        {/* 2D View Controls: Zoom, Fit, Pan, Pixel Grid, UV Highlight, Labels */}
        <div className="flex flex-wrap items-center gap-1 shrink-0">
          <div className="flex items-center gap-0.5 rounded-none border border-[#2b303a] bg-[#121417] px-0.5 h-6">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => stepZoom2d(-1)}
                  aria-label="Zoom out 2D canvas"
                  className="flex h-5 w-5 items-center justify-center rounded-none text-[#8f98a6] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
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
                  className="flex h-5 w-5 items-center justify-center rounded-none text-[#8f98a6] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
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
                className="flex h-6 items-center gap-1 rounded-none border border-[#2b303a] bg-[#121417] px-1.5 text-[10px] font-medium text-[#c5ccd7] transition-colors hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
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
                  'flex h-6 items-center gap-1 rounded-none border px-1.5 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  mode2d === 'pan'
                    ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                    : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2]',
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
                  'flex h-6 w-6 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  showPixelGrid
                    ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                    : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2]',
                )}
              >
                <Grid3x3 className="h-3 w-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Toggle 2D Pixel Grid</TooltipContent>
          </Tooltip>
          <Appearance2dPopover />

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleRegionOutlines}
                aria-label="Toggle UV region outlines"
                aria-pressed={showRegionOutlines}
                className={cn(
                  'flex h-6 w-6 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  showRegionOutlines
                    ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                    : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2]',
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
                  'flex h-6 w-6 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  showRegionLabels
                    ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                    : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2]',
                )}
              >
                <Tag className="h-3 w-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Toggle Texture Region Labels</TooltipContent>
          </Tooltip>

          <CustomSelect
            ariaLabel="Highlight UV region by body part"
            triggerTestId="uv-body-part-select"
            size="xs"
            className="w-[106px]"
            contentClassName="min-w-[128px]"
            value={activeBodyPart ?? 'all'}
            onValueChange={(val) =>
              setActiveBodyPart(val === 'all' ? null : (val as BodyPartId))
            }
            options={BODY_PART_OPTIONS.map((opt) => ({
              value: opt.id,
              label: opt.label,
            }))}
          />
        </div>
      </div>

      {/* Panning/Zoomable Canvas Well */}
      <div
        ref={containerRef}
        onPointerDown={handleWellPointerDown}
        onPointerMove={handleWellPointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={handleCanvasContextMenu}
        className={cn(
          'relative flex flex-1 items-center justify-center overflow-hidden bg-[#121417] select-none',
          mode2d === 'pan' && 'cursor-grab active:cursor-grabbing',
        )}
      >
        {/* Contextual Selection & Pixel Transformation Controls (zero canvas layout shift) */}
        <SelectionBar />
        {isMaskActive && selectedLayer && (
          <div
            data-testid="mask-editing-banner"
            className={cn(
              'absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-none border border-[#84cc16]/75 bg-[#161c12]/95 px-2.5 py-1 text-[10px] font-medium text-[#bef264] shadow-lg transition-[top] duration-150',
              selection ? 'top-11' : 'top-2',
            )}
          >
            <span className="max-w-[180px] truncate">Editing Mask: {selectedLayer.name}</span>
            <button
              type="button"
              data-testid="banner-view-mask-btn"
              onClick={() => toggleMaskVisible(selectedLayer.id)}
              className={cn(
                'rounded-none border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider transition-colors',
                showMaskPreview
                  ? 'border-[#84cc16] bg-[#84cc16] text-[#0d1206]'
                  : 'border-[#84cc16]/50 bg-[#1f2918] text-[#e8ecf2] hover:bg-[#2a3820]',
              )}
            >
              View
            </button>
            <button
              type="button"
              data-testid="banner-invert-mask-btn"
              onClick={() => toggleMaskInvert(selectedLayer.id)}
              className="rounded-none border border-[#84cc16]/50 bg-[#1f2918] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#e8ecf2] transition-colors hover:bg-[#2a3820]"
            >
              Invert
            </button>
            <button
              type="button"
              data-testid="exit-mask-editing-btn"
              onClick={() => toggleMaskEditing(selectedLayer.id)}
              className="rounded-none border border-[#84cc16]/60 bg-[#1f2918] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-[#e8ecf2] transition-colors hover:bg-[#84cc16] hover:text-[#0d1206]"
            >
              Exit
            </button>
          </div>
        )}
        <div
          style={{ transform: `translate(${pan.x}px, ${pan.y}px)` }}
          className="relative flex items-center justify-center rounded-none border border-[#2f3641] shadow-lg"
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
              localHoverPxRef.current = null;
              hoverSyncBus.clearFromSource('2d');
              drawOverlayCanvas();
              if (!draggingModeRef.current) {
                setHoveredTransformTarget(null);
              }
              if (draggingModeRef.current === 'paint') handlePointerUp();
            }}
            className={cn(
              'pixelated block touch-none',
              mode2d === 'pan'
                ? 'cursor-grab active:cursor-grabbing'
                : 'cursor-crosshair',
            )}
            style={{
              width: canvasW,
              height: canvasH,
              ...(mode2d !== 'pan' && transformSession
                ? {
                    cursor: getTransformCursorForTarget(
                      activeTransformTarget ?? hoveredTransformTarget,
                      transformSession.transform.angleDeg,
                      activeTransformTarget !== null,
                    ),
                  }
                : {}),
            }}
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
          {transformSession && mode2d !== 'pan' && (
            <SelectionTransformGizmo
              transform={transformSession.transform}
              zoom={zoom}
              canvasW={canvasW}
              canvasH={canvasH}
              hoveredTarget={hoveredTransformTarget}
              activeTarget={activeTransformTarget}
              onHoverTarget={setHoveredTransformTarget}
              onStartHandleDrag={(target, e) => handleStartTransformDrag(target, e)}
            />
          )}
        </div>

        {/* Quiet Hover Coordinate Readout (updated imperatively without React re-renders) */}
        <div
          ref={coordReadoutRef}
          data-testid="hover-coord-readout"
          style={{ display: 'none' }}
          className="pointer-events-none absolute bottom-2 left-2.5 font-[var(--font-mono)] text-[10px] tabular-nums text-[#8f98a6]"
        />
      </div>
    </section>
  );
};
