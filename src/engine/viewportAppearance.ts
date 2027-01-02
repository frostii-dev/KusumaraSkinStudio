/**
 * Viewport appearance: purely visual settings for the 2D texture editor and the 3D preview.
 * Nothing in this module touches skin pixels, layers, or export data. Values here are clamped
 * so that malformed saved preferences cannot break rendering.
 *
 * Defaults reproduce the app's previous look exactly.
 */

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export type CheckerSize = 0 | 4 | 6 | 8 | 12 | 16 | 24 | 32; // 0 = automatic (zoom-based)
export const CHECKER_SIZE_OPTIONS: CheckerSize[] = [0, 4, 6, 8, 12, 16, 24, 32];

export interface CheckerAppearance {
  enabled: boolean;
  /** Tile size in CSS pixels. 0 = automatic, which follows the zoom level as before. */
  size: number;
  light: string;
  dark: string;
  /** 0 = flat (both tiles the same mid grey), 1 = full colors. */
  contrast: number;
}

export interface Grid2dAppearance {
  /** 0..1 line opacity before zoom-based scaling. */
  opacity: number;
  color: string;
  /** Line thickness in CSS pixels. */
  thickness: 1 | 2 | 3;
  /** When on, lines fade in as the texture is zoomed in and are hidden below 4x. */
  autoZoom: boolean;
}

export interface Appearance2d {
  /** Solid colour behind transparent pixels when the checkerboard is off. */
  background: string;
  checker: CheckerAppearance;
  grid: Grid2dAppearance;
  /** Faint 8-texel lines drawn under the texture (not part of the texture). */
  backgroundGrid: boolean;
}

export interface Grid3dAppearance {
  /** null = adaptive (light or dark ink chosen per texel), matching the previous look. */
  color: string | null;
  /** Line width in screen pixels, 0.5..3. */
  thickness: number;
  /** Fade the grid out when texels become smaller than ~2 screen pixels (far camera). */
  autoFade: boolean;
}

export const DEFAULT_APPEARANCE_2D: Appearance2d = {
  background: '#1b1f26',
  checker: {
    enabled: true,
    size: 0,
    light: '#232830',
    dark: '#1b1f26',
    contrast: 1,
  },
  grid: {
    opacity: 0.065,
    color: '#ffffff',
    thickness: 1,
    autoZoom: true,
  },
  backgroundGrid: false,
};

export const DEFAULT_GRID_3D: Grid3dAppearance = {
  color: null,
  thickness: 1,
  autoFade: false,
};

/**
 * Background presets for the 2D editor. Each preset sets the backdrop colour (`hex`) and the
 * two checkerboard tile colours, so the choice is visible whether or not the checkerboard is on.
 * The default preset matches DEFAULT_APPEARANCE_2D exactly.
 */
export const BACKGROUND_PRESETS_2D: Array<{ id: string; label: string; hex: string; light: string }> = [
  { id: 'default', label: 'Default', hex: '#1b1f26', light: '#232830' },
  { id: 'ink', label: 'Ink', hex: '#0b0d10', light: '#121519' },
  { id: 'graphite', label: 'Graphite', hex: '#2a2f38', light: '#333944' },
  { id: 'slate', label: 'Slate', hex: '#4b5563', light: '#57626f' },
  { id: 'paper', label: 'Paper', hex: '#e5e9f0', light: '#f5f7fa' },
  { id: 'lime-ink', label: 'Lime ink', hex: '#1a2412', light: '#223018' },
];

export function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function sanitizeHex(value: unknown, fallback: string): string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value) ? value.toLowerCase() : fallback;
}

export function normalizeAppearance2d(raw: unknown): Appearance2d {
  const d = DEFAULT_APPEARANCE_2D;
  if (!raw || typeof raw !== 'object') return structuredClone(d);
  const o = raw as Record<string, unknown>;
  const c = (o.checker && typeof o.checker === 'object' ? o.checker : {}) as Record<string, unknown>;
  const g = (o.grid && typeof o.grid === 'object' ? o.grid : {}) as Record<string, unknown>;
  const sizeRaw = typeof c.size === 'number' ? Math.round(c.size) : d.checker.size;
  const size = sizeRaw === 0 ? 0 : clamp(sizeRaw, 4, 32);
  const thicknessRaw = typeof g.thickness === 'number' ? Math.round(g.thickness) : 1;
  return {
    background: sanitizeHex(o.background, d.background),
    checker: {
      enabled: typeof c.enabled === 'boolean' ? c.enabled : d.checker.enabled,
      size,
      light: sanitizeHex(c.light, d.checker.light),
      dark: sanitizeHex(c.dark, d.checker.dark),
      contrast: clamp(typeof c.contrast === 'number' ? c.contrast : d.checker.contrast, 0, 1),
    },
    grid: {
      opacity: clamp(typeof g.opacity === 'number' ? g.opacity : d.grid.opacity, 0, 1),
      color: sanitizeHex(g.color, d.grid.color),
      thickness: (clamp(thicknessRaw, 1, 3) as 1 | 2 | 3),
      autoZoom: typeof g.autoZoom === 'boolean' ? g.autoZoom : d.grid.autoZoom,
    },
    backgroundGrid: typeof o.backgroundGrid === 'boolean' ? o.backgroundGrid : d.backgroundGrid,
  };
}

export function normalizeGrid3d(raw: unknown): Grid3dAppearance {
  const d = DEFAULT_GRID_3D;
  if (!raw || typeof raw !== 'object') return { ...d };
  const o = raw as Record<string, unknown>;
  return {
    color: o.color === null ? null : sanitizeHex(o.color, '') || null,
    thickness: clamp(typeof o.thickness === 'number' ? o.thickness : d.thickness, 0.5, 3),
    autoFade: typeof o.autoFade === 'boolean' ? o.autoFade : d.autoFade,
  };
}

/** Mid grey used as the pivot for checkerboard contrast. */
const CHECKER_MID = 128;

/** Scales a checkerboard tile colour toward mid grey by `contrast` (1 = unchanged). */
export function applyCheckerContrast(hex: string, contrast: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) =>
    Math.round(clamp(CHECKER_MID + (v - CHECKER_MID) * contrast, 0, 255)),
  );
  return `#${ch.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${clamp(alpha, 0, 1).toFixed(4)})`;
}

/** Checkerboard tile size in backing pixels. Automatic reproduces the previous zoom-based size. */
export function checkerTilePixels(checker: CheckerAppearance, zoom: number, dpr: number): number {
  if (checker.size > 0) return Math.max(1, Math.round(checker.size * dpr));
  return Math.max(4, Math.floor(zoom / 2));
}

/**
 * Pixel grid visibility for the 2D editor at a zoom level.
 * - Below 2x the grid is never drawn (lines would merge into noise).
 * - With auto zoom (default), the grid appears at 4x, the level where texels are readable.
 */
export function grid2dRenderStyle(
  zoom: number,
  grid: Grid2dAppearance,
): { visible: boolean; alphaScale: number } {
  if (zoom < 2) return { visible: false, alphaScale: 0 };
  if (!grid.autoZoom) return { visible: true, alphaScale: 1 };
  if (zoom < 4) return { visible: false, alphaScale: 0 };
  return { visible: true, alphaScale: 1 };
}

/** Background grid spacing in texels. */
export const BACKGROUND_GRID_STEP_TEXELS = 8;
