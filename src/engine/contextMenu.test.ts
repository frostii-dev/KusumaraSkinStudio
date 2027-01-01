import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activateContextMenuItem,
  isRightDragExceeded,
  normalizeContextMenuItems,
  resolveContextMenuPoint,
  shouldAllowNativeContextMenu,
  type ContextMenuItemNode,
  type ContextMenuNode,
  type ContextMenuSubmenuNode,
} from './contextMenuRegistry';
import {
  buildBrushPresetContextMenu,
  buildCanvas2dContextMenu,
  buildColorSwatchContextMenu,
  buildCurveEditorContextMenu,
  buildLayerEmptyContextMenu,
  buildLayerMaskContextMenu,
  buildLayerRowContextMenu,
  buildRecentProjectContextMenu,
  buildToolButtonContextMenu,
  buildToolbarContextMenu,
  buildViewport3dContextMenu,
} from './contextMenuBuilders';
import type { BrushPreset, MirrorSettings, SkinLayer } from '../types/skin';

function noop() {}

function findItem(nodes: ContextMenuNode[], id: string): ContextMenuItemNode | undefined {
  for (const node of nodes) {
    if (node.kind === 'item' && node.id === id) return node;
    if (node.kind === 'submenu') {
      const hit = findItem(node.items, id);
      if (hit) return hit;
    }
  }
  return undefined;
}

function findSubmenu(nodes: ContextMenuNode[], id: string): ContextMenuSubmenuNode | undefined {
  for (const node of nodes) {
    if (node.kind === 'submenu') {
      if (node.id === id) return node;
      const hit = findSubmenu(node.items, id);
      if (hit) return hit;
    }
  }
  return undefined;
}

const DEFAULT_MIRROR: MirrorSettings = {
  enabled: false,
  horizontal: true,
  vertical: false,
};

function makeLayer(overrides: Partial<SkinLayer> = {}): SkinLayer {
  return {
    id: 'layer-1',
    name: 'Shirt',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    locked: false,
    type: 'paint',
    ...overrides,
  };
}

test('shouldAllowNativeContextMenu preserves text/number inputs and blocks studio chrome', () => {
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'text' }), true);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'number' }), true);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'search' }), true);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'TEXTAREA' }), true);
  assert.equal(
    shouldAllowNativeContextMenu({ tagName: 'DIV', isContentEditable: true }),
    true,
  );
  assert.equal(
    shouldAllowNativeContextMenu({
      nodeType: 3,
      parentElement: { tagName: 'SPAN', closest: () => ({ tagName: 'TEXTAREA' }) },
    }),
    true,
  );

  // Non-text inputs and interactive canvas/panel elements use custom context menus
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'range' }), false);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'color' }), false);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'INPUT', type: 'checkbox' }), false);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'CANVAS' }), false);
  assert.equal(shouldAllowNativeContextMenu({ tagName: 'BUTTON' }), false);
  assert.equal(shouldAllowNativeContextMenu(null), false);
});

test('isRightDragExceeded distinguishes clean right-click from drag pan/orbit', () => {
  assert.equal(isRightDragExceeded(100, 100, 100, 100), false);
  assert.equal(isRightDragExceeded(100, 100, 104, 100), false);
  assert.equal(isRightDragExceeded(100, 100, 103, 102), false);
  assert.equal(isRightDragExceeded(100, 100, 105, 100), true);
  assert.equal(isRightDragExceeded(100, 100, 104, 104), true);
});

test('resolveContextMenuPoint falls back to target center on keyboard Shift+F10 (0,0)', () => {
  assert.deepEqual(resolveContextMenuPoint(320, 180, { left: 0, top: 0, width: 100, height: 40 }), {
    x: 320,
    y: 180,
  });
  assert.deepEqual(resolveContextMenuPoint(0, 0, { left: 100, top: 50, width: 80, height: 20 }), {
    x: 140,
    y: 60,
  });
  assert.deepEqual(resolveContextMenuPoint(0, 0, null), { x: 16, y: 16 });
});

test('normalizeContextMenuItems strips redundant separators and guards disabled execution', () => {
  let called = 0;
  const nodes = normalizeContextMenuItems([
    { kind: 'separator', id: 's1' },
    { kind: 'item', id: 'a', label: 'Enabled', onSelect: () => { called += 1; } },
    { kind: 'separator', id: 's2' },
    { kind: 'separator', id: 's3' },
    { kind: 'submenu', id: 'empty-sub', label: 'Empty', items: [] },
    { kind: 'item', id: 'b', label: 'Disabled', disabled: true, onSelect: () => { called += 100; } },
    { kind: 'label', id: 'trailing-label', label: 'Orphan Header' },
    { kind: 'separator', id: 's4' },
  ]);

  assert.equal(nodes.length, 3);
  assert.deepEqual(
    nodes.map((n) => n.id),
    ['a', 's2', 'b'],
  );

  const enabled = findItem(nodes, 'a')!;
  const disabled = findItem(nodes, 'b')!;
  assert.equal(activateContextMenuItem(enabled), true);
  assert.equal(activateContextMenuItem(disabled), false);
  assert.equal(called, 1);
});

test('buildCanvas2dContextMenu reflects selection, transform, lock, and mask-edit states', () => {
  const baseCtx = {
    hasSelection: false,
    hasClipboard: false,
    isTransforming: false,
    hasTransformSession: false,
    isLocked: false,
    isAdjustment: false,
    isMaskEditing: false,
    hasMask: false,
    canUndo: true,
    canRedo: false,
    hasOpaqueSample: true,
    sampleHex: '#ff5500',
    uvFaceLabel: 'Head Front',
    activeUvRegion: 'base' as const,
    showPixelGrid: true,
    showRegionOutlines: true,
    showRegionLabels: false,
    mode2dPan: false,
    zoom: 8,
    onCut: noop,
    onCopy: noop,
    onPaste: noop,
    onDeleteSelectionPixels: noop,
    onSelectAll: noop,
    onSelectUvFace: noop,
    onFillSelection: noop,
    onAddMaskFromSelection: noop,
    onDeselect: noop,
    onEnterTransform: noop,
    onTransformFlipH: noop,
    onTransformFlipV: noop,
    onTransformRotate90: noop,
    onTransformRotate180: noop,
    onTransformRotate270: noop,
    onTransformCommit: noop,
    onTransformCancel: noop,
    onTransformReset: noop,
    onSampleColor: noop,
    onUndo: noop,
    onRedo: noop,
    onFitView: noop,
    onResetPan: noop,
    onZoomIn: noop,
    onZoomOut: noop,
    onTogglePanMode: noop,
    onTogglePixelGrid: noop,
    onToggleRegionOutlines: noop,
    onToggleRegionLabels: noop,
    onSetUvRegion: noop,
  };

  const noSel = buildCanvas2dContextMenu(baseCtx);
  assert.equal(findItem(noSel, '2d-cut')?.disabled, true);
  assert.equal(findItem(noSel, '2d-fill-selection')?.disabled, true);
  assert.equal(findItem(noSel, '2d-mask-from-selection')?.disabled, true);
  assert.equal(findItem(noSel, '2d-select-uv-face')?.label, 'Select UV Face (Head Front)');
  assert.equal(findItem(noSel, '2d-sample-color')?.label, 'Sample Color (#FF5500)');
  assert.equal(findItem(noSel, '2d-undo')?.disabled, false);
  assert.equal(findItem(noSel, '2d-redo')?.disabled, true);

  const withSel = buildCanvas2dContextMenu({
    ...baseCtx,
    hasSelection: true,
    hasClipboard: true,
    hasMask: true,
  });
  assert.equal(findItem(withSel, '2d-cut')?.disabled, false);
  assert.equal(findItem(withSel, '2d-copy')?.disabled, false);
  assert.equal(findItem(withSel, '2d-paste')?.disabled, false);
  assert.equal(findItem(withSel, '2d-fill-selection')?.disabled, false);
  assert.equal(findItem(withSel, '2d-mask-from-selection')?.label, 'Replace Mask from Selection');
  assert.equal(findItem(withSel, '2d-transform-selection')?.disabled, false);

  const transforming = buildCanvas2dContextMenu({
    ...baseCtx,
    hasSelection: true,
    isTransforming: true,
    hasTransformSession: true,
  });
  assert.equal(findItem(transforming, '2d-transform-selection')?.label, 'Apply Transform');
  assert.ok(findItem(transforming, '2d-tf-reset'));
  assert.ok(findItem(transforming, '2d-tf-cancel'));

  const locked = buildCanvas2dContextMenu({
    ...baseCtx,
    hasSelection: true,
    isLocked: true,
  });
  assert.equal(findItem(locked, '2d-cut')?.disabled, true);
  assert.equal(findItem(locked, '2d-copy')?.disabled, false);
  assert.equal(findItem(locked, '2d-fill-selection')?.disabled, true);
  // Creating a mask from selection still works even when pixels are locked, and Undo/Select All remain enabled
  assert.equal(findItem(locked, '2d-select-all')?.disabled ?? false, false);
});

test('buildViewport3dContextMenu contains only non-destructive viewport/camera/preview actions', () => {
  const nodes = buildViewport3dContextMenu({
    model: 'classic',
    activeUvRegion: 'base',
    showPixelGrid3d: false,
    showGroundGrid: true,
    lightingPreset: 'soft',
    backgroundPreset: 'studio',
    turntable: false,
    animationMode: 'idle',
    animationPlaying: true,
    partVisibility: {
      head: true,
      body: true,
      rightArm: true,
      leftArm: true,
      rightLeg: true,
      leftLeg: false,
    },
    sampleHex: '#84cc16',
    onResetCamera: noop,
    onFitCharacter: noop,
    onResetViewAll: noop,
    onCameraPreset: noop,
    onTogglePixelGrid3d: noop,
    onToggleGroundGrid: noop,
    onSetLightingPreset: noop,
    onSetBackgroundPreset: noop,
    onSetModel: noop,
    onSetUvRegion: noop,
    onToggleTurntable: noop,
    onSetAnimationMode: noop,
    onToggleAnimationPlaying: noop,
    onTogglePartVisibility: noop,
    onShowAllParts: noop,
    onHideAllParts: noop,
    onSampleColor: noop,
  });

  assert.ok(findItem(nodes, '3d-reset-camera'));
  assert.ok(findItem(nodes, '3d-frame-character'));
  assert.ok(findItem(nodes, '3d-sample-color'));
  assert.equal(findItem(nodes, '3d-ground-grid')?.checked, true);
  assert.equal(findItem(nodes, '3d-part-leftLeg')?.checked, false);
  assert.equal(findItem(nodes, '3d-anim-play')?.label, 'Pause Animation');

  // Verify no destructive canvas/layer editing actions leak into the 3D menu
  const forbiddenIds = ['2d-cut', '2d-clear-selection', 'layer-delete', 'layers-flatten'];
  for (const id of forbiddenIds) {
    assert.equal(findItem(nodes, id), undefined);
  }
});

test('Layer mask, row, and empty-area builders differentiate targets cleanly', () => {
  const pixelLayer = makeLayer({ id: 'l-px', name: 'Jacket', maskEnabled: false, maskInverted: true });
  const maskMenu = buildLayerMaskContextMenu({
    layer: pixelLayer,
    isEditingMask: true,
    hasSelection: true,
    onToggleMaskEditing: noop,
    onToggleMaskVisible: noop,
    onToggleMaskEnabled: noop,
    onInvertMask: noop,
    onClearMaskWhite: noop,
    onFillMaskBlack: noop,
    onReplaceMaskFromSelection: noop,
    onDeleteMask: noop,
  });
  assert.equal(findItem(maskMenu, 'mask-edit')?.label, 'Exit Mask Editing');
  assert.equal(findItem(maskMenu, 'mask-enable')?.label, 'Enable Mask');
  assert.equal(findItem(maskMenu, 'mask-invert')?.checked, true);
  assert.equal(findItem(maskMenu, 'mask-from-selection')?.disabled, false);

  const rowMenuUnmasked = buildLayerRowContextMenu({
    layer: makeLayer(),
    hasMask: false,
    isEditingMask: false,
    isIsolated: false,
    hasSelection: false,
    canMoveUp: false,
    canMoveDown: true,
    canMergeDown: true,
    canDelete: true,
    onEditTarget: noop,
    onRename: noop,
    onDuplicate: noop,
    onToggleVisibility: noop,
    onToggleLock: noop,
    onToggleIsolate: noop,
    onAddWhiteMask: noop,
    onAddBlackMask: noop,
    onAddMaskFromSelection: noop,
    onToggleMaskEditing: noop,
    onToggleMaskVisible: noop,
    onToggleMaskEnabled: noop,
    onInvertMask: noop,
    onClearMaskWhite: noop,
    onFillMaskBlack: noop,
    onDeleteMask: noop,
    onMoveUp: noop,
    onMoveDown: noop,
    onMergeDown: noop,
    onAdjustColors: noop,
    onClearLayerPixels: noop,
    onDeleteLayer: noop,
  });
  assert.equal(findSubmenu(rowMenuUnmasked, 'layer-mask-sub')?.label, 'Add Layer Mask');
  assert.equal(findItem(rowMenuUnmasked, 'layer-mask-add-sel')?.disabled, true);
  assert.equal(findItem(rowMenuUnmasked, 'layer-move-up')?.disabled, true);
  assert.equal(findItem(rowMenuUnmasked, 'layer-move-down')?.disabled, false);
  assert.ok(findItem(rowMenuUnmasked, 'layer-adjust-colors'));

  const adjRowMenu = buildLayerRowContextMenu({
    layer: makeLayer({ id: 'adj-1', name: 'Recolor', type: 'adjustment', adjustmentType: 'recolor' }),
    hasMask: true,
    isEditingMask: false,
    isIsolated: false,
    hasSelection: true,
    canMoveUp: true,
    canMoveDown: false,
    canMergeDown: false,
    canDelete: true,
    onEditTarget: noop,
    onRename: noop,
    onDuplicate: noop,
    onToggleVisibility: noop,
    onToggleLock: noop,
    onToggleIsolate: noop,
    onAddWhiteMask: noop,
    onAddBlackMask: noop,
    onAddMaskFromSelection: noop,
    onToggleMaskEditing: noop,
    onToggleMaskVisible: noop,
    onToggleMaskEnabled: noop,
    onInvertMask: noop,
    onClearMaskWhite: noop,
    onFillMaskBlack: noop,
    onDeleteMask: noop,
    onMoveUp: noop,
    onMoveDown: noop,
    onMergeDown: noop,
    onAdjustColors: noop,
    onClearLayerPixels: noop,
    onDeleteLayer: noop,
  });
  assert.equal(findItem(adjRowMenu, 'layer-edit-target')?.label, 'Edit Adjustment Settings');
  assert.equal(findItem(adjRowMenu, 'layer-clear-pixels'), undefined);

  const emptyMenu = buildLayerEmptyContextMenu({
    hasBaseLayer: false,
    canMergeVisible: true,
    canFlatten: true,
    hasIsolated: true,
    onCreateLayer: noop,
    onCreateAdjustment: noop,
    onAddBaseLayer: noop,
    onImportSkinAsLayer: noop,
    onMergeVisible: noop,
    onFlattenImage: noop,
    onExitIsolation: noop,
  });
  assert.ok(findItem(emptyMenu, 'layers-add-base'));
  assert.ok(findItem(emptyMenu, 'layers-exit-iso'));
});

test('Tool, toolbar, color swatch, recent project, curve, and preset builders include expected contextual actions', () => {
  const dummyPreset = {
    id: 'p1',
    name: 'Crisp Ink',
    tool: 'pencil',
    settings: {},
  } as unknown as BrushPreset;

  const toolMenu = buildToolButtonContextMenu({
    pane: '2d',
    tool: 'pencil',
    toolLabel: 'Pencil',
    shortcut: 'B',
    isSelected: true,
    mirror: DEFAULT_MIRROR,
    presets: [dummyPreset],
    activePresetId: 'p1',
    selection: null,
    onSelectTool: noop,
    onOpenSettings: noop,
    onResetToolSettings: noop,
    onToggleMirror: noop,
    onApplyPreset: noop,
  });
  assert.equal(findItem(toolMenu, 'tool-select')?.checked, true);
  assert.equal(findItem(toolMenu, 'tool-preset-p1')?.checked, true);

  const topBarMenu = buildToolbarContextMenu({
    kind: 'top',
    canUndo: false,
    canRedo: true,
    layout: 'split',
    showLayerPanel: true,
    onUndo: noop,
    onRedo: noop,
    onSaveProject: noop,
    onImportSkin: noop,
    onExportPng: noop,
    onSetLayout: noop,
    onToggleLayersPanel: noop,
  });
  assert.equal(findItem(topBarMenu, 'top-undo')?.disabled, true);
  assert.equal(findItem(topBarMenu, 'top-redo')?.disabled, false);
  assert.equal(findItem(topBarMenu, 'top-layout-split')?.checked, true);

  const paletteSwatchMenu = buildColorSwatchContextMenu({
    source: 'palette',
    hex: '#a3e635',
    primaryHex: '#112233',
    onUseForeground: noop,
    onUseBackground: noop,
    onCopyHex: noop,
    onAddCurrentToPalette: noop,
    onRemoveFromPalette: noop,
    onSwapColors: noop,
    onResetDefaultColor: noop,
  });
  assert.ok(findItem(paletteSwatchMenu, 'color-use-fg'));
  assert.ok(findItem(paletteSwatchMenu, 'color-use-bg'));
  assert.ok(findItem(paletteSwatchMenu, 'color-remove-pal'));

  const projMenu = buildRecentProjectContextMenu({
    projectName: 'Hero Skin',
    onOpen: noop,
    onDownload: noop,
    onDelete: noop,
  });
  assert.ok(findItem(projMenu, 'proj-open'));
  assert.ok(findItem(projMenu, 'proj-download'));
  assert.ok(findItem(projMenu, 'proj-delete'));

  const curveEndpointMenu = buildCurveEditorContextMenu({
    channel: 'rgb',
    channelLabel: 'RGB',
    canRemovePoint: false,
    onRemovePoint: noop,
    onResetChannel: noop,
    onResetAll: noop,
  });
  assert.equal(findItem(curveEndpointMenu, 'curve-remove-point')?.disabled, true);

  const presetMenu = buildBrushPresetContextMenu({
    toolLabel: 'Pencil',
    activePreset: dummyPreset,
    onSavePreset: noop,
    onRenamePreset: noop,
    onDuplicatePreset: noop,
    onDeletePreset: noop,
    onResetToolSettings: noop,
  });
  assert.ok(findItem(presetMenu, 'preset-rename'));
  assert.ok(findItem(presetMenu, 'preset-dup'));
  assert.ok(findItem(presetMenu, 'preset-del'));
});
