/**
 * Non-destructive "Tone & Color" adjustment math.
 *
 * Parameters live on the adjustment layer (`SkinLayer.tone`); pixel data is never
 * modified here. Operates on sRGB 0..255 channel values and is applied per pixel by
 * `adjustmentCompositor.ts`.
 *
 * Operation order (fixed): exposure → brightness → contrast → gamma → temperature →
 * tint → grayscale → posterize → invert.
 */

import type { ToneParams } from '../types/skin';

export type { ToneParams };

export const DEFAULT_TONE_PARAMS: Readonly<ToneParams> = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  gamma: 1,
  temperature: 0,
  tint: 0,
  grayscale: false,
  posterize: 0,
  invert: false,
};

export function createDefaultToneParams(): ToneParams {
  return { ...DEFAULT_TONE_PARAMS };
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clampRange(value: number, min: number, max: number, fallback: number): number {
  return Math.max(min, Math.min(max, finiteOr(value, fallback)));
}

export function clampToneParams(params: ToneParams): ToneParams {
  const posterizeRaw = Math.round(finiteOr(params.posterize, 0));
  const posterize =
    posterizeRaw <= 1 ? 0 : Math.min(32, Math.max(2, posterizeRaw));
  return {
    exposure: clampRange(params.exposure, -3, 3, 0),
    brightness: clampRange(params.brightness, -100, 100, 0),
    contrast: clampRange(params.contrast, -100, 100, 0),
    gamma: clampRange(params.gamma, 0.1, 3, 1),
    temperature: clampRange(params.temperature, -100, 100, 0),
    tint: clampRange(params.tint, -100, 100, 0),
    grayscale: Boolean(params.grayscale),
    posterize,
    invert: Boolean(params.invert),
  };
}

export function isIdentityTone(params: ToneParams): boolean {
  const p = clampToneParams(params);
  return (
    Math.abs(p.exposure) < 1e-6 &&
    Math.abs(p.brightness) < 1e-6 &&
    Math.abs(p.contrast) < 1e-6 &&
    Math.abs(p.gamma - 1) < 1e-6 &&
    Math.abs(p.temperature) < 1e-6 &&
    Math.abs(p.tint) < 1e-6 &&
    !p.grayscale &&
    p.posterize === 0 &&
    !p.invert
  );
}

export interface ToneContext {
  /** Per-input-value lookup for exposure → brightness → contrast → gamma (0..255). */
  tonalLut: Uint8ClampedArray;
  temperatureOffset: number;
  tintOffset: number;
  grayscale: boolean;
  posterizeSteps: number;
  invert: boolean;
  hasTemperatureOrTint: boolean;
}

export function prepareToneContext(rawParams: ToneParams): ToneContext {
  const p = clampToneParams(rawParams);
  const exposureGain = Math.pow(2, p.exposure);
  const brightnessOffset = (p.brightness / 100) * 0.65;
  const contrastScaled = p.contrast * 2.55;
  const contrastFactor =
    (259 * (contrastScaled + 255)) / (255 * (259 - contrastScaled));
  const gammaExponent = 1 / p.gamma;

  const tonalLut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let x = (v / 255) * exposureGain;
    x += brightnessOffset;
    if (p.contrast !== 0) {
      x = (contrastFactor * (x * 255 - 128) + 128) / 255;
    }
    x = Math.min(1, Math.max(0, x));
    if (p.gamma !== 1) {
      x = Math.pow(x, gammaExponent);
    }
    tonalLut[v] = Math.round(Math.min(1, Math.max(0, x)) * 255);
  }

  return {
    tonalLut,
    temperatureOffset: (p.temperature / 100) * 0.15,
    tintOffset: (p.tint / 100) * 0.15,
    grayscale: p.grayscale,
    posterizeSteps: p.posterize,
    invert: p.invert,
    hasTemperatureOrTint: p.temperature !== 0 || p.tint !== 0,
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Applies the tone operations to one pixel. Returns [r, g, b] in 0..255.
 * Alpha is not touched by this function.
 */
export function applyTonePixelWithContext(
  r: number,
  g: number,
  b: number,
  ctx: ToneContext,
): [number, number, number] {
  let nr = ctx.tonalLut[r] / 255;
  let ng = ctx.tonalLut[g] / 255;
  let nb = ctx.tonalLut[b] / 255;

  if (ctx.hasTemperatureOrTint) {
    const t = ctx.temperatureOffset;
    const ti = ctx.tintOffset;
    nr = clamp01(nr + t + ti * 0.5);
    ng = clamp01(ng - ti);
    nb = clamp01(nb - t + ti * 0.5);
  }

  if (ctx.grayscale) {
    const luma = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
    nr = luma;
    ng = luma;
    nb = luma;
  }

  if (ctx.posterizeSteps > 0) {
    const steps = ctx.posterizeSteps - 1;
    nr = Math.round(Math.round(nr * steps) / steps);
    ng = Math.round(Math.round(ng * steps) / steps);
    nb = Math.round(Math.round(nb * steps) / steps);
  }

  if (ctx.invert) {
    nr = 1 - nr;
    ng = 1 - ng;
    nb = 1 - nb;
  }

  return [
    Math.round(clamp01(nr) * 255),
    Math.round(clamp01(ng) * 255),
    Math.round(clamp01(nb) * 255),
  ];
}
