import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Blend,
  Brush,
  Eraser,
  Eye,
  Grid3x3,
  Hand,
  Maximize2,
  MousePointer2,
  Paintbrush,
  Pause,
  Pencil,
  Pipette,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Stamp,
  SunMoon,
  Users,
  ZoomIn,
} from 'lucide-react';
import { ANIMATION_PRESETS, ANIMATION_SPEEDS } from '../engine/animations';
import { getOfficialCapeById, type CustomCapeAsset } from '../engine/capeCatalog';
import { SkinRenderer, type HoverCursorOptions, type PickResult } from '../engine/SkinRenderer';
import { interpolate3DStroke, type Stroke3DSample } from '../engine/stroke3d';
import { hexToRgba, rgbToHex } from '../engine/colorUtils';
import { getPixel } from '../engine/SkinTexture';
import { BrushStrokeSession } from '../engine/brushStrokeRunner';
import { TOOL_CAPABILITIES } from '../engine/brushPresets';
import { TOOLS_3D, isToolSupportedIn3D } from '../engine/workspaceTools';
import { countVisibleParts, getAnyLayerVisibility } from '../engine/partVisibility';
import { DEFAULT_POSE_ID } from '../engine/poses';
import {
  checkSelectedLayerEditable,
  getActivePaintTarget,
  getCompositeBuffer,
  getSplitCompositeBuffers,
  layerBuffers,
  layerMasks,
  useSkinStore,
} from '../stores/skinStore';
import { colorPreviewBus } from '../engine/colorPreviewBus';
import { getDrawConstraintMask } from '../engine/drawConstraint';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';
import { useViewportAppearanceStore } from '../stores/viewportAppearanceStore';
import type { SkinModelType, ToolId, ViewportInteractionMode } from '../types/skin';
import { cn } from '../lib/utils';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { SegmentedButton, SegmentedGroup } from './ui/segmented';
import { PaneColorPickerButton } from './PaneColorPickerButton';
import { backgroundPreviewBus } from '../engine/backgroundPreviewBus';
import { BrushSettingsPanel } from './BrushSettingsPanel';
import { PoseSelector } from './PoseSelector';
import { PartsVisibilityPanel } from './PartsVisibilityPanel';
import { ViewSettingsPanel } from './ViewSettingsPanel';
import {
  buildToolbarContextMenu,
  buildToolButtonContextMenu,
  buildViewport3dContextMenu,
} from '../engine/contextMenuBuilders';
import { isRightDragExceeded } from '../engine/contextMenuRegistry';
import { openContextMenuFromEvent, useContextMenuStore } from '../stores/contextMenuStore';
import {
  hoverSyncBus,
  normalizeOpaqueHex,
  type SharedHoverState,
} from '../engine/hoverSync';

interface Tool3DMeta {
  id: ToolId;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}

const TOOL_3D_META: Record<string, Tool3DMeta> = {
  pencil: { id: 'pencil', label: 'Pencil', shortcut: 'P', icon: <Pencil className="h-3.5 w-3.5" /> },
  brush: { id: 'brush', label: 'Brush', shortcut: 'B', icon: <Brush className="h-3.5 w-3.5" /> },
  eraser: { id: 'eraser', label: 'Eraser', shortcut: 'E', icon: <Eraser className="h-3.5 w-3.5" /> },
  eyedropper: { id: 'eyedropper', label: 'Eyedropper', shortcut: 'I', icon: <Pipette className="h-3.5 w-3.5" /> },
  clone: { id: 'clone', label: 'Clone', shortcut: 'C', icon: <Stamp className="h-3.5 w-3.5" /> },
  shading: { id: 'shading', label: 'Shading', shortcut: 'H', icon: <SunMoon className="h-3.5 w-3.5" /> },
  blend: { id: 'blend', label: 'Color Blend', shortcut: 'U', icon: <Blend className="h-3.5 w-3.5" /> },
};

const INTERACTION_MODES: Array<{
  id: ViewportInteractionMode;
  label: string;
  title: string;
  icon: React.ReactNode;
}> = [
  { id: 'orbit', label: 'Orbit', title: 'Drag to orbit around character', icon: <MousePointer2 className="h-3 w-3" /> },
  { id: 'pan', label: 'Pan', title: 'Drag to pan 3D camera view', icon: <Hand className="h-3 w-3" /> },
  { id: 'zoom', label: 'Zoom', title: 'Drag vertically to zoom 3D view', icon: <ZoomIn className="h-3 w-3" /> },
  { id: 'paint', label: 'Paint 3D', title: 'Paint directly on the 3D character', icon: <Paintbrush className="h-3 w-3" /> },
];

const LIGHTING_SHORT_LABEL = {
  flat: 'Flat',
  soft: 'Soft',
  directional: 'Dir',
} as const;

function getCursorOptions(): HoverCursorOptions {
  const toolState = useToolStore.getState();
  const tool = isToolSupportedIn3D(toolState.activeTool3d) ? toolState.activeTool3d : 'pencil';
  const cap = TOOL_CAPABILITIES[tool];
  const toolMode: HoverCursorOptions['toolMode'] =
    tool === 'eraser' ? 'erase' : tool === 'eyedropper' ? 'eyedropper' : 'paint';
  const settings = toolState.settingsByTool[tool];
  const size = cap?.hasSize ? settings.brushSize : 1;
  return {
    brushSize: size,
    colorHex: normalizeOpaqueHex(colorPreviewBus.getCurrent() ?? toolState.primaryColor),
    toolMode,
    tool,
  };
}

function syncDomHoverAttrs(
  dom: HTMLElement | null | undefined,
  state: SharedHoverState | null,
  visible: boolean,
): void {
  if (!dom) return;
  dom.dataset.hoverVisible = visible ? 'true' : 'false';
  if (!state || !visible) {
    delete dom.dataset.hoverSource;
    delete dom.dataset.hoverPart;
    delete dom.dataset.hoverLayer;
    delete dom.dataset.hoverX;
    delete dom.dataset.hoverY;
    return;
  }
  dom.dataset.hoverSource = state.source;
  dom.dataset.hoverX = String(state.x);
  dom.dataset.hoverY = String(state.y);
  if (state.target) {
    dom.dataset.hoverPart = state.target.part;
    dom.dataset.hoverLayer = state.target.layer;
  } else {
    delete dom.dataset.hoverPart;
    delete dom.dataset.hoverLayer;
  }
}

function publish3dHover(
  dom: HTMLElement | null | undefined,
  pick: PickResult | null,
  opts: HoverCursorOptions,
): void {
  if (!pick) {
    hoverSyncBus.clearFromSource('3d');
    const snap = hoverSyncBus.getSnapshot();
    if (!snap || snap.source !== '2d') {
      syncDomHoverAttrs(dom, null, false);
    }
    return;
  }

  const faceRect = pick.sourceFaceRect ?? {
    x: pick.x - pick.localX,
    y: pick.y - pick.localY,
    w: pick.slotW,
    h: pick.slotH,
  };
  const next: SharedHoverState = {
    source: '3d',
    x: pick.x,
    y: pick.y,
    target: {
      part: pick.part,
      layer: pick.layer,
      face: pick.face,
      localX: pick.localX,
      localY: pick.localY,
      slotW: pick.slotW,
      slotH: pick.slotH,
      faceRect,
    },
    extraTargets: [],
    faceRect,
    tool: opts.toolMode === 'eyedropper' ? 'eyedropper' : (opts.tool ?? 'pencil'),
    toolMode: opts.toolMode,
    brushSize: opts.toolMode === 'eyedropper' ? 1 : opts.brushSize,
    colorHex: normalizeOpaqueHex(opts.colorHex),
    secondaryColorHex: normalizeOpaqueHex(useToolStore.getState().secondaryColor),
  };
  hoverSyncBus.setHover(next);
  syncDomHoverAttrs(dom, next, true);
}

export const SkinViewport: React.FC = () => {
  const mountRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<SkinRenderer | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [animMenuOpen, setAnimMenuOpen] = useState(false);

  const paintingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const lastHitRef = useRef<Stroke3DSample | null>(null);
  const lastPointerPosRef = useRef<{ x: number; y: number; altKey: boolean } | null>(null);
  const strokeSessionRef = useRef<BrushStrokeSession | null>(null);
  const strokeLayerIdRef = useRef<string>('');
  const strokeIsMaskRef = useRef<boolean>(false);
  const strokeToolRef = useRef<ToolId>('pencil');
  const rightClickRef = useRef<{
    x: number;
    y: number;
    active: boolean;
    dragged: boolean;
  }>({
    x: 0,
    y: 0,
    active: false,
    dragged: false,
  });
  const rightDragTimerRef = useRef<number | null>(null);

  const model = useSkinStore((s) => s.model);
  const format = useSkinStore((s) => s.format);
  const activeUvRegion = useSkinStore((s) => s.activeUvRegion);
  const selectedLayerId = useSkinStore((s) => s.selectedLayerId);
  const isolatedLayerId = useSkinStore((s) => s.isolatedLayerId);
  const activeMaskLayerId = useSkinStore((s) => s.activeMaskLayerId);
  const layers = useSkinStore((s) => s.layers);
  const textureVersion = useSkinStore((s) => s.textureVersion);
  const setModel = useSkinStore((s) => s.setModel);
  const setActiveUvRegion = useSkinStore((s) => s.setActiveUvRegion);

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? layers[0];
  const isMaskActive = Boolean(
    selectedLayer &&
      activeMaskLayerId === selectedLayer.id &&
      layerMasks.has(selectedLayer.id),
  );

  const activeTool3d = useToolStore((s) => s.activeTool3d);
  const toolSettings3d = useToolStore((s) => s.settingsByTool[s.activeTool3d]);
  const cloneSource = useToolStore((s) => s.cloneSource);
  const clonePickingPane = useToolStore((s) => s.clonePickingPane);
  const setTool3d = useToolStore((s) => s.setTool3d);

  const activePane = useEditorStore((s) => s.activePane);
  const viewport = useEditorStore((s) => s.viewport);
  const grid3d = useViewportAppearanceStore((s) => s.grid3d);
  const partLayerVisibility = useEditorStore((s) => s.partLayerVisibility);
  const lighting = useEditorStore((s) => s.lighting);
  const cameraRequest = useEditorStore((s) => s.cameraRequest);
  const zoom3dRequest = useEditorStore((s) => s.zoom3dRequest);
  const animationMode = useEditorStore((s) => s.animationMode);
  const animationPlaying = useEditorStore((s) => s.animationPlaying);
  const animationSpeed = useEditorStore((s) => s.animationSpeed);
  const turntable = useEditorStore((s) => s.turntable);
  const equippedCapeId = useEditorStore((s) => s.equippedCapeId);
  const customCape = useEditorStore((s) => s.customCape);
  const capeAnimated = useEditorStore((s) => s.capeAnimated);
  const setActivePane = useEditorStore((s) => s.setActivePane);
  const setInteractionMode = useEditorStore((s) => s.setInteractionMode);
  const setPose = useEditorStore((s) => s.setPose);
  const setAnimationMode = useEditorStore((s) => s.setAnimationMode);
  const toggleAnimationPlaying = useEditorStore((s) => s.toggleAnimationPlaying);
  const setAnimationSpeed = useEditorStore((s) => s.setAnimationSpeed);
  const toggleTurntable = useEditorStore((s) => s.toggleTurntable);
  const setShowCapeGallery = useEditorStore((s) => s.setShowCapeGallery);
  const updateViewport = useEditorStore((s) => s.updateViewport);
  const requestCameraView = useEditorStore((s) => s.requestCameraView);

  const equippedCapeName =
    equippedCapeId === 'custom' && customCape
      ? customCape.name
      : equippedCapeId
        ? getOfficialCapeById(equippedCapeId)?.name ?? null
        : null;

  const visiblePartsCount = countVisibleParts(getAnyLayerVisibility(partLayerVisibility));
  const activeCap3d = TOOL_CAPABILITIES[activeTool3d];
  const isDefaultPose = viewport.pose === DEFAULT_POSE_ID;
  const activeAnimMeta =
    ANIMATION_PRESETS.find((p) => p.id === animationMode) ?? ANIMATION_PRESETS[0];

  // Initialize WebGL renderer once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const renderer = new SkinRenderer(container);
    rendererRef.current = renderer;

    const skinState = useSkinStore.getState();
    const editorState = useEditorStore.getState();
    const toolState = useToolStore.getState();
    const split = getSplitCompositeBuffers();
    renderer.updateSkinBuffers(
      split.base,
      split.outer,
      skinState.format,
      skinState.model,
      true,
      1,
      true,
      1,
    );
    renderer.updateLighting(editorState.lighting);
    renderer.updateViewportSettings(editorState.viewport, skinState.activeUvRegion);
    renderer.setGrid3dAppearance(useViewportAppearanceStore.getState().grid3d);
    renderer.setPartVisibility(editorState.partLayerVisibility);
    renderer.setAnimationState(
      editorState.animationMode,
      editorState.animationPlaying,
      editorState.animationSpeed,
      editorState.turntable,
    );
    renderer.setCloneSourceMarker(
      toolState.activeTool3d === 'clone' || toolState.clonePickingPane === '3d'
        ? toolState.cloneSource
        : null,
    );
    const buildCapeConfig = (
      capeId: string | null,
      custom: CustomCapeAsset | null,
    ): Parameters<SkinRenderer['setCapePreview']>[0] => {
      if (capeId === 'custom' && custom) {
        return {
          kind: 'custom',
          name: custom.name,
          width: custom.width,
          height: custom.height,
          pixels: custom.pixels,
        };
      }
      const official = capeId ? getOfficialCapeById(capeId) : undefined;
      if (official) {
        return {
          kind: 'official',
          capeId: official.id,
          textureUrl: official.textureUrl,
        };
      }
      return { kind: 'none' };
    };
    void renderer.setCapePreview(
      buildCapeConfig(editorState.equippedCapeId, editorState.customCape),
      editorState.capeAnimated,
    );

    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
  }, []);

  // Push composited layer stack updates without rebuilding the 3D scene
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const split = getSplitCompositeBuffers();
    renderer.updateSkinBuffers(
      split.base,
      split.outer,
      format,
      model,
      true,
      1,
      true,
      1,
    );
  }, [textureVersion, format, model, layers, isolatedLayerId]);

  // Sync Clone source marker on 3D character when active
  useEffect(() => {
    rendererRef.current?.setCloneSourceMarker(
      activeTool3d === 'clone' || clonePickingPane === '3d' ? cloneSource : null,
    );
  }, [cloneSource, activeTool3d, clonePickingPane, model, format, layers, partLayerVisibility]);

  // Sync lighting settings
  useEffect(() => {
    rendererRef.current?.updateLighting(lighting);
  }, [lighting]);

  // Sync viewport settings & active UV region for raycasting + navigation adapter
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.updateViewportSettings(viewport, activeUvRegion);
    if (!paintingRef.current) {
      renderer.setOrbitEnabled(true);
    }
  }, [viewport, activeUvRegion]);

  // 3D grid appearance: uniforms only, so it never rebuilds the character or textures
  useEffect(() => {
    rendererRef.current?.setGrid3dAppearance(grid3d);
  }, [grid3d]);

  // Transient custom-background drag preview: recolor the scene directly, no store writes
  useEffect(() => {
    return backgroundPreviewBus.subscribe((hex) => {
      const renderer = rendererRef.current;
      if (!renderer) return;
      if (hex) {
        renderer.previewCustomBackground(hex);
      } else {
        renderer.updateViewportSettings(
          useEditorStore.getState().viewport,
          useSkinStore.getState().activeUvRegion,
        );
      }
    });
  }, []);

  // Sync independent body part visibility immediately
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setPartVisibility(partLayerVisibility);
    const snap = hoverSyncBus.getSnapshot();
    if (snap?.source === '2d') {
      const targets = snap.target ? [snap.target, ...snap.extraTargets] : [];
      const shown = renderer.showHoverFromUvTargets(targets, {
        brushSize: snap.brushSize,
        colorHex: snap.colorHex,
        toolMode: snap.toolMode,
        tool: snap.tool,
      });
      syncDomHoverAttrs(renderer.getDomElement(), snap, shown !== null);
    }
  }, [partLayerVisibility]);

  // Subscribe to synchronized 2D -> 3D hover targets (zero React re-renders)
  useEffect(() => {
    const applySync = (state: SharedHoverState | null) => {
      const renderer = rendererRef.current;
      if (!renderer) return;
      const dom = renderer.getDomElement();
      if (!state) {
        if (!lastPointerPosRef.current) {
          renderer.hideHoverMarker();
        }
        syncDomHoverAttrs(dom, null, false);
        return;
      }
      if (state.source === '2d') {
        const targets = state.target ? [state.target, ...state.extraTargets] : [];
        if (targets.length === 0) {
          renderer.hideHoverMarker();
          syncDomHoverAttrs(dom, state, false);
          return;
        }
        const shown = renderer.showHoverFromUvTargets(targets, {
          brushSize: state.brushSize,
          colorHex: state.colorHex,
          toolMode: state.toolMode,
          tool: state.tool,
        });
        syncDomHoverAttrs(dom, state, shown !== null);
      }
    };

    const unsub = hoverSyncBus.subscribe(applySync);
    return () => {
      unsub();
      hoverSyncBus.clearFromSource('3d');
    };
  }, []);

  // Sync animation cycle & turntable spin
  useEffect(() => {
    rendererRef.current?.setAnimationState(
      animationMode,
      animationPlaying,
      animationSpeed,
      turntable,
    );
  }, [animationMode, animationPlaying, animationSpeed, turntable]);

  // Sync preview-only 3D cape texture (100% isolated from skin layers/exports)
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    let active = true;
    const config: Parameters<SkinRenderer['setCapePreview']>[0] =
      equippedCapeId === 'custom' && customCape
        ? {
            kind: 'custom',
            name: customCape.name,
            width: customCape.width,
            height: customCape.height,
            pixels: customCape.pixels,
          }
        : (() => {
            const official = equippedCapeId ? getOfficialCapeById(equippedCapeId) : undefined;
            return official
              ? { kind: 'official', capeId: official.id, textureUrl: official.textureUrl }
              : { kind: 'none' };
          })();
    void renderer
      .setCapePreview(config, useEditorStore.getState().capeAnimated)
      .catch(() => {
        if (!active) return;
        useEditorStore.getState().showToast('Failed to load cape preview texture', 'error');
      });
    return () => {
      active = false;
    };
  }, [equippedCapeId, customCape]);

  useEffect(() => {
    rendererRef.current?.setCapeAnimated(capeAnimated);
  }, [capeAnimated]);

  // Terminate any active 3D stroke if mode, tool, layer, model, format, or visibility changes mid-stroke
  const finishStrokeRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (paintingRef.current) {
      finishStrokeRef.current();
    }
  }, [
    viewport.interactionMode,
    activeUvRegion,
    selectedLayerId,
    isolatedLayerId,
    activeTool3d,
    model,
    format,
    partLayerVisibility,
  ]);

  // Refresh brush cursor immediately when tool, size, color, or active layer/part visibility changes while hovering
  useEffect(() => {
    const renderer = rendererRef.current;
    const last = lastPointerPosRef.current;
    if (!renderer || !last || paintingRef.current) return;
    const opts = getCursorOptions();
    if (last.altKey && opts.tool !== 'clone') {
      opts.toolMode = 'eyedropper';
      opts.tool = 'eyedropper';
    }
    const preferActive =
      viewport.interactionMode === 'paint' && opts.toolMode !== 'eyedropper';
    const pick = renderer.updateHoverCursor(last.x, last.y, opts, preferActive);
    publish3dHover(renderer.getDomElement(), pick, opts);
  }, [
    activeTool3d,
    toolSettings3d.brushSize,
    activeUvRegion,
    selectedLayerId,
    isolatedLayerId,
    partLayerVisibility,
    viewport.interactionMode,
  ]);

  // Refresh 3D hover marker color imperatively without re-rendering SkinViewport
  useEffect(() => {
    const syncColor = () => {
      const renderer = rendererRef.current;
      const last = lastPointerPosRef.current;
      if (!renderer || !last || paintingRef.current) return;
      const opts = getCursorOptions();
      if (last.altKey && opts.tool !== 'clone') {
        opts.toolMode = 'eyedropper';
        opts.tool = 'eyedropper';
      }
      const mode = useEditorStore.getState().viewport.interactionMode;
      const preferActive = mode === 'paint' && opts.toolMode !== 'eyedropper';
      const pick = renderer.updateHoverCursor(last.x, last.y, opts, preferActive);
      publish3dHover(renderer.getDomElement(), pick, opts);
    };
    const unsubPreview = colorPreviewBus.subscribe(syncColor);
    const unsubStore = useToolStore.subscribe((state, prevState) => {
      if (state.primaryColor !== prevState.primaryColor) {
        syncColor();
      }
    });
    return () => {
      unsubPreview();
      unsubStore();
    };
  }, []);

  // Camera view preset triggers
  useEffect(() => {
    if (cameraRequest.seq === 0) return;
    rendererRef.current?.setCameraPreset(cameraRequest.preset);
  }, [cameraRequest]);

  // Zoom button triggers
  useEffect(() => {
    if (zoom3dRequest.seq === 0) return;
    rendererRef.current?.zoomBy(zoom3dRequest.factor);
  }, [zoom3dRequest]);

  const sampleEyedropperAt = (clientX: number, clientY: number) => {
    const renderer = rendererRef.current;
    if (!renderer) return false;
    const hit = renderer.pickPixel(clientX, clientY, false);
    if (!hit) return false;
    const skinState = useSkinStore.getState();
    const toolState = useToolStore.getState();
    const composite = getCompositeBuffer();
    const sample = getPixel(composite, skinState.format, hit.x, hit.y);
    if (sample.a > 0) {
      const hex = rgbToHex(sample.r, sample.g, sample.b);
      toolState.setPrimaryColor(hex, true);
      useEditorStore
        .getState()
        .showToast(`Sampled ${hex.toUpperCase()} (${hit.layer === 'base' ? 'Inner' : 'Outer'})`);
      return true;
    }
    return false;
  };

  const paintAtHit = (hit: PickResult, isStart: boolean) => {
    const skinState = useSkinStore.getState();
    const session = strokeSessionRef.current;
    if (!session) return;

    const prevSample = isStart ? null : lastHitRef.current;
    const result = interpolate3DStroke(
      prevSample,
      hit,
      skinState.model,
      skinState.format,
    );

    let changed = false;
    for (const segment of result.segments) {
      let pts = segment.pixels;
      if (
        prevSample &&
        pts.length > 1 &&
        pts[0].x === prevSample.x &&
        pts[0].y === prevSample.y
      ) {
        pts = pts.slice(1);
      }
      if (pts.length > 0 && session.step(pts, segment.faceRect, segment.face)) {
        changed = true;
      }
    }

    lastHitRef.current = result.segments.length > 0 ? hit : null;

    if (changed) {
      skinState.bumpTexture();
      const split = getSplitCompositeBuffers();
      rendererRef.current?.updateSkinBuffers(
        split.base,
        split.outer,
        skinState.format,
        skinState.model,
        true,
        1,
        true,
        1,
      );
    }
  };

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const releaseCaptureSafe = (pointerId: number | null) => {
      if (pointerId === null) return;
      try {
        if (el.hasPointerCapture(pointerId)) {
          el.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore capture release errors on synthetic or detached pointers
      }
    };

    const finishStroke = () => {
      if (
        !paintingRef.current &&
        lastHitRef.current === null &&
        activePointerIdRef.current === null
      ) {
        return;
      }
      const capturedId = activePointerIdRef.current;
      paintingRef.current = false;
      activePointerIdRef.current = null;
      lastHitRef.current = null;
      releaseCaptureSafe(capturedId);

      const skinState = useSkinStore.getState();
      const toolState = useToolStore.getState();

      const session = strokeSessionRef.current;
      strokeSessionRef.current = null;
      if (session) {
        session.finish();
        const changes = session.getChanges();
        if (changes.length > 0) {
          const cap = TOOL_CAPABILITIES[strokeToolRef.current];
          skinState.commitHistory(
            `3D ${strokeIsMaskRef.current ? 'Mask ' : ''}${cap?.label ?? 'Paint'}`,
            strokeLayerIdRef.current,
            changes,
            strokeIsMaskRef.current,
          );
          skinState.bumpTexture();
          if (
            strokeToolRef.current !== 'eraser' &&
            strokeToolRef.current !== 'blend' &&
            strokeToolRef.current !== 'shading'
          ) {
            toolState.addRecentColor(toolState.primaryColor);
          }
        }
      }
      rendererRef.current?.setOrbitEnabled(true);
      rendererRef.current?.setTurntableSuspended(false);
    };

    finishStrokeRef.current = finishStroke;

    const onPointerDown = (e: PointerEvent) => {
      const renderer = rendererRef.current;
      if (!renderer) return;

      const editorState = useEditorStore.getState();
      editorState.setActivePane('3d');

      if (e.button === 2) {
        if (rightDragTimerRef.current !== null) {
          window.clearTimeout(rightDragTimerRef.current);
          rightDragTimerRef.current = null;
        }
        rightClickRef.current = {
          x: e.clientX,
          y: e.clientY,
          active: true,
          dragged: false,
        };
        return;
      }

      if (e.button !== 0) return;

      const toolState = useToolStore.getState();
      const skinState = useSkinStore.getState();
      const activeTool = toolState.activeTool3d;

      // Clone source picking via Alt+Click or active Pick Source mode in 3D
      if (activeTool === 'clone' && (e.altKey || toolState.clonePickingPane === '3d')) {
        const hit = renderer.pickPixel(e.clientX, e.clientY, true);
        if (hit) {
          e.stopPropagation();
          toolState.setCloneSource({
            x: hit.x,
            y: hit.y,
            layer: hit.layer,
            layerId: skinState.selectedLayerId,
            part: hit.part,
            face: hit.face,
          });
          toolState.setClonePickingPane(null);
          editorState.showToast(`3D Clone source set (${hit.x}, ${hit.y})`);
        }
        return;
      }

      // Alt + Left-click works as eyedropper across all 3D interaction modes
      if (e.altKey) {
        if (sampleEyedropperAt(e.clientX, e.clientY)) {
          e.stopPropagation();
        }
        return;
      }

      if (editorState.viewport.interactionMode !== 'paint') return;
      if (paintingRef.current) return;

      if (activeTool === 'eyedropper') {
        if (sampleEyedropperAt(e.clientX, e.clientY)) {
          e.stopPropagation();
        }
        return;
      }

      if (!isToolSupportedIn3D(activeTool)) return;

      const editable = checkSelectedLayerEditable();
      if (!editable.ok) {
        if (renderer.pickPixel(e.clientX, e.clientY, false)) {
          editorState.showToast(editable.reason || 'Selected layer cannot be edited');
        }
        return;
      }

      const paintTarget = getActivePaintTarget();
      if (!paintTarget) return;
      const activeBuf = paintTarget.buffer;

      const hit = renderer.pickPixel(e.clientX, e.clientY, true);
      if (!hit) {
        return;
      }

      if (activeTool === 'clone' && !toolState.cloneSource) {
        editorState.showToast('Alt+Click character or press Pick Source to set clone origin');
        return;
      }

      e.stopPropagation();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture errors on synthetic pointers
      }
      renderer.setOrbitEnabled(false);
      renderer.setTurntableSuspended(true);

      paintingRef.current = true;
      activePointerIdRef.current = e.pointerId;
      strokeLayerIdRef.current = paintTarget.layerId;
      strokeIsMaskRef.current = paintTarget.isMask;
      strokeToolRef.current = activeTool;
      lastHitRef.current = null;

      const cloneBuf = toolState.cloneSource
        ? (toolState.cloneSource.layerId
            ? layerBuffers.get(toolState.cloneSource.layerId) ?? null
            : getCompositeBuffer())
        : null;
      strokeSessionRef.current = new BrushStrokeSession({
        tool: activeTool,
        startX: hit.x,
        startY: hit.y,
        primaryColorHex: toolState.primaryColor,
        secondaryColorHex: toolState.secondaryColor,
        settings: toolState.settingsByTool[activeTool],
        paintCtx: {
          buffer: activeBuf,
          format: skinState.format,
          model: skinState.model,
          layer: skinState.activeUvRegion,
          mirror: toolState.mirror,
          selection: toolState.selection,
          bodyPartRestriction: editorState.activeBodyPart,
          drawMask: getDrawConstraintMask(useToolStore.getState().drawConstraint, skinState.model, skinState.format, skinState.activeUvRegion, editorState.activeBodyPart),
        },
        changeMap: new Map(),
        cloneSource: toolState.cloneSource,
        cloneSourceBuffer: cloneBuf,
        face: hit.face,
      });

      const opts = getCursorOptions();
      renderer.updateHoverCursor(e.clientX, e.clientY, opts);
      paintAtHit(hit, true);
    };

    const onPointerMove = (e: PointerEvent) => {
      const renderer = rendererRef.current;
      if (!renderer) return;

      lastPointerPosRef.current = { x: e.clientX, y: e.clientY, altKey: e.altKey };

      if (rightClickRef.current.active) {
        if (isRightDragExceeded(rightClickRef.current.x, rightClickRef.current.y, e.clientX, e.clientY, 4)) {
          rightClickRef.current.active = false;
          rightClickRef.current.dragged = true;
          const cm = useContextMenuStore.getState();
          if (cm.session?.source === 'viewport-3d') {
            cm.closeContextMenu();
          }
        }
      }

      if (paintingRef.current) {
        if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
          return;
        }
        if ((e.buttons & 1) === 0) {
          finishStroke();
          return;
        }

        const opts = getCursorOptions();
        const hit = renderer.updateHoverCursor(e.clientX, e.clientY, opts);
        publish3dHover(renderer.getDomElement(), hit, opts);
        if (!hit) {
          lastHitRef.current = null;
          return;
        }

        paintAtHit(hit, lastHitRef.current === null);
        return;
      }

      // While dragging Orbit / Pan / Zoom camera, suppress hover cursor cleanly
      if ((e.buttons & 7) !== 0) {
        renderer.hideHoverMarker();
        publish3dHover(renderer.getDomElement(), null, getCursorOptions());
        return;
      }

      const mode = useEditorStore.getState().viewport.interactionMode;
      const opts = getCursorOptions();
      if (e.altKey && opts.tool !== 'clone') {
        opts.toolMode = 'eyedropper';
        opts.tool = 'eyedropper';
      }
      const preferActive = mode === 'paint' && opts.toolMode !== 'eyedropper';
      const pick = renderer.updateHoverCursor(e.clientX, e.clientY, opts, preferActive);
      publish3dHover(renderer.getDomElement(), pick, opts);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 2) {
        rightClickRef.current.active = false;
        if (rightClickRef.current.dragged) {
          rightDragTimerRef.current = window.setTimeout(() => {
            rightClickRef.current.dragged = false;
            rightDragTimerRef.current = null;
          }, 120);
        }
        return;
      }
      rightClickRef.current.active = false;
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
        return;
      }
      finishStroke();
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
        return;
      }
      rightClickRef.current.active = false;
      rightClickRef.current.dragged = false;
      lastHitRef.current = null;
      finishStroke();
    };

    const onLostPointerCapture = () => {
      if (paintingRef.current) {
        finishStroke();
      }
    };

    const onPointerLeave = () => {
      lastPointerPosRef.current = null;
      hoverSyncBus.clearFromSource('3d');
      const snap = hoverSyncBus.getSnapshot();
      if (!snap || snap.source !== '2d') {
        rendererRef.current?.hideHoverMarker();
        syncDomHoverAttrs(rendererRef.current?.getDomElement(), null, false);
      }
      if (paintingRef.current) {
        lastHitRef.current = null;
        finishStroke();
      }
    };

    const onWindowRightMove = (e: PointerEvent) => {
      if (!rightClickRef.current.active) return;
      if (isRightDragExceeded(rightClickRef.current.x, rightClickRef.current.y, e.clientX, e.clientY, 4)) {
        rightClickRef.current.active = false;
        rightClickRef.current.dragged = true;
        const cm = useContextMenuStore.getState();
        if (cm.session?.source === 'viewport-3d') {
          cm.closeContextMenu();
        }
      }
    };

    const onWindowRightUp = (e: PointerEvent) => {
      if (!rightClickRef.current.active && !rightClickRef.current.dragged) return;
      if (e.button === 2 || (e.buttons & 2) === 0) {
        rightClickRef.current.active = false;
        if (rightClickRef.current.dragged) {
          if (rightDragTimerRef.current !== null) {
            window.clearTimeout(rightDragTimerRef.current);
          }
          rightDragTimerRef.current = window.setTimeout(() => {
            rightClickRef.current.dragged = false;
            rightDragTimerRef.current = null;
          }, 120);
        }
      }
    };

    const onWindowBlur = () => {
      rightClickRef.current.active = false;
      rightClickRef.current.dragged = false;
      lastHitRef.current = null;
      hoverSyncBus.clearAll();
      rendererRef.current?.hideHoverMarker();
      syncDomHoverAttrs(rendererRef.current?.getDomElement(), null, false);
      if (paintingRef.current) {
        finishStroke();
      }
    };

    el.addEventListener('pointerdown', onPointerDown, true);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);
    el.addEventListener('pointercancel', onPointerCancel);
    el.addEventListener('lostpointercapture', onLostPointerCapture);
    el.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('pointermove', onWindowRightMove, true);
    window.addEventListener('pointerup', onWindowRightUp, true);
    window.addEventListener('pointercancel', onWindowRightUp, true);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      el.removeEventListener('pointerdown', onPointerDown, true);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('pointercancel', onPointerCancel);
      el.removeEventListener('lostpointercapture', onLostPointerCapture);
      el.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointermove', onWindowRightMove, true);
      window.removeEventListener('pointerup', onWindowRightUp, true);
      window.removeEventListener('pointercancel', onWindowRightUp, true);
      window.removeEventListener('blur', onWindowBlur);
      if (rightDragTimerRef.current !== null) {
        window.clearTimeout(rightDragTimerRef.current);
        rightDragTimerRef.current = null;
      }
      finishStroke();
    };
  }, []);

  const handleSelect3DTool = (toolId: ToolId) => {
    setActivePane('3d');
    setTool3d(toolId);
    setInteractionMode('paint');
  };

  const handle3dViewportContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    const wasDragged = rightClickRef.current.dragged;
    if (wasDragged) {
      rightClickRef.current.active = false;
      rightClickRef.current.dragged = false;
      return;
    }
    if (paintingRef.current) return;

    const hit = rendererRef.current?.pickPixel(e.clientX, e.clientY, false) ?? null;
    const sample = hit
      ? getPixel(getCompositeBuffer(), useSkinStore.getState().format, hit.x, hit.y)
      : null;
    const sampleHex = sample && sample.a > 0 ? rgbToHex(sample.r, sample.g, sample.b) : null;

    openContextMenuFromEvent(e, 'viewport-3d', () => {
      const skin = useSkinStore.getState();
      const ed = useEditorStore.getState();
      const tool = useToolStore.getState();
      return buildViewport3dContextMenu({
        model: skin.model,
        activeUvRegion: skin.activeUvRegion,
        showPixelGrid3d: ed.viewport.showPixelGrid3d,
        showGroundGrid: ed.viewport.showGrid,
        lightingPreset: ed.lighting.preset,
        backgroundPreset: ed.viewport.backgroundPreset,
        turntable: ed.turntable,
        animationMode: ed.animationMode,
        animationPlaying: ed.animationPlaying,
        partVisibility: getAnyLayerVisibility(ed.partLayerVisibility),
        sampleHex,
        equippedCapeName:
          ed.equippedCapeId === 'custom' && ed.customCape
            ? ed.customCape.name
            : ed.equippedCapeId
              ? getOfficialCapeById(ed.equippedCapeId)?.name ?? null
              : null,
        capeAnimated: ed.capeAnimated,
        onResetCamera: () => ed.requestCameraView('default'),
        onFitCharacter: () => ed.requestCameraView('fit'),
        onResetViewAll: () => {
          ed.setPose(DEFAULT_POSE_ID);
          ed.requestCameraView('default');
        },
        onCameraPreset: (preset) => ed.requestCameraView(preset),
        onTogglePixelGrid3d: () =>
          ed.updateViewport({ showPixelGrid3d: !ed.viewport.showPixelGrid3d }),
        onToggleGroundGrid: () => ed.updateViewport({ showGrid: !ed.viewport.showGrid }),
        onSetLightingPreset: (preset) => ed.setLightingPreset(preset),
        onSetBackgroundPreset: (preset) => ed.setBackgroundPreset(preset),
        onSetModel: (m) => skin.setModel(m),
        onSetUvRegion: (region) => skin.setActiveUvRegion(region),
        onToggleTurntable: () => ed.toggleTurntable(),
        onSetAnimationMode: (mode) => ed.setAnimationMode(mode),
        onToggleAnimationPlaying: () => ed.toggleAnimationPlaying(),
        onTogglePartVisibility: (part) => ed.togglePartVisibility(part),
        onShowAllParts: () => ed.showAllParts(),
        onHideAllParts: () => ed.hideAllParts(),
        onSampleColor: () => {
          if (!sampleHex) return;
          tool.setPrimaryColor(sampleHex, true);
          ed.showToast(`Sampled ${sampleHex.toUpperCase()}`);
        },
        onOpenCapeGallery: () => ed.setShowCapeGallery(true),
        onToggleCapeAnimated: () => ed.toggleCapeAnimated(),
        onUnequipCape: () => ed.unequipCape(),
      });
    });
  };

  const handle3dToolbarContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    openContextMenuFromEvent(e, 'toolbar-3d', () => {
      const tool = useToolStore.getState();
      const ed = useEditorStore.getState();
      return buildToolbarContextMenu({
        kind: '3d',
        toolLabel: TOOL_CAPABILITIES[tool.activeTool3d]?.label ?? 'Tool',
        mirrorEnabled: tool.mirror.enabled,
        onOpenToolSettings: () => setSettingsOpen(true),
        onResetCurrentTool: () => tool.restoreDefaultToolSettings(tool.activeTool3d, '3d'),
        onSwapColors: () => tool.swapColors(),
        onToggleMirror: () => tool.toggleMirror(),
        onResetPaneView: () => ed.requestCameraView('default'),
      });
    });
  };

  const handle3dToolButtonContextMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    meta: Tool3DMeta,
  ) => {
    openContextMenuFromEvent(e, `tool-3d-${meta.id}`, () => {
      const tool = useToolStore.getState();
      const ed = useEditorStore.getState();
      return buildToolButtonContextMenu({
        pane: '3d',
        tool: meta.id,
        toolLabel: meta.label,
        shortcut: meta.shortcut,
        isSelected: tool.activeTool3d === meta.id,
        mirror: tool.mirror,
        presets: tool.brushPresets,
        activePresetId: tool.activePresetIdByPane['3d'],
        selection: tool.selection,
        onSelectTool: () => handleSelect3DTool(meta.id),
        onOpenSettings: () => {
          handleSelect3DTool(meta.id);
          setSettingsOpen(true);
        },
        onResetToolSettings: () => tool.restoreDefaultToolSettings(meta.id, '3d'),
        onToggleMirror: () => tool.toggleMirror(),
        onApplyPreset: (presetId) => tool.applyBrushPreset(presetId, '3d'),
        onResetCamera: () => ed.requestCameraView('default'),
      });
    });
  };

  return (
    <section
      aria-label="3D Character Preview"
      data-pane="3d"
      data-pane-active={activePane === '3d'}
      onPointerDown={() => setActivePane('3d')}
      onContextMenu={(e) => e.preventDefault()}
      className="relative flex h-full w-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#121417]"
    >
      {/* Dedicated 3D Character & View Controls Dock */}
      <div
        data-dock="3d"
        data-pose={viewport.pose}
        data-animation-mode={animationMode}
        onContextMenu={handle3dToolbarContextMenu}
        className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-1 gap-y-1 border-b border-[#2b303a] bg-[#16191e] px-2.5 py-1"
      >
        {/* Character Controls & 3D View Controls in a single unified wrap bar */}
        {/* Classic / Slim Model Switch */}
          <SegmentedGroup
            role="group"
            aria-label="Character model type"
          >
            {(['classic', 'slim'] as SkinModelType[]).map((m) => (
              <SegmentedButton
                key={m}
                size="xs"
                selected={model === m}
                onClick={() => setModel(m)}
                aria-pressed={model === m}
              >
                {m === 'classic' ? 'Classic' : 'Slim'}
              </SegmentedButton>
            ))}
          </SegmentedGroup>

          {/* Pose Selector + Reset Pose */}
          <SegmentedGroup>
            <PoseSelector side="top" />
            {!isDefaultPose && animationMode === 'none' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setPose(DEFAULT_POSE_ID)}
                    aria-label="Reset character pose"
                    className="flex h-5 w-5 items-center justify-center rounded-none border border-transparent text-[#98a2b1] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Reset Pose</TooltipContent>
              </Tooltip>
            )}
          </SegmentedGroup>

          {/* Animation Cycles (Static / Idle / Walk / Run) + Play/Pause + Turntable */}
          <SegmentedGroup>
            <Popover open={animMenuOpen} onOpenChange={setAnimMenuOpen}>
              <Tooltip open={animMenuOpen ? false : undefined}>
                <PopoverTrigger asChild>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      data-testid="animation-menu-btn"
                      aria-label="Animation cycle selector"
                      aria-expanded={animMenuOpen}
                      className={cn(
                        'flex h-5 items-center gap-1 rounded-none border px-1.5 text-[10px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                        animationMode !== 'none'
                          ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                          : 'border-transparent text-[#c5ccd7] font-medium hover:border-[#2f3642] hover:bg-[#1e232b] hover:text-[#e8ecf2]',
                      )}
                    >
                      <Activity className="h-3 w-3 shrink-0" />
                      <span>{activeAnimMeta.label}</span>
                    </button>
                  </TooltipTrigger>
                </PopoverTrigger>
                <TooltipContent side="top">
                  <TooltipLabel label="Animation Cycle" description="Idle, Walk, or Run preview" />
                </TooltipContent>
              </Tooltip>
              <PopoverContent
                side="top"
                align="start"
                sideOffset={8}
                data-testid="animation-popover"
                className="w-52 p-2"
              >
                <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-[#7c8796]">
                  Animation Cycle
                </div>
                <div className="space-y-0.5">
                  {ANIMATION_PRESETS.map((preset) => {
                    const active = animationMode === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`animation-option-${preset.id}`}
                        onClick={() => {
                          setAnimationMode(preset.id);
                        }}
                        className={cn(
                          'studio-menu-item px-2 py-1.5',
                          active && 'studio-menu-item-active',
                        )}
                      >
                        <span>{preset.label}</span>
                        {active && (
                          <span className="h-1.5 w-1.5 rounded-none bg-[#a3e635]" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="my-2 h-px bg-[#262b34]" />
                <div className="px-1">
                  <div className="mb-1 flex items-center justify-between text-[10px] text-[#7c8796]">
                    <span>Speed</span>
                    <span className="font-[var(--font-mono)] text-[#a3e635]">
                      {animationSpeed}×
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {ANIMATION_SPEEDS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        data-testid={`animation-speed-${spd}`}
                        onClick={() => setAnimationSpeed(spd)}
                        aria-pressed={animationSpeed === spd}
                        className={cn(
                          'h-6 rounded-none border text-[10px] font-[var(--font-mono)] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                          animationSpeed === spd
                            ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                            : 'border-[#2b303a] bg-[#121417] text-[#98a2b1] hover:border-[#3e4654] hover:text-[#e8ecf2]',
                        )}
                      >
                        {spd}×
                      </button>
                    ))}
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            {animationMode !== 'none' && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    data-testid="animation-play-toggle"
                    onClick={toggleAnimationPlaying}
                    aria-label={animationPlaying ? 'Pause animation' : 'Play animation'}
                    className="flex h-5 w-5 items-center justify-center rounded-none border border-transparent text-[#a3e635] hover:border-[#2f3642] hover:bg-[#242931] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                  >
                    {animationPlaying ? (
                      <Pause className="h-3 w-3" />
                    ) : (
                      <Play className="h-3 w-3" />
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  <TooltipLabel label={animationPlaying ? 'Pause Animation' : 'Play Animation'} />
                </TooltipContent>
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  data-testid="turntable-toggle-btn"
                  onClick={toggleTurntable}
                  aria-label="Toggle turntable spin"
                  aria-pressed={turntable}
                  className={cn(
                    'flex h-5 w-5 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                    turntable
                      ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                      : 'border-transparent text-[#8f98a6] hover:border-[#2f3642] hover:bg-[#242931] hover:text-[#e8ecf2]',
                  )}
                >
                  <RotateCw className="h-3 w-3" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">
                <TooltipLabel
                  label="Turntable Spin"
                  description={turntable ? 'Click to stop spinning' : 'Smoothly rotate character'}
                />
              </TooltipContent>
            </Tooltip>
          </SegmentedGroup>

          <div className="mx-0.5 h-4 w-px bg-[#2b303a] shrink-0" />
        {/* Inner / Outer UV Region Target + Active Photoshop Layer Badge */}
          <SegmentedGroup>
            {(['base', 'outer'] as const).map((regionId) => {
              const isSelected = activeUvRegion === regionId;
              const short = regionId === 'base' ? 'Inner UV' : 'Outer UV';
              return (
                <Tooltip key={regionId}>
                  <TooltipTrigger asChild>
                    <SegmentedButton
                      size="xs"
                      selected={isSelected}
                      onClick={() => setActiveUvRegion(regionId)}
                      aria-pressed={isSelected}
                    >
                      {short}
                    </SegmentedButton>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    <TooltipLabel label={`Target ${short}`} description="Raycasting coordinate layer" />
                  </TooltipContent>
                </Tooltip>
              );
            })}
            {selectedLayer && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    tabIndex={0}
                    aria-label={`Active layer: ${selectedLayer.name}`}
                    className={cn(
                      'max-w-[110px] truncate px-1.5 text-[10px] font-medium focus:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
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
                <TooltipContent side="top">
                  <TooltipLabel
                    label={
                      isMaskActive
                        ? `Editing Mask: ${selectedLayer.name}`
                        : `Active Layer: ${selectedLayer.name}`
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

          <div className="mx-0.5 h-4 w-px bg-[#2b303a] shrink-0" />
        {/* Individual Body Part Visibility Popover */}
          <Popover>
            <Tooltip>
              <PopoverTrigger asChild>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Body part visibility controls"
                    className={cn(
                      'flex h-6 items-center gap-1 rounded-none border px-2 text-[10px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      visiblePartsCount < 6
                        ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                        : 'border-[#2b303a] bg-[#121417] text-[#c5ccd7] hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2]',
                    )}
                  >
                    <Users className="h-3 w-3 shrink-0" />
                    <span>Parts</span>
                    <span className="font-[var(--font-mono)] text-[9px] tabular-nums text-[#8f98a6]">
                      {visiblePartsCount}/6
                    </span>
                  </button>
                </TooltipTrigger>
              </PopoverTrigger>
              <TooltipContent side="top">
                <TooltipLabel label="Body Part Visibility" description="Show or hide individual parts" />
              </TooltipContent>
            </Tooltip>
            <PopoverContent
              side="top"
              align="center"
              sideOffset={8}
              className="w-[260px] max-w-[calc(100vw-24px)] p-2.5"
            >
              <div className="mb-2 border-b border-[#262b34] pb-1.5 text-[11px] font-semibold text-[#e8ecf2]">
                Parts Visibility
              </div>
              <PartsVisibilityPanel />
            </PopoverContent>
          </Popover>

          <div className="mx-0.5 h-4 w-px bg-[#2b303a] shrink-0" />
        {/* Cape Gallery & 3D Preview Launcher */}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-testid="viewport-cape-btn"
                onClick={() => setShowCapeGallery(true)}
                aria-label={equippedCapeName ? `Cape preview: ${equippedCapeName}` : 'Open Cape Gallery'}
                aria-pressed={Boolean(equippedCapeId)}
                className={cn(
                  'flex h-6 items-center gap-1 rounded-none border px-2 text-[10px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  equippedCapeId
                    ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                    : 'border-[#2b303a] bg-[#121417] text-[#c5ccd7] hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2]',
                )}
              >
                <svg
                  viewBox="0 0 10 14"
                  className="h-3 w-2.5 shrink-0"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M1 1H9L8.4 13H1.6L1 1Z"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    fill={equippedCapeId ? 'currentColor' : 'none'}
                    fillOpacity={equippedCapeId ? 0.22 : 0}
                  />
                </svg>
                <span>Cape</span>
                {equippedCapeId && (
                  <span className="h-1.5 w-1.5 shrink-0 bg-[#84cc16]" aria-hidden="true" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <TooltipLabel
                label={equippedCapeName ? `Cape: ${equippedCapeName}` : 'Cape Gallery'}
                description="Browse 60 official capes or preview a custom PNG"
              />
            </TooltipContent>
          </Tooltip>

        <div className="mx-0.5 h-4 w-px bg-[#2b303a] shrink-0" />
        {/* 3D View Controls: 3D Pixel Grid, View/Lighting/Background/Camera Settings, Fit, Reset */}
        <div className="flex items-center gap-1 shrink-0">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => updateViewport({ showPixelGrid3d: !viewport.showPixelGrid3d })}
                aria-label="Toggle 3D pixel grid"
                aria-pressed={viewport.showPixelGrid3d}
                className={cn(
                  'flex h-6 items-center gap-1 rounded-none border px-1.5 text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                  viewport.showPixelGrid3d
                    ? 'border-[#84cc16]/75 bg-[#1c2418] text-[#bef264] font-semibold shadow-[inset_0_-2px_0_0_#84cc16]'
                    : 'border-[#2b303a] bg-[#121417] text-[#8f98a6] font-medium hover:border-[#3e4654] hover:text-[#e8ecf2]',
                )}
              >
                <Grid3x3 className="h-3 w-3" />
                <span className="hidden sm:inline">Grid</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>Toggle 3D Pixel Grid</TooltipContent>
          </Tooltip>

          <Popover>
            <Tooltip>
              <PopoverTrigger asChild>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="3D view, lighting, and camera settings"
                    className="flex h-6 items-center gap-1 rounded-none border border-[#2b303a] bg-[#121417] px-2 text-[10px] font-medium text-[#c5ccd7] transition-colors hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2] whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
                  >
                    <span>View</span>
                    <span className="font-[var(--font-mono)] text-[9px] text-[#a3e635]">
                      {LIGHTING_SHORT_LABEL[lighting.preset]}
                    </span>
                  </button>
                </TooltipTrigger>
              </PopoverTrigger>
              <TooltipContent side="top">
                <TooltipLabel label="3D View & Lighting" description="Lighting, background, guides & camera" />
              </TooltipContent>
            </Tooltip>
            <PopoverContent
              side="top"
              align="end"
              sideOffset={8}
              className="w-[264px] max-w-[calc(100vw-24px)] max-h-[70vh] overflow-y-auto p-3"
            >
              <div className="mb-2 border-b border-[#262b34] pb-1.5 text-[11px] font-semibold text-[#e8ecf2]">
                3D View & Lighting
              </div>
              <ViewSettingsPanel />
            </PopoverContent>
          </Popover>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-action="fit-3d"
                onClick={() => requestCameraView('fit')}
                aria-label="Fit character to 3D view"
                className="flex h-6 items-center gap-1 rounded-none border border-[#2b303a] bg-[#121417] px-1.5 text-[10px] font-medium text-[#c5ccd7] transition-colors hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
              >
                <Maximize2 className="h-3 w-3" />
                <span>Fit</span>
              </button>
            </TooltipTrigger>
            <TooltipContent>Fit character to 3D viewport</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-action="reset-camera-3d"
                onClick={() => requestCameraView('default')}
                aria-label="Reset 3D camera"
                className="flex h-6 w-6 items-center justify-center rounded-none border border-[#2b303a] bg-[#121417] text-[#98a2b1] transition-colors hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Reset 3D camera</TooltipContent>
          </Tooltip>
        </div>
      </div>
      {/* Dedicated 3D Top Toolbar */}
      <div
        data-toolbar="3d"
        onContextMenu={handle3dToolbarContextMenu}
        className="flex min-h-[5.6rem] shrink-0 flex-wrap content-center items-center justify-between gap-x-2 gap-y-1 border-b border-[#2b303a] bg-[#16191e] px-2.5 py-1"
      >
        {/* Navigation & Paint Mode */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <SegmentedGroup
            role="group"
            aria-label="3D viewport interaction mode"
          >
            {INTERACTION_MODES.map((m) => {
              const active = viewport.interactionMode === m.id;
              return (
                <Tooltip key={m.id}>
                  <TooltipTrigger asChild>
                    <SegmentedButton
                      size="xs"
                      selected={active}
                      tone={m.id === 'paint' ? 'lime' : 'neutral'}
                      data-mode-3d={m.id}
                      onClick={() => {
                        setActivePane('3d');
                        setInteractionMode(m.id);
                      }}
                      aria-pressed={active}
                      aria-label={`3D ${m.label} mode`}
                    >
                      {m.icon}
                      <span>{m.label}</span>
                    </SegmentedButton>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    <TooltipLabel label={m.label} description={m.title} />
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </SegmentedGroup>

          <div className="h-4 w-px bg-[#2b303a] shrink-0" />

          {/* Strictly the 7 3D Painting Tools */}
          <div
            role="group"
            aria-label="3D painting tools"
            className="flex items-center gap-0.5"
          >
            {TOOLS_3D.map((toolId) => {
              const meta = TOOL_3D_META[toolId];
              const isSelected = activeTool3d === toolId;
              const isActivePaint =
                isSelected && viewport.interactionMode === 'paint';
              return (
                <Tooltip key={toolId}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      data-tool-3d={toolId}
                      onClick={() => handleSelect3DTool(toolId)}
                      onContextMenu={(e) => handle3dToolButtonContextMenu(e, meta)}
                      aria-label={`3D ${meta.label} (${meta.shortcut})`}
                      aria-pressed={isSelected}
                      className={cn(
                        'flex h-6 w-6 items-center justify-center rounded-none border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                        isActivePaint
                          ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                          : isSelected
                            ? 'border-[#4a5568] bg-[#232832] text-[#e8ecf2] shadow-[inset_0_-2px_0_0_#98a2b1]'
                            : 'border-transparent text-[#8f98a6] hover:border-[#2b303a] hover:bg-[#242931] hover:text-[#e8ecf2]',
                      )}
                    >
                      {meta.icon}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    <TooltipLabel label={meta.label} shortcut={meta.shortcut} />
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </div>

        {/* 3D Contextual Brush Settings + Synchronized Color Picker */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
            <Tooltip open={settingsOpen ? false : undefined}>
              <PopoverTrigger asChild>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    data-brush-settings-trigger="3d"
                    aria-label="3D tool settings"
                    aria-expanded={settingsOpen}
                    className={cn(
                      'flex h-6 items-center gap-1 rounded-none border px-2 text-[10px] font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#84cc16]',
                      settingsOpen
                        ? 'border-[#84cc16]/80 bg-[#1c2418] text-[#bef264] shadow-[inset_0_-2px_0_0_#84cc16]'
                        : 'border-[#2b303a] bg-[#121417] text-[#c5ccd7] hover:border-[#3e4654] hover:bg-[#1a1e24] hover:text-[#e8ecf2]',
                    )}
                  >
                    <SlidersHorizontal className="h-3 w-3 shrink-0" />
                    <span>{activeCap3d.label}</span>
                    {activeCap3d.hasSize && (
                      <span className="font-[var(--font-mono)] text-[10px] tabular-nums text-[#8f98a6]">
                        {toolSettings3d.brushSize}px
                      </span>
                    )}
                  </button>
                </TooltipTrigger>
              </PopoverTrigger>
              <TooltipContent side="bottom">
                <TooltipLabel label={`${activeCap3d.label} Settings`} description="Configure 3D painting options" />
              </TooltipContent>
            </Tooltip>
            <PopoverContent
              side="bottom"
              align="end"
              sideOffset={8}
              data-brush-settings-popover="3d"
              className="w-[272px] max-w-[calc(100vw-24px)] max-h-[70vh] overflow-y-auto p-3"
            >
              <div className="mb-2 flex items-center justify-between border-b border-[#262b34] pb-1.5">
                <span className="text-[11px] font-semibold text-[#e8ecf2]">
                  {activeCap3d.label}
                </span>
                <span className="font-[var(--font-mono)] text-[10px] uppercase tabular-nums text-[#7b8594]">
                  3D Tool
                </span>
              </div>
              <BrushSettingsPanel pane="3d" tool={activeTool3d} />
            </PopoverContent>
          </Popover>

          <PaneColorPickerButton pane="3d" side="bottom" align="end" compact />
        </div>
      </div>

      {/* Unobstructed 3D WebGL Canvas */}
      <div
        className={cn(
          'relative min-h-0 flex-1 overflow-hidden',
          viewport.backgroundPreset === 'checker' ? 'checkerboard-dark' : 'bg-[#121417]',
        )}
      >
        <div
          ref={mountRef}
          data-testid="skin-3d-canvas"
          onContextMenu={handle3dViewportContextMenu}
          className={cn(
            'absolute inset-0 h-full w-full',
            viewport.interactionMode === 'paint'
              ? 'cursor-crosshair'
              : viewport.interactionMode === 'zoom'
                ? 'cursor-ns-resize'
                : 'cursor-grab active:cursor-grabbing',
          )}
        />
      </div>

    </section>
  );
};
