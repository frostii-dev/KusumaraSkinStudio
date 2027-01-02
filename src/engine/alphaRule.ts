/**
 * Alpha operation per-pixel rules, shared by the raster operations (alphaOps.ts) and the
 * Alpha adjustment layer (adjustmentCompositor.ts). Dependency-free to avoid import cycles.
 *
 * Three operations, all alpha-only (RGB is never changed):
 * - make-opaque: alpha 1–254 moves toward 255. 0 and 255 are unchanged.
 * - remove-translucency: alpha 1–254 moves toward 0. 0 and 255 are unchanged.
 * - remove-all-transparency: every alpha below 255 moves to 255, including alpha 0. Alpha 255
 *   is unchanged. Pixels that were invisible become visible, so this is the destructive one.
 *
 * Each optional weight (0..1) scales the move, which is how selection and layer-mask coverage
 * are applied. Weight 0 leaves alpha unchanged.
 */

export const MIN_TRANSLUCENT_ALPHA = 1;
export const MAX_TRANSLUCENT_ALPHA = 254;

export type AlphaOperation = 'make-opaque' | 'remove-translucency' | 'remove-all-transparency';

export const ALPHA_OPERATION_LABELS: Record<AlphaOperation, string> = {
  'make-opaque': 'Make Opaque',
  'remove-translucency': 'Remove Translucency',
  'remove-all-transparency': 'Remove All Transparency',
};

function clampWeight(weight: number): number {
  return Math.max(0, Math.min(1, weight));
}

/** Alpha after Make Opaque at mask weight `weight` (0..1). Returns `alpha` when not translucent. */
export function makeOpaqueAlpha(alpha: number, weight = 1): number {
  if (alpha < MIN_TRANSLUCENT_ALPHA || alpha > MAX_TRANSLUCENT_ALPHA) return alpha;
  const w = clampWeight(weight);
  if (w <= 0) return alpha;
  return Math.round(alpha + (255 - alpha) * w);
}

/** Alpha after Remove Translucency: 1–254 moves toward 0; 0 and 255 are returned unchanged. */
export function removeTranslucencyAlpha(alpha: number, weight = 1): number {
  if (alpha < MIN_TRANSLUCENT_ALPHA || alpha > MAX_TRANSLUCENT_ALPHA) return alpha;
  const w = clampWeight(weight);
  if (w <= 0) return alpha;
  return Math.round(alpha * (1 - w));
}

/** Alpha after Remove All Transparency: anything below 255 (including 0) moves toward 255. */
export function removeAllTransparencyAlpha(alpha: number, weight = 1): number {
  if (alpha >= 255) return alpha;
  const w = clampWeight(weight);
  if (w <= 0) return alpha;
  return Math.round(alpha + (255 - alpha) * w);
}

export function applyAlphaOperationRule(
  op: AlphaOperation,
  alpha: number,
  weight = 1,
): number {
  switch (op) {
    case 'make-opaque':
      return makeOpaqueAlpha(alpha, weight);
    case 'remove-translucency':
      return removeTranslucencyAlpha(alpha, weight);
    case 'remove-all-transparency':
      return removeAllTransparencyAlpha(alpha, weight);
  }
}
