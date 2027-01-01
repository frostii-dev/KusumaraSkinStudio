export interface ColorAdjustParams {
  /** Hue rotation in degrees: -180 to +180 */
  hue: number;
  /** Saturation adjustment: -100 to +100 */
  saturation: number;
  /** Brightness adjustment: -100 to +100 */
  brightness: number;
  /** Contrast adjustment: -100 to +100 */
  contrast: number;
}

export const DEFAULT_COLOR_ADJUST: Readonly<ColorAdjustParams> = {
  hue: 0,
  saturation: 0,
  brightness: 0,
  contrast: 0,
};

export function clampColorAdjust(params: ColorAdjustParams): ColorAdjustParams {
  return {
    hue: Math.max(-180, Math.min(180, Number.isFinite(params.hue) ? params.hue : 0)),
    saturation: Math.max(
      -100,
      Math.min(100, Number.isFinite(params.saturation) ? params.saturation : 0),
    ),
    brightness: Math.max(
      -100,
      Math.min(100, Number.isFinite(params.brightness) ? params.brightness : 0),
    ),
    contrast: Math.max(
      -100,
      Math.min(100, Number.isFinite(params.contrast) ? params.contrast : 0),
    ),
  };
}

export function isIdentityColorAdjust(params: ColorAdjustParams): boolean {
  return (
    Math.abs(params.hue) < 1e-6 &&
    Math.abs(params.saturation) < 1e-6 &&
    Math.abs(params.brightness) < 1e-6 &&
    Math.abs(params.contrast) < 1e-6
  );
}

/**
 * Convert normalized RGB (0..1) to HSL (h in 0..360, s in 0..1, l in 0..1).
 */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  const d = max - min;

  if (d === 0) {
    return [0, 0, l];
  }

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;

  if (max === r) {
    h = (g - b) / d + (g < b ? 6 : 0);
  } else if (max === g) {
    h = (b - r) / d + 2;
  } else {
    h = (r - g) / d + 4;
  }

  h *= 60;
  return [h, s, l];
}

function hueToChannel(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

/**
 * Convert HSL (h in any degree value, s in 0..1, l in 0..1) to normalized RGB (0..1).
 */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s <= 0) {
    return [l, l, l];
  }

  const normH = ((h % 360) + 360) % 360 / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  return [
    hueToChannel(p, q, normH + 1 / 3),
    hueToChannel(p, q, normH),
    hueToChannel(p, q, normH - 1 / 3),
  ];
}

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Applies straight-alpha Hue, Saturation, Brightness, and Contrast adjustments
 * to an RGBA pixel buffer without mutating the source buffer.
 * Fully transparent pixels (alpha === 0) are left completely untouched.
 */
export function applyColorAdjustToBuffer(
  source: Uint8ClampedArray,
  rawParams: ColorAdjustParams,
): Uint8ClampedArray {
  const params = clampColorAdjust(rawParams);
  const out = new Uint8ClampedArray(source.length);

  if (isIdentityColorAdjust(params)) {
    out.set(source);
    return out;
  }

  const hasHsl = params.hue !== 0 || params.saturation !== 0;
  const satScale =
    params.saturation >= 0
      ? 1 + (params.saturation / 100) * 1.5
      : 1 + params.saturation / 100;
  const brightnessOffset = (params.brightness / 100) * 0.65;
  // Classic linear contrast curve centered around 0.5 midpoint
  const contrastScaled = params.contrast * 2.55;
  const contrastFactor =
    (259 * (contrastScaled + 255)) / (255 * (259 - contrastScaled));

  for (let i = 0; i < source.length; i += 4) {
    const a = source[i + 3];
    if (a === 0) {
      out[i] = source[i];
      out[i + 1] = source[i + 1];
      out[i + 2] = source[i + 2];
      out[i + 3] = 0;
      continue;
    }

    let r = source[i] / 255;
    let g = source[i + 1] / 255;
    let b = source[i + 2] / 255;

    if (hasHsl) {
      const [h, s, l] = rgbToHsl(r, g, b);
      const nextH = (h + params.hue + 360) % 360;
      const nextS = clamp01(s * satScale);
      [r, g, b] = hslToRgb(nextH, nextS, l);
    }

    if (params.brightness !== 0) {
      r = clamp01(r + brightnessOffset);
      g = clamp01(g + brightnessOffset);
      b = clamp01(b + brightnessOffset);
    }

    if (params.contrast !== 0) {
      r = clamp01((contrastFactor * (r * 255 - 128) + 128) / 255);
      g = clamp01((contrastFactor * (g * 255 - 128) + 128) / 255);
      b = clamp01((contrastFactor * (b * 255 - 128) + 128) / 255);
    }

    out[i] = Math.round(r * 255);
    out[i + 1] = Math.round(g * 255);
    out[i + 2] = Math.round(b * 255);
    out[i + 3] = a;
  }

  return out;
}
