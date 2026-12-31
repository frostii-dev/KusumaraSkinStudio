import type {
  LightingSettings,
  MirrorSettings,
  ViewportSettings,
} from '../types/skin';

export const DEFAULT_MIRROR_SETTINGS: MirrorSettings = {
  enabled: false,
  horizontal: true,
  vertical: false,
};

export const DEFAULT_LIGHTING_SETTINGS: LightingSettings = {
  preset: 'flat',
  keyIntensity: 1.5,
  ambientIntensity: 0.35,
  rimIntensity: 0.6,
  lightAngle: 38,
};

export const DEFAULT_VIEWPORT_SETTINGS: ViewportSettings = {
  showGrid: true,
  showAxes: false,
  showPixelGrid3d: false,
  pixelGridOpacity3d: 0.4,
  backgroundPreset: 'graphite',
  customBackground: '#181c22',
  interactionMode: 'orbit',
  pose: 'default',
  outerInflation: 0,
};
