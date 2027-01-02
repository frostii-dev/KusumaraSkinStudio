/**
 * Make Opaque: converts translucent pixels (1–254 alpha) to fully opaque (255).
 *
 * Rules:
 * - RGB is kept exactly as stored (straight alpha); only alpha changes.
 * - Fully transparent pixels (alpha 0) are never modified, so no hidden pixel becomes visible.
 * - Already-opaque pixels (255) are unchanged, so "make all visible pixels opaque" and
 *   "make partially transparent pixels opaque" produce the same result. One rule is offered.
 * - Optional selection and layer-mask weights scale the change: a pixel with mask weight w
 *   moves its alpha toward 255 by w, so masked-out pixels keep their original alpha.
 *
 * The same rule is used by the direct raster operation (alphaWorkflow.ts) and by the
 * non-destructive Alpha adjustment layer (adjustmentCompositor.ts).
 */

import type { PixelChange, SelectionRect, SkinFormat } from '../types/skin';
import { SKIN_WIDTH, getSkinHeight } from './SkinTexture';
import { isInsideSelection } from './PaintingEngine';
import { sampleMaskValue } from './adjustmentCompositor';
import { applyAlphaOperationRule, type AlphaOperation } from './alphaRule';

export {
  makeOpaqueAlpha,
  removeTranslucencyAlpha,
  removeAllTransparencyAlpha,
  applyAlphaOperationRule,
  MIN_TRANSLUCENT_ALPHA,
  MAX_TRANSLUCENT_ALPHA,
  type AlphaOperation,
} from './alphaRule';

export interface MakeOpaqueOptions {
  format: SkinFormat;
  /** Limits the operation to the selection (null = whole layer). */
  selection?: SelectionRect | null;
  /** Optional layer mask (RGBA or single-channel); hidden pixels keep their alpha. */
  layerMask?: Uint8Array | Uint8ClampedArray | null;
}

function pixelWeight(
  p: number,
  total: number,
  opts: MakeOpaqueOptions,
): number {
  const x = p % SKIN_WIDTH;
  const y = (p - x) / SKIN_WIDTH;
  if (opts.selection && !isInsideSelection(x, y, opts.selection)) return 0;
  if (!opts.layerMask) return 1;
  return sampleMaskValue(opts.layerMask, p, total) / 255;
}

/** Number of pixels that an alpha operation would change, without modifying the buffer. */
export function countAlphaOperationCandidates(
  buffer: Uint8ClampedArray,
  op: AlphaOperation,
  opts: MakeOpaqueOptions,
): number {
  const total = SKIN_WIDTH * getSkinHeight(opts.format);
  let count = 0;
  for (let p = 0; p < total; p++) {
    const a = buffer[p * 4 + 3];
    if (applyAlphaOperationRule(op, a, pixelWeight(p, total, opts)) !== a) count++;
  }
  return count;
}

export function countMakeOpaqueCandidates(
  buffer: Uint8ClampedArray,
  opts: MakeOpaqueOptions,
): number {
  return countAlphaOperationCandidates(buffer, 'make-opaque', opts);
}

/**
 * Applies an alpha operation in place and returns the changes for undo/redo. Only alpha is
 * written; RGB is kept exactly as stored.
 */
export function applyAlphaOperationToBuffer(
  buffer: Uint8ClampedArray,
  op: AlphaOperation,
  opts: MakeOpaqueOptions,
): PixelChange[] {
  const total = SKIN_WIDTH * getSkinHeight(opts.format);
  const changes: PixelChange[] = [];
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    const oldA = buffer[i + 3];
    const nextA = applyAlphaOperationRule(op, oldA, pixelWeight(p, total, opts));
    if (nextA === oldA) continue;
    const r = buffer[i];
    const g = buffer[i + 1];
    const b = buffer[i + 2];
    buffer[i + 3] = nextA;
    changes.push({
      index: p,
      oldR: r,
      oldG: g,
      oldB: b,
      oldA,
      newR: r,
      newG: g,
      newB: b,
      newA: nextA,
    });
  }
  return changes;
}

export function makeTranslucentPixelsOpaque(
  buffer: Uint8ClampedArray,
  opts: MakeOpaqueOptions,
): PixelChange[] {
  return applyAlphaOperationToBuffer(buffer, 'make-opaque', opts);
}
