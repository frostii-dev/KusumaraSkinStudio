/**
 * Make Opaque per-pixel rule, shared by the raster operation (alphaOps.ts) and the Alpha
 * adjustment layer (adjustmentCompositor.ts). Dependency-free to avoid import cycles.
 */

export const MIN_TRANSLUCENT_ALPHA = 1;
export const MAX_TRANSLUCENT_ALPHA = 254;

/** Alpha after Make Opaque at mask weight `weight` (0..1). Returns `alpha` when not translucent. */
export function makeOpaqueAlpha(alpha: number, weight = 1): number {
  if (alpha < MIN_TRANSLUCENT_ALPHA || alpha > MAX_TRANSLUCENT_ALPHA) return alpha;
  const w = Math.max(0, Math.min(1, weight));
  if (w <= 0) return alpha;
  return Math.round(alpha + (255 - alpha) * w);
}
