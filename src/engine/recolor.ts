import type { RGBA } from '../types/skin';
import { hexToRgba } from './colorUtils';

export interface RecolorParams {
  sourceColor: string; // hex #RRGGBB
  targetColor: string; // hex #RRGGBB
  hueShift: number; // -180 to 180
  saturation: number; // -100 to 100
  lightness: number; // -100 to 100
  tolerance: number; // 0 to 100
  preserveLuminance: boolean;
  strength: number; // 0 to 1
  /** When true (default), limits recolor to colors near sourceColor; when false, recolors all pixels inside the mask while preserving shading. */
  selective?: boolean;
}

export interface PreparedRecolorContext {
  srcR: number;
  srcG: number;
  srcB: number;
  srcH: number;
  srcS: number;
  srcL: number;
  srcIsNeutral: boolean;
  tgtH: number;
  tgtS: number;
  tgtL: number;
  newH: number;
  tol: number;
  strength: number;
  saturationOffset: number;
  lightnessOffset: number;
  preserveLuminance: boolean;
  selective: boolean;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function relativeLuminance(r: number, g: number, b: number): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h * 360, s, l];
}

function hue2rgb(p: number, q: number, t: number): number {
  let tn = t;
  if (tn < 0) tn += 1;
  if (tn > 1) tn -= 1;
  if (tn < 1 / 6) return p + (q - p) * 6 * tn;
  if (tn < 1 / 2) return q;
  if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
  return p;
}

export function hslToRgbBytes(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = clamp01(s);
  const ln = clamp01(l);

  if (sn === 0) {
    const v = Math.round(ln * 255);
    return [v, v, v];
  }

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  ];
}

/**
 * Finds the RGB color at hue `h` and saturation `s` whose Rec. 709 perceptual
 * luminance matches `targetY` (0..1) via fast 8-step monotonic bisection.
 * This keeps dark blue -> red or blue -> yellow shadows, midtones, and highlights
 * faithfully shaded without collapsing into a flat solid tint.
 */
function hslWithTargetLuminance(
  h: number,
  s: number,
  targetY: number,
): [number, number, number] {
  const goal = clamp01(targetY);
  if (goal <= 0.001) return [0, 0, 0];
  if (goal >= 0.999) return [255, 255, 255];

  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = clamp01(s);
  if (sn === 0) {
    const v = Math.round(goal * 255);
    return [v, v, v];
  }

  let lo = 0;
  let hi = 1;
  let bestR = 0;
  let bestG = 0;
  let bestB = 0;
  let bestErr = 2;

  for (let iter = 0; iter < 9; iter++) {
    const mid = (lo + hi) * 0.5;
    const q = mid < 0.5 ? mid * (1 + sn) : mid + sn - mid * sn;
    const p = 2 * mid - q;
    const r = hue2rgb(p, q, hn + 1 / 3);
    const g = hue2rgb(p, q, hn);
    const b = hue2rgb(p, q, hn - 1 / 3);
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const err = Math.abs(y - goal);
    if (err < bestErr) {
      bestErr = err;
      bestR = r;
      bestG = g;
      bestB = b;
    }
    if (y < goal) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return [Math.round(bestR * 255), Math.round(bestG * 255), Math.round(bestB * 255)];
}

/**
 * Precomputes Recolor parameter state once per buffer pass so applying Recolor
 * across all 4,096 pixels avoids repeated hex parsing and target HSL conversions.
 */
export function prepareRecolorContext(params: RecolorParams): PreparedRecolorContext {
  const src = hexToRgba(params.sourceColor);
  const tgt = hexToRgba(params.targetColor);
  const [srcH, srcS, srcL] = rgbToHsl(src.r, src.g, src.b);
  const [tgtH, tgtS, tgtL] = rgbToHsl(tgt.r, tgt.g, tgt.b);
  return {
    srcR: src.r,
    srcG: src.g,
    srcB: src.b,
    srcH,
    srcS,
    srcL,
    srcIsNeutral: srcS < 0.08,
    tgtH,
    tgtS,
    tgtL,
    newH: tgtH + params.hueShift,
    tol: Math.max(0.01, params.tolerance / 100),
    strength: clamp01(params.strength),
    saturationOffset: params.saturation / 100,
    lightnessOffset: params.lightness / 100,
    preserveLuminance: params.preserveLuminance,
    selective: params.selective !== false,
  };
}

export function applyRecolorPixelWithContext(
  r: number,
  g: number,
  b: number,
  a: number,
  ctx: PreparedRecolorContext,
): [number, number, number] {
  if (a === 0 || ctx.strength <= 0) return [r, g, b];

  const [colH, colS, colL] = rgbToHsl(r, g, b);
  let weight = 1;

  if (ctx.selective) {
    if (ctx.srcIsNeutral) {
      const dr = (r - ctx.srcR) / 255;
      const dg = (g - ctx.srcG) / 255;
      const db = (b - ctx.srcB) / 255;
      const rgbDist = Math.sqrt(dr * dr + dg * dg + db * db) / 1.7320508075688772;
      if (rgbDist > ctx.tol) return [r, g, b];
      weight = 1 - rgbDist / ctx.tol;
    } else if (colS < 0.08) {
      if (ctx.tol < 0.85) return [r, g, b];
      weight = (ctx.tol - 0.85) / 0.15;
    } else {
      const hDiff = Math.abs(colH - ctx.srcH);
      const hueDist = Math.min(hDiff, 360 - hDiff) / 180;
      const slDist = Math.abs(colS - ctx.srcS) * 0.65 + Math.abs(colL - ctx.srcL) * 0.2;
      const combinedDist = Math.max(hueDist, slDist);
      if (combinedDist > ctx.tol) return [r, g, b];
      weight = 1 - combinedDist / ctx.tol;
    }
  }

  // Smooth feather near the tolerance edge while keeping solid center matches at full strength
  const feathered = ctx.selective ? clamp01(weight * 1.45) : 1;
  const effectiveWeight = feathered * ctx.strength;
  if (effectiveWeight <= 0) return [r, g, b];

  let nr: number;
  let ng: number;
  let nb: number;

  if (ctx.preserveLuminance) {
    // Preserve each pixel's relative shading & perceived luminance (Rec. 709)
    // and retain subtle saturation modulation from the original pixel art.
    const origY = relativeLuminance(r, g, b);
    const shiftedY =
      ctx.lightnessOffset >= 0
        ? origY + (1 - origY) * ctx.lightnessOffset
        : origY * (1 + ctx.lightnessOffset);

    const satRatio = ctx.selective && !ctx.srcIsNeutral
      ? Math.max(0.25, Math.min(1.2, colS / Math.max(0.18, ctx.srcS)))
      : 1;
    // Slightly soften saturation in deep shadows/extreme highlights to keep texture crisp
    const targetS = ctx.tgtS < 0.01 ? 0 : ctx.tgtS * satRatio;
    const newS = clamp01(targetS + ctx.saturationOffset);

    [nr, ng, nb] = hslWithTargetLuminance(ctx.newH, newS, shiftedY);
  } else {
    const newS = clamp01(ctx.tgtS + ctx.saturationOffset);
    const newL = clamp01(ctx.tgtL + ctx.lightnessOffset);
    [nr, ng, nb] = hslToRgbBytes(ctx.newH, newS, newL);
  }

  return [
    Math.round(r + (nr - r) * effectiveWeight),
    Math.round(g + (ng - g) * effectiveWeight),
    Math.round(b + (nb - b) * effectiveWeight),
  ];
}

export function applyRecolorToColor(color: RGBA, params: RecolorParams): RGBA {
  if (color.a === 0 || params.strength <= 0) return color;
  const ctx = prepareRecolorContext(params);
  const [r, g, b] = applyRecolorPixelWithContext(color.r, color.g, color.b, color.a, ctx);
  return { r, g, b, a: color.a };
}
