import type { RGBA } from '../types/skin';
import { hexToRgba } from './colorUtils';

export interface HsvParams {
  hue: number; // -180 to 180
  saturation: number; // -100 to 100
  vibrance: number; // -100 to 100
  lightness: number; // -100 to 100
  colorize: boolean;
  colorizeColor: string; // hex #RRGGBB
  strength: number; // 0 to 1
}

export interface PreparedHsvContext {
  hue: number;
  saturation: number;
  vibrance: number;
  lightness: number;
  colorize: boolean;
  colorizeH: number;
  colorizeS: number;
  strength: number;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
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

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.max(0, Math.min(1, s));
  const ln = Math.max(0, Math.min(1, l));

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

export function prepareHsvContext(params: HsvParams): PreparedHsvContext {
  let colorizeH = 0;
  let colorizeS = 0;
  if (params.colorize) {
    const { r, g, b } = hexToRgba(params.colorizeColor);
    const [ch, cs] = rgbToHsl(r, g, b);
    colorizeH = ch;
    colorizeS = cs;
  }
  return {
    hue: params.hue,
    saturation: params.saturation,
    vibrance: params.vibrance,
    lightness: params.lightness,
    colorize: params.colorize,
    colorizeH,
    colorizeS,
    strength: Math.max(0, Math.min(1, params.strength)),
  };
}

export function applyHsvPixelWithContext(
  r: number,
  g: number,
  b: number,
  a: number,
  ctx: PreparedHsvContext,
): [number, number, number] {
  if (a === 0 || ctx.strength <= 0) return [r, g, b];

  let [h, s, l] = rgbToHsl(r, g, b);

  if (ctx.colorize) {
    h = ctx.colorizeH;
    s = ctx.saturation !== 0 ? Math.max(0, Math.min(1, ctx.colorizeS * (1 + ctx.saturation / 100))) : ctx.colorizeS;
  } else {
    h += ctx.hue;

    if (ctx.saturation !== 0) {
      const satScale = ctx.saturation > 0 ? 1 + ctx.saturation / 50 : 1 + ctx.saturation / 100;
      s = Math.max(0, Math.min(1, s * satScale));
    }

    if (ctx.vibrance !== 0) {
      const vibranceAmount = ctx.vibrance / 100;
      const weight = (1 - s) * 2;
      s = Math.max(0, Math.min(1, s + vibranceAmount * weight * 0.5));
    }
  }

  if (ctx.lightness !== 0) {
    const lAmount = ctx.lightness / 100;
    if (lAmount > 0) {
      l = l + (1 - l) * lAmount;
    } else {
      l = l * (1 + lAmount);
    }
  }

  const [nr, ng, nb] = hslToRgb(h, s, l);
  return [
    Math.round(r + (nr - r) * ctx.strength),
    Math.round(g + (ng - g) * ctx.strength),
    Math.round(b + (nb - b) * ctx.strength),
  ];
}

export function applyHsvToColor(color: RGBA, params: HsvParams): RGBA {
  if (color.a === 0 || params.strength <= 0) return color;
  const ctx = prepareHsvContext(params);
  const [r, g, b] = applyHsvPixelWithContext(color.r, color.g, color.b, color.a, ctx);
  return { r, g, b, a: color.a };
}
