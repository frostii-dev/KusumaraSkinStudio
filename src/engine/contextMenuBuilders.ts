import type {
  AdjustmentType,
  AnimationMode,
  BackgroundPreset,
  BodyPartId,
  BodyPartVisibility,
  BrushPreset,
  CameraViewPreset,
  CurvesParams,
  LayerId,
  LightingPreset,
  MirrorSettings,
  SelectionRect,
  SkinLayer,
  SkinModelType,
  ToolId,
  WorkspaceLayout,
  WorkspacePaneId,
} from '../types/skin';
import {
  normalizeContextMenuItems,
  type ContextMenuIconId,
  type ContextMenuNode,
} from './contextMenuRegistry';

export type CurvesChannel = CurvesParams['channel'];

export interface Canvas2dMenuContext {
  hasSelection: boolean;
  hasClipboard: boolean;
  isTransforming: boolean;
  hasTransformSession: boolean;
  isLocked: boolean;
  isAdjustment: boolean;
  isMaskEditing: boolean;
  hasMask: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasOpaqueSample: boolean;
  sampleHex: string | null;
  uvFaceLabel: string | null;
  activeUvRegion: LayerId;
  showPixelGrid: boolean;
  showRegionOutlines: boolean;
  showRegionLabels: boolean;
  mode2dPan: boolean;
  zoom: number;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDeleteSelectionPixels: () => void;
  onSelectAll: () => void;
  onSelectUvFace: () => void;
  onFillSelection: () => void;
  onAddMaskFromSelection: () => void;
  onDeselect: () => void;
  onEnterTransform: () => void;
  onTransformFlipH: () => void;
  onTransformFlipV: () => void;
  onTransformRotate90: () => void;
  onTransformRotate180: () => void;
  onTransformRotate270: () => void;
  onTransformCommit: () => void;
  onTransformCancel: () => void;
  onTransformReset: () => void;
  onSampleColor: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onFitView: () => void;
  onResetPan: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onTogglePanMode: () => void;
  onTogglePixelGrid: () => void;
  onToggleRegionOutlines: () => void;
  onToggleRegionLabels: () => void;
  onSetUvRegion: (region: LayerId) => void;
}

export function buildCanvas2dContextMenu(ctx: Canvas2dMenuContext): ContextMenuNode[] {
  const canEditTarget = !ctx.isLocked && (!ctx.isAdjustment || ctx.isMaskEditing);
  const canTransform =
    (ctx.hasSelection || ctx.isTransforming) && !ctx.isLocked && !ctx.isAdjustment && !ctx.isMaskEditing;

  const nodes: ContextMenuNode[] = [
    {
      kind: 'item',
      id: '2d-cut',
      label: 'Cut',
      icon: 'cut',
      shortcut: 'Ctrl+X',
      disabled: !ctx.hasSelection || !canEditTarget || ctx.isMaskEditing,
      onSelect: ctx.onCut,
    },
    {
      kind: 'item',
      id: '2d-copy',
      label: 'Copy',
      icon: 'copy',
      shortcut: 'Ctrl+C',
      disabled: !ctx.hasSelection || ctx.isAdjustment,
      onSelect: ctx.onCopy,
    },
    {
      kind: 'item',
      id: '2d-paste',
      label: 'Paste',
      icon: 'paste',
      shortcut: 'Ctrl+V',
      disabled: !ctx.hasClipboard || !canEditTarget || ctx.isMaskEditing,
      onSelect: ctx.onPaste,
    },
    {
      kind: 'item',
      id: '2d-clear-selection',
      label: 'Clear Selection Pixels',
      icon: 'delete',
      shortcut: 'Del',
      disabled: !ctx.hasSelection || !canEditTarget,
      tone: 'destructive',
      onSelect: ctx.onDeleteSelectionPixels,
    },
    { kind: 'separator', id: 'sep-edit' },
    {
      kind: 'item',
      id: '2d-select-all',
      label: 'Select All',
      icon: 'selectAll',
      shortcut: 'Ctrl+A',
      onSelect: ctx.onSelectAll,
    },
  ];

  if (ctx.uvFaceLabel) {
    nodes.push({
      kind: 'item',
      id: '2d-select-uv-face',
      label: `Select UV Face (${ctx.uvFaceLabel})`,
      icon: 'uvFace',
      onSelect: ctx.onSelectUvFace,
    });
  }

  nodes.push(
    {
      kind: 'item',
      id: '2d-fill-selection',
      label: 'Fill Selection',
      icon: 'fill',
      disabled: !ctx.hasSelection || !canEditTarget,
      onSelect: ctx.onFillSelection,
    },
    {
      kind: 'item',
      id: '2d-mask-from-selection',
      label: ctx.hasMask ? 'Replace Mask from Selection' : 'Add Mask from Selection',
      icon: 'mask',
      disabled: !ctx.hasSelection,
      onSelect: ctx.onAddMaskFromSelection,
    },
    {
      kind: 'item',
      id: '2d-deselect',
      label: 'Deselect',
      icon: 'deselect',
      shortcut: 'Esc',
      disabled: !ctx.hasSelection && !ctx.hasTransformSession,
      onSelect: ctx.onDeselect,
    },
    { kind: 'separator', id: 'sep-transform' },
    {
      kind: 'item',
      id: '2d-transform-selection',
      label: ctx.isTransforming ? 'Apply Transform' : 'Transform Selection',
      icon: ctx.isTransforming ? 'check' : 'transform',
      shortcut: ctx.isTransforming ? 'Enter' : 'Ctrl+T',
      disabled: !canTransform,
      tone: ctx.isTransforming ? 'accent' : 'default',
      onSelect: ctx.isTransforming ? ctx.onTransformCommit : ctx.onEnterTransform,
    },
    {
      kind: 'submenu',
      id: '2d-transform-sub',
      label: 'Transform',
      icon: 'transform',
      disabled: !canTransform,
      items: [
        {
          kind: 'item',
          id: '2d-tf-flip-h',
          label: 'Flip Horizontal',
          icon: 'flipH',
          onSelect: ctx.onTransformFlipH,
        },
        {
          kind: 'item',
          id: '2d-tf-flip-v',
          label: 'Flip Vertical',
          icon: 'flipV',
          onSelect: ctx.onTransformFlipV,
        },
        { kind: 'separator', id: 'sep-tf-rot' },
        {
          kind: 'item',
          id: '2d-tf-rot-90',
          label: 'Rotate 90° CW',
          icon: 'rotateCw',
          onSelect: ctx.onTransformRotate90,
        },
        {
          kind: 'item',
          id: '2d-tf-rot-180',
          label: 'Rotate 180°',
          icon: 'rotateCw',
          onSelect: ctx.onTransformRotate180,
        },
        {
          kind: 'item',
          id: '2d-tf-rot-270',
          label: 'Rotate 270° CW',
          icon: 'rotateCcw',
          onSelect: ctx.onTransformRotate270,
        },
        ...(ctx.isTransforming
          ? ([
              { kind: 'separator', id: 'sep-tf-commit' },
              {
                kind: 'item',
                id: '2d-tf-apply',
                label: 'Apply Transform',
                icon: 'check',
                shortcut: 'Enter',
                tone: 'accent',
                onSelect: ctx.onTransformCommit,
              },
              {
                kind: 'item',
                id: '2d-tf-reset',
                label: 'Reset Transform',
                icon: 'reset',
                onSelect: ctx.onTransformReset,
              },
              {
                kind: 'item',
                id: '2d-tf-cancel',
                label: 'Cancel Transform',
                icon: 'close',
                shortcut: 'Esc',
                onSelect: ctx.onTransformCancel,
              },
            ] satisfies ContextMenuNode[])
          : []),
      ],
    },
  );

  if (ctx.hasOpaqueSample && ctx.sampleHex) {
    nodes.push(
      { kind: 'separator', id: 'sep-sample' },
      {
        kind: 'item',
        id: '2d-sample-color',
        label: `Sample Color (${ctx.sampleHex.toUpperCase()})`,
        icon: 'eyedropper',
        colorSwatch: ctx.sampleHex,
        onSelect: ctx.onSampleColor,
      },
    );
  }

  nodes.push(
    { kind: 'separator', id: 'sep-history' },
    {
      kind: 'item',
      id: '2d-undo',
      label: 'Undo',
      icon: 'undo',
      shortcut: 'Ctrl+Z',
      disabled: !ctx.canUndo,
      onSelect: ctx.onUndo,
    },
    {
      kind: 'item',
      id: '2d-redo',
      label: 'Redo',
      icon: 'redo',
      shortcut: 'Ctrl+Y',
      disabled: !ctx.canRedo,
      onSelect: ctx.onRedo,
    },
    { kind: 'separator', id: 'sep-view' },
    {
      kind: 'submenu',
      id: '2d-view-sub',
      label: '2D View',
      icon: 'view',
      items: [
        {
          kind: 'item',
          id: '2d-view-fit',
          label: 'Fit Canvas to View',
          icon: 'fit',
          onSelect: ctx.onFitView,
        },
        {
          kind: 'item',
          id: '2d-view-reset-pan',
          label: 'Reset Pan',
          icon: 'reset',
          onSelect: ctx.onResetPan,
        },
        {
          kind: 'item',
          id: '2d-view-zoom-in',
          label: `Zoom In (${ctx.zoom}×)`,
          icon: 'zoomIn',
          shortcut: '+',
          onSelect: ctx.onZoomIn,
        },
        {
          kind: 'item',
          id: '2d-view-zoom-out',
          label: 'Zoom Out',
          icon: 'zoomOut',
          shortcut: '-',
          onSelect: ctx.onZoomOut,
        },
        {
          kind: 'item',
          id: '2d-view-pan-mode',
          label: 'Pan Tool Mode',
          icon: 'pan',
          checked: ctx.mode2dPan,
          onSelect: ctx.onTogglePanMode,
        },
        { kind: 'separator', id: 'sep-view-guides' },
        {
          kind: 'item',
          id: '2d-view-grid',
          label: 'Pixel Grid',
          icon: 'grid',
          checked: ctx.showPixelGrid,
          onSelect: ctx.onTogglePixelGrid,
        },
        {
          kind: 'item',
          id: '2d-view-outlines',
          label: 'UV Outlines',
          icon: 'frame',
          checked: ctx.showRegionOutlines,
          onSelect: ctx.onToggleRegionOutlines,
        },
        {
          kind: 'item',
          id: '2d-view-labels',
          label: 'Region Labels',
          icon: 'tag',
          checked: ctx.showRegionLabels,
          onSelect: ctx.onToggleRegionLabels,
        },
        { kind: 'separator', id: 'sep-view-uv' },
        {
          kind: 'item',
          id: '2d-uv-inner',
          label: 'Target Inner UV',
          checked: ctx.activeUvRegion === 'base',
          onSelect: () => ctx.onSetUvRegion('base'),
        },
        {
          kind: 'item',
          id: '2d-uv-outer',
          label: 'Target Outer UV',
          checked: ctx.activeUvRegion === 'outer',
          onSelect: () => ctx.onSetUvRegion('outer'),
        },
      ],
    },
  );

  return normalizeContextMenuItems(nodes);
}

export interface Viewport3dMenuContext {
  model: SkinModelType;
  activeUvRegion: LayerId;
  showPixelGrid3d: boolean;
  showGroundGrid: boolean;
  lightingPreset: LightingPreset;
  backgroundPreset: BackgroundPreset;
  turntable: boolean;
  animationMode: AnimationMode;
  animationPlaying: boolean;
  partVisibility: BodyPartVisibility;
  sampleHex: string | null;
  equippedCapeName?: string | null;
  capeAnimated?: boolean;
  onResetCamera: () => void;
  onFitCharacter: () => void;
  onResetViewAll: () => void;
  onCameraPreset: (preset: CameraViewPreset) => void;
  onTogglePixelGrid3d: () => void;
  onToggleGroundGrid: () => void;
  onSetLightingPreset: (preset: LightingPreset) => void;
  onSetBackgroundPreset: (preset: BackgroundPreset) => void;
  onSetModel: (model: SkinModelType) => void;
  onSetUvRegion: (region: LayerId) => void;
  onToggleTurntable: () => void;
  onSetAnimationMode: (mode: AnimationMode) => void;
  onToggleAnimationPlaying: () => void;
  onTogglePartVisibility: (part: BodyPartId) => void;
  onShowAllParts: () => void;
  onHideAllParts: () => void;
  onSampleColor: () => void;
  onOpenCapeGallery?: () => void;
  onToggleCapeAnimated?: () => void;
  onUnequipCape?: () => void;
}

const CAMERA_VIEWS: Array<{ id: CameraViewPreset; label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Left' },
  { id: 'right', label: 'Right' },
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
];

const BODY_PART_ITEMS: Array<{ id: BodyPartId; label: string }> = [
  { id: 'head', label: 'Head' },
  { id: 'body', label: 'Body' },
  { id: 'rightArm', label: 'Right Arm' },
  { id: 'leftArm', label: 'Left Arm' },
  { id: 'rightLeg', label: 'Right Leg' },
  { id: 'leftLeg', label: 'Left Leg' },
];

export function buildViewport3dContextMenu(ctx: Viewport3dMenuContext): ContextMenuNode[] {
  const nodes: ContextMenuNode[] = [
    {
      kind: 'item',
      id: '3d-reset-camera',
      label: 'Reset Camera',
      icon: 'camera',
      onSelect: ctx.onResetCamera,
    },
    {
      kind: 'item',
      id: '3d-frame-character',
      label: 'Frame Character',
      icon: 'fit',
      onSelect: ctx.onFitCharacter,
    },
    {
      kind: 'item',
      id: '3d-reset-view',
      label: 'Reset View & Pose',
      icon: 'reset',
      onSelect: ctx.onResetViewAll,
    },
    {
      kind: 'submenu',
      id: '3d-camera-sub',
      label: 'Camera View',
      icon: 'camera',
      items: CAMERA_VIEWS.map((view) => ({
        kind: 'item',
        id: `3d-cam-${view.id}`,
        label: view.label,
        onSelect: () => ctx.onCameraPreset(view.id),
      })),
    },
  ];

  if (ctx.sampleHex) {
    nodes.push(
      { kind: 'separator', id: '3d-sep-sample' },
      {
        kind: 'item',
        id: '3d-sample-color',
        label: `Sample Color (${ctx.sampleHex.toUpperCase()})`,
        icon: 'eyedropper',
        colorSwatch: ctx.sampleHex,
        onSelect: ctx.onSampleColor,
      },
    );
  }

  nodes.push(
    { kind: 'separator', id: '3d-sep-guides' },
    {
      kind: 'item',
      id: '3d-pixel-grid',
      label: '3D Pixel Grid',
      icon: 'grid',
      checked: ctx.showPixelGrid3d,
      onSelect: ctx.onTogglePixelGrid3d,
    },
    {
      kind: 'item',
      id: '3d-ground-grid',
      label: 'Ground Grid',
      icon: 'grid',
      checked: ctx.showGroundGrid,
      onSelect: ctx.onToggleGroundGrid,
    },
    {
      kind: 'submenu',
      id: '3d-lighting-sub',
      label: 'Lighting Mode',
      icon: 'sun',
      items: [
        {
          kind: 'item',
          id: '3d-light-flat',
          label: 'Flat',
          checked: ctx.lightingPreset === 'flat',
          onSelect: () => ctx.onSetLightingPreset('flat'),
        },
        {
          kind: 'item',
          id: '3d-light-soft',
          label: 'Soft Studio',
          checked: ctx.lightingPreset === 'soft',
          onSelect: () => ctx.onSetLightingPreset('soft'),
        },
        {
          kind: 'item',
          id: '3d-light-dir',
          label: 'Directional',
          checked: ctx.lightingPreset === 'directional',
          onSelect: () => ctx.onSetLightingPreset('directional'),
        },
      ],
    },
    {
      kind: 'submenu',
      id: '3d-bg-sub',
      label: 'Background',
      icon: 'backdrop',
      items: [
        {
          kind: 'item',
          id: '3d-bg-graphite',
          label: 'Dark Graphite',
          checked: ctx.backgroundPreset === 'graphite',
          onSelect: () => ctx.onSetBackgroundPreset('graphite'),
        },
        {
          kind: 'item',
          id: '3d-bg-studio',
          label: 'Slate Studio',
          checked: ctx.backgroundPreset === 'studio',
          onSelect: () => ctx.onSetBackgroundPreset('studio'),
        },
        {
          kind: 'item',
          id: '3d-bg-sky',
          label: 'Sky',
          checked: ctx.backgroundPreset === 'sky',
          onSelect: () => ctx.onSetBackgroundPreset('sky'),
        },
        {
          kind: 'item',
          id: '3d-bg-checker',
          label: 'Transparent Checker',
          checked: ctx.backgroundPreset === 'checker',
          onSelect: () => ctx.onSetBackgroundPreset('checker'),
        },
      ],
    },
    { kind: 'separator', id: '3d-sep-character' },
    {
      kind: 'submenu',
      id: '3d-model-sub',
      label: 'Model Type',
      icon: 'model',
      items: [
        {
          kind: 'item',
          id: '3d-model-classic',
          label: 'Classic (4px Arms)',
          checked: ctx.model === 'classic',
          onSelect: () => ctx.onSetModel('classic'),
        },
        {
          kind: 'item',
          id: '3d-model-slim',
          label: 'Slim (3px Arms)',
          checked: ctx.model === 'slim',
          onSelect: () => ctx.onSetModel('slim'),
        },
      ],
    },
    {
      kind: 'submenu',
      id: '3d-uv-sub',
      label: 'Active UV Layer',
      icon: 'frame',
      items: [
        {
          kind: 'item',
          id: '3d-uv-base',
          label: 'Inner UV (Base)',
          checked: ctx.activeUvRegion === 'base',
          onSelect: () => ctx.onSetUvRegion('base'),
        },
        {
          kind: 'item',
          id: '3d-uv-outer',
          label: 'Outer UV (Overlay)',
          checked: ctx.activeUvRegion === 'outer',
          onSelect: () => ctx.onSetUvRegion('outer'),
        },
      ],
    },
    {
      kind: 'item',
      id: '3d-turntable',
      label: 'Turntable Spin',
      icon: 'spin',
      checked: ctx.turntable,
      onSelect: ctx.onToggleTurntable,
    },
    {
      kind: 'submenu',
      id: '3d-anim-sub',
      label: 'Animation',
      icon: 'activity',
      items: [
        {
          kind: 'item',
          id: '3d-anim-none',
          label: 'Static Pose',
          checked: ctx.animationMode === 'none',
          onSelect: () => ctx.onSetAnimationMode('none'),
        },
        {
          kind: 'item',
          id: '3d-anim-idle',
          label: 'Idle',
          checked: ctx.animationMode === 'idle',
          onSelect: () => ctx.onSetAnimationMode('idle'),
        },
        {
          kind: 'item',
          id: '3d-anim-walk',
          label: 'Walk',
          checked: ctx.animationMode === 'walk',
          onSelect: () => ctx.onSetAnimationMode('walk'),
        },
        {
          kind: 'item',
          id: '3d-anim-run',
          label: 'Run',
          checked: ctx.animationMode === 'run',
          onSelect: () => ctx.onSetAnimationMode('run'),
        },
        ...(ctx.animationMode !== 'none'
          ? ([
              { kind: 'separator', id: '3d-anim-sep' },
              {
                kind: 'item',
                id: '3d-anim-play',
                label: ctx.animationPlaying ? 'Pause Animation' : 'Play Animation',
                icon: ctx.animationPlaying ? 'pause' : 'play',
                onSelect: ctx.onToggleAnimationPlaying,
              },
            ] satisfies ContextMenuNode[])
          : []),
      ],
    },
    {
      kind: 'submenu',
      id: '3d-parts-sub',
      label: 'Body Parts',
      icon: 'parts',
      items: [
        {
          kind: 'item',
          id: '3d-parts-all',
          label: 'Show All Parts',
          icon: 'eye',
          onSelect: ctx.onShowAllParts,
        },
        {
          kind: 'item',
          id: '3d-parts-none',
          label: 'Hide All Parts',
          icon: 'eyeOff',
          onSelect: ctx.onHideAllParts,
        },
        { kind: 'separator', id: '3d-parts-sep' },
        ...BODY_PART_ITEMS.map((part) => ({
          kind: 'item' as const,
          id: `3d-part-${part.id}`,
          label: part.label,
          checked: ctx.partVisibility[part.id],
          onSelect: () => ctx.onTogglePartVisibility(part.id),
        })),
      ],
    },
    ...(ctx.onOpenCapeGallery
      ? ([
          {
            kind: 'submenu',
            id: '3d-cape-sub',
            label: ctx.equippedCapeName ? `Cape: ${ctx.equippedCapeName}` : 'Cape Preview',
            icon: 'sparkles',
            items: [
              {
                kind: 'item',
                id: '3d-cape-gallery',
                label: 'Cape Gallery…',
                icon: 'sparkles',
                onSelect: ctx.onOpenCapeGallery,
              },
              ...(ctx.onToggleCapeAnimated
                ? ([
                    {
                      kind: 'item',
                      id: '3d-cape-animated',
                      label: 'Animated Cape Motion',
                      checked: ctx.capeAnimated ?? true,
                      onSelect: ctx.onToggleCapeAnimated,
                    },
                  ] satisfies ContextMenuNode[])
                : []),
              ...(ctx.equippedCapeName && ctx.onUnequipCape
                ? ([
                    { kind: 'separator', id: '3d-cape-sep' },
                    {
                      kind: 'item',
                      id: '3d-cape-unequip',
                      label: 'Unequip Cape',
                      icon: 'close',
                      onSelect: ctx.onUnequipCape,
                    },
                  ] satisfies ContextMenuNode[])
                : []),
            ],
          },
        ] satisfies ContextMenuNode[])
      : []),
  );

  return normalizeContextMenuItems(nodes);
}

export interface LayerMaskMenuContext {
  layer: SkinLayer;
  isEditingMask: boolean;
  hasSelection: boolean;
  onToggleMaskEditing: () => void;
  onToggleMaskVisible: () => void;
  onToggleMaskEnabled: () => void;
  onInvertMask: () => void;
  onClearMaskWhite: () => void;
  onFillMaskBlack: () => void;
  onReplaceMaskFromSelection: () => void;
  onDeleteMask: () => void;
}

export function buildLayerMaskContextMenu(ctx: LayerMaskMenuContext): ContextMenuNode[] {
  const maskEnabled = ctx.layer.maskEnabled !== false;
  return normalizeContextMenuItems([
    {
      kind: 'label',
      id: 'mask-header',
      label: `Mask · ${ctx.layer.name}`,
    },
    {
      kind: 'item',
      id: 'mask-edit',
      label: ctx.isEditingMask ? 'Exit Mask Editing' : 'Edit Layer Mask',
      icon: 'maskEdit',
      tone: ctx.isEditingMask ? 'default' : 'accent',
      onSelect: ctx.onToggleMaskEditing,
    },
    {
      kind: 'item',
      id: 'mask-view',
      label: ctx.layer.maskVisible ? 'Hide Mask Overlay' : 'View Mask Overlay',
      icon: 'maskView',
      checked: Boolean(ctx.layer.maskVisible),
      onSelect: ctx.onToggleMaskVisible,
    },
    {
      kind: 'item',
      id: 'mask-enable',
      label: maskEnabled ? 'Disable Mask' : 'Enable Mask',
      icon: 'maskToggle',
      onSelect: ctx.onToggleMaskEnabled,
    },
    {
      kind: 'item',
      id: 'mask-invert',
      label: 'Invert Mask',
      icon: 'maskInvert',
      checked: Boolean(ctx.layer.maskInverted),
      onSelect: ctx.onInvertMask,
    },
    { kind: 'separator', id: 'mask-sep-reset' },
    {
      kind: 'item',
      id: 'mask-clear-white',
      label: 'Clear Mask (White)',
      icon: 'maskWhite',
      disabled: ctx.layer.locked,
      onSelect: ctx.onClearMaskWhite,
    },
    {
      kind: 'item',
      id: 'mask-fill-black',
      label: 'Fill Mask Black',
      icon: 'maskBlack',
      disabled: ctx.layer.locked,
      onSelect: ctx.onFillMaskBlack,
    },
    {
      kind: 'item',
      id: 'mask-from-selection',
      label: 'Replace Mask from Selection',
      icon: 'mask',
      disabled: !ctx.hasSelection,
      onSelect: ctx.onReplaceMaskFromSelection,
    },
    { kind: 'separator', id: 'mask-sep-del' },
    {
      kind: 'item',
      id: 'mask-delete',
      label: 'Delete Mask',
      icon: 'delete',
      tone: 'destructive',
      onSelect: ctx.onDeleteMask,
    },
  ]);
}

export interface LayerRowMenuContext {
  layer: SkinLayer;
  hasMask: boolean;
  isEditingMask: boolean;
  isIsolated: boolean;
  hasSelection: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  canMergeDown: boolean;
  canDelete: boolean;
  onEditTarget: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onToggleVisibility: () => void;
  onToggleLock: () => void;
  onToggleIsolate: () => void;
  onAddWhiteMask: () => void;
  onAddBlackMask: () => void;
  onAddMaskFromSelection: () => void;
  onToggleMaskEditing: () => void;
  onToggleMaskVisible: () => void;
  onToggleMaskEnabled: () => void;
  onInvertMask: () => void;
  onClearMaskWhite: () => void;
  onFillMaskBlack: () => void;
  onDeleteMask: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onMergeDown: () => void;
  /** Opens the Make Opaque dialog for raster layers. */
  onMakeOpaque?: () => void;
  onClearLayerPixels: () => void;
  onDeleteLayer: () => void;
}

export function buildLayerRowContextMenu(ctx: LayerRowMenuContext): ContextMenuNode[] {
  const isAdj = ctx.layer.type === 'adjustment';
  const maskEnabled = ctx.layer.maskEnabled !== false;

  const maskSubItems: ContextMenuNode[] = !ctx.hasMask
    ? [
        {
          kind: 'item',
          id: 'layer-mask-add-white',
          label: 'Add White Mask (Reveal All)',
          icon: 'maskWhite',
          onSelect: ctx.onAddWhiteMask,
        },
        {
          kind: 'item',
          id: 'layer-mask-add-black',
          label: 'Add Black Mask (Hide All)',
          icon: 'maskBlack',
          onSelect: ctx.onAddBlackMask,
        },
        {
          kind: 'item',
          id: 'layer-mask-add-sel',
          label: 'Add Mask from Selection',
          icon: 'mask',
          disabled: !ctx.hasSelection,
          onSelect: ctx.onAddMaskFromSelection,
        },
      ]
    : [
        {
          kind: 'item',
          id: 'layer-mask-edit',
          label: ctx.isEditingMask ? 'Exit Mask Editing' : 'Edit Layer Mask',
          icon: 'maskEdit',
          onSelect: ctx.onToggleMaskEditing,
        },
        {
          kind: 'item',
          id: 'layer-mask-view',
          label: ctx.layer.maskVisible ? 'Hide Mask Overlay' : 'View Mask Overlay',
          icon: 'maskView',
          checked: Boolean(ctx.layer.maskVisible),
          onSelect: ctx.onToggleMaskVisible,
        },
        {
          kind: 'item',
          id: 'layer-mask-enable',
          label: maskEnabled ? 'Disable Mask' : 'Enable Mask',
          icon: 'maskToggle',
          onSelect: ctx.onToggleMaskEnabled,
        },
        {
          kind: 'item',
          id: 'layer-mask-invert',
          label: 'Invert Mask',
          icon: 'maskInvert',
          checked: Boolean(ctx.layer.maskInverted),
          onSelect: ctx.onInvertMask,
        },
        { kind: 'separator', id: 'layer-mask-sep-1' },
        {
          kind: 'item',
          id: 'layer-mask-white',
          label: 'Clear Mask (White)',
          icon: 'maskWhite',
          disabled: ctx.layer.locked,
          onSelect: ctx.onClearMaskWhite,
        },
        {
          kind: 'item',
          id: 'layer-mask-black',
          label: 'Fill Mask Black',
          icon: 'maskBlack',
          disabled: ctx.layer.locked,
          onSelect: ctx.onFillMaskBlack,
        },
        {
          kind: 'item',
          id: 'layer-mask-sel',
          label: 'Replace Mask from Selection',
          icon: 'mask',
          disabled: !ctx.hasSelection,
          onSelect: ctx.onAddMaskFromSelection,
        },
        { kind: 'separator', id: 'layer-mask-sep-2' },
        {
          kind: 'item',
          id: 'layer-mask-delete',
          label: 'Delete Mask',
          icon: 'delete',
          tone: 'destructive',
          onSelect: ctx.onDeleteMask,
        },
      ];

  const nodes: ContextMenuNode[] = [
    {
      kind: 'label',
      id: 'layer-header',
      label: ctx.layer.name,
    },
    {
      kind: 'item',
      id: 'layer-edit-target',
      label: isAdj ? 'Edit Adjustment Settings' : 'Edit Layer Pixels',
      icon: isAdj ? 'layerSettings' : 'tool',
      onSelect: ctx.onEditTarget,
    },
    {
      kind: 'item',
      id: 'layer-rename',
      label: 'Rename Layer',
      icon: 'rename',
      onSelect: ctx.onRename,
    },
    {
      kind: 'item',
      id: 'layer-duplicate',
      label: 'Duplicate Layer',
      icon: 'duplicate',
      onSelect: ctx.onDuplicate,
    },
    { kind: 'separator', id: 'layer-sep-state' },
    {
      kind: 'item',
      id: 'layer-visibility',
      label: ctx.layer.visible ? 'Hide Layer' : 'Show Layer',
      icon: ctx.layer.visible ? 'eyeOff' : 'eye',
      onSelect: ctx.onToggleVisibility,
    },
    {
      kind: 'item',
      id: 'layer-lock',
      label: ctx.layer.locked ? 'Unlock Layer' : 'Lock Layer',
      icon: ctx.layer.locked ? 'unlock' : 'lock',
      onSelect: ctx.onToggleLock,
    },
    {
      kind: 'item',
      id: 'layer-isolate',
      label: ctx.isIsolated ? 'Exit Isolation Mode' : 'Isolate Layer',
      icon: 'isolate',
      checked: ctx.isIsolated,
      onSelect: ctx.onToggleIsolate,
    },
    { kind: 'separator', id: 'layer-sep-mask' },
    {
      kind: 'submenu',
      id: 'layer-mask-sub',
      label: ctx.hasMask ? 'Layer Mask' : 'Add Layer Mask',
      icon: 'mask',
      items: maskSubItems,
    },
    { kind: 'separator', id: 'layer-sep-order' },
    {
      kind: 'item',
      id: 'layer-move-up',
      label: 'Move Layer Up',
      icon: 'moveUp',
      disabled: !ctx.canMoveUp,
      onSelect: ctx.onMoveUp,
    },
    {
      kind: 'item',
      id: 'layer-move-down',
      label: 'Move Layer Down',
      icon: 'moveDown',
      disabled: !ctx.canMoveDown,
      onSelect: ctx.onMoveDown,
    },
    {
      kind: 'item',
      id: 'layer-merge-down',
      label: 'Merge Down',
      icon: 'merge',
      disabled: !ctx.canMergeDown,
      onSelect: ctx.onMergeDown,
    },
  ];

  if (!isAdj) {
    nodes.push(
      { kind: 'separator', id: 'layer-sep-px' },
      ...(ctx.onMakeOpaque
        ? [
            {
              kind: 'item' as const,
              id: 'layer-make-opaque',
              label: 'Alpha Operations…',
              icon: 'sliders' as const,
              disabled: ctx.layer.locked,
              onSelect: ctx.onMakeOpaque,
            },
          ]
        : []),
      {
        kind: 'item',
        id: 'layer-clear-pixels',
        label: 'Clear Layer Pixels',
        icon: 'eraser',
        disabled: ctx.layer.locked,
        tone: 'destructive',
        onSelect: ctx.onClearLayerPixels,
      },
    );
  }

  nodes.push(
    { kind: 'separator', id: 'layer-sep-delete' },
    {
      kind: 'item',
      id: 'layer-delete',
      label: 'Delete Layer',
      icon: 'delete',
      disabled: !ctx.canDelete,
      tone: 'destructive',
      onSelect: ctx.onDeleteLayer,
    },
  );

  return normalizeContextMenuItems(nodes);
}

export interface LayerEmptyMenuContext {
  hasBaseLayer: boolean;
  canMergeVisible: boolean;
  canFlatten: boolean;
  hasIsolated: boolean;
  onCreateLayer: () => void;
  onCreateAdjustment: (type: AdjustmentType) => void;
  onAddBaseLayer: () => void;
  onImportSkinAsLayer: () => void;
  onMergeVisible: () => void;
  onFlattenImage: () => void;
  onExitIsolation: () => void;
}

export function buildLayerEmptyContextMenu(ctx: LayerEmptyMenuContext): ContextMenuNode[] {
  const nodes: ContextMenuNode[] = [
    {
      kind: 'item',
      id: 'layers-new-pixel',
      label: 'New Empty Layer',
      icon: 'layerAdd',
      tone: 'accent',
      onSelect: ctx.onCreateLayer,
    },
    {
      kind: 'submenu',
      id: 'layers-new-adj',
      label: 'New Adjustment Layer',
      icon: 'adjustment',
      items: [
        {
          kind: 'item',
          id: 'layers-adj-recolor',
          label: 'Recolor',
          icon: 'palette',
          onSelect: () => ctx.onCreateAdjustment('recolor'),
        },
        {
          kind: 'item',
          id: 'layers-adj-curves',
          label: 'RGB Curves',
          icon: 'sliders',
          onSelect: () => ctx.onCreateAdjustment('curves'),
        },
        {
          kind: 'item',
          id: 'layers-adj-hsv',
          label: 'Hue & Saturation',
          icon: 'sun',
          onSelect: () => ctx.onCreateAdjustment('hsv'),
        },
        {
          kind: 'item',
          id: 'layers-adj-tone',
          label: 'Tone & Color',
          icon: 'sun',
          onSelect: () => ctx.onCreateAdjustment('tone'),
        },
      ],
    },
  ];

  if (!ctx.hasBaseLayer) {
    nodes.push({
      kind: 'item',
      id: 'layers-add-base',
      label: 'Add Base Skin Layer',
      icon: 'layerAdd',
      onSelect: ctx.onAddBaseLayer,
    });
  }

  nodes.push(
    {
      kind: 'item',
      id: 'layers-import',
      label: 'Import Skin as Layer…',
      icon: 'imagePlus',
      onSelect: ctx.onImportSkinAsLayer,
    },
    { kind: 'separator', id: 'layers-empty-sep' },
    {
      kind: 'item',
      id: 'layers-merge-visible',
      label: 'Merge Visible Layers',
      icon: 'merge',
      disabled: !ctx.canMergeVisible,
      onSelect: ctx.onMergeVisible,
    },
    {
      kind: 'item',
      id: 'layers-flatten',
      label: 'Flatten Image',
      icon: 'merge',
      disabled: !ctx.canFlatten,
      onSelect: ctx.onFlattenImage,
    },
  );

  if (ctx.hasIsolated) {
    nodes.push(
      { kind: 'separator', id: 'layers-iso-sep' },
      {
        kind: 'item',
        id: 'layers-exit-iso',
        label: 'Exit Isolation Mode',
        icon: 'isolate',
        onSelect: ctx.onExitIsolation,
      },
    );
  }

  return normalizeContextMenuItems(nodes);
}

export interface ToolButtonMenuContext {
  pane: WorkspacePaneId;
  tool: ToolId;
  toolLabel: string;
  shortcut?: string;
  isSelected: boolean;
  mirror: MirrorSettings;
  presets: BrushPreset[];
  activePresetId: string | null;
  selection: SelectionRect | null;
  onSelectTool: () => void;
  onOpenSettings: () => void;
  onResetToolSettings: () => void;
  onToggleMirror: () => void;
  onApplyPreset: (presetId: string) => void;
  onSelectAll?: () => void;
  onDeselect?: () => void;
  onToggleTextureFlipH?: () => void;
  onToggleTextureFlipV?: () => void;
  onResetCamera?: () => void;
}

export function buildToolButtonContextMenu(ctx: ToolButtonMenuContext): ContextMenuNode[] {
  const toolPresets = ctx.presets.filter((p) => p.tool === ctx.tool);
  const showMirror = ctx.tool !== 'eyedropper' && ctx.tool !== 'select' && ctx.tool !== 'move';

  const nodes: ContextMenuNode[] = [
    {
      kind: 'label',
      id: 'tool-header',
      label: `${ctx.pane.toUpperCase()} · ${ctx.toolLabel}`,
    },
    {
      kind: 'item',
      id: 'tool-select',
      label: `Select ${ctx.toolLabel}`,
      icon: 'tool',
      shortcut: ctx.shortcut,
      checked: ctx.isSelected,
      onSelect: ctx.onSelectTool,
    },
    {
      kind: 'item',
      id: 'tool-open-settings',
      label: 'Open Tool Settings',
      icon: 'sliders',
      onSelect: ctx.onOpenSettings,
    },
    {
      kind: 'item',
      id: 'tool-reset-settings',
      label: 'Reset Tool Settings',
      icon: 'reset',
      onSelect: ctx.onResetToolSettings,
    },
  ];

  if (toolPresets.length > 0) {
    nodes.push({
      kind: 'submenu',
      id: 'tool-presets-sub',
      label: 'Saved Presets',
      icon: 'sparkles',
      items: toolPresets.map((preset) => ({
        kind: 'item' as const,
        id: `tool-preset-${preset.id}`,
        label: preset.name,
        checked: ctx.activePresetId === preset.id,
        onSelect: () => ctx.onApplyPreset(preset.id),
      })),
    });
  }

  if (showMirror) {
    nodes.push(
      { kind: 'separator', id: 'tool-sep-mirror' },
      {
        kind: 'item',
        id: 'tool-toggle-mirror',
        label: 'Mirror Painting',
        icon: 'mirror',
        shortcut: 'S',
        checked: ctx.mirror.enabled,
        onSelect: ctx.onToggleMirror,
      },
    );
  }

  if (ctx.tool === 'select' && ctx.onSelectAll && ctx.onDeselect) {
    nodes.push(
      { kind: 'separator', id: 'tool-sep-sel' },
      {
        kind: 'item',
        id: 'tool-select-all',
        label: 'Select All Canvas',
        icon: 'selectAll',
        shortcut: 'Ctrl+A',
        onSelect: ctx.onSelectAll,
      },
      {
        kind: 'item',
        id: 'tool-deselect',
        label: 'Deselect',
        icon: 'deselect',
        disabled: !ctx.selection,
        onSelect: ctx.onDeselect,
      },
    );
  }

  if (ctx.tool === 'texture' && ctx.onToggleTextureFlipH && ctx.onToggleTextureFlipV) {
    nodes.push(
      { kind: 'separator', id: 'tool-sep-tex' },
      {
        kind: 'item',
        id: 'tool-tex-flip-h',
        label: 'Flip Pattern Horizontal',
        icon: 'flipH',
        onSelect: ctx.onToggleTextureFlipH,
      },
      {
        kind: 'item',
        id: 'tool-tex-flip-v',
        label: 'Flip Pattern Vertical',
        icon: 'flipV',
        onSelect: ctx.onToggleTextureFlipV,
      },
    );
  }

  if (ctx.pane === '3d' && ctx.onResetCamera) {
    nodes.push(
      { kind: 'separator', id: 'tool-sep-cam' },
      {
        kind: 'item',
        id: 'tool-3d-reset-cam',
        label: 'Reset 3D Camera',
        icon: 'camera',
        onSelect: ctx.onResetCamera,
      },
    );
  }

  return normalizeContextMenuItems(nodes);
}

export interface ToolbarMenuContext {
  kind: 'top' | '2d' | '3d';
  canUndo?: boolean;
  canRedo?: boolean;
  layout?: WorkspaceLayout;
  showLayerPanel?: boolean;
  toolLabel?: string;
  mirrorEnabled?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onSaveProject?: () => void;
  onImportSkin?: () => void;
  onExportPng?: () => void;
  onSetLayout?: (layout: WorkspaceLayout) => void;
  onToggleLayersPanel?: () => void;
  onOpenToolSettings?: () => void;
  onResetCurrentTool?: () => void;
  onSwapColors?: () => void;
  onToggleMirror?: () => void;
  onResetPaneView?: () => void;
}

export function buildToolbarContextMenu(ctx: ToolbarMenuContext): ContextMenuNode[] {
  if (ctx.kind === 'top') {
    return normalizeContextMenuItems([
      {
        kind: 'item',
        id: 'top-undo',
        label: 'Undo',
        icon: 'undo',
        shortcut: 'Ctrl+Z',
        disabled: !ctx.canUndo,
        onSelect: ctx.onUndo ?? (() => {}),
      },
      {
        kind: 'item',
        id: 'top-redo',
        label: 'Redo',
        icon: 'redo',
        shortcut: 'Ctrl+Y',
        disabled: !ctx.canRedo,
        onSelect: ctx.onRedo ?? (() => {}),
      },
      { kind: 'separator', id: 'top-sep-file' },
      {
        kind: 'item',
        id: 'top-save',
        label: 'Save Project (.kssp)',
        icon: 'save',
        shortcut: 'Ctrl+S',
        onSelect: ctx.onSaveProject ?? (() => {}),
      },
      {
        kind: 'item',
        id: 'top-import',
        label: 'Import Skin / Layer…',
        icon: 'imagePlus',
        shortcut: 'Ctrl+O',
        onSelect: ctx.onImportSkin ?? (() => {}),
      },
      {
        kind: 'item',
        id: 'top-export',
        label: 'Export Minecraft PNG…',
        icon: 'download',
        shortcut: 'Ctrl+Shift+S',
        tone: 'accent',
        onSelect: ctx.onExportPng ?? (() => {}),
      },
      { kind: 'separator', id: 'top-sep-layout' },
      {
        kind: 'submenu',
        id: 'top-layout-sub',
        label: 'Workspace Layout',
        icon: 'layout',
        items: [
          {
            kind: 'item',
            id: 'top-layout-split',
            label: 'Split View (3D + 2D)',
            checked: ctx.layout === 'split',
            onSelect: () => ctx.onSetLayout?.('split'),
          },
          {
            kind: 'item',
            id: 'top-layout-3d',
            label: '3D Only',
            checked: ctx.layout === '3d',
            onSelect: () => ctx.onSetLayout?.('3d'),
          },
          {
            kind: 'item',
            id: 'top-layout-2d',
            label: '2D Only',
            checked: ctx.layout === '2d',
            onSelect: () => ctx.onSetLayout?.('2d'),
          },
        ],
      },
      {
        kind: 'item',
        id: 'top-toggle-layers',
        label: 'Layers Panel',
        icon: 'layerAdd',
        checked: Boolean(ctx.showLayerPanel),
        onSelect: ctx.onToggleLayersPanel ?? (() => {}),
      },
    ]);
  }

  return normalizeContextMenuItems([
    {
      kind: 'label',
      id: 'pane-bar-header',
      label: `${ctx.kind.toUpperCase()} Toolbar`,
    },
    {
      kind: 'item',
      id: 'pane-bar-settings',
      label: `Open ${ctx.toolLabel ?? 'Tool'} Settings`,
      icon: 'sliders',
      onSelect: ctx.onOpenToolSettings ?? (() => {}),
    },
    {
      kind: 'item',
      id: 'pane-bar-reset-tool',
      label: `Reset ${ctx.toolLabel ?? 'Tool'} Settings`,
      icon: 'reset',
      onSelect: ctx.onResetCurrentTool ?? (() => {}),
    },
    { kind: 'separator', id: 'pane-bar-sep' },
    {
      kind: 'item',
      id: 'pane-bar-swap',
      label: 'Swap FG / BG Colors',
      icon: 'swap',
      shortcut: 'X',
      onSelect: ctx.onSwapColors ?? (() => {}),
    },
    {
      kind: 'item',
      id: 'pane-bar-mirror',
      label: 'Mirror Painting',
      icon: 'mirror',
      shortcut: 'S',
      checked: Boolean(ctx.mirrorEnabled),
      onSelect: ctx.onToggleMirror ?? (() => {}),
    },
    { kind: 'separator', id: 'pane-bar-sep-view' },
    {
      kind: 'item',
      id: 'pane-bar-reset-view',
      label: ctx.kind === '3d' ? 'Reset 3D Camera' : 'Fit 2D Canvas',
      icon: ctx.kind === '3d' ? 'camera' : 'fit',
      onSelect: ctx.onResetPaneView ?? (() => {}),
    },
  ]);
}

export interface ColorSwatchMenuContext {
  source: 'palette' | 'recent' | 'foreground' | 'trigger';
  hex: string;
  primaryHex: string;
  onUseForeground: () => void;
  onUseBackground: () => void;
  onCopyHex: () => void;
  onPasteHex?: () => void;
  onAddCurrentToPalette?: () => void;
  onAddThisToPalette?: () => void;
  onRemoveFromPalette?: () => void;
  onSwapColors?: () => void;
  onResetDefaultColor?: () => void;
  onOpenPicker?: () => void;
}

export function buildColorSwatchContextMenu(ctx: ColorSwatchMenuContext): ContextMenuNode[] {
  const upper = ctx.hex.toUpperCase();
  const nodes: ContextMenuNode[] = [
    {
      kind: 'label',
      id: 'color-header',
      label: upper,
    },
  ];

  if (ctx.source === 'trigger' && ctx.onOpenPicker) {
    nodes.push({
      kind: 'item',
      id: 'color-open-picker',
      label: 'Open Color Picker',
      icon: 'palette',
      colorSwatch: ctx.hex,
      onSelect: ctx.onOpenPicker,
    });
  }

  if (ctx.source === 'palette' || ctx.source === 'recent') {
    nodes.push(
      {
        kind: 'item',
        id: 'color-use-fg',
        label: 'Set as Foreground Color',
        icon: 'palette',
        colorSwatch: ctx.hex,
        onSelect: ctx.onUseForeground,
      },
      {
        kind: 'item',
        id: 'color-use-bg',
        label: 'Set as Background Color',
        icon: 'swap',
        onSelect: ctx.onUseBackground,
      },
    );
  }

  nodes.push({
    kind: 'item',
    id: 'color-copy',
    label: `Copy HEX (${upper})`,
    icon: 'copy',
    onSelect: ctx.onCopyHex,
  });

  if (ctx.onPasteHex) {
    nodes.push({
      kind: 'item',
      id: 'color-paste',
      label: 'Paste HEX as Foreground',
      icon: 'paste',
      onSelect: ctx.onPasteHex,
    });
  }

  if (ctx.source === 'recent' && ctx.onAddThisToPalette) {
    nodes.push(
      { kind: 'separator', id: 'color-sep-pal' },
      {
        kind: 'item',
        id: 'color-add-this',
        label: 'Add to Custom Palette',
        icon: 'layerAdd',
        onSelect: ctx.onAddThisToPalette,
      },
    );
  }

  if ((ctx.source === 'foreground' || ctx.source === 'trigger') && ctx.onAddCurrentToPalette) {
    nodes.push(
      { kind: 'separator', id: 'color-sep-fg' },
      {
        kind: 'item',
        id: 'color-add-current',
        label: `Add ${ctx.primaryHex.toUpperCase()} to Palette`,
        icon: 'layerAdd',
        onSelect: ctx.onAddCurrentToPalette,
      },
    );
  }

  if (ctx.source === 'palette') {
    if (ctx.onAddCurrentToPalette) {
      nodes.push(
        { kind: 'separator', id: 'color-sep-pal-cur' },
        {
          kind: 'item',
          id: 'color-add-current',
          label: `Add Current (${ctx.primaryHex.toUpperCase()})`,
          icon: 'layerAdd',
          onSelect: ctx.onAddCurrentToPalette,
        },
      );
    }
    if (ctx.onRemoveFromPalette) {
      nodes.push({
        kind: 'item',
        id: 'color-remove-pal',
        label: 'Remove from Palette',
        icon: 'delete',
        tone: 'destructive',
        onSelect: ctx.onRemoveFromPalette,
      });
    }
  }

  if (ctx.onSwapColors || ctx.onResetDefaultColor) {
    nodes.push({ kind: 'separator', id: 'color-sep-swap' });
    if (ctx.onSwapColors) {
      nodes.push({
        kind: 'item',
        id: 'color-swap',
        label: 'Swap FG / BG Colors',
        icon: 'swap',
        shortcut: 'X',
        onSelect: ctx.onSwapColors,
      });
    }
    if (ctx.onResetDefaultColor) {
      nodes.push({
        kind: 'item',
        id: 'color-reset-default',
        label: 'Reset to Lime (#84CC16)',
        icon: 'reset',
        onSelect: ctx.onResetDefaultColor,
      });
    }
  }

  return normalizeContextMenuItems(nodes);
}

export interface RecentProjectMenuContext {
  projectName: string;
  onOpen: () => void;
  onDownload: () => void;
  onDelete: () => void;
}

export function buildRecentProjectContextMenu(ctx: RecentProjectMenuContext): ContextMenuNode[] {
  return normalizeContextMenuItems([
    {
      kind: 'label',
      id: 'proj-header',
      label: ctx.projectName,
    },
    {
      kind: 'item',
      id: 'proj-open',
      label: 'Open Project',
      icon: 'folderOpen',
      tone: 'accent',
      onSelect: ctx.onOpen,
    },
    {
      kind: 'item',
      id: 'proj-download',
      label: 'Download .kssp Archive',
      icon: 'download',
      onSelect: ctx.onDownload,
    },
    { kind: 'separator', id: 'proj-sep-del' },
    {
      kind: 'item',
      id: 'proj-delete',
      label: 'Remove from Recents',
      icon: 'delete',
      tone: 'destructive',
      onSelect: ctx.onDelete,
    },
  ]);
}

export interface CurveEditorMenuContext {
  channel: CurvesChannel;
  channelLabel: string;
  canRemovePoint: boolean;
  onRemovePoint?: () => void;
  onResetChannel: () => void;
  onResetAll: () => void;
}

export function buildCurveEditorContextMenu(ctx: CurveEditorMenuContext): ContextMenuNode[] {
  const nodes: ContextMenuNode[] = [
    {
      kind: 'label',
      id: 'curve-header',
      label: `${ctx.channelLabel} Curve`,
    },
  ];

  if (ctx.onRemovePoint) {
    nodes.push(
      {
        kind: 'item',
        id: 'curve-remove-point',
        label: 'Remove Control Point',
        icon: 'delete',
        disabled: !ctx.canRemovePoint,
        tone: ctx.canRemovePoint ? 'destructive' : 'default',
        onSelect: ctx.onRemovePoint,
      },
      { kind: 'separator', id: 'curve-sep-reset' },
    );
  }

  nodes.push(
    {
      kind: 'item',
      id: 'curve-reset-channel',
      label: `Reset ${ctx.channelLabel} Curve`,
      icon: 'reset',
      onSelect: ctx.onResetChannel,
    },
    {
      kind: 'item',
      id: 'curve-reset-all',
      label: 'Reset All Curves',
      icon: 'reset',
      onSelect: ctx.onResetAll,
    },
  );

  return normalizeContextMenuItems(nodes);
}

export interface BrushPresetMenuContext {
  toolLabel: string;
  activePreset: BrushPreset | null;
  onSavePreset: () => void;
  onRenamePreset?: () => void;
  onDuplicatePreset?: () => void;
  onDeletePreset?: () => void;
  onResetToolSettings: () => void;
}

export function buildBrushPresetContextMenu(ctx: BrushPresetMenuContext): ContextMenuNode[] {
  const nodes: ContextMenuNode[] = [
    {
      kind: 'item',
      id: 'preset-save',
      label: `Save New ${ctx.toolLabel} Preset…`,
      icon: 'save',
      tone: 'accent',
      onSelect: ctx.onSavePreset,
    },
  ];

  if (ctx.activePreset) {
    nodes.push({ kind: 'separator', id: 'preset-sep-act' });
    if (ctx.onRenamePreset) {
      nodes.push({
        kind: 'item',
        id: 'preset-rename',
        label: `Rename "${ctx.activePreset.name}"`,
        icon: 'rename',
        onSelect: ctx.onRenamePreset,
      });
    }
    if (ctx.onDuplicatePreset) {
      nodes.push({
        kind: 'item',
        id: 'preset-dup',
        label: 'Duplicate Preset',
        icon: 'duplicate',
        onSelect: ctx.onDuplicatePreset,
      });
    }
    if (ctx.onDeletePreset) {
      nodes.push({
        kind: 'item',
        id: 'preset-del',
        label: 'Delete Preset',
        icon: 'delete',
        tone: 'destructive',
        onSelect: ctx.onDeletePreset,
      });
    }
  }

  nodes.push(
    { kind: 'separator', id: 'preset-sep-reset' },
    {
      kind: 'item',
      id: 'preset-reset-tool',
      label: `Reset ${ctx.toolLabel} Settings`,
      icon: 'reset',
      onSelect: ctx.onResetToolSettings,
    },
  );

  return normalizeContextMenuItems(nodes);
}

export type { ContextMenuIconId };
