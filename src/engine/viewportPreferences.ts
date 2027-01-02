import type { BackgroundPreset } from '../types/skin';
import { HEX_COLOR_RE, clamp } from './viewportAppearance';
import { VIEWPORT_PREFS_KEY, readPreference, writePreference } from './preferenceStorage';

/** The subset of editor viewport state that is remembered across sessions. */
export interface StoredViewportPrefs {
  showPixelGrid2d?: boolean;
  viewport?: {
    backgroundPreset?: BackgroundPreset;
    customBackground?: string;
    showPixelGrid3d?: boolean;
    pixelGridOpacity3d?: number;
  };
}

const PRESETS: BackgroundPreset[] = ['graphite', 'studio', 'sky', 'checker', 'custom'];

export function loadViewportPreferences(): StoredViewportPrefs {
  const raw = readPreference(VIEWPORT_PREFS_KEY);
  if (!raw || typeof raw !== 'object') return {};
  const o = raw as Record<string, unknown>;
  const out: StoredViewportPrefs = {};
  if (typeof o.showPixelGrid2d === 'boolean') out.showPixelGrid2d = o.showPixelGrid2d;
  if (o.viewport && typeof o.viewport === 'object') {
    const v = o.viewport as Record<string, unknown>;
    out.viewport = {};
    if (typeof v.backgroundPreset === 'string' && PRESETS.includes(v.backgroundPreset as BackgroundPreset)) {
      out.viewport.backgroundPreset = v.backgroundPreset as BackgroundPreset;
    }
    if (typeof v.customBackground === 'string' && HEX_COLOR_RE.test(v.customBackground)) {
      out.viewport.customBackground = v.customBackground.toLowerCase();
    }
    if (typeof v.showPixelGrid3d === 'boolean') out.viewport.showPixelGrid3d = v.showPixelGrid3d;
    if (typeof v.pixelGridOpacity3d === 'number') {
      out.viewport.pixelGridOpacity3d = clamp(v.pixelGridOpacity3d, 0.05, 1);
    }
  }
  return out;
}

export function saveViewportPreferences(prefs: StoredViewportPrefs): void {
  writePreference(VIEWPORT_PREFS_KEY, prefs);
}
