import type { SelectionRect, SkinFormat } from '../types/skin';
import { maskToSelectionRect, selectionToMask } from './advancedBrushes';
import { getSkinHeight, SKIN_WIDTH } from './SkinTexture';

/**
 * Pure selection operations on the 64-wide texture grid. Every function returns a
 * normalized SelectionRect whose `mask` is full texture size (1 = selected), or null
 * when the result covers no texels. Inputs are never mutated.
 */

function texelCount(format: SkinFormat): number {
  return SKIN_WIDTH * getSkinHeight(format);
}

/** Elliptical selection inscribed in a rectangle. Texels are tested at their centers. */
export function ellipseSelectionFromRect(
  rect: { x: number; y: number; w: number; h: number },
  format: SkinFormat,
): SelectionRect | null {
  const h = getSkinHeight(format);
  const mask = new Uint8Array(SKIN_WIDTH * h);
  if (rect.w <= 0 || rect.h <= 0) return null;
  const rx = rect.w / 2;
  const ry = rect.h / 2;
  const cx = rect.x + rx;
  const cy = rect.y + ry;
  for (let y = Math.max(0, Math.floor(rect.y)); y < Math.min(h, Math.ceil(rect.y + rect.h)); y++) {
    for (let x = Math.max(0, Math.floor(rect.x)); x < Math.min(SKIN_WIDTH, Math.ceil(rect.x + rect.w)); x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) mask[y * SKIN_WIDTH + x] = 1;
    }
  }
  return maskToSelectionRect(mask, format);
}

/** Inverts a selection across the whole texture. A null selection inverts to the full canvas. */
export function invertSelection(
  selection: SelectionRect | null,
  format: SkinFormat,
): SelectionRect | null {
  const current = selectionToMask(selection, format);
  const out = new Uint8Array(current.length);
  for (let i = 0; i < out.length; i++) out[i] = current[i] === 1 ? 0 : 1;
  return maskToSelectionRect(out, format);
}

/**
 * Grows (radius > 0) or shrinks (radius < 0) a selection by |radius| texels using a
 * square structuring element (Chebyshev distance), so corners stay square. Growing is
 * clamped to the texture bounds. Shrinking treats texels outside the texture as
 * unselected, so selections touching the canvas edge erode from that edge too.
 */
export function growOrShrinkSelection(
  selection: SelectionRect | null,
  format: SkinFormat,
  radius: number,
): SelectionRect | null {
  if (!selection) return null;
  const r = Math.trunc(radius);
  if (r === 0) return maskToSelectionRect(selectionToMask(selection, format), format);

  const h = getSkinHeight(format);
  const src = selectionToMask(selection, format);
  const out = new Uint8Array(texelCount(format));
  const n = Math.abs(r);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < SKIN_WIDTH; x++) {
      const idx = y * SKIN_WIDTH + x;
      if (r > 0) {
        // Dilate: a texel joins if any selected texel lies within the square of radius n
        let hit = false;
        for (let dy = -n; dy <= n && !hit; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -n; dx <= n; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= SKIN_WIDTH) continue;
            if (src[yy * SKIN_WIDTH + xx] === 1) {
              hit = true;
              break;
            }
          }
        }
        if (hit) out[idx] = 1;
      } else {
        // Erode: a texel stays only if every texel within the square is selected
        let all = src[idx] === 1;
        for (let dy = -n; dy <= n && all; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) {
            all = false;
            break;
          }
          for (let dx = -n; dx <= n; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= SKIN_WIDTH || src[yy * SKIN_WIDTH + xx] !== 1) {
              all = false;
              break;
            }
          }
        }
        if (all) out[idx] = 1;
      }
    }
  }
  return maskToSelectionRect(out, format);
}

/**
 * Magic Wand. Selects texels whose RGBA color is within `tolerance` of the seed texel.
 * Distance is the largest per-channel difference (0-255). `tolerance` is 0-100 and is
 * mapped onto 0-255. Contiguous mode floods 4-connected texels from the seed; global
 * mode selects every matching texel on the texture.
 */
export function magicWandSelection(
  buffer: Uint8ClampedArray,
  format: SkinFormat,
  seedX: number,
  seedY: number,
  tolerance: number,
  contiguous: boolean,
): SelectionRect | null {
  const h = getSkinHeight(format);
  if (seedX < 0 || seedY < 0 || seedX >= SKIN_WIDTH || seedY >= h) return null;
  const limit = Math.round((Math.max(0, Math.min(100, tolerance)) / 100) * 255);
  const seedIdx = (seedY * SKIN_WIDTH + seedX) * 4;
  const sr = buffer[seedIdx];
  const sg = buffer[seedIdx + 1];
  const sb = buffer[seedIdx + 2];
  const sa = buffer[seedIdx + 3];

  const matches = (texel: number): boolean => {
    const i = texel * 4;
    const d = Math.max(
      Math.abs(buffer[i] - sr),
      Math.abs(buffer[i + 1] - sg),
      Math.abs(buffer[i + 2] - sb),
      Math.abs(buffer[i + 3] - sa),
    );
    return d <= limit;
  };

  const out = new Uint8Array(texelCount(format));
  if (!contiguous) {
    for (let t = 0; t < out.length; t++) {
      if (matches(t)) out[t] = 1;
    }
  } else {
    const start = seedY * SKIN_WIDTH + seedX;
    const queue = new Int32Array(out.length);
    let head = 0;
    let tail = 0;
    out[start] = 1;
    queue[tail++] = start;
    while (head < tail) {
      const t = queue[head++];
      const x = t % SKIN_WIDTH;
      const y = (t - x) / SKIN_WIDTH;
      const neighbours = [
        x > 0 ? t - 1 : -1,
        x < SKIN_WIDTH - 1 ? t + 1 : -1,
        y > 0 ? t - SKIN_WIDTH : -1,
        y < h - 1 ? t + SKIN_WIDTH : -1,
      ];
      for (const nb of neighbours) {
        if (nb < 0 || out[nb] === 1) continue;
        if (!matches(nb)) continue;
        out[nb] = 1;
        queue[tail++] = nb;
      }
    }
  }
  return maskToSelectionRect(out, format);
}
