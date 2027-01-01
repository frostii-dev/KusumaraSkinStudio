import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TOOLS,
  TOOLS_2D_GROUPS,
  TOOLS_3D,
  computeFitZoom2D,
  isToolSupportedIn2D,
  isToolSupportedIn3D,
} from './workspaceTools';
import { useToolStore } from '../stores/toolStore';
import { useEditorStore } from '../stores/editorStore';

test('3D toolbar exposes strictly the 7 supported 3D tools and excludes 2D-only tools', () => {
  assert.deepEqual(TOOLS_3D, [
    'pencil',
    'brush',
    'eraser',
    'eyedropper',
    'clone',
    'shading',
    'blend',
  ]);

  const excludedFrom3D = [
    'pixelPerfect',
    'dither',
    'texture',
    'noise',
    'smudge',
    'gradient',
    'replaceColor',
    'bucket',
    'select',
    'move',
    'selectFill',
    'line',
    'rectangle',
    'outline',
    'cluster',
    'edgeHighlight',
    'scatter',
    'paletteRemap',
  ] as const;

  for (const t of excludedFrom3D) {
    assert.equal(isToolSupportedIn3D(t), false, `Expected ${t} NOT to be supported in 3D`);
    assert.equal(isToolSupportedIn2D(t), true, `Expected ${t} to be supported in 2D`);
  }

  const flattened2D = new Set(TOOLS_2D_GROUPS.flatMap((g) => g.items.map((item) => item.toolId)));
  for (const t of ALL_TOOLS) {
    assert.equal(flattened2D.has(t), true, `Expected ${t} in 2D tool groups`);
  }
});

test('2D and 3D panes maintain independent active-tool states and per-brush settings', () => {
  const store = useToolStore.getState();

  store.setTool2d('dither');
  store.setTool3d('shading');
  assert.equal(useToolStore.getState().activeTool2d, 'dither');
  assert.equal(useToolStore.getState().activeTool3d, 'shading');

  // Attempting to set a 2D-only tool on the 3D pane must be ignored
  store.setTool3d('gradient');
  assert.equal(useToolStore.getState().activeTool3d, 'shading');

  // Modifying size/opacity on Shading must not mutate Dither or Pencil
  store.setBrushSize('shading', 4);
  store.setBrushOpacity('shading', 0.45);
  assert.equal(useToolStore.getState().settingsByTool.shading.brushSize, 4);
  assert.equal(useToolStore.getState().settingsByTool.shading.brushOpacity, 0.45);
  assert.equal(useToolStore.getState().settingsByTool.dither.brushSize, 1);
  assert.equal(useToolStore.getState().settingsByTool.pencil.brushSize, 1);

  // Restore defaults cleanly for subsequent tests
  store.setTool2d('pencil');
  store.setTool3d('pencil');
  store.restoreDefaultToolSettings('shading', '3d');
});

test('shared color palette and foreground/secondary colors stay synchronized across panes', () => {
  const store = useToolStore.getState();
  store.setPrimaryColor('#ff5500', true);
  assert.equal(useToolStore.getState().primaryColor, '#ff5500');
  assert.equal(useToolStore.getState().recentColors[0], '#ff5500');

  store.addPaletteColor('#123456');
  assert.equal(useToolStore.getState().customPalette.includes('#123456'), true);
  store.removePaletteColor('#123456');
  assert.equal(useToolStore.getState().customPalette.includes('#123456'), false);
});

test('editorStore isolates 2D pan/mode from 3D orbit/pan/zoom/paint interaction modes', () => {
  const editor = useEditorStore.getState();
  editor.setMode2d('pan');
  editor.setInteractionMode('zoom');
  assert.equal(useEditorStore.getState().mode2d, 'pan');
  assert.equal(useEditorStore.getState().viewport.interactionMode, 'zoom');

  editor.setInteractionMode('paint');
  assert.equal(useEditorStore.getState().mode2d, 'pan');
  assert.equal(useEditorStore.getState().viewport.interactionMode, 'paint');

  editor.setMode2d('tool');
  editor.setInteractionMode('orbit');
});

test('computeFitZoom2D clamps cleanly within 2..20 integer zoom steps', () => {
  assert.equal(computeFitZoom2D(520, 520, 64, 64), 7);
  assert.equal(computeFitZoom2D(700, 700, 64, 64), 10);
  assert.equal(computeFitZoom2D(80, 80, 64, 64), 2);
  assert.equal(computeFitZoom2D(2400, 2400, 64, 64), 20);
});
