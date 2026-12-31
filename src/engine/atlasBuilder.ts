import type { BodyPartId, FaceId, LayerId, SkinFormat, SkinModelType } from '../types/skin';
import { getSkinHeight, SKIN_WIDTH } from './SkinTexture';
import { getPartFaceRect } from './SkinUV';

export const ATLAS_SIZE = 128;
export const ATLAS_GUTTER = 1; // 1-texel extruded border around every face
export const ATLAS_SLOT_GAP = 1; // Extra 1-texel isolation gap between slots (2px+ between different faces!)
export const ATLAS_UV_INSET = 0.04; // Tiny sub-texel inset to defeat float rounding at 90-degree edges

export const ALL_BODY_PARTS: BodyPartId[] = [
  'head',
  'body',
  'rightArm',
  'leftArm',
  'rightLeg',
  'leftLeg',
];

export const ALL_FACES: FaceId[] = ['left', 'right', 'top', 'bottom', 'front', 'back'];

export interface AtlasFaceSlot {
  part: BodyPartId;
  layer: LayerId;
  face: FaceId;
  /** Source rect inside the 64x64 Minecraft skin texture */
  srcX: number;
  srcY: number;
  w: number;
  h: number;
  /** Inner content origin inside the 128x128 padded atlas (excluding gutter) */
  dstX: number;
  dstY: number;
  /** Normalized Three.js UV bounds [u0, v0, u1, v1] with sub-texel inset */
  uv: [number, number, number, number];
}

export interface LayerAtlasLayout {
  layer: LayerId;
  model: SkinModelType;
  slots: AtlasFaceSlot[];
  byKey: Map<string, AtlasFaceSlot>;
}

function slotKey(part: BodyPartId, face: FaceId): string {
  return `${part}:${face}`;
}

/**
 * Computes a deterministic, strictly non-overlapping 128x128 shelf-packed atlas layout
 * for all 36 faces (6 body parts x 6 faces) of a single skin layer.
 * Every face is surrounded by a 1-texel extruded border gutter AND a 1-texel isolation gap.
 */
export function buildLayerAtlasLayout(
  layer: LayerId,
  model: SkinModelType,
): LayerAtlasLayout {
  const slots: AtlasFaceSlot[] = [];
  const byKey = new Map<string, AtlasFaceSlot>();

  let cursorX = ATLAS_SLOT_GAP;
  let cursorY = ATLAS_SLOT_GAP;
  let rowHeight = 0;

  for (const part of ALL_BODY_PARTS) {
    for (const face of ALL_FACES) {
      const rect = getPartFaceRect(part, layer, face, model, '64x64');
      if (!rect) continue;

      const paddedW = rect.w + ATLAS_GUTTER * 2;
      const paddedH = rect.h + ATLAS_GUTTER * 2;

      if (cursorX + paddedW + ATLAS_SLOT_GAP > ATLAS_SIZE) {
        cursorX = ATLAS_SLOT_GAP;
        cursorY += rowHeight + ATLAS_SLOT_GAP;
        rowHeight = 0;
      }

      const dstX = cursorX + ATLAS_GUTTER;
      const dstY = cursorY + ATLAS_GUTTER;

      const u0 = (dstX + ATLAS_UV_INSET) / ATLAS_SIZE;
      const u1 = (dstX + rect.w - ATLAS_UV_INSET) / ATLAS_SIZE;
      // Three.js CanvasTexture has flipY=true (v=1 is canvas top y=0)
      const v1 = 1 - (dstY + ATLAS_UV_INSET) / ATLAS_SIZE;
      const v0 = 1 - (dstY + rect.h - ATLAS_UV_INSET) / ATLAS_SIZE;

      const slot: AtlasFaceSlot = {
        part,
        layer,
        face,
        srcX: rect.x,
        srcY: rect.y,
        w: rect.w,
        h: rect.h,
        dstX,
        dstY,
        uv: [u0, v0, u1, v1],
      };

      slots.push(slot);
      byKey.set(slotKey(part, face), slot);

      cursorX += paddedW + ATLAS_SLOT_GAP;
      rowHeight = Math.max(rowHeight, paddedH);
    }
  }

  return { layer, model, slots, byKey };
}

export interface PackedAtlasResult {
  pixels: Uint8ClampedArray;
  hasAnyTransparency: boolean;
  hasSemiTransparency: boolean;
}

/**
 * Packs a 64x64 (or 64x32-upgraded) skin layer buffer into the 128x128 padded atlas.
 * - Copies exact texels into each face slot.
 * - Extrudes the 1-texel outer border (including all 4 corners) from the face's own edge texels.
 * - Runs RGB bleed dilation into transparent (a === 0) texels so no black RGB fringes can ever appear.
 */
export function packLayerIntoAtlas(
  srcBuffer: Uint8ClampedArray,
  format: SkinFormat,
  layout: LayerAtlasLayout,
  outPixels?: Uint8ClampedArray,
): PackedAtlasResult {
  const dst = outPixels ?? new Uint8ClampedArray(ATLAS_SIZE * ATLAS_SIZE * 4);
  dst.fill(0);

  const srcH = getSkinHeight(format);
  let hasAnyTransparency = false;
  let hasSemiTransparency = false;

  const copyPixel = (sx: number, sy: number, dx: number, dy: number, trackAlpha: boolean) => {
    if (sx < 0 || sy < 0 || sx >= SKIN_WIDTH || sy >= srcH) return;
    if (dx < 0 || dy < 0 || dx >= ATLAS_SIZE || dy >= ATLAS_SIZE) return;
    const si = (sy * SKIN_WIDTH + sx) * 4;
    const di = (dy * ATLAS_SIZE + dx) * 4;
    const r = srcBuffer[si];
    const g = srcBuffer[si + 1];
    const b = srcBuffer[si + 2];
    const a = srcBuffer[si + 3];
    dst[di] = r;
    dst[di + 1] = g;
    dst[di + 2] = b;
    dst[di + 3] = a;
    if (trackAlpha) {
      if (a < 255) hasAnyTransparency = true;
      if (a > 0 && a < 250) hasSemiTransparency = true;
    }
  };

  for (const slot of layout.slots) {
    // 1. Copy face interior
    for (let ly = 0; ly < slot.h; ly++) {
      for (let lx = 0; lx < slot.w; lx++) {
        copyPixel(slot.srcX + lx, slot.srcY + ly, slot.dstX + lx, slot.dstY + ly, true);
      }
    }

    // 2. Extrude 1-texel gutters around every edge (clamped to the face itself)
    for (let lx = 0; lx < slot.w; lx++) {
      // Top gutter <- top row
      copyPixel(slot.srcX + lx, slot.srcY, slot.dstX + lx, slot.dstY - 1, false);
      // Bottom gutter <- bottom row
      copyPixel(slot.srcX + lx, slot.srcY + slot.h - 1, slot.dstX + lx, slot.dstY + slot.h, false);
    }
    for (let ly = 0; ly < slot.h; ly++) {
      // Left gutter <- left col
      copyPixel(slot.srcX, slot.srcY + ly, slot.dstX - 1, slot.dstY + ly, false);
      // Right gutter <- right col
      copyPixel(slot.srcX + slot.w - 1, slot.srcY + ly, slot.dstX + slot.w, slot.dstY + ly, false);
    }
    // 4 corner gutters
    copyPixel(slot.srcX, slot.srcY, slot.dstX - 1, slot.dstY - 1, false);
    copyPixel(slot.srcX + slot.w - 1, slot.srcY, slot.dstX + slot.w, slot.dstY - 1, false);
    copyPixel(slot.srcX, slot.srcY + slot.h - 1, slot.dstX - 1, slot.dstY + slot.h, false);
    copyPixel(
      slot.srcX + slot.w - 1,
      slot.srcY + slot.h - 1,
      slot.dstX + slot.w,
      slot.dstY + slot.h,
      false,
    );

    // 3. Dilate RGB color into all transparent (a === 0) texels within the padded slot
    //    so GPU edge sampling / cutout never mixes against stale black or dirty transparent RGB.
    const minX = slot.dstX - ATLAS_GUTTER;
    const maxX = slot.dstX + slot.w + ATLAS_GUTTER - 1;
    const minY = slot.dstY - ATLAS_GUTTER;
    const maxY = slot.dstY + slot.h + ATLAS_GUTTER - 1;
    const slotPaddedW = maxX - minX + 1;
    const slotPaddedH = maxY - minY + 1;
    const seeded = new Uint8Array(slotPaddedW * slotPaddedH);

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const di = (y * ATLAS_SIZE + x) * 4;
        if (dst[di + 3] > 0) {
          seeded[(y - minY) * slotPaddedW + (x - minX)] = 1;
        }
      }
    }

    for (let pass = 0; pass < 2; pass++) {
      const updates: Array<{ di: number; si: number; r: number; g: number; b: number }> = [];
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const si = (y - minY) * slotPaddedW + (x - minX);
          if (seeded[si]) continue;

          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let count = 0;
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              if (ox === 0 && oy === 0) continue;
              const nx = x + ox;
              const ny = y + oy;
              if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
              const nsi = (ny - minY) * slotPaddedW + (nx - minX);
              if (seeded[nsi]) {
                const ni = (ny * ATLAS_SIZE + nx) * 4;
                sumR += dst[ni];
                sumG += dst[ni + 1];
                sumB += dst[ni + 2];
                count++;
              }
            }
          }
          if (count > 0) {
            updates.push({
              di: (y * ATLAS_SIZE + x) * 4,
              si,
              r: Math.round(sumR / count),
              g: Math.round(sumG / count),
              b: Math.round(sumB / count),
            });
          }
        }
      }
      for (const u of updates) {
        dst[u.di] = u.r;
        dst[u.di + 1] = u.g;
        dst[u.di + 2] = u.b;
        // Alpha intentionally stays 0!
        seeded[u.si] = 1;
      }
    }
  }

  return {
    pixels: dst,
    hasAnyTransparency,
    hasSemiTransparency,
  };
}

/**
 * Converts a Three.js raycast UV hit on a padded atlas BoxGeometry back to the exact
 * integer pixel coordinates inside the original 64x64 Minecraft skin texture.
 */
export function atlasUvToSkinPixel(
  layout: LayerAtlasLayout,
  part: BodyPartId,
  face: FaceId,
  u: number,
  v: number,
): { x: number; y: number } | null {
  const slot = layout.byKey.get(slotKey(part, face));
  if (!slot) return null;

  const atlasX = u * ATLAS_SIZE;
  const atlasY = (1 - v) * ATLAS_SIZE;

  const localX = Math.max(0, Math.min(slot.w - 1, Math.floor(atlasX - slot.dstX)));
  const localY = Math.max(0, Math.min(slot.h - 1, Math.floor(atlasY - slot.dstY)));

  return {
    x: slot.srcX + localX,
    y: slot.srcY + localY,
  };
}
