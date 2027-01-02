import type { SelectionShapeMode, ToolId, ToolSettings } from '../types/skin';
import { createDefaultToolSettings } from './brushPresets';

/**
 * Exhaustive list of 3D-capable painting tools exposed in the 3D Character Pane.
 * Only tools with a complete, first-class 3D raycast painting mode belong here.
 */
export const TOOLS_3D: readonly ToolId[] = [
  'pencil',
  'brush',
  'eraser',
  'eyedropper',
  'clone',
  'shading',
  'blend',
] as const;

export const TOOLS_3D_SET = new Set<ToolId>(TOOLS_3D);

export type Tool2DGroupId = 'drawing' | 'color' | 'texture' | 'selection';

export interface Tool2DActionItem {
  key: string;
  toolId: ToolId;
  label: string;
  /** Display-only hint; no key binding is attached to it. */
  shortcut?: string;
  selectionShape?: SelectionShapeMode;
}

export interface Tool2DGroup {
  id: Tool2DGroupId;
  label: string;
  items: Tool2DActionItem[];
}

/**
 * Strictly 2D texture-editing tools organized by workflow group for the 2D Texture Pane.
 */
export const TOOLS_2D_GROUPS: readonly Tool2DGroup[] = [
  {
    id: 'drawing',
    label: 'Drawing',
    items: [
      { key: 'pencil', toolId: 'pencil', label: 'Pencil', shortcut: 'P' },
      { key: 'brush', toolId: 'brush', label: 'Brush', shortcut: 'B' },
      { key: 'pixelPerfect', toolId: 'pixelPerfect', label: 'Pixel Perfect', shortcut: 'A' },
      { key: 'cluster', toolId: 'cluster', label: 'Cluster', shortcut: 'Q' },
      { key: 'outline', toolId: 'outline', label: 'Outline', shortcut: 'O' },
      { key: 'eraser', toolId: 'eraser', label: 'Eraser', shortcut: 'E' },
      { key: 'line', toolId: 'line', label: 'Line', shortcut: 'L' },
      { key: 'rectangle', toolId: 'rectangle', label: 'Rectangle', shortcut: 'R' },
    ],
  },
  {
    id: 'color',
    label: 'Color',
    items: [
      { key: 'blend', toolId: 'blend', label: 'Color Blend', shortcut: 'U' },
      { key: 'shading', toolId: 'shading', label: 'Shading', shortcut: 'H' },
      { key: 'edgeHighlight', toolId: 'edgeHighlight', label: 'Edge Highlight', shortcut: 'Y' },
      { key: 'gradient', toolId: 'gradient', label: 'Gradient', shortcut: 'K' },
      { key: 'replaceColor', toolId: 'replaceColor', label: 'Replace Color', shortcut: 'W' },
      { key: 'paletteRemap', toolId: 'paletteRemap', label: 'Palette Remap', shortcut: 'Shift+W' },
      { key: 'eyedropper', toolId: 'eyedropper', label: 'Eyedropper', shortcut: 'I' },
      { key: 'bucket', toolId: 'bucket', label: 'Bucket Fill', shortcut: 'G' },
    ],
  },
  {
    id: 'texture',
    label: 'Texture',
    items: [
      { key: 'dither', toolId: 'dither', label: 'Dithering', shortcut: 'D' },
      { key: 'texture', toolId: 'texture', label: 'Pattern Stamp', shortcut: 'T' },
      { key: 'noise', toolId: 'noise', label: 'Noise', shortcut: 'N' },
      { key: 'scatter', toolId: 'scatter', label: 'Pixel Scatter', shortcut: 'Shift+N' },
      { key: 'smudge', toolId: 'smudge', label: 'Smudge', shortcut: 'J' },
      { key: 'clone', toolId: 'clone', label: 'Clone', shortcut: 'C' },
    ],
  },
  {
    id: 'selection',
    label: 'Selection',
    items: [
      {
        key: 'select-rect',
        toolId: 'select',
        label: 'Rectangular Selection',
        shortcut: 'M',
        selectionShape: 'rect',
      },
      {
        key: 'select-freehand',
        toolId: 'select',
        label: 'Freehand Selection',
        shortcut: 'M',
        selectionShape: 'freehand',
      },
      {
        key: 'select-ellipse',
        toolId: 'select',
        label: 'Elliptical Selection',
        shortcut: 'M',
        selectionShape: 'ellipse',
      },
      {
        key: 'select-wand',
        toolId: 'select',
        label: 'Magic Wand',
        selectionShape: 'wand',
      },
      { key: 'move', toolId: 'move', label: 'Move Selection', shortcut: 'V' },
      { key: 'selectFill', toolId: 'selectFill', label: 'Fill Selection', shortcut: 'F' },
    ],
  },
];

export const ALL_TOOLS: readonly ToolId[] = [
  'pencil',
  'brush',
  'eraser',
  'bucket',
  'eyedropper',
  'line',
  'rectangle',
  'select',
  'move',
  'blend',
  'shading',
  'clone',
  'pixelPerfect',
  'dither',
  'texture',
  'selectFill',
  'replaceColor',
  'gradient',
  'smudge',
  'noise',
  'outline',
  'cluster',
  'edgeHighlight',
  'scatter',
  'paletteRemap',
];

export const TOOLS_2D_SET = new Set<ToolId>(ALL_TOOLS);

export function isToolSupportedIn3D(tool: ToolId): boolean {
  return TOOLS_3D_SET.has(tool);
}

export function isToolSupportedIn2D(tool: ToolId): boolean {
  return TOOLS_2D_SET.has(tool);
}

export function createSettingsByToolMap(): Record<ToolId, ToolSettings> {
  const map = {} as Record<ToolId, ToolSettings>;
  for (const id of ALL_TOOLS) {
    map[id] = createDefaultToolSettings();
  }
  return map;
}

/**
 * Computes the best integer zoom level (clamped to 2..20) to fit a 64x64 or 64x32
 * texture comfortably inside a 2D viewport container with padding.
 */
export function computeFitZoom2D(
  containerWidth: number,
  containerHeight: number,
  texWidth: number,
  texHeight: number,
  paddingPx = 32,
): number {
  const availW = Math.max(64, containerWidth - paddingPx);
  const availH = Math.max(64, containerHeight - paddingPx);
  const scaleX = availW / Math.max(1, texWidth);
  const scaleY = availH / Math.max(1, texHeight);
  const fit = Math.floor(Math.min(scaleX, scaleY));
  return Math.max(2, Math.min(20, fit));
}
