/**
 * Drawing constraint: restricts pixel writes to Minecraft skin UV regions.
 *
 * The source of truth is the existing UV layout (`getSkinUVRects` in SkinUV.ts). A constraint
 * is a per-pixel Uint8Array (1 = drawable, 0 = blocked) sized to the texture. Masks are built
 * once per (model, format, UV layer, mode, part) and cached, so pointer moves never recompute
 * UV geometry. The mask is consumed at the pixel-writing gate (`isPixelAllowed` in
 * PaintingEngine.ts), so every brush, eraser, and flood fill is constrained.
 */

import type { BodyPartId, LayerId, SkinFormat, SkinModelType } from '../types/skin';
import { getSkinHeight, SKIN_WIDTH } from './SkinTexture';
import { getSkinUVRects } from './SkinUV';

export type DrawConstraintMode = 'unrestricted' | 'skin-regions' | 'uv-region';

export const DRAW_CONSTRAINT_LABELS: Record<DrawConstraintMode, string> = {
  unrestricted: 'Off',
  'skin-regions': 'Skin Regions',
  'uv-region': 'Current UV Part',
};

const maskCache = new Map<string, Uint8Array>();

/**
 * Returns the allow mask for a constraint, or null when drawing is unrestricted.
 * `uv-region` without a part falls back to the full skin-region mask.
 */
export function getDrawConstraintMask(
  mode: DrawConstraintMode,
  model: SkinModelType,
  format: SkinFormat,
  uvLayer: LayerId,
  part: BodyPartId | null,
): Uint8Array | null {
  if (mode === 'unrestricted') return null;
  const scopePart = mode === 'uv-region' ? part : null;
  const key = `${mode}|${model}|${format}|${uvLayer}|${scopePart ?? '*'}`;
  const cached = maskCache.get(key);
  if (cached) return cached;

  const height = getSkinHeight(format);
  const mask = new Uint8Array(SKIN_WIDTH * height);
  for (const rect of getSkinUVRects(model, format, uvLayer)) {
    if (scopePart && rect.part !== scopePart) continue;
    const x1 = Math.min(SKIN_WIDTH, rect.x + rect.w);
    const y1 = Math.min(height, rect.y + rect.h);
    for (let y = Math.max(0, rect.y); y < y1; y++) {
      mask.fill(1, y * SKIN_WIDTH + Math.max(0, rect.x), y * SKIN_WIDTH + x1);
    }
  }
  maskCache.set(key, mask);
  return mask;
}

/** Test helper: clears cached masks. */
export function clearDrawConstraintCache(): void {
  maskCache.clear();
}
