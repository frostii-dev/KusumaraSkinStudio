import type { BrushPreset, ToolId, ToolSettings } from '../types/skin';
import { DEFAULT_MIRROR_SETTINGS } from './defaults';

export const BRUSH_PRESETS_STORAGE_KEY = 'mc-skin-studio-brush-presets-v1';

export interface ToolCapabilitySpec {
  id: ToolId;
  label: string;
  shortcut?: string;
  category: 'core' | 'pixel' | 'retouch' | 'pattern' | 'select';
  description: string;
  hasSize?: boolean;
  hasOpacity?: boolean;
  hasHardness?: boolean;
  hasStrength?: boolean;
  hasSpacing?: boolean;
  hasRotation?: boolean;
  hasOrientation?: boolean;
  hasBlendMode?: boolean;
  hasShading?: boolean;
  hasClone?: boolean;
  hasDither?: boolean;
  hasTexture?: boolean;
  hasSelection?: boolean;
  hasReplaceColor?: boolean;
  hasGradient?: boolean;
  hasNoise?: boolean;
  hasBucket?: boolean;
  hasRectFill?: boolean;
}

export const TOOL_CAPABILITIES: Record<ToolId, ToolCapabilitySpec> = {
  pencil: {
    id: 'pencil',
    label: 'Pencil',
    shortcut: 'P',
    category: 'core',
    description: 'Crisp single or multi-pixel drawing.',
    hasSize: true,
    hasOpacity: true,
  },
  pixelPerfect: {
    id: 'pixelPerfect',
    label: 'Pixel Perfect',
    shortcut: 'A',
    category: 'pixel',
    description: 'Eliminates L-corner double pixels for clean pixel-art curves.',
    hasOpacity: true,
  },
  brush: {
    id: 'brush',
    label: 'Brush',
    shortcut: 'B',
    category: 'core',
    description: 'Paint smooth strokes across 2D and 3D.',
    hasSize: true,
    hasOpacity: true,
  },
  eraser: {
    id: 'eraser',
    label: 'Eraser',
    shortcut: 'E',
    category: 'core',
    description: 'Erase pixels back to transparency.',
    hasSize: true,
    hasOpacity: true,
  },
  blend: {
    id: 'blend',
    label: 'Color Blend',
    shortcut: 'U',
    category: 'retouch',
    description: 'Smooth neighboring colors with pixel-art edge preservation.',
    hasSize: true,
    hasOpacity: true,
    hasStrength: true,
    hasBlendMode: true,
  },
  shading: {
    id: 'shading',
    label: 'Shading',
    shortcut: 'H',
    category: 'retouch',
    description: 'Lighten or darken while preserving underlying hue.',
    hasSize: true,
    hasOpacity: true,
    hasShading: true,
  },
  smudge: {
    id: 'smudge',
    label: 'Smudge',
    shortcut: 'J',
    category: 'retouch',
    description: 'Pick up and pull existing colors across nearby pixels.',
    hasSize: true,
    hasOpacity: true,
    hasStrength: true,
  },
  clone: {
    id: 'clone',
    label: 'Clone',
    shortcut: 'C',
    category: 'retouch',
    description: 'Copy pixels from a sampled source with orientation control.',
    hasSize: true,
    hasOpacity: true,
    hasHardness: true,
    hasClone: true,
    hasOrientation: true,
  },
  dither: {
    id: 'dither',
    label: 'Dithering',
    shortcut: 'D',
    category: 'pattern',
    description: 'Paint checkerboard or ordered dithering patterns with FG/BG colors.',
    hasSize: true,
    hasOpacity: true,
    hasDither: true,
    hasOrientation: true,
  },
  texture: {
    id: 'texture',
    label: 'Texture Stamp',
    shortcut: 'T',
    category: 'pattern',
    description: 'Apply scalable, rotatable pixel patterns with spacing.',
    hasSize: true,
    hasOpacity: true,
    hasSpacing: true,
    hasRotation: true,
    hasTexture: true,
    hasOrientation: true,
  },
  noise: {
    id: 'noise',
    label: 'Noise',
    shortcut: 'N',
    category: 'pattern',
    description: 'Add subtle organic pixel variation and micro-texture.',
    hasSize: true,
    hasOpacity: true,
    hasNoise: true,
  },
  gradient: {
    id: 'gradient',
    label: 'Gradient',
    shortcut: 'K',
    category: 'pattern',
    description: 'Drag to rasterize linear or radial color ramps.',
    hasOpacity: true,
    hasGradient: true,
  },
  bucket: {
    id: 'bucket',
    label: 'Bucket Fill',
    shortcut: 'G',
    category: 'pixel',
    description: 'Flood-fill connected pixels within tolerance.',
    hasOpacity: true,
    hasBucket: true,
  },
  replaceColor: {
    id: 'replaceColor',
    label: 'Replace Color',
    shortcut: 'W',
    category: 'pixel',
    description: 'Swap matching colors within tolerance while keeping alpha.',
    hasSize: true,
    hasOpacity: true,
    hasReplaceColor: true,
  },
  selectFill: {
    id: 'selectFill',
    label: 'Selection Fill',
    shortcut: 'F',
    category: 'select',
    description: 'Paint strictly inside active rectangular or freehand selections.',
    hasSize: true,
    hasOpacity: true,
  },
  eyedropper: {
    id: 'eyedropper',
    label: 'Eyedropper',
    shortcut: 'I',
    category: 'core',
    description: 'Click any 2D or 3D pixel to sample its color.',
  },
  line: {
    id: 'line',
    label: 'Line',
    shortcut: 'L',
    category: 'pixel',
    description: 'Draw straight crisp pixel lines.',
    hasSize: true,
    hasOpacity: true,
  },
  rectangle: {
    id: 'rectangle',
    label: 'Rectangle',
    shortcut: 'R',
    category: 'pixel',
    description: 'Draw outlined or filled pixel rectangles.',
    hasOpacity: true,
    hasRectFill: true,
  },
  select: {
    id: 'select',
    label: 'Selection',
    shortcut: 'M',
    category: 'select',
    description: 'Create rectangular or freehand masks with add/subtract modes.',
    hasSelection: true,
  },
  move: {
    id: 'move',
    label: 'Move',
    shortcut: 'V',
    category: 'select',
    description: 'Shift the selected region or active layer.',
  },
};

export const DEFAULT_DITHER_CUSTOM_MATRIX: number[] = [
  1, 0, 1, 0,
  0, 0, 0, 1,
  1, 0, 1, 0,
  0, 1, 0, 0,
];

export const DEFAULT_TEXTURE_CUSTOM_MATRIX: number[] = [
  0, 1, 0, 1, 0,
  1, 1, 1, 1, 1,
  0, 1, 0, 1, 0,
  1, 1, 1, 1, 1,
  0, 1, 0, 1, 0,
];

export function createDefaultToolSettings(): ToolSettings {
  return {
    brushSize: 1,
    brushOpacity: 1,
    brushHardness: 1,
    brushStrength: 0.55,
    brushSpacing: 1,
    brushRotation: 0,
    bucketTolerance: 0,
    rectFilled: true,
    mirror: { ...DEFAULT_MIRROR_SETTINGS },

    brushOrientation: 'fixed',
    orientationOverrides: {},

    blendMode: 'smooth',

    shadingMode: 'burn',
    shadingIntensity: 0.4,
    shadingDirection: 'none',
    shadingAngle: 315,

    cloneOrientation: 'fixed',
    cloneManualRotation: 0,

    ditherPattern: 'checkerboard',
    ditherCustomMatrix: [...DEFAULT_DITHER_CUSTOM_MATRIX],

    texturePattern: 'weave',
    textureScale: 1,
    textureCustomMatrix: [...DEFAULT_TEXTURE_CUSTOM_MATRIX],

    selectionShape: 'rect',
    selectionCombine: 'replace',

    replaceTolerance: 18,
    replaceBodyPartOnly: false,

    gradientType: 'linear',
    gradientColorMode: 'fgToBg',
    gradientStops: [
      { offset: 0, color: '#84cc16' },
      { offset: 1, color: '#1e242b' },
    ],

    noiseIntensity: 0.3,
    noiseDensity: 0.6,
    noisePreserveColor: true,
  };
}

/**
 * Extracts only the settings slice relevant to a specific tool so presets are clean & focused.
 */
export function extractToolPresetSettings(
  tool: ToolId,
  settings: ToolSettings,
): Partial<ToolSettings> {
  const cap = TOOL_CAPABILITIES[tool];
  const out: Partial<ToolSettings> = {};
  if (cap.hasSize) out.brushSize = settings.brushSize;
  if (cap.hasOpacity) out.brushOpacity = settings.brushOpacity;
  if (cap.hasHardness) out.brushHardness = settings.brushHardness;
  if (cap.hasStrength) out.brushStrength = settings.brushStrength;
  if (cap.hasSpacing) out.brushSpacing = settings.brushSpacing;
  if (cap.hasRotation) out.brushRotation = settings.brushRotation;
  if (cap.hasOrientation) {
    out.brushOrientation = settings.brushOrientation;
    if (settings.orientationOverrides[tool]) {
      out.orientationOverrides = { [tool]: settings.orientationOverrides[tool] };
    }
  }
  if (cap.hasBlendMode) out.blendMode = settings.blendMode;
  if (cap.hasShading) {
    out.shadingMode = settings.shadingMode;
    out.shadingIntensity = settings.shadingIntensity;
    out.shadingDirection = settings.shadingDirection;
    out.shadingAngle = settings.shadingAngle;
  }
  if (cap.hasClone) {
    out.cloneOrientation = settings.cloneOrientation;
    out.cloneManualRotation = settings.cloneManualRotation;
  }
  if (cap.hasDither) {
    out.ditherPattern = settings.ditherPattern;
    out.ditherCustomMatrix = [...settings.ditherCustomMatrix];
  }
  if (cap.hasTexture) {
    out.texturePattern = settings.texturePattern;
    out.textureScale = settings.textureScale;
    out.textureCustomMatrix = [...settings.textureCustomMatrix];
  }
  if (cap.hasSelection) {
    out.selectionShape = settings.selectionShape;
    out.selectionCombine = settings.selectionCombine;
  }
  if (cap.hasReplaceColor) {
    out.replaceTolerance = settings.replaceTolerance;
    out.replaceBodyPartOnly = settings.replaceBodyPartOnly;
  }
  if (cap.hasGradient) {
    out.gradientType = settings.gradientType;
    out.gradientColorMode = settings.gradientColorMode;
    out.gradientStops = settings.gradientStops.map((s) => ({ ...s }));
  }
  if (cap.hasNoise) {
    out.noiseIntensity = settings.noiseIntensity;
    out.noiseDensity = settings.noiseDensity;
    out.noisePreserveColor = settings.noisePreserveColor;
  }
  if (cap.hasBucket) out.bucketTolerance = settings.bucketTolerance;
  if (cap.hasRectFill) out.rectFilled = settings.rectFilled;
  return out;
}

export function restoreDefaultSettingsForTool(
  tool: ToolId,
  current: ToolSettings,
): ToolSettings {
  const defaults = createDefaultToolSettings();
  const toolDefaults = extractToolPresetSettings(tool, defaults);
  const nextOverrides = { ...current.orientationOverrides };
  delete nextOverrides[tool];
  return {
    ...current,
    ...toolDefaults,
    orientationOverrides: nextOverrides,
  };
}

export function createBrushPreset(
  name: string,
  tool: ToolId,
  settings: ToolSettings,
  now = Date.now(),
): BrushPreset {
  const trimmed = name.trim() || `${TOOL_CAPABILITIES[tool].label} Preset`;
  return {
    id: `bp-${now}-${Math.random().toString(36).slice(2, 7)}`,
    name: trimmed,
    tool,
    settings: extractToolPresetSettings(tool, settings),
    updatedAt: now,
  };
}

export function renameBrushPreset(
  presets: BrushPreset[],
  id: string,
  newName: string,
): BrushPreset[] {
  const trimmed = newName.trim();
  if (!trimmed) return presets;
  return presets.map((p) =>
    p.id === id ? { ...p, name: trimmed, updatedAt: Date.now() } : p,
  );
}

export function duplicateBrushPreset(
  presets: BrushPreset[],
  id: string,
  now = Date.now(),
): { presets: BrushPreset[]; created: BrushPreset | null } {
  const source = presets.find((p) => p.id === id);
  if (!source) return { presets, created: null };
  const copy: BrushPreset = {
    id: `bp-${now}-${Math.random().toString(36).slice(2, 7)}`,
    name: `${source.name} Copy`,
    tool: source.tool,
    settings: structuredClone(source.settings),
    updatedAt: now,
  };
  return { presets: [...presets, copy], created: copy };
}

export function deleteBrushPreset(presets: BrushPreset[], id: string): BrushPreset[] {
  return presets.filter((p) => p.id !== id);
}

export function loadSavedBrushPresets(): BrushPreset[] {
  try {
    const raw = window.localStorage.getItem(BRUSH_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p) =>
        p &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        typeof p.tool === 'string' &&
        typeof p.settings === 'object',
    );
  } catch {
    return [];
  }
}

export function saveBrushPresets(presets: BrushPreset[]): void {
  try {
    window.localStorage.setItem(BRUSH_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage errors
  }
}
